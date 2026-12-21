import { once } from 'node:events'
import { connect as tcp, type Socket, type TcpNetConnectOpts } from 'node:net'
import { goesThrough, lookUp } from './vpn'

const TIMEOUT = 30_000
/** For one address of a site that has several. */
const TIMEOUT_PER_ADDRESS = 8000

/** The way out of the machine for one connection. */
export type Route =
  | { kind: 'direct'; family?: 4 | 6 }
  /** Leave from this local address, which belongs to the VPN, and only through its network device. */
  | { kind: 'bind'; address: string; device: string }
  | { kind: 'socks'; host: string; port: number; user?: string; password?: string }
  | { kind: 'http'; host: string; port: number; user?: string; password?: string }

/** Opens a connection to host:port along the route. Host names are only looked up on this machine for direct and bind. */
export async function openTunnel(route: Route, host: string, port: number, signal: AbortSignal): Promise<Socket> {
  const limit = AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT)])
  if (route.kind === 'direct') return dial({ host, port, family: route.family }, limit)
  if (route.kind === 'bind') return throughVpn(route, host, port, limit)
  const socket = await dial({ host: route.host, port: route.port }, limit)
  try {
    await (route.kind === 'socks' ? socksHandshake : httpHandshake)(socket, route, host, port, limit)
    return socket
  } catch (error) {
    socket.destroy()
    throw error
  }
}

async function throughVpn({ address, device }: Extract<Route, { kind: 'bind' }>, host: string, port: number, signal: AbortSignal): Promise<Socket> {
  let problem: unknown = new Error(`${host} has no address.`)
  for (const ip of (await lookUp(host, device, address, signal)).slice(0, 3)) {
    signal.throwIfAborted()
    if (!(await goesThrough(device, ip, address))) {
      problem = new Error(`${host} would not be reached through the VPN.`)
      continue
    }
    try {
      return await dial({ host: ip, port, localAddress: address }, AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_PER_ADDRESS)]))
    } catch (error) {
      problem = error
    }
  }
  throw problem
}

async function dial(options: TcpNetConnectOpts, signal: AbortSignal): Promise<Socket> {
  signal.throwIfAborted()
  const socket = tcp(options)
  socket.setNoDelay(true)
  try {
    await once(socket, 'connect', { signal })
  } catch (error) {
    socket.on('error', () => {})
    socket.destroy()
    throw error
  }
  socket.on('error', () => socket.destroy())
  return socket
}

/** Reads exactly this many bytes, leaving the rest in the socket. */
async function read(socket: Socket, length: number, signal: AbortSignal): Promise<Buffer> {
  for (;;) {
    const chunk = socket.read(length) as Buffer | null
    if (chunk?.length === length) return chunk
    if (socket.readableEnded || socket.destroyed || chunk) throw new Error('The proxy closed the connection.')
    await once(socket, 'readable', { signal })
  }
}

type Login = { user?: string; password?: string }

export async function socksGreeting(socket: Socket, login: Login, signal: AbortSignal): Promise<void> {
  const method = login.user ? 2 : 0
  socket.write(Buffer.from([5, 1, method]))
  const reply = await read(socket, 2, signal)
  if (reply[0] !== 5 || reply[1] !== method) throw new Error('The proxy refused the login method, or is not a SOCKS5 proxy.')
  if (!login.user) return
  const user = Buffer.from(login.user)
  const password = Buffer.from(login.password ?? '')
  socket.write(Buffer.concat([Buffer.from([1, user.length]), user, Buffer.from([password.length]), password]))
  if ((await read(socket, 2, signal))[1] !== 0) throw new Error('The proxy rejected the user name or password.')
}

const SOCKS_ERRORS: Record<number, string> = {
  2: 'not allowed', 3: 'network unreachable', 4: 'host unreachable', 5: 'connection refused', 6: 'timed out'
}

async function socksHandshake(socket: Socket, login: Login, host: string, port: number, signal: AbortSignal): Promise<void> {
  await socksGreeting(socket, login, signal)
  // Always send the name itself, so that the proxy or Tor does the lookup.
  const name = Buffer.from(host)
  socket.write(Buffer.concat([Buffer.from([5, 1, 0, 3, name.length]), name, Buffer.from([port >> 8, port & 255])]))
  const [, code, , type] = await read(socket, 4, signal)
  if (code) throw new Error(`The proxy could not connect: ${SOCKS_ERRORS[code] ?? `error ${code}`}.`)
  const length = type === 1 ? 4 : type === 4 ? 16 : (await read(socket, 1, signal))[0]!
  await read(socket, length + 2, signal)
}

async function httpHandshake(socket: Socket, login: Login, host: string, port: number, signal: AbortSignal): Promise<void> {
  const auth = login.user
    ? `Proxy-Authorization: Basic ${Buffer.from(`${login.user}:${login.password ?? ''}`).toString('base64')}\r\n`
    : ''
  socket.write(`CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\n${auth}\r\n`)
  let head = ''
  while (!head.endsWith('\r\n\r\n')) {
    head += (await read(socket, 1, signal)).toString('latin1')
    if (head.length > 16_384) throw new Error('The proxy sent an invalid answer.')
  }
  const code = /^HTTP\/1\.[01] (\d{3})/.exec(head)?.[1]
  if (code !== '200') throw new Error(`The proxy refused the connection (${code ?? 'invalid answer'}).`)
}

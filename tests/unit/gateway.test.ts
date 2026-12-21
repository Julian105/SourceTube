import { createServer, connect, type AddressInfo, type Server, type Socket } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { BlockedError, Gateway, isAllowed } from '../../src/main/network/gateway'
import { DownError, findRoute } from '../../src/main/network/health'
import type { Route } from '../../src/main/network/tunnel'
import { defaultSettings } from '../../src/shared/settings'

const cleanup: (() => void)[] = []
afterEach(() => cleanup.splice(0).forEach((close) => close()))

async function listen(onSocket: (socket: Socket) => void): Promise<number> {
  const server: Server = createServer((socket) => {
    socket.on('error', () => {})
    cleanup.push(() => socket.destroy())
    onSocket(socket)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  cleanup.push(() => server.close())
  return (server.address() as AddressInfo).port
}

async function gateway(route: (key: string) => Route): Promise<{ gateway: Gateway; port: number }> {
  const instance = new Gateway(route, () => true)
  cleanup.push(() => instance.close())
  return { gateway: instance, port: await instance.listen() }
}

/** Opens a tunnel and sends a message; collects everything that comes back. */
function client(port: number, target: string, key = 'k'): { text(): string; closed: Promise<void>; until(s: string): Promise<void> } {
  const socket = connect(port, '127.0.0.1')
  cleanup.push(() => socket.destroy())
  let text = ''
  socket.on('error', () => {})
  socket.write(`CONNECT ${target} HTTP/1.1\r\nProxy-Authorization: Basic ${Buffer.from(`${key}:x`).toString('base64')}\r\n\r\nhello`)
  socket.on('data', (chunk) => (text += chunk))
  return {
    text: () => text,
    closed: new Promise((resolve) => socket.on('close', () => resolve())),
    until: async (wanted) => {
      while (!text.includes(wanted)) await new Promise((resolve) => setTimeout(resolve, 5))
    }
  }
}
const echo = (): Promise<number> => listen((socket) => socket.on('data', (data) => socket.write(`echo:${data}`)))

/** A SOCKS5 server that records what it was asked for, then echoes. */
function socks(log: string[]): Promise<number> {
  return listen((socket) => {
    let step = 0
    socket.on('data', (data) => {
      if (step === 0) {
        socket.write(Buffer.from([5, data[2]!]))
        step = data[2] === 2 ? 1 : 2
      } else if (step === 1) {
        log.push(`user:${data.subarray(2, 2 + data[1]!)}`)
        socket.write(Buffer.from([1, 0]))
        step = 2
      } else if (step === 2) {
        log.push(`type${data[3]}:${data.subarray(5, 5 + data[4]!)}`)
        // The answer and the first data arrive together, which must not get lost.
        socket.write(Buffer.concat([Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]), Buffer.from('early ')]))
        step = 3
      } else socket.write(`echo:${data}`)
    })
  })
}

describe('gateway', () => {
  it('only talks to YouTube and the address check', () => {
    expect(isAllowed('rr3---sn-x.googlevideo.com')).toBe(true)
    expect(isAllowed('evilyoutube.com')).toBe(false)
    expect(isAllowed('localhost')).toBe(false)
  })
  it('connects directly', async () => {
    const target = await echo()
    const { port } = await gateway(() => ({ kind: 'direct' }))
    const c = client(port, `127.0.0.1:${target}`)
    await c.until('echo:hello')
  })
  it('lets the SOCKS proxy look up names, with one login per task', async () => {
    const log: string[] = []
    const proxy = await socks(log)
    const { port } = await gateway((key) => ({ kind: 'socks', host: '127.0.0.1', port: proxy, user: key, password: 'x' }))
    const c = client(port, 'name.invalid:443', 'task1')
    await c.until('early echo:hello')
    expect(log).toEqual(['user:task1', 'type3:name.invalid'])
  })
  it('goes through an HTTP proxy', async () => {
    let request = ''
    const proxy = await listen((socket) => socket.on('data', (data) => {
      if (request.includes('\r\n\r\n')) return socket.write(`echo:${data}`)
      request += data
      if (request.includes('\r\n\r\n')) socket.write('HTTP/1.1 200 OK\r\n\r\n')
    }))
    const { port } = await gateway(() => ({ kind: 'http', host: '127.0.0.1', port: proxy, user: 'u', password: 'p' }))
    await client(port, 'name.invalid:443').until('echo:hello')
    expect(request).toContain('CONNECT name.invalid:443')
    expect(request).toContain(`Basic ${Buffer.from('u:p').toString('base64')}`)
  })
  it('refuses while blocked and never reaches the target', async () => {
    let reached = false
    const target = await listen(() => (reached = true))
    const { port } = await gateway(() => {
      throw new BlockedError()
    })
    const c = client(port, `127.0.0.1:${target}`)
    await c.closed
    expect(c.text()).toContain('503')
    expect(reached).toBe(false)
  })
  it('cuts without a goodbye, which the system would repeat over whatever network is left', async () => {
    const ends: string[] = []
    const target = await listen((socket) => socket.on('end', () => ends.push('goodbye')).on('error', (error: NodeJS.ErrnoException) => ends.push(error.code!))
      .on('data', (data) => socket.write(data)))
    const { gateway: g, port } = await gateway(() => ({ kind: 'direct' }))
    const open = client(port, `127.0.0.1:${target}`)
    await open.until('hello')
    g.closeAll()
    await open.closed
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(ends).toEqual(['ECONNRESET'])
  })
  it('cuts open connections, and ones still being set up', async () => {
    const target = await echo()
    const silent = await listen(() => {}) // Accepts, but never answers the SOCKS greeting.
    let route: Route = { kind: 'direct' }
    const { gateway: g, port } = await gateway(() => route)
    const open = client(port, `127.0.0.1:${target}`)
    await open.until('echo:hello')
    route = { kind: 'socks', host: '127.0.0.1', port: silent }
    const pending = client(port, 'name.invalid:443')
    await new Promise((resolve) => setTimeout(resolve, 50))
    g.closeAll()
    await Promise.all([open.closed, pending.closed])
    expect(pending.text()).not.toContain('200')
  })
})

describe('connection health', () => {
  const settings = defaultSettings('/v')
  it('reports Tor and VPN as down instead of falling back', async () => {
    await expect(findRoute({ ...settings, connection: 'tor', torAddress: '127.0.0.1:1' })).rejects.toThrow(DownError)
    await expect(findRoute({ ...settings, connection: 'vpn', vpnInterface: 'nope0' })).rejects.toThrow(/not connected/)
    await expect(findRoute({ ...settings, connection: 'proxy' })).rejects.toThrow(DownError)
  })
  it('does not mistake another service for Tor', async () => {
    const web = await listen((socket) => socket.on('data', () => socket.write('HTTP/1.1 400\r\n\r\n')))
    await expect(findRoute({ ...settings, connection: 'tor', torAddress: `127.0.0.1:${web}` })).rejects.toThrow(/not running/)
  })
})

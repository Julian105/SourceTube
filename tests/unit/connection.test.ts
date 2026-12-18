import { once } from 'node:events'
import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Connection } from '../../src/main/network/connection'
import { defaultSettings, type Settings } from '../../src/shared/settings'
import type { ConnectionStatus } from '../../src/shared/types'

/** Speaks just enough SOCKS5 to pass for Tor, and notes who asked for what. Sends back whatever it gets. */
class FakeTor {
  server: Server | null = null
  sockets = new Set<Socket>()
  requests: string[] = []
  port = 0

  async start(): Promise<void> {
    this.server = createServer((socket) => void this.serve(socket))
    this.server.listen(this.port, '127.0.0.1')
    await once(this.server, 'listening')
    this.port = (this.server.address() as AddressInfo).port
  }
  async stop(): Promise<void> {
    const { server } = this
    if (!server) return
    this.server = null
    for (const socket of this.sockets) socket.destroy()
    await new Promise((resolve) => server.close(resolve))
  }
  private async serve(socket: Socket): Promise<void> {
    this.sockets.add(socket.on('error', () => {}))
    const next = async (): Promise<Buffer> => (await once(socket, 'data'))[0] as Buffer
    const hello = await next()
    socket.write(Buffer.from([5, hello[2]!]))
    if (hello[2] !== 2) return // Only the regular check whether it is there.
    const login = await next()
    const user = login.subarray(2, 2 + login[1]!).toString()
    socket.write(Buffer.from([1, 0]))
    const target = await next()
    this.requests.push(`${user} -> ${target.subarray(5, 5 + target[4]!).toString()}`)
    socket.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]))
    socket.pipe(socket)
  }
}

let tor: FakeTor
let connection: Connection
let changes: { status: ConnectionStatus; cut: boolean }[]
const settings = (patch: Partial<Settings>): Settings => ({ ...defaultSettings('/v'), ...patch })
const viaTor = (patch: Partial<Settings> = {}): Settings => settings({ connection: 'tor', torAddress: `127.0.0.1:${tor.port}`, ...patch })

async function begin(initial: Settings): Promise<void> {
  connection = new Connection(initial, (status, cut) => changes.push({ status, cut }))
  await connection.start()
}
/** Asks the gateway for a connection, like yt-dlp does. */
async function ask(host = 'www.youtube.com:443', key = 'task'): Promise<{ answer: string; socket: Socket }> {
  const url = new URL(connection.proxyUrl(key))
  const socket = connect(Number(url.port), '127.0.0.1')
  socket.on('error', () => {})
  socket.write(`CONNECT ${host} HTTP/1.1\r\nHost: ${host}\r\nProxy-Authorization: Basic ${btoa(`${url.username}:${url.password}`)}\r\n\r\n`)
  const [data] = (await once(socket, 'data')) as [Buffer]
  return { answer: data.toString().split('\r\n')[0]!, socket }
}
const until = async (condition: () => boolean): Promise<void> => {
  for (let i = 0; !condition(); i++) {
    if (i > 250) throw new Error('waited in vain')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

beforeEach(async () => {
  changes = []
  tor = new FakeTor()
  await tor.start()
})
afterEach(async () => {
  connection.stop()
  await tor.stop()
})

describe('connection', () => {
  it('lets nothing out before the first check', async () => {
    connection = new Connection(settings({}), () => {})
    expect(connection.status()).toMatchObject({ blocked: true, up: false })
    expect(() => connection.assertUsable()).toThrow(/Checking/)
    await connection.start()
    expect(connection.status()).toEqual({ mode: 'direct', up: true, blocked: false, message: null })
  })
  it('sends each task through Tor under its own name, and leaves the lookup to Tor', async () => {
    await begin(viaTor())
    const { answer, socket } = await ask('www.youtube.com:443', 'one')
    expect(answer).toContain('200')
    socket.write('hello')
    expect(String((await once(socket, 'data'))[0])).toBe('hello')
    await ask('i.ytimg.com:443', 'two')
    expect(tor.requests).toEqual(['one -> www.youtube.com', 'two -> i.ytimg.com'])
  })
  it('refuses other sites and ports, whatever the mode', async () => {
    await begin(viaTor())
    expect((await ask('example.com:443')).answer).toContain('403')
    expect((await ask('www.youtube.com:80')).answer).toContain('403')
    expect(tor.requests).toEqual([])
  })
  it('blocks when Tor is down, and recovers by itself', async () => {
    const address = viaTor()
    await tor.stop()
    await begin(address)
    expect(connection.status()).toMatchObject({ mode: 'tor', up: false, blocked: true, message: expect.stringMatching(/not running/) })
    expect(() => connection.assertUsable()).toThrow(/not running/)
    expect((await ask()).answer).toContain('503')
    await tor.start()
    await until(() => connection.status().up)
    expect(changes.at(-1)).toMatchObject({ cut: true, status: { blocked: false, message: null } })
    expect((await ask()).answer).toContain('200')
  }, 10_000)
  it('cuts what is open when Tor goes away', async () => {
    await begin(viaTor())
    const { socket } = await ask()
    const closed = once(socket, 'close')
    await tor.stop()
    await closed
    await until(() => connection.status().blocked)
    expect(changes.at(-1)!.cut).toBe(true)
    expect((await ask()).answer).toContain('503')
  }, 10_000)
  it('cuts what is open when the check fails, even if the old connection still works', async () => {
    await begin(viaTor())
    const { socket } = await ask()
    const closed = once(socket, 'close')
    tor.server!.close() // Takes no new connections, but keeps the old ones.
    await closed
    expect(connection.status().blocked).toBe(true)
  }, 10_000)
  it('does not use the old way while the new one is still being checked', async () => {
    await begin(viaTor())
    const silent = createServer((socket) => void socket.on('error', () => {}))
    silent.listen(0, '127.0.0.1')
    await once(silent, 'listening')
    const changing = connection.update(viaTor({ torAddress: `127.0.0.1:${(silent.address() as AddressInfo).port}` }))
    expect((await ask()).answer).toContain('503')
    expect(tor.requests).toEqual([])
    await connection.update(settings({})) // Overtakes the check that is still waiting.
    expect(connection.status()).toMatchObject({ mode: 'direct', up: true })
    silent.close()
    await changing
    expect(connection.status()).toMatchObject({ mode: 'direct', up: true })
  }, 20_000)
  it('goes out directly only if you allowed that', async () => {
    const address = viaTor({ blockIfDown: false })
    await tor.stop()
    await begin(address)
    expect(connection.status()).toMatchObject({ up: false, blocked: false, message: expect.stringMatching(/not running/) })
    expect(() => connection.assertUsable()).not.toThrow()
  })
  it('cuts everything at once when the settings change, before the new way is checked', async () => {
    await begin(viaTor())
    const { socket } = await ask()
    const closed = once(socket, 'close')
    const changing = connection.update(settings({ connection: 'vpn', vpnInterface: 'nope0' }))
    expect(connection.status()).toMatchObject({ mode: 'vpn', blocked: true })
    expect(changes.at(-1)!.cut).toBe(true)
    await closed
    await changing
    expect(connection.status()).toMatchObject({ up: false, blocked: true, message: expect.stringMatching(/nope0 is down/) })
    expect((await ask()).answer).toContain('503')
    expect(tor.requests).toHaveLength(1)
  })
  it('keeps connections when an unrelated setting changes', async () => {
    await begin(viaTor())
    const { socket } = await ask()
    const before = changes.length
    await connection.update(viaTor({ quality: '1080', theme: 'light' }))
    expect(changes).toHaveLength(before)
    expect(socket.destroyed).toBe(false)
  })
  it('follows the last of several quick changes', async () => {
    await begin(settings({}))
    await Promise.all([
      connection.update(settings({ connection: 'proxy' })), connection.update(viaTor()), connection.update(settings({ connection: 'vpn' }))
    ])
    expect(connection.status()).toMatchObject({ mode: 'vpn', blocked: true, message: expect.stringMatching(/Choose the network interface/) })
  })
})

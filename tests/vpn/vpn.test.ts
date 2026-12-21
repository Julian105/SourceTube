// Runs in its own network namespace (npm run test:vpn), so it can create and cut a pretend VPN
// without touching the real network.
import { connect, type Socket } from 'node:net'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Connection } from '../../src/main/network/connection'
import { findRoute } from '../../src/main/network/health'
import { defaultSettings, type Settings } from '../../src/shared/settings'
import { HOME_DNS, pretendNetwork, sh, VPN_ADDRESS, VPN_DNS, type PretendNetwork } from './network'

const settings: Settings = { ...defaultSettings('/v'), connection: 'vpn', vpnInterface: 'vpn0' }
const SITE = 'www.youtube.com'
let net: PretendNetwork
let connection: Connection
let sockets: Socket[]

beforeAll(async () => void (net = await pretendNetwork()))
afterAll(() => net?.close())
beforeEach(() => {
  net.reset()
  net.useDns(VPN_DNS)
  sockets = []
})
afterEach(() => {
  for (const socket of sockets) socket.destroy()
  connection?.stop()
})

async function start(patch: Partial<Settings> = {}): Promise<void> {
  connection = new Connection({ ...settings, ...patch }, () => {})
  await connection.start()
}
/** With the VPN up. A link that was just switched on needs a moment. */
async function startWithVpn(): Promise<void> {
  net.vpnUp()
  await vi.waitFor(() => findRoute(settings), 5000)
  await start()
}
/** What yt-dlp and Electron do: ask the gateway for a connection to a site. */
function open(host = SITE): { socket: Socket; text: () => string } {
  const socket = connect(Number(new URL(connection.proxyUrl('k')).port), '127.0.0.1')
  let text = ''
  socket.on('error', () => {}).on('data', (data) => (text += data))
  socket.write(`CONNECT ${host}:443 HTTP/1.1\r\n\r\n`)
  sockets.push(socket)
  return { socket, text: () => text }
}
/** A network that has just come up can lose the first packets. */
const answered = ({ text }: { text: () => string }): Promise<void> => vi.waitFor(() => expect(text()).toContain('from'), 5000)
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

describe('the VPN', () => {
  it('is used, every way it can drop is noticed, and it recovers', async () => {
    await expect(findRoute(settings)).rejects.toThrow(/not connected/)
    net.vpnUp()
    await vi.waitFor(async () => expect(await findRoute(settings)).toEqual({ kind: 'bind', address: VPN_ADDRESS }), 5000)
    // Still connected, but the internet goes out through the home network.
    net.routeHome()
    await expect(findRoute(settings)).rejects.toThrow(/home0/)
    net.routeViaVpn()

    await start()
    expect(connection.status()).toMatchObject({ up: true, blocked: false })
    const first = open()
    await answered(first)
    expect(first.text()).toMatch(/from (::ffff:)?10\.9\.0\.2 /)

    net.vpnDrops() // In the middle of a transfer.
    const during = open() // Before the next regular check.
    await vi.waitFor(() => expect(during.text()).toContain('503'))
    await vi.waitFor(() => expect(first.socket.destroyed).toBe(true), 8000)
    expect(connection.status().blocked).toBe(true)

    net.vpnUp()
    await vi.waitFor(() => expect(connection.status().blocked).toBe(false), 8000)
    const after = open()
    await answered(after)
  }, 40_000)
})

describe('what the home network gets to see', () => {
  it('is everything without a VPN, which shows that the recording works', async () => {
    net.useDns(HOME_DNS)
    await start({ connection: 'direct' })
    open()
    open('1.1.1.1') // Refused: not one of the app's sites.
    await wait(300)
    expect(await net.atHome()).toEqual([`udp ${HOME_DNS}:53`])
    net.vpnUp() // Only for its DNS and server.
    net.useDns(VPN_DNS)
    sh('ip route replace 1.1.1.1 dev home0')
    open()
    await wait(300)
    sh('ip route del 1.1.1.1')
    expect(await net.atHome()).toEqual(['tcp 1.1.1.1:443 with home address'])
  })
  it('is nothing while the VPN is up, not even which site it is', async () => {
    await startWithVpn()
    const transfer = open()
    await answered(transfer)
    await wait(500)
    expect(await net.atHome()).toEqual([])
  })
  it('is nothing while the VPN is down, not even which site you wanted', async () => {
    net.useDns(HOME_DNS)
    await start()
    const refused = open()
    await vi.waitFor(() => expect(refused.text()).toContain('503'))
    expect(await net.atHome()).toEqual([])
  })
  it('is nothing when the VPN drops in the middle of a transfer', async () => {
    await startWithVpn()
    const transfer = open()
    await answered(transfer)
    net.vpnDrops()
    net.useDns(HOME_DNS)
    const next = open()
    await vi.waitFor(() => expect(next.text()).toContain('503'))
    await vi.waitFor(() => expect(transfer.socket.destroyed).toBe(true), 8000)
    expect(await net.atHome()).toEqual([])
  }, 15_000)
  it('is nothing new once a changed route was noticed, within five seconds', async () => {
    await startWithVpn()
    net.routeHome()
    await vi.waitFor(() => expect(connection.status().blocked).toBe(true), 5000)
    await net.atHome()
    const refused = open()
    await vi.waitFor(() => expect(refused.text()).toContain('503'))
    expect(await net.atHome()).toEqual([])
  }, 15_000)
})

/**
 * Gaps that exist today. Each test says exactly what gets out, so it fails once that changes.
 * After closing a gap, expect [] instead and move the test up.
 */
describe('known leaks to the home network', () => {
  it('for up to three seconds after the route changes while the VPN keeps its address: which servers', async () => {
    await startWithVpn()
    const transfer = open()
    await answered(transfer)
    net.routeHome()
    await wait(300)
    expect(await net.atHome()).toEqual(['tcp 1.1.1.1:443']) // From the transfer that was running.
    transfer.socket.destroy()
    open('i.ytimg.com')
    await wait(300)
    const seen = await net.atHome()
    expect(seen).toContain('tcp 2.2.2.2:443') // A new connection.
    expect(seen.join()).not.toContain('home address') // So the servers never learn it, and nothing can be loaded this way.
    expect(connection.status().blocked).toBe(false)
  }, 15_000)
  it('after such a change was noticed: the system still says goodbye to the server, without any data', async () => {
    await startWithVpn()
    await answered(open())
    net.routeHome()
    await vi.waitFor(() => expect(connection.status().blocked).toBe(true), 5000)
    await net.atHome()
    await wait(2000)
    expect(await net.atHome()).toEqual(['tcp 1.1.1.1:443'])
  }, 15_000)
  it('with a DNS server outside the VPN: the names of the sites', async () => {
    net.useDns(HOME_DNS)
    await startWithVpn()
    open()
    await wait(500)
    expect(await net.atHome()).toEqual([`udp ${HOME_DNS}:53`])
  }, 15_000)
  it('with addresses that you excluded from the VPN: connections to those, unnoticed', async () => {
    await startWithVpn()
    sh('ip route replace 2.2.2.2 dev home0')
    await answered(open()) // Everything else still goes through the VPN.
    expect(await net.atHome()).toEqual([])
    open('i.ytimg.com')
    await wait(500)
    expect(await net.atHome()).toEqual(['tcp 2.2.2.2:443'])
    expect(connection.status().blocked).toBe(false)
  }, 15_000)
})

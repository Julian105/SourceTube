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
beforeEach(async () => {
  await net.reset()
  net.useDns(VPN_DNS)
  sockets = []
})
afterEach(() => {
  connection?.stop() // First, or the system would still say goodbye during the next test.
  for (const socket of sockets) socket.destroy()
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
    await vi.waitFor(async () => expect(await findRoute(settings)).toEqual({ kind: 'bind', address: VPN_ADDRESS, device: 'vpn0' }), 5000)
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
  it('is nothing with a DNS server outside the VPN: names are then looked up through the VPN elsewhere', async () => {
    net.useDns(HOME_DNS)
    await startWithVpn()
    await answered(open())
    expect(await net.atHome()).toEqual([])
  }, 15_000)
  it('is nothing for addresses that you excluded from the VPN: those are refused', async () => {
    await startWithVpn()
    sh('ip route replace 2.2.2.2 dev home0')
    const excluded = open('i.ytimg.com')
    await vi.waitFor(() => expect(excluded.text()).toContain('502'), 5000)
    await answered(open()) // Everything else still works.
    expect(await net.atHome()).toEqual([])
  }, 15_000)
  it('is nothing with a VPN that only carries what is sent from its own address', async () => {
    net.vpnUp()
    sh(`ip rule add from ${VPN_ADDRESS} table 100; ip route replace default via ${VPN_DNS} dev vpn0 table 100`)
    net.routeHome() // Everything else.
    try {
      await start()
      await vi.waitFor(() => expect(connection.status().blocked).toBe(false), 5000)
      await answered(open())
      expect(await net.atHome()).toEqual([])
    } finally {
      sh(`ip rule del from ${VPN_ADDRESS}`)
    }
  }, 15_000)
  it('is no new connection right after the route changes, while the VPN keeps its address', async () => {
    await startWithVpn()
    net.routeHome()
    const next = open()
    await vi.waitFor(() => expect(next.text()).toMatch(/50[23]/), 1000)
    await vi.waitFor(() => expect(connection.status().blocked).toBe(true), 1000) // At once, not at the next regular check.
    expect(await net.atHome()).toEqual([])
    net.routeViaVpn()
    await vi.waitFor(() => expect(connection.status().blocked).toBe(false), 1000)
    await answered(open())
  }, 15_000)
})

/**
 * What cannot be avoided without administrator rights: the system answers what still arrives through the VPN.
 * The test says how much that is, so that it does not grow unnoticed.
 */
describe('the one known leak to the home network', () => {
  it('is a few empty packets of running transfers, when the route changes while the VPN stays up', async () => {
    await startWithVpn()
    await answered(open())
    net.routeHome()
    await vi.waitFor(() => expect(connection.status().blocked).toBe(true), 1000)
    await wait(3000)
    const { found, packets } = await net.recorded()
    expect(found.filter((line) => line !== 'tcp 1.1.1.1:443')).toEqual([]) // No data, and never the home address.
    expect(packets).toBeLessThanOrEqual(15)
  }, 15_000)
})

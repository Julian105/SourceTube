// Runs in its own network namespace (npm run test:vpn), so it can create and cut a pretend VPN
// without touching the real network. "vpn0" leads to a server in a second namespace.
import { execSync, spawn, type ChildProcess } from 'node:child_process'
import { connect, type Socket } from 'node:net'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { Connection } from '../../src/main/network/connection'
import { findRoute } from '../../src/main/network/health'
import { Gateway } from '../../src/main/network/gateway'
import { defaultSettings } from '../../src/shared/settings'

const sh = (command: string): string => execSync(command, { encoding: 'utf8' })
const settings = { ...defaultSettings('/v'), connection: 'vpn' as const, vpnInterface: 'vpn0' }
let peer: ChildProcess

beforeAll(async () => {
  if (!sh('ip -o link').startsWith('1: lo') || sh('ip -o link').trim().split('\n').length !== 1)
    throw new Error('Run this with npm run test:vpn')
  sh('ip link set lo up')
  // The server answers with the address it sees, then keeps sending.
  const server = `require('net').createServer(s=>{s.on('error',()=>{});s.write('from '+s.remoteAddress+' ');setInterval(()=>s.write('.'),20)}).listen(443,'0.0.0.0')`
  peer = spawn('unshare', ['-n', process.execPath, '-e', server], { stdio: 'inherit' })
  await new Promise((resolve) => setTimeout(resolve, 500))
  sh(`ip link add vpn0 type veth peer name far netns ${peer.pid}`)
  sh(`ip link add home0 type dummy && ip addr add 192.168.7.2/24 dev home0 && ip link set home0 up`)
  sh(`nsenter -t ${peer.pid} -n sh -c 'ip addr add 10.9.0.1/24 dev far; ip addr add 1.1.1.1/32 dev far; ip link set far up'`)
})
afterAll(() => peer?.kill())

const vpnUp = (): string => sh('ip addr add 10.9.0.2/24 dev vpn0; ip link set vpn0 up; ip route replace default via 10.9.0.1 dev vpn0')

it('uses the VPN, notices every way it can drop, and recovers', async () => {
  await expect(findRoute(settings)).rejects.toThrow(/not connected/)
  vpnUp()
  await vi.waitFor(async () => expect(await findRoute(settings)).toEqual({ kind: 'bind', address: '10.9.0.2' }), 5000)

  // Still connected, but the internet goes out through the home network.
  sh('ip route replace default dev home0')
  await expect(findRoute(settings)).rejects.toThrow(/home0/)
  routeViaVpn()

  const changes: boolean[] = []
  const connection = new Connection(settings, (status) => changes.push(status.blocked))
  // Let the test server through; the real list only has YouTube.
  const gateway = new Gateway((connection as unknown as { routeFor: (key: string) => never })['routeFor'].bind(connection), () => true)
  ;(connection as unknown as { gateway: Gateway }).gateway = gateway
  await connection.start()
  expect(connection.status()).toMatchObject({ up: true, blocked: false })

  const port = Number(new URL(connection.proxyUrl('k')).port)
  const open = (): { socket: Socket; text: () => string } => {
    const socket = connect(port, '127.0.0.1')
    let text = ''
    socket.on('error', () => {}).on('data', (data) => (text += data))
    socket.write('CONNECT 1.1.1.1:443 HTTP/1.1\r\n\r\n')
    return { socket, text: () => text }
  }
  const first = open()
  await vi.waitFor(() => expect(first.text()).toContain('from'))
  expect(first.text()).toMatch(/from (::ffff:)?10\.9\.0\.2 /)

  // The VPN drops mid-transfer, and the home network takes over the default route.
  sh('ip addr flush dev vpn0; ip route replace default dev home0')
  const during = open() // Before the next regular check.
  await vi.waitFor(() => expect(during.text()).toContain('503'))
  await vi.waitFor(() => expect(first.socket.destroyed).toBe(true), 8000)
  expect(connection.status().blocked).toBe(true)

  vpnUp()
  await vi.waitFor(() => expect(connection.status().blocked).toBe(false), 8000)
  const after = open()
  await vi.waitFor(() => expect(after.text()).toContain('from'))
  connection.stop()
}, 40_000)

function routeViaVpn(): void {
  sh('ip route replace default via 10.9.0.1 dev vpn0')
}

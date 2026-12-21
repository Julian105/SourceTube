import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Connection } from '../../src/main/network/connection'
import { openTunnel } from '../../src/main/network/tunnel'
import { dnsServers, goesThrough, lookUp, OTHER_DNS } from '../../src/main/network/vpn'
import { defaultSettings } from '../../src/shared/settings'

vi.mock('node:os', async (original) => ({
  ...await original<typeof import('node:os')>(),
  networkInterfaces: () => ({ wg0: [{ family: 'IPv4', address: '127.0.0.1', internal: false }] })
}))

// The real thing, with a pretend VPN, is tested in tests/vpn. Here, a script takes the place of the "ip" program.
let dir: string
/** Which network device each address is reached through. Others: "wg0". */
const route = (to: string, device: string): void => writeFileSync(join(dir, to), device)
const lines = (file: string): string[] => (existsSync(join(dir, file)) ? readFileSync(join(dir, file), 'utf8').trim().split('\n') : [])
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'sourcetube-ip-'))
  writeFileSync(join(dir, 'ip'), `#!/bin/bash
if [ "$1" = monitor ]; then echo $$ >> "${dir}/monitors"; touch "${dir}/changes"; exec tail -n 0 -f "${dir}/changes"; fi
echo "$5" >> "${dir}/asked"
device=$(cat "${dir}/$5" 2>/dev/null || echo wg0)
[ "$device" = none ] && exit 2
echo "[{\\"dev\\":\\"$device\\"}]"`, { mode: 0o755 })
  vi.stubEnv('PATH', `${dir}:${process.env.PATH}`)
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true })
})

describe('DNS servers for a VPN', () => {
  const inside = (...servers: string[]) => async (server: string): Promise<boolean> => servers.includes(server)

  it('are the system\'s own, as far as they are inside the VPN', async () => {
    expect(await dnsServers(['192.168.1.1', '10.0.0.1', '10.0.0.2'], inside('10.0.0.1', '10.0.0.2', ...OTHER_DNS))).toEqual(['10.0.0.1', '10.0.0.2'])
  })
  it('are others if the system\'s are outside, on this machine, or use IPv6', async () => {
    expect(await dnsServers(['192.168.1.1', '127.0.0.53', 'fe80::1', '10.0.0.1:5353'], inside(...OTHER_DNS))).toEqual(OTHER_DNS)
  })
  it('are none rather than one outside the VPN', async () => {
    expect(await dnsServers(['192.168.1.1'], inside())).toEqual([])
    for (const server of OTHER_DNS) route(server, 'eth0')
    await expect(lookUp('name.invalid', 'nothing0', '127.0.0.1', AbortSignal.timeout(2000))).rejects.toThrow('No DNS server')
  })
})

describe('connections in VPN mode', () => {
  it('know whether they would go through the VPN', async () => {
    route('2.2.2.2', 'eth0')
    route('3.3.3.3', 'none')
    expect(await Promise.all(['1.1.1.1', '2.2.2.2', '3.3.3.3'].map((to) => goesThrough('wg0', to, '10.0.0.5')))).toEqual([true, false, false])
  })
  it('are refused if this address would be reached another way', async () => {
    let reached = 0
    const server = createServer((socket) => void (reached++, socket.destroy()))
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as AddressInfo
    const open = (): Promise<unknown> => openTunnel({ kind: 'bind', address: '127.0.0.1', device: 'wg0' }, '127.0.0.1', port, AbortSignal.timeout(5000))
    await open()
    await vi.waitFor(() => expect(reached).toBe(1))
    route('127.0.0.1', 'eth0')
    await expect(open()).rejects.toThrow('not be reached through the VPN')
    expect(reached).toBe(1)
    server.close()
  })
})

describe('changes of the network', () => {
  const settings = { ...defaultSettings('/v'), connection: 'vpn' as const, vpnInterface: 'wg0' }
  const watching = (): Promise<void> => vi.waitFor(() => expect(existsSync(join(dir, 'changes'))).toBe(true))
  const change = (): void => appendFileSync(join(dir, 'changes'), 'changed\n')
  const isRunning = (pid: string): boolean => existsSync(`/proc/${pid}`)

  it('are noticed at once, not only at the next regular check', async () => {
    const connection = new Connection(settings, () => {})
    await connection.start()
    await watching()
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(connection.status().blocked).toBe(false)
    route('1.1.1.1', 'eth0')
    change()
    await vi.waitFor(() => expect(connection.status()).toMatchObject({ blocked: true, message: expect.stringContaining('eth0') }), 1500)
    route('1.1.1.1', 'wg0')
    change()
    await vi.waitFor(() => expect(connection.status().blocked).toBe(false), 1500)
    connection.stop()
  })
  it('are only watched in VPN mode, by one program that ends with the app', async () => {
    const connection = new Connection(settings, () => {})
    await connection.start()
    await watching()
    change()
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(lines('monitors')).toHaveLength(1)
    await connection.update({ ...settings, connection: 'direct' })
    await vi.waitFor(() => expect(isRunning(lines('monitors')[0]!)).toBe(false))
    await connection.update(settings)
    await vi.waitFor(() => expect(lines('monitors')).toHaveLength(2))
    connection.stop()
    await vi.waitFor(() => expect(isRunning(lines('monitors')[1]!)).toBe(false))
  })
})

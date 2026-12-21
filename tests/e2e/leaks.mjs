// Records every connection the app and its child processes make in Tor or VPN mode.
// Needs strace, and a running Tor or VPN. Usage: npm run test:tor, or npm run test:vpn-app [with VPN_INTERFACE=wg0]
// With MODE=direct it must report leaks, which shows that the test can see them.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, chmodSync } from 'node:fs'
import { networkInterfaces, tmpdir } from 'node:os'
import { join } from 'node:path'
import electronPath from 'electron'
import { _electron } from 'playwright-core'

const mode = process.env.MODE ?? 'tor'
const root = mkdtempSync(join(tmpdir(), 'sourcetube-tor-'))
const log = join(root, 'strace.log')
const wrapper = join(root, 'traced')
writeFileSync(wrapper, `#!/bin/sh\nexec strace -f -qq -yy -e trace=bind,connect,sendto,sendmsg,sendmmsg,write -e signal=none -o '${log}' '${electronPath}' "$@"\n`)
chmodSync(wrapper, 0o755)

const args = ['.', `--user-data-dir=${join(root, 'profile')}`]
// Switch Tor on in an untraced run first, so that the traced one uses it from the very start.
const setup = await _electron.launch({ executablePath: electronPath, args })
const first = await setup.firstWindow()
const vpn = mode === 'vpn'
  ? process.env.VPN_INTERFACE ?? (await first.evaluate(() => window.api.networkInterfaces())).find((item) => item.likelyVpn)?.name ?? ''
  : ''
await first.evaluate((patch) => window.api.setSettings(patch), { folder: join(root, 'videos'), connection: mode, ...(vpn && { vpnInterface: vpn }) })
await setup.close()
const vpnAddress = networkInterfaces()[vpn]?.find((item) => item.family === 'IPv4')?.address
if (mode === 'vpn' && !vpnAddress) throw new Error('Connect a VPN first, or name its interface with VPN_INTERFACE.')
const app = await _electron.launch({ executablePath: wrapper, args, timeout: 60_000 })
const page = await app.firstWindow()
const attempt = async (name, action) => {
  const started = Date.now()
  const result = await action().catch((error) => `failed: ${error.message.split('\n')[0]}`)
  console.log(`${name}: ${result} (${Math.round((Date.now() - started) / 1000)} s)`)
}
try {
  console.log('status:', JSON.stringify(await page.evaluate(() => window.api.connectionStatus())))
  await attempt('address check', () => page.evaluate(async () => `isTor=${(await window.api.publicAddress()).isTor}`))
  await attempt('search', async () => {
    await page.getByRole('searchbox').fill('blender open movie')
    await page.keyboard.press('Enter')
    await page.locator('.card, main .error').first().waitFor({ timeout: 120_000 })
    return `${await page.locator('.card').count()} results`
  })
  await attempt('thumbnails', async () => {
    await page.waitForFunction(() => [...document.images].some((i) => i.naturalWidth), null, { timeout: 60_000 })
    return 'loaded'
  })
  await attempt('download', async () => {
    await page.getByRole('searchbox').fill('https://youtu.be/jNQXAC9IVRw')
    await page.keyboard.press('Enter')
    await page.getByRole('button', { name: 'Download', exact: true }).click()
    await page.locator('video, .overlay .error').first().waitFor({ timeout: 240_000 })
    return (await page.locator('video').count()) ? `done: ${readdirSync(join(root, 'videos'))}` : page.locator('.overlay .error').innerText()
  })

  // A leak is a TCP connection, or data sent on any socket, to somewhere other than this computer.
  // In VPN mode, the gateway's connections are fine: they were tied to the address of the VPN first. Anything else went around the gateway,
  // even if the VPN happened to carry it. Name lookups go to the system's DNS server, so those must be routed through the VPN.
  // Connecting a UDP socket alone sends nothing: Electron does it to see whether IPv6 is available.
  // But where it was connected to is needed later, because sending on it does not name the address again.
  const isLocal = (address) => /^(127\.|::1$|::ffff:127\.)/.test(address)
  const local = new Map()
  const leaks = new Set()
  const tied = new Set()
  const throughVpn = new Set()
  const udpTo = new Map()
  const lookups = new Set()
  const isLookup = (address) => {
    if (!vpn) return false
    lookups.add(address)
    return execFileSync('ip', ['route', 'get', address], { encoding: 'utf8' }).includes(` dev ${vpn} `)
  }
  for (const line of readFileSync(log, 'utf8').split('\n')) {
    const call = /^(\d+ +)(\w+)\((\d+)<(TCP|UDP)(?:v6)?:\[(.*?)\]>/.exec(line)
    if (!call) continue
    const [, process, name, fd, kind, ends] = call
    const named = /inet_addr\("([^"]+)"\)|inet_pton\(AF_INET6, "([^"]+)"/.exec(line)
    if (name === 'connect' && kind === 'UDP') {
      if (named) udpTo.set(process + fd, { address: named[1] ?? named[2], lookup: /htons\(53\)/.test(line) })
      continue
    }
    const connected = kind === 'UDP' && name !== 'bind' && !named ? udpTo.get(process + fd) : undefined
    const address = named?.[1] ?? named?.[2] ?? connected?.address ?? /->\[?(.*?)\]?:\d+$/.exec(ends)?.[1]
    if (!address) continue
    if (name === 'bind') {
      if (address === vpnAddress) tied.add(process + fd)
      else tied.delete(process + fd)
      continue
    }
    if (kind === 'TCP' && name === 'connect' && tied.delete(process + fd)) throughVpn.add(address)
    else if (isLocal(address)) {
      if (name === 'connect') {
        const port = /port=htons\((\d+)\)/.exec(line)?.[1]
        local.set(port, (local.get(port) ?? 0) + 1)
      }
    } else if (!(kind === 'TCP' && name !== 'connect' && throughVpn.has(address)) && !(kind === 'UDP' && (connected?.lookup || /:53\b|htons\(53\)/.test(line)) && isLookup(address)))
      leaks.add(`${kind} ${address}`)
  }
  if (vpn && !throughVpn.size) throw new Error('Nothing went through the VPN, so this run proves nothing.')
  if (vpn) console.log(`through the VPN: ${throughVpn.size} servers, and name lookups at ${[...lookups].join(', ') || 'no server'}`)
  if (!local.size) throw new Error('Nothing was recorded, so this run proves nothing.')
  console.log('connections on this computer, by port:', [...local].map(([port, n]) => `${port} x${n}`).join(', '))
  console.log(leaks.size ? `LEAK: ${[...leaks].join(', ')}` : 'no connection went around the gateway')
  process.exitCode = leaks.size ? 1 : 0
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}

// Records every connection the app and its child processes make in Tor mode.
// Needs strace and a running Tor. Usage: npm run test:tor
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electronPath from 'electron'
import { _electron } from 'playwright-core'

const root = mkdtempSync(join(tmpdir(), 'sourcetube-tor-'))
const log = join(root, 'strace.log')
const wrapper = join(root, 'traced')
writeFileSync(wrapper, `#!/bin/sh\nexec strace -f -qq -e trace=socket,connect,close,sendto,sendmsg,sendmmsg,write -e signal=none -o '${log}' '${electronPath}' "$@"\n`)
chmodSync(wrapper, 0o755)

const args = ['.', `--user-data-dir=${join(root, 'profile')}`]
// Switch Tor on in an untraced run first, so that the traced one uses it from the very start.
const setup = await _electron.launch({ executablePath: electronPath, args })
await (await setup.firstWindow()).evaluate((folder) => window.api.setSettings({ folder, connection: 'tor' }), join(root, 'videos'))
await setup.close()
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

  const lines = readFileSync(log, 'utf8').split('\n')
  const local = new Map()
  const leaks = new Set()
  const probes = new Set()
  lines.forEach((line, i) => {
    const address = /inet_addr\("([^"]+)"\)|inet_pton\(AF_INET6, "([^"]+)"/.exec(line)
    const call = /^(\d+) +(\w+)\((\d+)/.exec(line)
    if (!address || !call) return
    const target = `${address[1] ?? address[2]} port ${/sin6?_port=htons\((\d+)\)/.exec(line)?.[1]}`
    if (/^(127\.|::1 )/.test(target)) return void local.set(target, (local.get(target) ?? 0) + 1)
    // Connecting a UDP socket sends nothing: programs do it to see whether a route exists.
    // It only counts once something is written to that socket before it is closed or reused.
    const [, pid, name, fd] = call
    const made = lines.slice(0, i).findLast((l) => l.startsWith(`${pid} `) && / socket\(/.test(l) && l.endsWith(`= ${fd}`))
    const after = lines.slice(i + 1).filter((l) => l.startsWith(`${pid} `))
    const next = after.find((l) => new RegExp(` (send\\w+|write|close|connect)\\(${fd}[,)]`).test(l)) ?? ''
    const silent = name === 'connect' && made?.includes('SOCK_DGRAM') && / (close|connect)\(/.test(next)
    ;(silent ? probes : leaks).add(target)
  })
  console.log('local connections:', [...local].map(([t, n]) => `${t} x${n}`).join(', '))
  console.log('route checks that sent nothing:', [...probes].join(', ') || 'none')
  console.log(leaks.size ? `LEAK: ${[...leaks].join(', ')}` : 'no direct connections')
  process.exitCode = leaks.size ? 1 : 0
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}

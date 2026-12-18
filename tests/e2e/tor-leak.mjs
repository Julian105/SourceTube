// Records every connection the app and its child processes make in Tor mode.
// Needs strace and a running Tor. Usage: npm run test:tor
// With MODE=direct it must report leaks, which shows that the test can see them.
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electronPath from 'electron'
import { _electron } from 'playwright-core'

const mode = process.env.MODE ?? 'tor'
const root = mkdtempSync(join(tmpdir(), 'sourcetube-tor-'))
const log = join(root, 'strace.log')
const wrapper = join(root, 'traced')
writeFileSync(wrapper, `#!/bin/sh\nexec strace -f -qq -yy -e trace=connect,sendto,sendmsg,sendmmsg,write -e signal=none -o '${log}' '${electronPath}' "$@"\n`)
chmodSync(wrapper, 0o755)

const args = ['.', `--user-data-dir=${join(root, 'profile')}`]
// Switch Tor on in an untraced run first, so that the traced one uses it from the very start.
const setup = await _electron.launch({ executablePath: electronPath, args })
await (await setup.firstWindow()).evaluate((patch) => window.api.setSettings(patch), { folder: join(root, 'videos'), connection: mode })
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

  // A leak is a TCP connection, or data sent on any socket, to somewhere other than this computer.
  // Connecting a UDP socket alone sends nothing: Electron does it to see whether IPv6 is available.
  const isLocal = (address) => /^(127\.|::1$|::ffff:127\.)/.test(address)
  const local = new Map()
  const leaks = new Set()
  for (const line of readFileSync(log, 'utf8').split('\n')) {
    const call = /^\d+ +(\w+)\(\d+<(TCP|UDP)(?:v6)?:\[(.*?)\]>/.exec(line)
    if (!call) continue
    const [, name, kind, ends] = call
    const named = /inet_addr\("([^"]+)"\)|inet_pton\(AF_INET6, "([^"]+)"/.exec(line)
    const address = named?.[1] ?? named?.[2] ?? /->\[?(.*?)\]?:\d+$/.exec(ends)?.[1]
    if (!address || (name === 'connect' && kind === 'UDP')) continue
    if (!isLocal(address)) leaks.add(`${kind} ${address}`)
    else if (name === 'connect') {
      const port = /port=htons\((\d+)\)/.exec(line)?.[1]
      local.set(port, (local.get(port) ?? 0) + 1)
    }
  }
  if (!local.size) throw new Error('Nothing was recorded, so this run proves nothing.')
  console.log('connections on this computer, by port:', [...local].map(([port, n]) => `${port} x${n}`).join(', '))
  console.log(leaks.size ? `LEAK: ${[...leaks].join(', ')}` : 'no direct connections')
  process.exitCode = leaks.size ? 1 : 0
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}

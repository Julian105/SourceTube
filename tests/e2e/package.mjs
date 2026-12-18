// Installs the packaged app into a throwaway home folder and starts it from there, like a menu would.
// Usage: npm run test:package [-- <folder for screenshots>]
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'

const shots = process.argv[2]
const root = mkdtempSync(join(tmpdir(), 'sourcetube package-')) // With a space, as in some home folders.
const env = { ...process.env, HOME: root, XAUTHORITY: process.env.XAUTHORITY ?? join(homedir(), '.Xauthority') }
for (const name of ['XDG_DATA_HOME', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME']) delete env[name]
const data = join(root, '.local/share')
const entry = join(data, 'applications/sourcetube.desktop')
const step = (text) => console.log('ok:', text)
const install = (...args) => execFileSync('node', ['scripts/install.mjs', ...args], { env, encoding: 'utf8' })
const launch = async (path = env.PATH) => {
  const app = await _electron.launch({ executablePath: join(data, 'sourcetube/SourceTube.AppImage'), env: { ...env, PATH: path } })
  const page = await app.firstWindow()
  page.on('pageerror', (e) => console.log('[pageerror]', e.message))
  return { app, page }
}
let app, page
try {
  install()
  execFileSync('desktop-file-validate', [entry], { stdio: 'inherit' })
  const [, command] = /^Exec=(.*)$/m.exec(readFileSync(entry, 'utf8'))
  assert.equal(command, `"${join(data, 'sourcetube/SourceTube.AppImage')}"`)
  step('installs a valid menu entry')

  // Started directly, because playwright switches the sandbox off.
  const child = spawn(join(data, 'sourcetube/SourceTube.AppImage'), { env, detached: true, stdio: 'ignore' })
  try {
    await new Promise((resolve) => setTimeout(resolve, 6000))
    // Everything it started shares its process group.
    const ours = readdirSync('/proc').filter((pid) => /^\d+$/.test(pid)).flatMap((pid) => {
      try {
        const group = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ').at(-1).split(' ')[2]
        if (Number(group) !== child.pid) return []
        return [{ pid, args: readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').join(' '), status: readFileSync(`/proc/${pid}/status`, 'utf8') }]
      } catch {
        return []
      }
    })
    const renderer = ours.find(({ args }) => args.includes('--type=renderer'))
    assert.ok(renderer, 'no window process')
    assert.ok(!ours.some(({ args }) => args.includes('--no-sandbox')), 'the sandbox is off')
    assert.match(renderer.status, /Seccomp:\t2/)
    step('starts by itself, with the sandbox on')
    if (process.env.DISPLAY) {
      const xprop = (...args) => execFileSync('xprop', args, { encoding: 'utf8' })
      const name = /^StartupWMClass=(.*)$/m.exec(readFileSync(entry, 'utf8'))[1]
      const windows = (xprop('-root', '_NET_CLIENT_LIST').match(/0x[\da-f]+/g) ?? []).map((id) => xprop('-id', id, 'WM_CLASS', '_NET_WM_PID'))
      const pids = ours.map(({ pid }) => pid)
      const window = windows.find((text) => pids.includes(/_NET_WM_PID.* = (\d+)/.exec(text)?.[1]))
      assert.ok(window?.includes(`"${name}"`), `window: ${window}, menu entry: ${name}`)
      step('its window belongs to the menu entry')
    }
  } finally {
    process.kill(-child.pid, 'SIGTERM')
    await new Promise((resolve) => setTimeout(resolve, 2000))
  }

  ;({ app, page } = await launch())
  const inside = await app.evaluate(({ app }) => ({
    packaged: app.isPackaged, data: app.getPath('userData'),
    mount: process.env.APPDIR, libraries: process.env.LD_LIBRARY_PATH ?? '', path: process.env.PATH
  }))
  assert.ok(inside.packaged && inside.mount, JSON.stringify(inside))
  assert.equal(inside.data, join(root, '.config/SourceTube')) // The same as with "npm start".
  assert.ok(!inside.libraries.includes(inside.mount) && !inside.path.includes(inside.mount), JSON.stringify(inside))
  await page.getByRole('searchbox').waitFor()
  assert.equal(await page.locator('.tools-missing').count(), 0)
  step('starts from the AppImage with the usual data folder')

  const folder = join(root, 'videos')
  await page.evaluate((folder) => window.api.setSettings({ folder, embedThumbnail: true, subtitles: 'en' }), folder)
  await page.getByRole('searchbox').fill('https://www.youtube.com/watch?v=jNQXAC9IVRw')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Download', exact: true }).click()
  await page.locator('video').waitFor({ timeout: 120_000 })
  await page.waitForFunction(() => document.querySelector('video').currentTime > 1 && document.querySelector('video').textTracks.length, null, { timeout: 30_000 })
  step(`downloads and plays: ${readdirSync(folder).join()}`)
  await app.close()

  // The same system, but without the programs SourceTube needs.
  const bin = join(root, 'bin')
  mkdirSync(bin)
  for (const name of readdirSync('/usr/bin')) if (!['yt-dlp', 'ffmpeg', 'ffprobe'].includes(name)) symlinkSync(join('/usr/bin', name), join(bin, name))
  ;({ app, page } = await launch(bin))
  await page.getByText('SourceTube needs yt-dlp and ffmpeg,').waitFor()
  if (shots) await page.screenshot({ path: join(shots, 'k1-missing.png') })
  await page.getByRole('button', { name: 'Check again' }).click()
  await page.getByText('Still not found').waitFor()
  for (const name of ['yt-dlp', 'ffmpeg', 'ffprobe']) symlinkSync(join('/usr/bin', name), join(bin, name))
  await page.getByRole('button', { name: 'Check again' }).click()
  await page.locator('.tools-missing').waitFor({ state: 'detached' })
  assert.equal((await page.evaluate(() => window.api.library())).length, 1)
  step('says what is missing, and notices once it is installed')
  await app.close()

  install('remove')
  assert.deepEqual([existsSync(entry), existsSync(join(data, 'sourcetube')), readdirSync(folder).length], [false, false, 1])
  step('uninstalling leaves videos and settings alone')
} catch (error) {
  if (shots && page) await page.screenshot({ path: join(shots, 'k-failure.png') }).catch(() => {})
  await app?.close().catch(() => {})
  throw error
} finally {
  rmSync(root, { recursive: true, force: true })
}

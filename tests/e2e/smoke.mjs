// Drives the real app against the real YouTube, using a throwaway profile and folder.
// Usage: npm run test:e2e [-- <folder for screenshots>]
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { _electron } from 'playwright-core'
import electronPath from 'electron'

const shots = process.argv[2]
const root = mkdtempSync(join(tmpdir(), 'sourcetube-e2e-'))
const folder = join(root, 'videos')
const launch = async () => {
  const app = await _electron.launch({ executablePath: electronPath, args: ['.', `--user-data-dir=${join(root, 'profile')}`] })
  const page = await app.firstWindow()
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(`[${m.type()}]`, m.text()))
  page.on('pageerror', (e) => console.log('[pageerror]', e.message))
  return { app, page }
}
const shot = (page, name) => shots && page.screenshot({ path: join(shots, `${name}.png`) })
const step = (text) => console.log('ok:', text)

let { app, page } = await launch()
try {
  await page.evaluate((folder) => window.api.setSettings({ folder }), folder)
  await page.reload()

  await page.getByRole('searchbox').fill('blender open movie')
  await page.keyboard.press('Enter')
  await page.locator('.card').first().waitFor({ timeout: 30_000 })
  await page.waitForTimeout(1500)
  await shot(page, '1-search')
  step(`search returned ${await page.locator('.card').count()} videos`)

  const firstCard = page.locator('.card').first()
  const channel = await firstCard.locator('.by').innerText()
  const back = () => page.keyboard.press('Alt+ArrowLeft')
  await firstCard.locator('.by').click()
  await page.getByRole('heading', { name: channel, exact: true }).waitFor()
  await page.locator('.card').first().waitFor({ timeout: 60_000 })
  assert.equal(await page.locator('.by').count(), 0) // No links to the page you are on.
  await shot(page, '1b-channel')
  await back()
  const title = await firstCard.locator('.title').innerText()
  await firstCard.locator('.open').press('Enter')
  await page.getByRole('heading', { name: title, exact: true }).waitFor()
  await page.locator('.watch .by').click()
  await page.getByRole('heading', { name: channel, exact: true }).waitFor()
  await back()
  await back() // Two steps, so Enter opened the video only once.
  await firstCard.waitFor()
  step(`the channel name under a video leads to the channel (${channel})`)

  // Pause, quit in the middle, continue after a restart, then cancel without leaving anything behind.
  const progress = async () => {
    await page.getByText(/^\d+% · /).waitFor({ timeout: 60_000 })
    return page.evaluate(async () => (await window.api.downloads())[0].downloadedBytes)
  }
  await page.evaluate(() => window.api.setSettings({ speedLimit: 2 }))
  await page.getByRole('searchbox').fill('https://www.youtube.com/watch?v=aqz-KE-bpKQ')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Download', exact: true }).click()
  await progress()
  await shot(page, '2-downloading')
  await page.waitForTimeout(4000)
  await page.getByRole('button', { name: 'Pause' }).click()
  await page.getByText('Paused').waitFor()
  const before = await page.evaluate(async () => (await window.api.downloads())[0].downloadedBytes)
  await page.getByRole('button', { name: 'Resume' }).click()
  const resumed = await progress()
  assert.ok(resumed >= before * 0.8, `started over: ${before} -> ${resumed}`)
  step(`pause and resume continue at the same place (${before} -> ${resumed} bytes)`)

  await page.waitForTimeout(2000)
  await app.close()
  ;({ app, page } = await launch())
  await page.getByRole('button', { name: 'Downloads' }).click()
  const restarted = await progress()
  assert.ok(restarted >= before * 0.8, `started over: ${before} -> ${restarted}`)
  step(`download continues after a restart (${restarted} bytes)`)

  // An unreachable Tor must stop everything, and the download must wait rather than fail.
  await page.evaluate(() => window.api.setSettings({ connection: 'tor', torAddress: '127.0.0.1:9' }))
  await page.getByText('No traffic is leaving the app.').waitFor()
  await page.getByText('Waiting for the connection').waitFor()
  const refused = await page.evaluate(() => window.api.search('blocked test', 1).then(() => null, (e) => e.message))
  assert.match(refused, /Tor is not running/)
  await shot(page, '3-blocked')
  await page.evaluate(() => window.api.setSettings({ connection: 'direct' }))
  await progress()
  step('blocks when Tor is down, and continues by itself afterwards')

  await page.getByRole('button', { name: 'Cancel' }).click()
  await page.getByText('Nothing is downloading.').waitFor()
  assert.deepEqual(readdirSync(folder), [])
  await page.evaluate(() => window.api.setSettings({ speedLimit: 0 }))
  step('cancel removes partial files')

  // Download, play and seek "Me at the zoo" (19 seconds).
  await page.getByRole('searchbox').fill('https://youtu.be/jNQXAC9IVRw')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Download', exact: true }).click()
  await page.locator('video').waitFor({ timeout: 120_000 })
  const played = await page.evaluate(async () => {
    const video = document.querySelector('video')
    video.muted = true
    if (video.readyState < 2) await new Promise((ok, fail) => { video.onloadeddata = ok; video.onerror = () => fail(video.error) })
    await video.play()
    video.currentTime = 12
    await new Promise((ok) => (video.onseeked = ok))
    await new Promise((ok) => setTimeout(ok, 1000))
    return { time: video.currentTime, duration: video.duration, width: video.videoWidth }
  })
  assert.ok(played.time > 12 && played.width > 0, JSON.stringify(played))
  await shot(page, '4-playing')
  step(`plays and seeks: ${JSON.stringify(played)}; file: ${readdirSync(folder)}`)

  assert.equal(await page.locator('.comments li').count(), 0)
  await page.getByRole('button', { name: 'Show comments' }).click()
  await page.locator('.comments li').first().waitFor({ timeout: 60_000 })
  assert.equal(await page.locator('.comments li').count(), 20)
  await page.locator('.comments').evaluate((element) => element.scrollIntoView())
  await shot(page, '4b-comments')
  await page.getByRole('button', { name: 'Show more' }).click()
  await page.waitForFunction(() => document.querySelectorAll('.comments li').length > 20, null, { timeout: 60_000 })
  const shown = await page.locator('.comments li').count()
  assert.equal(await page.getByRole('checkbox', { name: 'Replies' }).count(), 0, 'yt-dlp had to take over') // Offered only then.
  await page.getByRole('button', { name: /^Show .*repl/ }).first().click()
  await page.locator('.comments .reply').first().waitFor({ timeout: 60_000 })
  await page.getByLabel('Sort comments').selectOption('new')
  await page.getByText('Loading comments').waitFor({ state: 'detached', timeout: 60_000 })
  assert.ok(await page.locator('.comments li').count())
  step(`comments load on request: 20, then ${shown}, with replies and by newest`)

  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByText(/^yt-dlp \d/).waitFor()
  await page.locator('#connection').scrollIntoViewIfNeeded()
  await shot(page, '5-settings')

  // Stopping at 12 seconds must survive a restart. The app is closed while the video is still open.
  await page.getByRole('button', { name: 'Library' }).click()
  await page.locator('.card').click()
  await page.waitForFunction(() => document.querySelector('video')?.currentTime > 12)
  await page.evaluate(() => {
    const video = document.querySelector('video')
    video.muted = true
    video.currentTime = 8
  })
  await page.waitForTimeout(1500)
  await app.close()
  const early = new DatabaseSync(join(root, 'profile', 'sourcetube.db'))
  early.exec("UPDATE videos SET channelId = ''") // As saved by the first versions.
  early.close()
  ;({ app, page } = await launch())
  await page.evaluate(() => window.api.setSettings({ theme: 'light' }))
  await page.reload()
  await page.getByRole('button', { name: 'Library' }).click()
  await page.getByText(/^1 video using/).waitFor()
  await page.waitForTimeout(500)
  await shot(page, '6-library-light')
  await page.locator('.card .by').click()
  await page.getByRole('heading', { name: 'jawed' }).waitFor({ timeout: 60_000 })
  await page.keyboard.press('Alt+ArrowLeft')
  step('also for videos saved without their channel')
  await page.locator('.card').click()
  await page.waitForFunction(() => document.querySelector('video')?.currentTime > 3, null, { timeout: 2500 })
  const resumedAt = await page.evaluate(() => document.querySelector('video').currentTime)
  assert.ok(resumedAt > 7 && resumedAt < 12, `resumed at ${resumedAt}`)
  step(`library survives a restart, and playback continues at ${resumedAt.toFixed(1)} s`)

  const second = join(root, 'second')
  await page.evaluate((folder) => window.api.setSettings({ folder }), second)
  await page.reload()
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Move to download folder' }).waitFor()
  await shot(page, '7-move')
  await page.getByRole('button', { name: 'Move to download folder' }).click()
  await page.getByRole('button', { name: 'Move to download folder' }).waitFor({ state: 'detached' })
  assert.deepEqual([readdirSync(folder).length, readdirSync(second).length], [0, 1])
  step('videos move to a new folder')

  // Lose the whole database, rename the file and put it in a subfolder: a scan must bring it back.
  await app.close()
  for (const name of readdirSync(join(root, 'profile'))) if (name.startsWith('sourcetube.db')) rmSync(join(root, 'profile', name))
  mkdirSync(join(second, 'sub'))
  renameSync(join(second, readdirSync(second).find((n) => n.endsWith('.mp4'))), join(second, 'sub', 'My name [jNQXAC9IVRw].mp4'))
  ;({ app, page } = await launch())
  await page.evaluate((folder) => window.api.setSettings({ folder, theme: 'light' }), second)
  await page.reload()
  await page.getByRole('button', { name: 'Library' }).click()
  await page.getByRole('button', { name: 'Scan folder' }).click()
  await page.getByText('1 video added.').waitFor()
  await page.locator('.card').getByText('Me at the zoo').waitFor({ timeout: 30_000 })
  await page.locator('.card').getByText('jawed').waitFor()
  await page.waitForTimeout(500)
  await shot(page, '10-scan')
  step('scanning rebuilds a lost library')
  renameSync(join(second, 'sub', 'My name [jNQXAC9IVRw].mp4'), join(second, 'Me at the zoo [jNQXAC9IVRw].mp4'))
  rmSync(join(second, 'sub'), { recursive: true })
  await page.getByRole('button', { name: 'Scan folder' }).click()
  await page.getByText('1 missing video found again.').waitFor()
  step('scanning finds a moved file')

  await page.getByRole('button', { name: 'Library' }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await shot(page, '8-delete')
  await page.getByRole('button', { name: 'Keep' }).click()
  assert.equal(readdirSync(second).length, 1)
  await page.locator('.card').click()
  await page.waitForFunction(() => document.querySelector('video')?.currentTime > 6) // Long enough to be in the history.
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.locator('.danger').click()
  await page.getByRole('button', { name: 'Download', exact: true }).waitFor()
  assert.deepEqual(readdirSync(second), [])
  step('delete asks first, then removes the file')

  await page.getByRole('button', { name: 'History' }).click()
  await page.locator('.card').waitFor()
  await page.waitForTimeout(800)
  await shot(page, '9-history')
  await page.getByRole('button', { name: 'Clear history' }).click()
  await page.locator('.danger').click()
  await page.getByText('Videos you watch appear here').waitFor()
  step('history outlives the file, and can be cleared')
} catch (error) {
  await shot(page, 'failure')
  throw error
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}

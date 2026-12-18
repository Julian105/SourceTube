// Drives the real app against the real YouTube, using a throwaway profile and folder.
// Usage: npm run test:e2e [-- <folder for screenshots>]
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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

  // Cancel: a long video is stopped midway and must leave nothing behind.
  await page.getByRole('searchbox').fill('https://www.youtube.com/watch?v=aqz-KE-bpKQ')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Download', exact: true }).click()
  await page.getByText(/^\d+% · /).waitFor({ timeout: 60_000 })
  await shot(page, '2-downloading')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'Download', exact: true }).waitFor()
  assert.deepEqual(readdirSync(folder), [])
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
  await shot(page, '3-playing')
  step(`plays and seeks: ${JSON.stringify(played)}; file: ${readdirSync(folder)}`)

  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByText(/^yt-dlp \d/).waitFor()
  await shot(page, '4-settings')

  // The library survives a restart.
  await app.close()
  ;({ app, page } = await launch())
  await page.getByRole('button', { name: 'Downloads' }).click()
  await page.locator('.card').first().waitFor()
  await page.evaluate(() => window.api.setSettings({ theme: 'light' }))
  await page.reload()
  await page.getByRole('button', { name: 'Downloads' }).click()
  await page.locator('.card').first().waitFor()
  await page.waitForTimeout(500)
  await shot(page, '5-downloads-light')
  step('library survives a restart')
} catch (error) {
  await shot(page, 'failure')
  throw error
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}

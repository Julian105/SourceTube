// Subscribes to a real channel, imports a made-up FreeTube profile, and lets auto-download fetch recent videos.
// Usage: npm run test:subscriptions [-- <folder for screenshots>]
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import electronPath from 'electron'
import { _electron } from 'playwright-core'

const shots = process.argv[2]
const root = mkdtempSync(join(tmpdir(), 'sourcetube-subs-e2e-'))
const folder = join(root, 'videos')
const BLENDER = 'UCSMOQeBJ2RAnuFungnQOxLg'
const STUDIO = 'UCz75RVbH8q2jdBJ4SnwuZZQ'
// A separate home folder keeps the real FreeTube profile out of this.
mkdirSync(join(root, '.config/FreeTube'), { recursive: true })
writeFileSync(join(root, '.config/FreeTube/profiles.db'), JSON.stringify({
  _id: 'allChannels', subscriptions: [{ id: BLENDER, name: 'Blender' }, { id: STUDIO, name: 'Blender Studio' }, { id: `UC${'x'.repeat(22)}`, name: 'Gone' }]
}))
const env = { ...process.env, HOME: root, XAUTHORITY: process.env.XAUTHORITY ?? join(homedir(), '.Xauthority') }
const launch = async () => {
  const app = await _electron.launch({ executablePath: electronPath, env, args: ['.', `--user-data-dir=${join(root, 'profile')}`] })
  const page = await app.firstWindow()
  page.on('pageerror', (e) => console.log('[pageerror]', e.message))
  page.on('console', (m) => m.type() === 'error' && console.log('[error]', m.text()))
  return { app, page }
}
const shot = (page, name) => shots && page.screenshot({ path: join(shots, `${name}.png`) })
const step = (text) => console.log('ok:', text)
const checked = (page) => page.waitForFunction(async () => {
  const status = await window.api.subscriptionStatus()
  return !status.checking && status.lastCheck
}, null, { timeout: 60_000 })

let { app, page } = await launch()
try {
  await page.evaluate((folder) => window.api.setSettings({ folder, keepFreeGb: 1 }), folder)
  await page.reload()
  await page.getByRole('searchbox').fill('https://www.youtube.com/@BlenderOfficial')
  await page.keyboard.press('Enter')
  await page.locator('.card').first().waitFor({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Subscribe', exact: true }).click()
  await page.getByText('Download new videos automatically').waitFor()
  const videos = await page.locator('.card').count()
  await page.getByRole('button', { name: 'Show more' }).click()
  await page.waitForFunction((n) => document.querySelectorAll('.card').length > n, videos, { timeout: 30_000 })
  await page.getByRole('tab', { name: 'Shorts' }).click()
  await page.locator('.card').first().waitFor({ timeout: 30_000 })
  step(`channel page: ${videos} videos, more on request, Shorts tab, subscribed`)

  await page.getByRole('button', { name: 'Subscriptions' }).click()
  await page.locator('.card').first().waitFor()
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Import from FreeTube' }).click()
  await page.getByText('2 channels added, 1 already subscribed.').waitFor()
  await checked(page)
  await page.getByRole('button', { name: 'Subscriptions' }).click()
  await page.getByText(/1 channel could not be checked/).waitFor()
  await page.waitForTimeout(1500)
  await shot(page, 's1-feed')
  const titles = () => page.locator('.card .title').allInnerTexts()
  const normal = await titles()
  await page.getByRole('tab', { name: 'Shorts' }).click()
  await page.waitForTimeout(1000)
  const shorts = await titles()
  await shot(page, 's1b-shorts')
  assert.ok(normal.length && shorts.length && !shorts.some((title) => normal.includes(title)))
  step(`FreeTube import, feed with ${normal.length} videos and ${shorts.length} Shorts in separate tabs`)
  await page.getByRole('tab', { name: /^Channels/ }).click()
  await page.getByText('YouTube has no feed for this channel').waitFor()
  await shot(page, 's2-channels')

  await page.locator('.channels').getByRole('button', { name: 'Blender', exact: true }).click()
  await page.getByText('Download new videos automatically').click()
  await page.getByRole('checkbox', { name: 'Skip Shorts' }).waitFor()
  await page.locator('.channel-settings select').first().selectOption('480')
  await page.getByRole('checkbox', { name: 'Skip Shorts' }).uncheck()
  await page.getByRole('spinbutton').fill('2')
  await page.getByRole('spinbutton').blur()
  await page.waitForTimeout(3000)
  await shot(page, 's3-channel')
  assert.equal((await page.evaluate(() => window.api.downloads())).length, 0)
  step('switching auto-download on downloads nothing old')

  // The channel's length limit applies here too. Cancelled again, to keep the next part simple.
  const setLimit = async (minutes) => {
    await page.getByRole('spinbutton').fill(String(minutes))
    await page.getByRole('spinbutton').blur()
    await page.waitForTimeout(500)
  }
  await setLimit(6)
  await page.locator('.latest select').selectOption('3')
  await page.locator('.latest').getByRole('button', { name: 'Download' }).click()
  await page.locator('.latest [role=status]').waitFor({ timeout: 30_000 })
  const message = await page.locator('.latest [role=status]').innerText()
  const latest = await page.evaluate(() => window.api.downloads())
  assert.ok(latest.every((d) => d.video.duration <= 360 && d.options.quality === '480'), JSON.stringify(latest))
  assert.ok(latest.length > 0 && message.startsWith(String(latest.length)), message)
  await page.waitForTimeout(300)
  await shot(page, 's4-latest')
  await page.evaluate(async () => { for (const d of await window.api.downloads()) await window.api.cancelDownload(d.video.id) })
  await setLimit(2)
  step(`latest videos on request: "${message}"`)

  // Pretend it was switched on a while ago, so that the newest real videos count as new.
  await app.close()
  const db = new DatabaseSync(join(root, 'profile', 'sourcetube.db'))
  const recent = db.prepare('SELECT id, title, published, short FROM feed WHERE channelId = ? ORDER BY published DESC LIMIT 10').all(BLENDER)
  db.prepare('UPDATE channels SET autoSince = ? WHERE id = ?').run(recent.at(-1).published - 1, BLENDER)
  db.close()
  ;({ app, page } = await launch())
  await page.getByRole('heading', { name: 'Subscriptions' }).waitFor() // Now the start page.
  // Done once every new video has been decided about and the queue is empty.
  const undecided = () => {
    const look = new DatabaseSync(join(root, 'profile', 'sourcetube.db'), { readOnly: true })
    const { n } = look.prepare('SELECT count(*) AS n FROM feed WHERE channelId = ? AND published >= ? AND decision IS NULL').get(BLENDER, recent.at(-1).published)
    look.close()
    return n
  }
  for (let i = 0; undecided() || (await page.evaluate(() => window.api.downloads())).length; i++) {
    assert.ok(i < 120, 'auto-download did not finish')
    await page.waitForTimeout(2000)
  }
  const library = await page.evaluate(() => window.api.library())
  assert.ok(library.length && library.every((v) => v.duration <= 120 && recent.some((r) => r.id === v.id)), JSON.stringify(library))
  assert.equal(readdirSync(folder).filter((name) => !name.startsWith('.')).length, library.length)
  step(`auto-download fetched ${library.length} of ${recent.length} new videos (the others are longer than 2 minutes)`)

  // A deleted video must stay deleted.
  await page.evaluate((id) => window.api.deleteVideo(id), library[0].id)
  await page.evaluate(() => window.api.checkFeeds())
  await page.waitForTimeout(6000)
  assert.equal((await page.evaluate(() => window.api.downloads())).length, 0)
  step('a deleted video is not downloaded again')

  if (library[1]) {
    await page.getByRole('button', { name: 'Library' }).click()
    await page.locator('.card').first().click()
    await page.locator('.channel .link').click()
    await page.getByRole('heading', { name: 'Blender' }).waitFor()
  }
  await page.getByRole('button', { name: 'Unsubscribe' }).click()
  await page.locator('.danger').click()
  await page.getByRole('button', { name: 'Subscribe', exact: true }).waitFor()
  step('channel opens from a video, and unsubscribing works')
} catch (error) {
  if (shots) await shot(page, 's-failure').catch(() => {})
  throw error
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}

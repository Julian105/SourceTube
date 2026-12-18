// Opens the Community tab of real channels.
// Usage: npm run test:posts [-- <folder for screenshots>]
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electronPath from 'electron'
import { _electron } from 'playwright-core'

const shots = process.argv[2]
const root = mkdtempSync(join(tmpdir(), 'sourcetube-posts-e2e-'))
const app = await _electron.launch({ executablePath: electronPath, args: ['.', `--user-data-dir=${join(root, 'profile')}`] })
const page = await app.firstWindow()
page.on('pageerror', (e) => console.log('[pageerror]', e.message))
page.on('console', (m) => m.type() === 'error' && console.log('[error]', m.text()))
const shot = (name) => shots && page.screenshot({ path: join(shots, `${name}.png`) })
const posts = page.locator('.posts > li')
const open = async (handle) => {
  await page.getByRole('searchbox').fill(`https://www.youtube.com/${handle}`)
  await page.keyboard.press('Enter')
  await page.getByRole('tab', { name: 'Community' }).click() // Before the videos have loaded.
}
try {
  await open('@BlenderOfficial')
  await posts.first().waitFor({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Subscribe', exact: true }).waitFor({ timeout: 60_000 })
  const count = await posts.count()
  await page.waitForFunction(() => [...document.querySelectorAll('.pictures img')].some((img) => img.naturalWidth > 0), null, { timeout: 20_000 })
  await page.waitForTimeout(1000)
  await shot('p1-posts')
  console.log(`ok: ${count} posts with pictures, and the channel's name still arrives`)

  await page.getByRole('button', { name: 'Show more' }).click()
  await page.waitForFunction((n) => document.querySelectorAll('.posts > li').length > n, count, { timeout: 30_000 })
  // Every picture must be allowed and load, also the ones further down.
  for (const img of await page.locator('.pictures img').all()) {
    await img.scrollIntoViewIfNeeded()
    await img.evaluate((el) => el.decode())
  }
  console.log(`ok: ${await posts.count()} posts after "Show more", all pictures load`)

  await page.locator('.posts .card').first().scrollIntoViewIfNeeded()
  await page.waitForTimeout(800)
  await shot('p2-video')
  const title = await page.locator('.posts .card .title').first().innerText()
  await page.locator('.posts .card').first().click()
  await page.getByRole('heading', { name: title }).waitFor({ timeout: 30_000 })
  console.log('ok: a video in a post opens')

  await page.waitForTimeout(1000)
  await open('@LinusTechTips')
  await page.locator('.poll').first().waitFor({ timeout: 30_000 }).catch(() => console.log('note: no poll at the moment'))
  await page.waitForTimeout(1000)
  await shot('p3-poll')

  const none = await page.evaluate(() => window.api.posts('@jawed', null))
  assert.ok(Array.isArray(none.posts))
  console.log(`ok: an old channel answers with ${none.posts.length} posts`)
} catch (error) {
  if (shots) await shot('p-failure').catch(() => {})
  throw error
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}

// File names, channel folders, subtitles, thumbnails, chapters and extra arguments, with real downloads.
// Usage: npm run test:files [-- <folder for screenshots>]
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import electronPath from 'electron'
import { _electron } from 'playwright-core'

const shots = process.argv[2]
const root = mkdtempSync(join(tmpdir(), 'sourcetube-files-e2e-'))
const folder = join(root, 'videos')
const app = await _electron.launch({ executablePath: electronPath, args: ['.', `--user-data-dir=${join(root, 'profile')}`] })
const page = await app.firstWindow()
page.on('pageerror', (e) => console.log('[pageerror]', e.message))
page.on('console', (m) => m.type() === 'error' && console.log('[error]', m.text()))
const shot = (name) => shots && page.screenshot({ path: join(shots, `${name}.png`) })
const step = (text) => console.log('ok:', text)
const files = (dir = folder) => readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile()).map((entry) => relative(dir, join(entry.parentPath, entry.name)))
const probe = (file) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_chapters', '-show_format', '-of', 'json', file]))
const library = () => page.evaluate(() => window.api.library())
const fetchVideo = async (id, overrides = {}) => {
  await page.evaluate(([id, o]) => window.api.startDownload(
    { id, title: id, channel: '', duration: null, viewCount: null, thumbnail: '', live: false }, o), [id, overrides])
  for (let i = 0; ; i++) {
    const video = (await library()).find((v) => v.id === id)
    if (video) return video
    const state = (await page.evaluate(() => window.api.downloads()))[0]
    if (state?.status === 'error') throw new Error(`${id}: ${state.error}`)
    assert.ok(i < 180, 'too slow')
    await page.waitForTimeout(1000)
  }
}
const field = (label) => page.locator('.field', { hasText: label })

try {
  await page.evaluate((folder) => window.api.setSettings({ folder, quality: '480' }), folder)
  await page.reload()
  await page.getByRole('button', { name: 'Settings' }).click()
  await field('Subtitles').locator('input').fill('english!')
  await field('Subtitles').locator('input').blur()
  await page.getByText('Use language codes').waitFor()
  await field('Subtitles').locator('input').fill('en,de')
  await field('Subtitles').locator('input').blur()
  await page.getByText('Automatic captions').waitFor()
  await field('File names').locator('select').selectOption('date-channel-title')
  await field('Folder per channel').locator('input').check()
  await field('Save thumbnail in file').locator('input').check()
  const extra = field('Extra yt-dlp options').locator('input')
  for (const [text, answer] of [['--exec ls', 'cannot be used'], ['--nonsense', 'no such option'], ['--limit-rate fast', 'does not accept']]) {
    await extra.fill(text)
    await extra.blur()
    await page.getByText(answer).waitFor()
  }
  await shot('f1-refused')
  await extra.fill('--sleep-interval 1')
  await extra.blur()
  await page.getByText('Saved. For experts').waitFor()
  await extra.scrollIntoViewIfNeeded()
  await shot('f2-settings')
  const { subtitles, extraArgs } = await page.evaluate(() => window.api.getSettings())
  assert.deepEqual([subtitles, extraArgs], ['en, de', '--sleep-interval 1'])
  step('settings, with mistakes explained')

  const film = await fetchVideo('eRsGyueVLvQ')
  assert.deepEqual(files(), ['Blender/2010-09-30 Blender - Sintel - Open Movie by Blender Foundation [eRsGyueVLvQ].mp4'])
  const info = probe(film.filePath)
  const kinds = info.streams.map((s) => s.codec_name)
  assert.ok(kinds.includes('mov_text') && kinds.includes('mjpeg') && info.chapters.length > 2 && info.format.tags.title.startsWith('Sintel'), kinds.join())
  step(`one file with ${info.chapters.length} chapters, a thumbnail and ${kinds.filter((k) => k === 'mov_text').length} subtitles`)

  await page.getByRole('button', { name: 'Library' }).click()
  await page.locator('.card').click()
  await page.waitForFunction(() => document.querySelector('video')?.textTracks.length > 0, null, { timeout: 30_000 })
  const shown = await page.evaluate(async () => {
    const video = document.querySelector('video')
    const tracks = [...video.textTracks]
    tracks[0].mode = 'showing'
    video.currentTime = 108
    await new Promise((resolve) => video.addEventListener('seeked', resolve, { once: true }))
    await new Promise((resolve) => setTimeout(resolve, 600))
    video.pause()
    return { labels: tracks.map((t) => t.label), text: tracks[0].activeCues[0]?.text }
  })
  assert.ok(shown.text, JSON.stringify(shown))
  await shot('f3-subtitles')
  await page.getByRole('button', { name: 'Library' }).click()
  await page.locator('.card').click()
  await page.waitForFunction(() => [...(document.querySelector('video')?.textTracks ?? [])].some((t) => t.mode === 'showing'), null, { timeout: 30_000 })
  step(`the player offers ${shown.labels.join(', ')}, shows "${shown.text}", and remembers the choice`)
  await page.getByRole('button', { name: 'Library' }).click()

  // Every format has to survive every option.
  const formats = [{ videoFormat: 'webm' }, { videoFormat: 'smallest' }, { videoFormat: 'mkv' },
    { quality: 'audio', audioFormat: 'm4a' }, { quality: 'audio', audioFormat: 'mp3' }, { quality: 'audio', audioFormat: 'opus' }]
  for (const options of formats) {
    const video = await fetchVideo('jNQXAC9IVRw', options)
    const streams = probe(video.filePath).streams.map((s) => s.codec_name)
    assert.equal(files().length, 2, files().join())
    const tracks = await page.evaluate((id) => window.api.subtitles(id), video.id)
    assert.equal(tracks.length > 0, options.quality !== 'audio', streams.join())
    await page.evaluate((id) => window.api.deleteVideo(id), video.id)
    console.log('   ', Object.values(options).join(' '), '->', streams.join(', '))
  }
  assert.deepEqual(readdirSync(folder), ['Blender'])
  step('all formats work, and deleting removes empty channel folders')

  // YouTube may refuse after this many downloads. The rest does not depend on it.
  const auto = await fetchVideo('YsKxkP_kGbE', { autoCaptions: true }).catch((error) => console.log('note:', error.message))
  if (!auto) await page.evaluate(() => window.api.cancelDownload('YsKxkP_kGbE'))
  const captions = auto ? await page.evaluate((id) => window.api.subtitles(id), auto.id) : []
  if (auto) step(`automatic captions: ${captions.map((t) => `${t.language} (${t.cues.length} lines, "${t.cues[1]?.text}")`).join(', ') || 'none offered'}`)

  const count = auto ? 2 : 1
  const second = join(root, 'second')
  await page.evaluate((folder) => window.api.setSettings({ folder }), second)
  await page.reload()
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByText(/^\d videos? \(/).waitFor()
  await page.getByRole('button', { name: 'Move to download folder' }).click()
  await page.getByRole('button', { name: 'Move to download folder' }).waitFor({ state: 'detached' })
  await page.waitForFunction(async () => (await window.api.library()).every((v) => v.folder.endsWith('/second')))
  assert.deepEqual([files().length, files(second).length], [0, count])
  assert.ok(files(second).every((file) => file.startsWith('Blender/')))
  step('moving keeps the channel folders')
  const scan = await page.evaluate(() => window.api.scanFolder())
  assert.deepEqual(scan, { added: 0, relinked: 0, unrecognised: 0 })
  step('scanning recognises the new file names')
} catch (error) {
  if (shots) await shot('f-failure').catch(() => {})
  throw error
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}

// Draws architecture.svg from the files in src. Every file has to be listed here, or it stops and says which one is not.
// Usage: npm run architecture. With --check, it only says whether the drawing is up to date.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const args = process.argv.slice(2)
const root = resolve(args.find((arg) => !arg.startsWith('--')) ?? join(import.meta.dirname, '..'))
const target = join(root, 'architecture.svg')

const VIEWS = [
  ['App.vue', 'frame: side bar, page'], ['views/SubscriptionsView.vue', 'feed, channels'], ['views/SearchView.vue', 'videos, channels'],
  ['views/ChannelView.vue', 'tabs of a channel'], ['views/VideoView.vue', 'player, details'], ['views/LibraryView.vue', 'your files'],
  ['views/DownloadsView.vue', 'progress'], ['views/PlaylistsView.vue', 'all lists'], ['views/PlaylistView.vue', 'one list'],
  ['views/HistoryView.vue', 'watched'], ['views/SettingsView.vue', 'all options'], ['main.ts', 'starts App.vue']
]
const STATE = [
  ['store/state.ts', 'shared data'], ['store/index.ts', 'loads, listens'], ['store/navigation.ts', 'pages, back'],
  ['store/open.ts', 'open, download'], ['store/search.ts', 'search results'], ['store/subscriptions.ts', 'feed, groups']
]
const FEATURES = [
  ['Subscriptions', [
    ['subscriptions.ts', 'checks the channels'], ['feeds.ts', 'reads YouTube’s feeds'], ['lengths.ts', 'how long the videos are'],
    ['channelPictures.ts', 'pictures of channels'], ['autoDownload.ts', 'what is downloaded by itself'], ['freetube.ts', 'import from FreeTube']
  ]],
  ['Downloads', [
    ['queue.ts', 'what downloads when'], ['downloadJob.ts', 'one download'], ['folder.ts', 'free space, folder check'],
    ['notifier.ts', 'what is worth a message']
  ]],
  ['Library and playback', [
    ['library.ts', 'delete, move, positions'], ['scan.ts', 'finds files in the folder'], ['media.ts', 'sends files to the player'],
    ['playing.ts', 'what is open right now'], ['subtitles.ts', 'read from the file'], ['chapters.ts', 'read from the file'],
    ['thumbnails.ts', 'preview pictures'], ['backup.ts', 'save and restore']
  ]],
  ['Automatic deletion', [
    ['cleanWatched.ts', 'watched, after some days'], ['cleanUnwatched.ts', 'never watched'],
    ['cleanFeed.ts', 'no longer among the newest'], ['keepNewest.ts', 'only the newest of a channel']
  ]],
  ['YouTube’s own pages', [['comments.ts', 'comments and replies'], ['posts.ts', 'community posts'], ['webClient.ts', 'reads the pages']]],
  ['Desktop', [
    ['window.ts', 'windows'], ['tray.ts', 'icon next to the clock'], ['tools.ts', 'finds yt-dlp and ffmpeg'],
    ['environment.ts', 'clean start for programs']
  ]]
]
const FOUNDATION = [
  ['Storage', [['db.ts', 'settings, videos, queue, history'], ['channelStore.ts', 'channels and their feed'], ['playlists.ts', 'your own playlists']]],
  ['yt-dlp', [['ytdlp.ts', 'runs it: search, details, lists'], ['ytdlpFormat.ts', 'its options and answers']]],
  ['Network', [
    ['network/connection.ts', 'the mode, and blocking'], ['network/gateway.ts', 'all traffic passes here'],
    ['network/tunnel.ts', 'direct, VPN, Tor, proxy'], ['network/health.ts', 'is the way still up?'], ['network/vpn.ts', 'routes and name lookups']
  ]]
]
const SHARED = [
  ['api.ts', 'every function and event', 'the interface can use'], ['settings.ts', 'every setting, its default', 'and which values are allowed'],
  ['types.ts', 'what a video, channel, download', 'or playlist consists of'], ['channel.ts', 'recognises channel links'],
  ['videoId.ts', 'recognises video links'], ['extraArgs.ts', 'which extra yt-dlp options', 'are refused']
]

const src = join(root, 'src')
const files = new Set(readdirSync(src, { recursive: true }).filter((name) => /\.(ts|vue)$/.test(name) && !name.endsWith('.d.ts')))
const drawn = new Set()
const stop = (message) => {
  console.error(message)
  process.exit(1)
}
function mark(path) {
  if (!files.has(path)) stop(`src/${path} no longer exists. Remove it from scripts/architecture.mjs.`)
  drawn.add(path)
}
/** Rounded, so that the drawing does not change with every line. */
const lines = (folder) => {
  const all = [...files].filter((name) => name.startsWith(folder)).reduce((sum, name) => sum + readFileSync(join(src, name), 'utf8').split('\n').length - 1, 0)
  return `about ${(Math.round(all / 100) * 100).toLocaleString('en')} lines`
}
/** Files that explain themselves by their name: listed without a description. */
const names = (folder, ending) => [...files].filter((name) => name.startsWith(folder) && name.endsWith(ending) && !name.slice(folder.length).includes('/'))
  .map((name) => [name.slice('renderer/src/'.length), '']).sort(([a], [b]) => (a < b ? -1 : 1))
const methods = readFileSync(join(src, 'shared/api.ts'), 'utf8').match(/^ {2}\w+\(.*\): Promise/gm)?.length ?? 0

const [BLUE, VIOLET, GREEN, BROWN, GREY, PINK, INK] = ['#1d4ed8', '#7c3aed', '#047857', '#b45309', '#475569', '#be185d', '#0f172a']
const ROW = 21
const parts = []
const escape = (text) => text.replace(/[&<>]/g, (sign) => `&#${sign.charCodeAt(0)};`)
const text = (x, y, content, size = 13, fill = '#334155', weight = 400, anchor = 'start') =>
  parts.push(`<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" font-weight="${weight}" text-anchor="${anchor}">${escape(content)}</text>`)
const box = (x, y, w, h, fill, stroke, r = 10, width = 1.2) =>
  parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>`)
const arrow = (x1, y1, x2, y2) =>
  parts.push(`<path d="M${x1} ${y1} L${x2} ${y2}" stroke="${GREY}" stroke-width="2" fill="none" marker-end="url(#a)"/>`)
const height = (items, columns = 1) => 54 + ROW * Math.ceil(items.length / columns)
function card(x, y, w, h, title, items, colour, folder, { columns = 1, nameWidth = 150 } = {}) {
  box(x, y, w, h, '#ffffff', colour)
  text(x + 16, y + 27, title, 15, colour, 700)
  const perColumn = Math.ceil(items.length / columns)
  items.forEach(([name, description], i) => {
    mark(folder + name)
    const left = x + 16 + Math.floor(i / perColumn) * Math.floor((w - 32) / columns)
    const top = y + 52 + (i % perColumn) * ROW
    const short = name.split('/').at(-1)
    text(left, top, columns > 1 ? short.replace(/\.vue$/, '') : short, 12.5, INK, 600)
    if (description) text(left + nameWidth, top, description, 12.5, '#64748b')
  })
}
function layer(y, h, title, note, fill, colour) {
  box(20, y, 1290, h, fill, colour, 14, 1.5)
  text(40, y + 29, title, 18, colour, 700)
  text(1290, y + 29, note, 13, GREY, 400, 'end')
}

text(20, 42, 'SourceTube: how the code is organised', 26, INK, 700)
text(20, 66, 'Each layer only talks to the ones next to it. Arrows show who calls whom.', 14, GREY)

// 1. Interface
const R = 'renderer/src/'
const blocks = names(`${R}components/`, '.vue')
const logic = names(R, '.ts').filter(([name]) => name !== 'main.ts')
let y = 88
const tall = Math.max(height(VIEWS), height(blocks, 2), height(logic), height(STATE) + 70)
layer(y, tall + 64, '1  Interface', `src/renderer · Vue · ${lines('renderer/')} · one per window`, '#eff6ff', BLUE)
const inside = y + 46
card(40, inside, 320, tall, 'Screens (views)', VIEWS, BLUE, R, { nameWidth: 158 })
card(384, inside, 390, tall, `Building blocks (components, ${blocks.length})`, blocks, BLUE, R, { columns: 2 })
card(798, inside, 276, tall, 'Shared state (store)', STATE, BLUE, R, { nameWidth: 122 })
card(1098, inside, 192, tall, 'Small logic', logic, BLUE, R)
arrow(360, inside + 20, 382, inside + 20)
arrow(774, inside + 20, 796, inside + 20)
;['The state here is a copy.', 'The original is in the database,', 'so all windows show the same.']
  .forEach((line, i) => text(814, inside + tall - 62 + 19 * i, line, 12.5, GREY))
y += tall + 64

// 2. Bridge
const bothWays = () => {
  arrow(560, y, 560, y + 42)
  arrow(770, y + 42, 770, y)
}
bothWays()
text(548, y + 26, 'calls', 13, GREY, 600, 'end')
text(782, y + 26, 'events: “library changed”, …', 13, GREY, 600)
y += 44
box(20, y, 1290, 56, '#f5f3ff', VIOLET, 14, 1.5)
mark('preload/index.ts')
text(40, y + 34, '2  Bridge', 18, VIOLET, 700)
text(170, y + 34, `preload/index.ts: the only way from the interface to the backend. ${methods} functions, all listed in shared/api.ts`, 13.5)
y += 56
bothWays()
y += 44

// 3. Backend
const M = 'main/'
const X = [40, 463, 886]
const MIDDLE = [242, 665, 1088]
const W = 404
const tallest = (groups) => Math.max(...groups.map(([, items]) => height(items)))
const [first, second, third] = [tallest(FEATURES.slice(0, 3)), tallest(FEATURES.slice(3)), tallest(FOUNDATION)]
const backend = y
const bottom = y + 46 + 78 + 34 + first + 18 + second + 44 + third + 20
layer(y, bottom - y, '3  Backend', `src/main · Electron and Node · ${lines('main/')} · runs once`, '#ecfdf5', GREEN)
y += 46
for (const [x, name, ...about] of [
  [40, 'ipc.ts', 'Reception: checks every call from the interface,', 'then passes it on to the right part.'],
  [675, 'index.ts', 'Start: creates every part below and connects them.', 'The parts themselves know little about each other.']
]) {
  box(x, y, 615, 78, '#d1fae5', GREEN)
  mark(M + name)
  text(x + 18, y + 45, name, 17, GREEN, 700)
  about.forEach((line, i) => text(x + 120, y + 33 + 21 * i, line, 13.5))
  arrow(x + 307, y + 78, x + 307, y + 110)
}
y += 112
FEATURES.forEach(([title, items], i) => {
  const lower = i >= 3
  card(X[i % 3], lower ? y + first + 18 : y, W, lower ? second : first, title, items, GREEN, M)
})
y += first + 18 + second
for (const x of MIDDLE) arrow(x, y, x, y + 42)
text(690, y + 27, 'the parts above build on these three', 13, GREY, 600)
y += 44
FOUNDATION.forEach(([title, items], i) => card(X[i], y, W, third, title, items, BROWN, M))
arrow(867, y + third / 2, 884, y + third / 2)
y = bottom
for (const x of MIDDLE) arrow(x, y, x, y + 38)

// 4. Outside
y += 40
box(20, y, 1290, 92, '#f1f5f9', GREY, 14, 1.5)
;[
  ['4  Outside: On your disk', 'sourcetube.db, and the video files', '(files are written by yt-dlp)'],
  ['Programs', 'yt-dlp, ffmpeg and deno', 'installed on your system'],
  ['Internet', 'YouTube', 'only reached through the gateway']
].forEach(([title, what, more], i) => {
  text(X[i], y + 28, title, 16, GREY, 700)
  text(X[i], y + 53, what, 13.5)
  text(X[i], y + 74, more, 13.5, '#64748b')
})
const end = y + 112

// Shared
box(1370, 88, 250, bottom - 88, '#fdf2f8', PINK, 14, 1.5)
text(1388, 117, 'Shared', 18, PINK, 700)
text(1388, 138, `src/shared · ${lines('shared/')}`, 13, GREY)
let line = 176
for (const [name, ...about] of SHARED) {
  mark(`shared/${name}`)
  text(1388, line, name, 14, INK, 600)
  for (const words of about) text(1388, (line += 19), words, 12.5, '#64748b')
  line += 33
}
text(1388, line + 6, 'Used by all layers on the left.', 12.5, GREY, 600)
text(1388, line + 25, 'It uses none of them itself.', 12.5, GREY, 600)
for (const at of [300, backend + 180]) arrow(1312, at, 1368, at)

const left = [...files].filter((name) => !drawn.has(name))
if (left.length) stop(`Add to scripts/architecture.mjs, with a few words on what it does: ${left.map((name) => `src/${name}`).join(', ')}`)
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1640 ${end}" width="1640" height="${end}" font-family="Inter, 'Noto Sans', 'DejaVu Sans', Arial, sans-serif">
<title>SourceTube: how the code is organised</title>
<!-- Made by scripts/architecture.mjs. Do not edit by hand. -->
<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="${GREY}"/></marker></defs>
<rect width="100%" height="100%" fill="#ffffff"/>
${parts.join('\n')}
</svg>
`
if (!args.includes('--check')) writeFileSync(target, svg)
else if (!existsSync(target) || readFileSync(target, 'utf8') !== svg) stop('architecture.svg is out of date. Run: npm run architecture')

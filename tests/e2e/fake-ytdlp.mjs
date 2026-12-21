#!/usr/bin/env node
// Stands in for yt-dlp in subscriptions.mjs: lists come from the real one, but videos are made up, so YouTube cannot slow the test down.
// Everything it needs is in the folder FAKE_YTDLP: videos.json, clip.mp4, and "hold" while downloads must not finish.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const args = process.argv.slice(2)
const data = process.env.FAKE_YTDLP
const id = /^https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})$/.exec(args.at(-1))?.[1]
if (!id) process.exit(spawnSync(process.env.REAL_YTDLP, args, { stdio: 'inherit' }).status ?? 1)

const known = JSON.parse(readFileSync(join(data, 'videos.json'), 'utf8'))
const info = JSON.stringify({ id, title: `Made up ${id}`, duration: 20, ...known[id] })
const folder = args.find((arg) => arg.startsWith('home:'))?.slice(5)
if (!folder) console.log(info)
else {
  console.log(`ST-INFO|${info}`)
  while (existsSync(join(data, 'hold'))) await new Promise((resolve) => setTimeout(resolve, 100))
  const file = join(folder, `Made up [${id}].mp4`)
  mkdirSync(folder, { recursive: true })
  copyFileSync(join(data, 'clip.mp4'), file)
  console.log(`ST-FILE|${file}`)
}

import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ChannelPictures } from '../../src/main/channelPictures'

const [A, B, C] = ['a', 'b', 'c'].map((letter) => `UC${letter.repeat(22)}`) as [string, string, string]
const DAY = 24 * 3600_000
const page = (url: string): string => `<html><meta property="og:image" content="${url}"></html>`
const picture = (id: string): string => `https://yt3.googleusercontent.com/${id}=s900-c-k`

let folder: string
let channels: string[]
let wanted: boolean
let online: boolean
let asked: string[]
let changes: number
let now: number
/** What YouTube answers for a channel instead of its normal page. */
let odd: Record<string, () => Response>

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'sourcetube-pictures-'))
  channels = [A, B]
  wanted = online = true
  asked = []
  changes = 0
  now = Date.now()
  odd = {}
})
afterEach(() => rmSync(folder, { recursive: true }))

const create = (): ChannelPictures => new ChannelPictures({
  folder, pause: 0, channels: () => channels, wanted: () => wanted, online: () => online, onChange: () => changes++,
  fetch: async (url) => {
    asked.push(url)
    const id = /channel\/([\w-]+)/.exec(url)?.[1]
    return id ? (odd[id]?.() ?? new Response(page(picture(id)))) : new Response(`picture ${url}`)
  }
})
const run = (pictures: ChannelPictures): Promise<void> => pictures.run(() => now)
const pages = (): string[] => asked.flatMap((url) => /channel\/([\w-]+)/.exec(url)?.[1] ?? [])

describe('pictures of channels', () => {
  it('fetches nothing unless switched on and connected', async () => {
    wanted = false
    await run(create())
    wanted = true
    online = false
    await run(create())
    expect(asked).toEqual([])
  })
  it('saves a small version of each one, and remembers them after a restart', async () => {
    const pictures = create()
    await run(pictures)
    expect(readFileSync(pictures.path(A), 'utf8')).toBe(`picture https://yt3.googleusercontent.com/${A}=s240-c-k`)
    expect(readdirSync(folder).sort()).toEqual([`${A}.jpg`, `${B}.jpg`])
    expect(changes).toBe(2)
    expect(pictures.list()[A]).toMatch(new RegExp(`^media://channel/${A}\\?\\d+$`))
    asked = []
    const restarted = create()
    expect(Object.keys(restarted.list()).sort()).toEqual([A, B])
    await run(restarted)
    expect(asked).toEqual([])
  })
  it('fetches new channels, and forgets ones you left', async () => {
    const pictures = create()
    await run(pictures)
    asked = []
    channels = [B, C]
    await run(pictures)
    expect(pages()).toEqual([C])
    expect(existsSync(pictures.path(A))).toBe(false)
    expect(Object.keys(pictures.list()).sort()).toEqual([B, C])
  })
  it('looks for a newer picture after a month, and then has a new address', async () => {
    const pictures = create()
    await run(pictures)
    const before = pictures.list()[A]
    asked = []
    now += 29 * DAY
    await run(pictures)
    expect(asked).toEqual([])
    now += 2 * DAY
    await run(pictures)
    expect(pages()).toEqual([A, B])
    expect(pictures.list()[A]).not.toBe(before)
  })
  it('leaves a channel without a usable picture alone for a day, and goes on with the others', async () => {
    odd[A] = () => new Response(page('https://evil.example/x.jpg'))
    const pictures = create()
    await run(pictures)
    await run(pictures)
    expect(pages()).toEqual([A, B])
    expect(asked.join()).not.toContain('evil')
    now += DAY
    await run(pictures)
    expect(pages()).toEqual([A, B, A])
  })
  it.each([['refuses', () => new Response('', { status: 429 })], ['cannot be reached', () => { throw new Error('net::') }]])(
    'stops for a while when YouTube %s', async (_, answer) => {
      odd[A] = answer
      const pictures = create()
      await run(pictures)
      await run(pictures)
      expect(pages()).toEqual([A])
      odd = {}
      now += 15 * 60_000
      await run(pictures)
      expect(pages()).toEqual([A, A, B])
    })
  it('stops when it is switched off meanwhile', async () => {
    odd[A] = () => {
      wanted = false
      return new Response(page(picture(A)))
    }
    await run(create())
    expect(pages()).toEqual([A])
  })
  it('never works twice at once', async () => {
    const pictures = create()
    await Promise.all([run(pictures), run(pictures)])
    expect(pages()).toEqual([A, B])
  })
  it('ignores other files in its folder', () => {
    writeFileSync(join(folder, `${A}.jpg.part`), '')
    writeFileSync(join(folder, 'notes.txt'), '')
    expect(create().list()).toEqual({})
  })
})

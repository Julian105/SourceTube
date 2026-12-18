import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { extname } from 'node:path'
import { Readable } from 'node:stream'

const TYPES: Record<string, string> = {
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/x-matroska',
  '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.opus': 'audio/ogg', '.jpg': 'image/jpeg'
}

export type Range = { start: number; end: number }

/** Parses a single-range header. null: no usable header, send it all. 'invalid': answer 416. */
export function parseRange(header: string | null, size: number): Range | null | 'invalid' {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? '')
  if (!match || (!match[1] && !match[2])) return null
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  return start > end || start >= size ? 'invalid' : { start, end }
}

/** Serves a local file with range support, which the player needs for seeking. */
export async function serveFile(path: string, rangeHeader: string | null): Promise<Response> {
  let size: number
  try {
    size = (await stat(path)).size
  } catch {
    return new Response(null, { status: 404 })
  }
  const range = parseRange(rangeHeader, size)
  if (range === 'invalid') return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
  const { start, end } = range ?? { start: 0, end: size - 1 }
  const headers: Record<string, string> = {
    'Content-Type': TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream',
    'Content-Length': String(end - start + 1),
    'Accept-Ranges': 'bytes'
  }
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`
  const body = size ? (Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream) : null
  return new Response(body, { status: range ? 206 : 200, headers })
}

const CHANNEL_ID = /^UC[\w-]{22}$/
const HANDLE = /^@[\p{L}\p{N}._·-]{2,60}$/u

export const isChannelId = (value: unknown): value is string => typeof value === 'string' && CHANNEL_ID.test(value)
/** A channel can be named by its ID or by its @handle. */
export const isChannelRef = (value: unknown): value is string =>
  isChannelId(value) || (typeof value === 'string' && HANDLE.test(value))

/** Understands a channel link or a bare @handle, otherwise returns null. */
export function channelFromText(text: string): string | null {
  const trimmed = text.trim()
  if (HANDLE.test(trimmed)) return trimmed
  const path = /^(?:https?:\/\/)?(?:www\.|m\.)?youtube\.com\/([^?#]*)/i.exec(trimmed)?.[1]
  if (!path) return null
  let parts: string[]
  try {
    parts = decodeURIComponent(path).split('/')
  } catch {
    return null
  }
  const ref = parts[0] === 'channel' ? parts[1] : parts[0]
  return isChannelRef(ref) ? ref : null
}

const ID = /^[\w-]{11}$/

export const isVideoId = (value: unknown): value is string => typeof value === 'string' && ID.test(value)

export const thumbnailUrl = (id: string): string => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`

const PLAYLIST = /^[\w-]{12,64}$/
export const isPlaylistId = (value: unknown): value is string => typeof value === 'string' && PLAYLIST.test(value)

/** Returns the playlist ID of a link to a playlist page. A link to a video inside a playlist means that video. */
export function playlistFromUrl(text: string): string | null {
  const query = /^(?:https?:\/\/)?(?:www\.|m\.|music\.)?youtube\.com\/playlist\?([^#]*)/i.exec(text.trim())?.[1]
  const id = new URLSearchParams(query ?? '').get('list')
  return isPlaylistId(id) ? id : null
}

/** Returns the video ID if the text is a YouTube link, otherwise null. */
export function videoIdFromUrl(text: string): string | null {
  const trimmed = text.trim()
  if (!/^(https?:\/\/)?([\w-]+\.)*(youtube\.com|youtu\.be|youtube-nocookie\.com)\//i.test(trimmed)) return null
  let url: URL
  try {
    url = new URL(/^https?:/i.test(trimmed) ? trimmed : `https://${trimmed}`)
  } catch {
    return null
  }
  const parts = url.pathname.split('/').filter(Boolean)
  const id = url.hostname.endsWith('youtu.be')
    ? parts[0]
    : ['shorts', 'embed', 'live', 'v'].includes(parts[0] ?? '')
      ? parts[1]
      : url.searchParams.get('v')
  return isVideoId(id) ? id : null
}

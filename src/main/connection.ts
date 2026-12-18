import type { Session } from 'electron'

/**
 * The one place that decides how traffic leaves the app. Everything that
 * touches the network must go through it: yt-dlp gets ytdlpArgs(), and the
 * Electron session (thumbnails) gets applyToSession().
 * Only direct connections exist so far; Tor, VPN and proxy modes belong here.
 */
export function ytdlpArgs(): string[] {
  return []
}

export async function applyToSession(session: Session): Promise<void> {
  await session.setProxy({ mode: 'system' })
}

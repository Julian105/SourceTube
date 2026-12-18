import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { isChannelId } from '../shared/channel'

export interface ImportedChannel {
  id: string
  name: string
}

/** Where FreeTube keeps its profiles: normal install, then Flatpak. */
export const FREETUBE_FILES = [
  join(homedir(), '.config/FreeTube/profiles.db'),
  join(homedir(), '.var/app/io.freetubeapp.FreeTube/config/FreeTube/profiles.db')
]

/**
 * Reads the channels of all profiles. The file has one JSON object per line,
 * and a later line for the same profile replaces the earlier one.
 */
export function parseFreeTube(text: string): ImportedChannel[] {
  const profiles = new Map<string, { id?: unknown; name?: unknown }[]>()
  for (const line of text.split('\n')) {
    let entry: Record<string, unknown> | null
    try {
      entry = JSON.parse(line) as Record<string, unknown> | null
    } catch {
      continue // Blank or cut-off line.
    }
    const id = String(entry?._id)
    if (entry?.$$deleted) profiles.delete(id)
    else if (Array.isArray(entry?.subscriptions)) profiles.set(id, entry.subscriptions)
  }
  const channels = new Map<string, ImportedChannel>()
  for (const item of [...profiles.values()].flat()) {
    if (isChannelId(item?.id)) channels.set(item.id, { id: item.id, name: typeof item.name === 'string' ? item.name : '' })
  }
  return [...channels.values()]
}

export async function readFreeTube(path: string): Promise<ImportedChannel[]> {
  const channels = parseFreeTube(await readFile(path, 'utf8'))
  if (!channels.length) throw new Error('No FreeTube subscriptions were found in this file.')
  return channels
}

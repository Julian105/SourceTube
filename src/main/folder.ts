import { constants } from 'node:fs'
import { access, stat, statfs } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { FolderCheck } from '../shared/types'

const LOW_SPACE = 2 * 1024 ** 3

/** A folder that does not exist yet is fine as long as it can be created. */
export async function checkFolder(folder: string): Promise<FolderCheck> {
  let existing = folder
  for (;;) {
    try {
      if (!(await stat(existing)).isDirectory()) return { ok: false, message: 'This is a file, not a folder.', freeBytes: null }
      break
    } catch {
      const parent = dirname(existing)
      if (parent === existing) return { ok: false, message: 'This folder does not exist.', freeBytes: null }
      existing = parent
    }
  }
  try {
    await access(existing, constants.W_OK | constants.X_OK)
  } catch {
    const message = existing === folder
      ? 'SourceTube cannot write to this folder.'
      : 'This folder is missing and cannot be created. Is the drive connected?'
    return { ok: false, message, freeBytes: null }
  }
  const { bavail, bsize } = await statfs(existing)
  const freeBytes = bavail * bsize
  return { ok: true, message: freeBytes < LOW_SPACE ? 'This drive is almost full.' : null, freeBytes }
}

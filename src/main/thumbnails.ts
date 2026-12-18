import { mkdirSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Session } from 'electron'

/** Keeps thumbnails of downloaded videos on disk, so the library works offline. */
export class Thumbnails {
  constructor(private folder: string, private session: Session) {
    mkdirSync(folder, { recursive: true })
  }

  path(id: string): string {
    return join(this.folder, `${id}.jpg`)
  }

  async save(id: string): Promise<void> {
    const response = await this.session.fetch(`https://i.ytimg.com/vi/${id}/mqdefault.jpg`, {
      signal: AbortSignal.timeout(15_000)
    })
    if (response.ok) await writeFile(this.path(id), Buffer.from(await response.arrayBuffer()))
  }
}

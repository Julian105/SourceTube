import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'

type Env = Record<string, string | undefined>

/**
 * Corrects the environment that yt-dlp, ffmpeg and other programs are started with.
 * An AppImage puts its own libraries first, which can break programs of the system.
 * And apps started from a menu often lack ~/.local/bin, where pipx and uv install yt-dlp.
 */
export function cleanEnvironment(env: Env, home = homedir()): void {
  const inside = env.APPDIR
  if (inside) {
    for (const name of ['PATH', 'LD_LIBRARY_PATH', 'XDG_DATA_DIRS', 'GSETTINGS_SCHEMA_DIR']) {
      const kept = (env[name] ?? '').split(delimiter).filter((path) => path && path !== inside && !path.startsWith(join(inside, '/')))
      if (kept.length) env[name] = kept.join(delimiter)
      else delete env[name]
    }
  }
  const local = join(home, '.local', 'bin')
  const path = (env.PATH ?? '/usr/local/bin:/usr/bin:/bin').split(delimiter)
  if (!path.includes(local)) env.PATH = [...path, local].join(delimiter)
}

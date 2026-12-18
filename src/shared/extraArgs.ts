/**
 * Extra yt-dlp arguments typed in the settings.
 * Refused: whatever would go around the app's own connection, start other programs,
 * or change the output and file names the app depends on.
 */
const REFUSED = [
  // Connection
  'proxy', 'geo-verification-proxy', 'source-address', 'enable-file-urls',
  'downloader', 'downloader-args', 'external-downloader', 'external-downloader-args',
  // Other programs and other configuration
  'exec', 'exec-before-download', 'use-postprocessor', 'netrc-cmd', 'ffmpeg-location', 'js-runtimes', 'plugin-dirs',
  'alias', 'config-locations', 'update', 'update-to', 'rm-cache-dir',
  // These need sites the app does not talk to
  'sponsorblock-mark', 'sponsorblock-remove', 'sponsorblock-api', 'remote-components',
  // Output and what is downloaded
  'output', 'paths', 'id', 'title', 'literal', 'auto-number', 'trim-filenames', 'trim-file-names',
  'print', 'print-to-file', 'verbose', 'print-traffic', 'dump-json', 'dump-single-json', 'dump-pages', 'dump-user-agent', 'dump-intermediate-pages',
  'progress', 'no-progress', 'progress-template', 'progress-delta', 'console-title', 'newline', 'quiet', 'no-quiet',
  'simulate', 'skip-download', 'no-download', 'list-formats', 'list-subs', 'list-thumbnails', 'list-extractors', 'extractor-descriptions',
  'list-impersonate-targets', 'ap-list-mso', 'get-url', 'get-title', 'get-id', 'get-thumbnail', 'get-description', 'get-duration',
  'get-filename', 'get-format', 'batch-file', 'load-info-json', 'download-archive', 'flat-playlist', 'wait-for-video',
  'help', 'version'
]
const REFUSED_LETTERS = 'UPoOajJsFgevqhAtl'

/** Splits like a shell does, with quotes and backslashes. null: a quote is not closed, or a backslash has nothing after it. */
export function splitArgs(line: string): string[] | null {
  const args: string[] = []
  let current: string | null = null
  let quote = ''
  for (let i = 0; i < line.length; i++) {
    const char = line[i]!
    if (quote) {
      if (char === quote) quote = ''
      else if (char === '\\' && quote === '"' && /["\\]/.test(line[i + 1] ?? '')) current += line[++i]!
      else current += char
    } else if (char === '"' || char === "'") {
      quote = char
      current ??= ''
    } else if (char === '\\') {
      if (i + 1 === line.length) return null
      current = (current ?? '') + line[++i]!
    }
    else if (/\s/.test(char)) {
      if (current !== null) args.push(current)
      current = null
    } else current = (current ?? '') + char
  }
  if (quote) return null
  return current === null ? args : [...args, current]
}

/** Returns what is wrong, or null. Whether yt-dlp knows the options is checked by yt-dlp itself. */
export function extraArgsProblem(line: string): string | null {
  const args = splitArgs(line)
  if (!args) return 'A quote is not closed, or there is a lone backslash at the end.'
  if (line.length > 2000) return 'That is too long.'
  if (args.length && !args[0]!.startsWith('-')) return `Options start with a dash, unlike “${args[0]}”.`
  for (const arg of args) {
    if (arg === '--') return '“--” cannot be used here.'
    const long = /^--([^=]+)/.exec(arg)?.[1]?.toLowerCase()
    // yt-dlp accepts shortened names, so "--prox" counts as "--proxy".
    if (long && REFUSED.some((name) => name.startsWith(long))) return `“--${long}” cannot be used in SourceTube.`
    // Letters can be combined, as in "-ko name". A value glued to its letter may be refused needlessly; a space solves that.
    const short = /^-([a-z\d]+)/i.exec(arg)?.[1]
    const letter = short && [...short].find((c) => REFUSED_LETTERS.includes(c))
    if (letter) return `“-${letter}” cannot be used in SourceTube.`
  }
  return null
}

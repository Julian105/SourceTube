import { isAbsolute } from 'node:path'
import { AUDIO_FORMATS, QUALITIES, VIDEO_FORMATS, type Settings } from '../shared/types'

const oneOf = (values: readonly string[]) => (value: unknown): boolean => values.includes(value as string)

const VALID: Record<keyof Settings, (value: unknown) => boolean> = {
  folder: (value) => typeof value === 'string' && isAbsolute(value),
  quality: oneOf(QUALITIES),
  videoFormat: oneOf(VIDEO_FORMATS),
  audioFormat: oneOf(AUDIO_FORMATS),
  prefer60fps: (value) => typeof value === 'boolean',
  theme: oneOf(['dark', 'light'])
}

/** Keeps only known settings with valid values. */
export function cleanSettings(input: unknown): Partial<Settings> {
  return Object.fromEntries(
    Object.entries(input ?? {}).filter(([key, value]) => VALID[key as keyof Settings]?.(value))
  )
}

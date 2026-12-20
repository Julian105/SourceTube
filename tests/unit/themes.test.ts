import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { themeLabels } from '../../src/renderer/src/labels'
import { resolveTheme } from '../../src/renderer/src/theme'
import { cleanSettings, defaultSettings, THEMES } from '../../src/shared/settings'

const read = (name: string): string => readFileSync(new URL(`../../src/renderer/src/${name}`, import.meta.url), 'utf8')
const palettes = new Map([...read('themes.css').matchAll(/:root\[data-theme='([\w-]+)'\] \{([^}]*)\}/g)].map((match) =>
  [match[1]!, Object.fromEntries([...match[2]!.matchAll(/([\w-]+): ([^;]+);/g)].map((line) => [line[1]!, line[2]!]))]))

/** How light a colour is, as defined for web accessibility (WCAG). */
function luminance(colour: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16) / 255)
    .map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4)) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contrast(a: string, b: string): number {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number]
  return (light + 0.05) / (dark + 0.05)
}
const READABLE = [
  ...['--text', '--muted', '--error'].flatMap((text) => ['--bg', '--panel', '--raised'].map((behind) => [text, behind])),
  ['--accent', '--bg'], ['--on-accent', '--accent'], ['--ok', '--panel'], ['--tor', '--panel']
] as [string, string][]

/** "system" has no colours of its own. */
const PALETTES = THEMES.filter((theme) => theme !== 'system')

describe('themes', () => {
  it('has colours and a name for exactly the themes that can be chosen', () => {
    expect([...palettes.keys()].sort()).toEqual([...PALETTES].sort())
    expect(Object.keys(themeLabels)).toEqual([...THEMES])
    expect(new Set(Object.values(themeLabels)).size).toBe(THEMES.length)
  })
  it('measures contrast correctly', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21)
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2)
  })
  it.each(PALETTES)('%s sets every colour the interface uses, and is readable', (theme) => {
    const palette = palettes.get(theme)!
    const used = new Set([...read('style.css').matchAll(/var\((--[\w-]+)\)/g)].map((match) => match[1]!))
    expect(Object.keys(palette).filter((key) => key.startsWith('--')).sort()).toEqual([...used].sort())
    for (const [text, behind] of READABLE) expect(contrast(palette[text]!, palette[behind]!), `${text} on ${behind}`).toBeGreaterThanOrEqual(4.5)
    expect(contrast(palette['--accent']!, palette['--panel']!), 'logo').toBeGreaterThanOrEqual(3) // Enough for shapes.
    // Decides how the system draws menus and scroll bars.
    expect(palette['color-scheme']).toBe(luminance(palette['--bg']!) > 0.5 ? 'light' : 'dark')
  })
  it('follows the system only if you want that', () => {
    expect([resolveTheme('system', true), resolveTheme('system', false), resolveTheme('nord', false), resolveTheme(undefined, false)])
      .toEqual(['dark', 'light', 'nord', 'dark'])
  })
  it('can be saved, and anything else is refused', () => {
    for (const theme of THEMES) expect(cleanSettings({ theme })).toEqual({ theme })
    expect(cleanSettings({ theme: 'neon' })).toEqual({})
    expect(defaultSettings('/v').theme).toBe('dark')
  })
})

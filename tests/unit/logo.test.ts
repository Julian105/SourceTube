import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const shapes = (path: string): string[] =>
  [...readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').matchAll(/ d="([^"]+)"/g)].map((match) => match[1]!)

it('draws the same logo in the window as in the app icon', () => {
  const icon = shapes('build/icon.svg')
  expect(icon).toHaveLength(2)
  expect(shapes('src/renderer/src/components/AppLogo.vue')).toEqual(icon)
})

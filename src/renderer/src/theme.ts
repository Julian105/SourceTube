import type { Theme } from '../../shared/settings'

/** The colours to show: "system" means dark or light, whichever the desktop uses. */
export const resolveTheme = (theme: Theme | undefined, systemDark: boolean): Exclude<Theme, 'system'> =>
  theme === 'system' ? (systemDark ? 'dark' : 'light') : (theme ?? 'dark')

/** How many lines stay visible when it is collapsed. The same number is in style.css. */
export const COLLAPSED_LINES = 3
const LINE_LENGTH = 140

/** Whether collapsing it would hide anything worth a button. Long lines wrap, so they count as several. */
export const isLong = (text: string): boolean =>
  text.trim().split('\n').reduce((lines, line) => lines + Math.max(1, Math.ceil(line.length / LINE_LENGTH)), 0) > COLLAPSED_LINES

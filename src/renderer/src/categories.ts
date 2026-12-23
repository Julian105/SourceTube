import { ref } from 'vue'
import type { LibraryVideo } from '../../shared/types'

/** The two parts of the library. Files found by scanning the folder count as downloaded by you. */
export type Category = 'manual' | 'auto'
export type Categories = Record<Category, LibraryVideo[]>

const NAMES: [Category, string][] = [['manual', 'Downloaded by you'], ['auto', 'Downloaded automatically']]

export const categorise = (videos: LibraryVideo[]): Categories =>
  ({ manual: videos.filter((video) => !video.auto), auto: videos.filter((video) => video.auto) })

/** The tab you chose. Kept here, so that you return to it after watching a video. */
export const chosen = ref<Category | null>(null)

/** Until you choose one yourself, an empty tab is not shown first if the other has videos. */
export const categoryToShow = (choice: Category | null, all: Categories): Category =>
  choice ?? (!all.manual.length && all.auto.length ? 'auto' : 'manual')

/** With how many videos match the filter, so that you see when the other tab has what you look for. */
export const categoryTabs = (matching: Categories): [Category, string][] =>
  NAMES.map(([key, name]) => [key, `${name} (${matching[key].length})`])

export const NOTHING: Record<Category, string> = {
  manual: 'Nothing here. Videos you download yourself appear here.',
  auto: 'Nothing here. Videos that SourceTube downloads by itself, from your subscriptions, appear here.'
}

import { VIDEO_SIZES, type Settings } from '../../shared/settings'

type Size = Settings['videoSize']

/** The next larger (1) or smaller (-1) size, or null at the end. */
export const nextSize = (size: Size, step: 1 | -1): Size | null => VIDEO_SIZES[VIDEO_SIZES.indexOf(size) + step] ?? null

/** YouTube's usual picture is 320 pixels wide, which looks blurry when videos are shown large. The larger one exists for every video. */
export const pictureFor = (url: string, size: Size): string =>
  size >= 300 ? url.replace(/^(https:\/\/i\.ytimg\.com\/.*)\/mqdefault\.jpg$/, '$1/hqdefault.jpg') : url

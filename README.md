# SourceTube

Browse YouTube on Linux, download videos with `yt-dlp`, and watch the local files. Nothing is streamed.

## You need yt-dlp and ffmpeg

**`yt-dlp` and `ffmpeg` are not included and must be installed on your system.** SourceTube cannot search or download without them, and tells you at the start if one is missing. `deno` is recommended: `yt-dlp` uses it for YouTube.

- Arch: `sudo pacman -S yt-dlp ffmpeg deno`
- Fedora: `sudo dnf install yt-dlp ffmpeg-free`
- Debian and Ubuntu: `sudo apt install yt-dlp ffmpeg`. The `yt-dlp` there is often too old for YouTube; see the [yt-dlp installation guide](https://github.com/yt-dlp/yt-dlp/wiki/Installation) for a current one.

Keep `yt-dlp` up to date: YouTube changes often, and old versions stop working.

## Install

Needs Node.js 22 or newer, only for building.

- `npm install`, then `npm run install-app`: builds the app and puts it in your menu, in your home folder. Run it again after a change.
- `npm run uninstall-app`: removes it again. Videos and settings stay.
- `npm run package`: only builds the AppImage, into `dist`. It runs on its own: make it executable and start it.

## Develop

- `npm start`: build and run without installing
- `npm run dev`: run with live reload
- `npm run typecheck` and `npm test`: quick checks
- `npm run test:e2e`: drives the real app against YouTube in a temporary profile
- `npm run test:subscriptions`: the same for subscriptions and auto-download; the downloaded videos are made up
- `npm run test:posts`: the same for community posts
- `npm run test:files`: the same for file names, subtitles and formats
- `npm run test:package`: installs the AppImage into a throwaway home folder and starts it
- `npm run test:vpn`: cuts a pretend VPN in an isolated network and records what the home network gets to see, known leaks included (no root needed)
- `npm run test:vpn-app`: records all connections in VPN mode and fails if any bypass the gateway (needs `strace` and a connected VPN)
- `npm run test:tor`: records all connections in Tor mode and fails if any bypass Tor (needs `strace` and Tor)

## Where things are

`architecture.svg` shows all files at a glance. `npm run architecture` draws it again.

- `src/shared`: settings (`settings.ts`) and the functions the interface can call (`api.ts`)
- `src/main/index.ts`: connects the parts below
- `src/main/network`: the gateway all traffic passes through; Tor, VPN and proxy modes; blocking when they are down
- `src/main/queue.ts`: what downloads when; `downloadJob.ts`: one download; `ytdlp.ts`: running yt-dlp
- `src/main/library.ts`: deleting and moving videos, remembering positions
- `src/main/scan.ts`: finding downloaded videos by the ID in their file name
- `src/main/subscriptions.ts`: checking channels; `feeds.ts`: reading YouTube's RSS; `channelStore.ts`: storing both
- `src/main/lengths.ts`: finding out how long the videos in the feed are
- `src/main/channelPictures.ts`: fetching and keeping the pictures of subscribed channels
- `src/main/autoDownload.ts`: which new videos are downloaded, and when
- `src/main/window.ts`, `tray.ts`: windows, notifications, and the icon next to the clock
- `src/main/keepNewest.ts`: which old automatic downloads are deleted, for channels set to keep only the newest
- `src/main/cleanFeed.ts`: which downloads are deleted once they are no longer among the newest of the feed
- `src/main/cleanWatched.ts`: which watched videos are deleted after some days; `cleanUnwatched.ts`: which unwatched automatic downloads; `playing.ts`: which are open in a player
- `src/main/playlists.ts`: your own playlists; `backup.ts`: saving and restoring everything but the videos
- `src/main/notifier.ts`: what is worth a desktop notification
- `src/main/posts.ts`, `comments.ts`: community posts and comments, read from YouTube's own pages (`webClient.ts`); for comments, yt-dlp takes over if that fails
- `src/main/subtitles.ts`, `chapters.ts`: read the subtitles and chapters inside a file for the built-in player
- `src/shared/extraArgs.ts`: which extra `yt-dlp` options are refused
- `src/main/tools.ts`: looks for yt-dlp and ffmpeg; `environment.ts`: keeps the AppImage's own libraries away from them
- `packaging/aur`: the package for Arch
- `electron-builder.yml`, `scripts/install.mjs`, `build`: packaging, menu entry and icon
- `src/main/db.ts`: storage. Change its structure only by adding a migration
- `src/renderer/src`: the interface, one file per screen in `views`, shared state in `store`
- `src/renderer/src/categories.ts`: the two tabs of the library
- `src/renderer/src/deletion.ts`: what a video's picture says about when it is deleted
- `src/renderer/src/channelLabel.ts`: what a channel's picture says about what is downloaded from it automatically
- `src/renderer/src/gradually.ts`: shows long lists in parts, so that they open quickly
- `src/renderer/src/videoMenu.ts`: what the right-click menu of a video offers
- `src/renderer/src/themes.css`: the colours of each theme. To add one, see the note at its top

New code that uses the network must go through the gateway (`Connection`).
`.sync-exclude.lst` keeps `node_modules`, build output and `.git` out of Nextcloud.

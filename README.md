# SourceTube

Browse YouTube on Linux, download videos with `yt-dlp`, and watch the local files. Nothing is streamed.

Needs `yt-dlp`, `ffmpeg` and Node.js 22 or newer.

- `npm install`, then `npm start`: build and run the app
- `npm run dev`: run with live reload
- `npm run typecheck` and `npm test`: quick checks
- `npm run test:e2e`: drives the real app against YouTube in a temporary profile

- `npm run test:subscriptions`: the same for subscriptions and auto-download
- `npm run test:posts`: the same for community posts
- `npm run test:files`: the same for file names, subtitles and formats
- `npm run test:vpn`: cuts a pretend VPN in an isolated network (no root needed)
- `npm run test:tor`: records all connections in Tor mode and fails if any bypass Tor (needs `strace` and Tor)

## Where things are

- `src/shared`: settings (`settings.ts`) and the functions the interface can call (`api.ts`)
- `src/main/index.ts`: connects the parts below
- `src/main/network`: the gateway all traffic passes through; Tor, VPN and proxy modes; blocking when they are down
- `src/main/queue.ts`: what downloads when; `downloadJob.ts`: one download; `ytdlp.ts`: running yt-dlp
- `src/main/library.ts`: deleting and moving videos, remembering positions
- `src/main/scan.ts`: finding downloaded videos by the ID in their file name
- `src/main/subscriptions.ts`: checking channels; `feeds.ts`: reading YouTube's RSS; `channelStore.ts`: storing both
- `src/main/autoDownload.ts`: which new videos are downloaded, and when
- `src/main/keepNewest.ts`: which old automatic downloads are deleted, for channels set to keep only the newest
- `src/main/posts.ts`: community posts, read from YouTube's own page
- `src/main/subtitles.ts`: reads the subtitles inside a file for the built-in player
- `src/shared/extraArgs.ts`: which extra `yt-dlp` options are refused
- `src/main/db.ts`: storage. Change its structure only by adding a migration
- `src/renderer/src`: the interface, one file per screen in `views`, shared state in `store`

New code that uses the network must go through the gateway (`Connection`).
`.sync-exclude.lst` keeps `node_modules`, build output and `.git` out of Nextcloud.

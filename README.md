# SourceTube

Browse YouTube on Linux, download videos with `yt-dlp`, and watch the local files. Nothing is streamed.

Needs `yt-dlp`, `ffmpeg` and Node.js 22 or newer.

- `npm install`, then `npm start`: build and run the app
- `npm run dev`: run with live reload
- `npm run typecheck` and `npm test`: quick checks
- `npm run test:e2e`: drives the real app against YouTube in a temporary profile

All network access must go through `src/main/connection.ts`, so that Tor, VPN and proxy modes can cover everything.
`.sync-exclude.lst` keeps `node_modules` and build output out of Nextcloud.

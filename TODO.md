# SourceTube to-do

## Done
- [x] Step 1, core loop: search, download with progress, play the local file
- [x] Step 2, queue and privacy: pause, retry, resume after restart; Tor, VPN and proxy modes
- [x] Step 3, library: delete, continue where you stopped, history, disk usage, move videos to a new folder, scan the folder
- [x] Comments below the video, loaded only on request
- [x] Step 4, subscriptions: channel pages, new videos, FreeTube import, auto-download per channel
- [x] Download the latest 1, 3, 5 or 10 videos of a channel
- [x] Per channel: keep only the newest videos
- [x] Failed automatic downloads are tried again after 30 minutes, up to 3 times
- [x] Community tab on channel pages
- [x] Step 5, extras: file name patterns, folder per channel, subtitles, thumbnail, details and chapters in the file, extra `yt-dlp` options
- [x] Step 6, packaging: AppImage, menu entry and icon, notice when `yt-dlp` or `ffmpeg` is missing

## Ideas
- AUR package, if other people use SourceTube
- Keep checking subscriptions in the background, with a tray icon
- Chapters in the built-in player

## On hold
- Tor downloads: search works, but YouTube refused every address tried
- SponsorBlock

## Still to test
- VPN mode with a real VPN
- Proxy mode with a real proxy

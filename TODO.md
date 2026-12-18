# SourceTube to-do

## Done
- [x] Step 1, core loop: search, download with progress, play the local file
- [x] Step 2, queue and privacy: pause, retry, resume after restart; Tor, VPN and proxy modes
- [x] Step 3, library: delete, continue where you stopped, history, disk usage, move videos to a new folder, scan the folder
- [x] Comments below the video, loaded only on request

## Step 4: Subscriptions and auto-download
- [ ] Channel pages, with a Subscribe button
- [ ] Subscriptions screen with new videos from all channels, using YouTube's RSS feeds
- [ ] Import subscriptions from FreeTube
- [ ] Auto-download new videos, switched on per channel (off by default)
  - [ ] Only videos published after it was switched on, never the whole back catalogue
  - [ ] Quality and format per channel, otherwise the normal settings
  - [ ] Options to skip Shorts and to set a maximum length; skip live streams until they have ended
  - [ ] Stop when the disk is nearly full, since videos are kept until you delete them
  - [ ] Check for new videos at startup and at a chosen interval while the app is open
- [ ] Split `store.ts` in the interface into smaller parts

## Step 5: Extras
- [ ] File name templates, and an optional folder per channel
- [ ] Subtitles, embedded thumbnail, metadata and chapters
- [ ] Field for extra `yt-dlp` arguments

## Step 6: Packaging
- [ ] AppImage with a menu entry, then an AUR package if wanted

## On hold
- Tor downloads: search works, but YouTube refused every address tried
- SponsorBlock

## Still to test
- VPN mode with a real VPN
- Proxy mode with a real proxy

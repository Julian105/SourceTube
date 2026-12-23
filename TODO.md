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
- [x] Themes: Solarized, Gruvbox, Nord, Dracula, Catppuccin
- [x] Logo next to the "SourceTube" text
- [x] Comments: "Show more" is a wide bar in the style of the tabs
- [x] The side bar grows with the window
- [x] Choose how many videos the subscription feed shows
- [x] Setting: clicking a video downloads it directly
- [x] Loop a video, and remember the playback speed
- [x] Desktop notifications for finished downloads and new videos
- [x] Theme that follows the system's light or dark mode
- [x] Search for channels, with picture and subscribe button
- [x] Open a YouTube playlist by its link, and download all of it or chosen videos
- [x] Several windows: click "SourceTube"
- [x] Keep running in the background, with a tray icon (off by default)
- [x] Chapters in the built-in player
- [x] Playback speed for each channel (off by default)
- [x] Channel groups
- [x] Own playlists and "Watch later"
- [x] Delete watched videos after some days (off by default)
- [x] Back up and restore subscriptions, playlists, history and settings
- [x] Files for an AUR package in `packaging/aur` (not published)
- [x] Always download the newest videos of the whole feed, and delete older ones if wanted (both off by default)
- [x] Collapse a video's description
- [x] The name of each window says what is open in it
- [x] Say on each downloaded video's picture whether and when it is deleted by itself
- [x] Back and forward with the side buttons of the mouse, or Alt and the arrow keys
- [x] Delete automatic downloads that were not watched within some days (off by default)
- [x] Right-click a video to download it, to pause or cancel its download, or to delete it
- [x] Show subscribed channels as square tiles with their pictures (off by default)
- [x] A large library opens quickly: more videos appear as you scroll
- [x] Right-click a downloaded video to mark it as never deleted automatically
- [x] Choose how large videos are shown in lists
- [x] "Show more" only loads new comments, and replies load for one comment at a time; yt-dlp takes over if that fails
- [x] Upload date in search results, on channel pages and in playlists
- [x] Middle-click a page in the side bar or a video to open it in another window, without downloading
- [x] A channel setting that never downloads anything from it automatically
- [x] Channel pictures say what is downloaded from them automatically
- [x] VPN mode: site names are looked up through the VPN, changed routes are noticed at once, and addresses outside the VPN are refused
- [x] Length of videos in the subscription feed, on the downloads page and on the page of a video
- [x] A Settings tab on every subscribed channel; its quality applies to everything downloaded from it
- [x] The library has two tabs: downloaded by you, and downloaded automatically

Ideas for later and features on hold are in `IDEAS.md`.

## Still to test
- Disconnecting a real VPN during a download (connected, it works and nothing bypasses it)
- Proxy mode with a real proxy

import type { AudioFormat, ConnectionMode, FileName, Quality, Settings, Theme, VideoFormat } from '../../shared/settings'

export const qualityLabels: Record<Quality, string> = {
  best: 'Best available', '2160': '2160p (4K)', '1440': '1440p', '1080': '1080p', '720': '720p', '480': '480p', audio: 'Audio only'
}
export const videoFormatLabels: Record<VideoFormat, string> = {
  compatible: 'MP4, plays almost anywhere', smallest: 'Smallest file (AV1 or VP9)', webm: 'WebM', mkv: 'MKV'
}
export const audioFormatLabels: Record<AudioFormat, string> = { m4a: 'M4A', mp3: 'MP3', opus: 'Opus' }
export const fileNameLabels: Record<FileName, string> = {
  title: 'Title', 'channel-title': 'Channel and title', 'date-title': 'Date and title', 'date-channel-title': 'Date, channel and title'
}
export const connectionLabels: Record<ConnectionMode, string> = {
  direct: 'Direct', tor: 'Tor', vpn: 'VPN', proxy: 'Proxy'
}
export const videoSizeLabels: Record<Settings['videoSize'], string> = { 180: 'Small', 220: 'Normal', 300: 'Large', 400: 'Very large', 520: 'Huge' }
export const themeLabels: Record<Theme, string> = {
  dark: 'Dark', light: 'Light', 'solarized-dark': 'Solarized Dark', 'solarized-light': 'Solarized Light',
  gruvbox: 'Gruvbox', nord: 'Nord', dracula: 'Dracula', catppuccin: 'Catppuccin', system: 'Same as system'
}

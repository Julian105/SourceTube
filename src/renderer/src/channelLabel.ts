import type { Settings } from '../../shared/settings'
import type { ChannelOptions } from '../../shared/types'
import { count } from './format'

type Channel = Pick<ChannelOptions, 'auto' | 'neverDownload' | 'skipShorts' | 'maxMinutes' | 'keepNewest'>

/**
 * What gets downloaded from a channel by itself: in short, for its picture, and in full.
 * Decided in main/autoDownload.ts and channelStore.ts. A change there belongs here too.
 */
export function channelLabel(channel: Channel, settings: Pick<Settings, 'feedDownloads' | 'feedDelete'>): { label: string; reason: string } {
  if (channel.neverDownload) {
    return { label: 'Never download', reason: 'Nothing is downloaded from it by itself, not even when you open a video. The download button still works.' }
  }
  if (channel.auto) {
    const limits = [channel.skipShorts && 'without Shorts', channel.maxMinutes && `up to ${count(channel.maxMinutes, 'minute')} long`].filter(Boolean)
    const keep = channel.keepNewest ? ` Ones you watched are deleted once there are ${channel.keepNewest} newer.` : ''
    return {
      label: channel.keepNewest ? `Auto download, newest ${channel.keepNewest}` : 'Auto download',
      reason: `New videos are downloaded by themselves${limits.length ? `, ${limits.join(' and ')}` : ''}.${keep}`
    }
  }
  if (settings.feedDownloads) {
    const newest = `${settings.feedDownloads} newest`
    return {
      label: `Auto download if in ${newest}`,
      reason: `Its videos are downloaded while they are among the ${newest} of your feed` +
        `${settings.feedDelete ? ', and deleted once they no longer are' : ''}.`
    }
  }
  return { label: 'Auto download off', reason: 'Nothing is downloaded by itself.' }
}

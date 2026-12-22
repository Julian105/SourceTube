<script setup lang="ts">
import { computed, ref } from 'vue'
import { QUALITIES, VIDEO_FORMATS, type Quality, type VideoFormat } from '../../../shared/settings'
import { LATEST_COUNTS, type ChannelOptions, type Subscription } from '../../../shared/types'
import { count } from '../format'
import { qualityLabels, videoFormatLabels } from '../labels'
import { errorText, groupNames, store, updateChannel } from '../store'

const props = defineProps<{ channel: Subscription }>()
const problem = ref('')
const quality = computed(() => props.channel.quality ?? store.settings?.quality)

async function save(patch: Partial<ChannelOptions>): Promise<void> {
  problem.value = ''
  try {
    await updateChannel(props.channel.id, patch)
  } catch (error) {
    problem.value = errorText(error)
  }
}
const checked = (event: Event): boolean => (event.target as HTMLInputElement).checked
const value = (event: Event): string => (event.target as HTMLSelectElement).value
const minutes = (event: Event): number => Math.max(0, Math.round((event.target as HTMLInputElement).valueAsNumber || 0))
</script>

<template>
  <div class="channel-settings">
    <label class="field">
      <span class="label">Quality</span>
      <select :value="channel.quality ?? ''" @change="save({ quality: (value($event) || null) as Quality | null })">
        <option value="">Normal setting{{ store.settings ? ` (${qualityLabels[store.settings.quality]})` : '' }}</option>
        <option v-for="item in QUALITIES" :key="item" :value="item">{{ qualityLabels[item] }}</option>
      </select>
    </label>
    <label v-if="quality !== 'audio'" class="field">
      <span class="label">Video format</span>
      <select :value="channel.videoFormat ?? ''" @change="save({ videoFormat: (value($event) || null) as VideoFormat | null })">
        <option value="">Normal setting{{ store.settings ? ` (${videoFormatLabels[store.settings.videoFormat]})` : '' }}</option>
        <option v-for="item in VIDEO_FORMATS" :key="item" :value="item">{{ videoFormatLabels[item] }}</option>
      </select>
    </label>
    <p class="meta">For everything downloaded from this channel from now on, by itself or by you.</p>
    <label class="field">
      <span class="label">Groups</span>
      <span>
        <input class="text" type="text" autocomplete="off" :value="channel.groups.join(', ')" placeholder="Such as: Music, News"
          @change="save({ groups: value($event).split(',') })" />
        <p v-if="groupNames.length" class="meta">Your groups: {{ groupNames.join(', ') }}</p>
      </span>
    </label>
    <label class="check">
      <input type="checkbox" :checked="channel.neverDownload" @change="save({ neverDownload: checked($event) })" />
      Never download anything automatically
    </label>
    <p v-if="channel.neverDownload" class="meta">
      Not its new videos, not when they are among the newest of your feed, and not when you open one.
      The download button still works.
    </p>
    <label v-else class="check">
      <input type="checkbox" :checked="channel.auto" @change="save({ auto: checked($event) })" />
      Download new videos automatically
    </label>
    <template v-if="channel.auto && !channel.neverDownload">
      <p class="meta">Applies to videos published after you switched this on. SourceTube must be open.</p>
      <label class="field">
        <span class="label">Skip Shorts</span>
        <span class="check"><input type="checkbox" :checked="channel.skipShorts" @change="save({ skipShorts: checked($event) })" /></span>
      </label>
      <label class="field">
        <span class="label">Longest video</span>
        <span class="check">
          <input class="text short" type="number" min="0" step="1" :value="channel.maxMinutes" @change="save({ maxMinutes: minutes($event) })" />
          <span class="meta">minutes, 0 for no limit</span>
        </span>
      </label>
      <label class="field">
        <span class="label">Keep only the newest</span>
        <select :value="channel.keepNewest" @change="save({ keepNewest: Number(value($event)) })">
          <option :value="0">Keep all</option>
          <option v-for="n in LATEST_COUNTS" :key="n" :value="n">{{ count(n, 'video') }}</option>
        </select>
      </label>
      <p v-if="channel.keepNewest" class="meta">
        When a new video has been downloaded, older ones you have watched to the end are deleted from your disk.
        Videos you haven't finished, and ones you downloaded yourself, always stay.
      </p>
    </template>
    <p v-if="problem" class="error" role="alert">{{ problem }}</p>
  </div>
</template>

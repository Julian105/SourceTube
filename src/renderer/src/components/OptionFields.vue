<script setup lang="ts">
import { ref, watch } from 'vue'
import { AUDIO_FORMATS, QUALITIES, VIDEO_FORMATS, type DownloadOptions } from '../../../shared/settings'
import type { FolderCheck } from '../../../shared/types'
import { bytes } from '../format'
import { audioFormatLabels, qualityLabels, videoFormatLabels } from '../labels'

const props = defineProps<{ options: DownloadOptions }>()
const emit = defineEmits<{ change: [patch: Partial<DownloadOptions>] }>()
const check = ref<FolderCheck | null>(null)

watch(
  () => props.options.folder,
  async (folder) => {
    const result = await window.api.checkFolder(folder)
    if (folder === props.options.folder) check.value = result
  },
  { immediate: true }
)

async function pick(): Promise<void> {
  const folder = await window.api.pickFolder(props.options.folder)
  if (folder) emit('change', { folder })
}
const set = (key: keyof DownloadOptions, event: Event): void =>
  emit('change', { [key]: (event.target as HTMLSelectElement).value })
</script>

<template>
  <div class="field">
    <span class="label">Download folder</span>
    <div>
      <div class="folder"><code>{{ options.folder }}</code><button type="button" @click="pick">Choose folder</button></div>
      <p v-if="check" :class="check.message ? 'error' : 'meta'">
        {{ check.message }} <template v-if="check.freeBytes !== null">{{ bytes(check.freeBytes) }} free</template>
      </p>
    </div>
  </div>
  <label class="field">
    <span class="label">Quality</span>
    <select :value="options.quality" @change="set('quality', $event)">
      <option v-for="value in QUALITIES" :key="value" :value="value">{{ qualityLabels[value] }}</option>
    </select>
  </label>
  <label v-if="options.quality === 'audio'" class="field">
    <span class="label">Audio format</span>
    <select :value="options.audioFormat" @change="set('audioFormat', $event)">
      <option v-for="value in AUDIO_FORMATS" :key="value" :value="value">{{ audioFormatLabels[value] }}</option>
    </select>
  </label>
  <template v-else>
    <label class="field">
      <span class="label">Video format</span>
      <select :value="options.videoFormat" @change="set('videoFormat', $event)">
        <option v-for="value in VIDEO_FORMATS" :key="value" :value="value">{{ videoFormatLabels[value] }}</option>
      </select>
    </label>
    <label class="field">
      <span class="label">Prefer 60 fps</span>
      <span class="check">
        <input type="checkbox" :checked="options.prefer60fps"
          @change="emit('change', { prefer60fps: ($event.target as HTMLInputElement).checked })" />
        <span class="meta">Smoother motion, larger files</span>
      </span>
    </label>
  </template>
</template>

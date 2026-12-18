<script setup lang="ts">
import { computed, ref } from 'vue'
import { FILE_NAMES, type FileName, type Settings } from '../../../shared/settings'
import { fileNameLabels } from '../labels'
import { errorText, saveSettings } from '../store'

const props = defineProps<{ settings: Settings }>()
const problem = ref('')
const extra = ref(props.settings.extraArgs) // Keeps what you typed when it has a mistake.
const extraProblem = ref('')
const extraSaved = ref(false)

const EXAMPLES: Record<FileName, string> = {
  title: 'Big Buck Bunny',
  'channel-title': 'Blender - Big Buck Bunny',
  'date-title': '2014-11-10 Big Buck Bunny',
  'date-channel-title': '2014-11-10 Blender - Big Buck Bunny'
}
const example = computed(() =>
  `${props.settings.channelFolders ? 'Blender/' : ''}${EXAMPLES[props.settings.fileName]} [aqz-KE-bpKQ].mp4`)

async function save(patch: Partial<Settings>): Promise<void> {
  problem.value = ''
  try {
    await saveSettings(patch)
  } catch (error) {
    problem.value = errorText(error)
  }
}
async function saveExtra(): Promise<void> {
  const extraArgs = extra.value.trim()
  extraSaved.value = false
  try {
    extraProblem.value = (await window.api.checkExtraArgs(extraArgs)) ?? ''
    if (extraProblem.value) return
    await saveSettings({ extraArgs })
    extraSaved.value = extraArgs !== ''
  } catch (error) {
    extraProblem.value = errorText(error)
  }
}
const checked = (event: Event): boolean => (event.target as HTMLInputElement).checked
</script>

<template>
  <label class="field">
    <span class="label">File names</span>
    <select :value="settings.fileName" @change="save({ fileName: ($event.target as HTMLSelectElement).value as FileName })">
      <option v-for="value in FILE_NAMES" :key="value" :value="value">{{ fileNameLabels[value] }}</option>
    </select>
  </label>
  <label class="field">
    <span class="label">Folder per channel</span>
    <span class="check"><input type="checkbox" :checked="settings.channelFolders" @change="save({ channelFolders: checked($event) })" /></span>
  </label>
  <p class="meta example">Example: {{ example }}<br />The video ID at the end lets SourceTube recognise its files.</p>
  <label class="field">
    <span class="label">Save details in file</span>
    <span class="check">
      <input type="checkbox" :checked="settings.embedMetadata" @change="save({ embedMetadata: checked($event) })" />
      <span class="meta">Title, channel, description and chapters, for other players</span>
    </span>
  </label>
  <label class="field">
    <span class="label">Save thumbnail in file</span>
    <span class="check">
      <input type="checkbox" :checked="settings.embedThumbnail" @change="save({ embedThumbnail: checked($event) })" />
      <span class="meta">Shown by file managers and other players. For MP4, MKV and MP3 files.</span>
    </span>
  </label>
  <label class="field">
    <span class="label">Extra yt-dlp options</span>
    <span>
      <input v-model="extra" class="text" type="text" spellcheck="false" autocomplete="off" placeholder="--sleep-interval 5" @change="saveExtra" />
      <p v-if="extraProblem" class="error" role="alert">{{ extraProblem }} Not saved.</p>
      <p v-else class="meta">{{ extraSaved ? 'Saved. ' : '' }}For experts. Added to every download.</p>
    </span>
  </label>
  <p v-if="problem" class="error" role="alert">{{ problem }}</p>
</template>

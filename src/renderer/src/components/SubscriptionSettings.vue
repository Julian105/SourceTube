<script setup lang="ts">
import { ref } from 'vue'
import { FEED_SIZES, type Settings } from '../../../shared/settings'
import { errorText, saveSettings } from '../store'
import ImportFreeTube from './ImportFreeTube.vue'

defineProps<{ settings: Settings }>()
const INTERVALS: [number, string][] = [
  [0, 'Only when I ask'], [15, 'Every 15 minutes'], [30, 'Every 30 minutes'], [60, 'Every hour'],
  [180, 'Every 3 hours'], [360, 'Every 6 hours'], [1440, 'Once a day']
]
const invalid = ref('')

async function save(patch: Partial<Settings>): Promise<void> {
  invalid.value = ''
  try {
    await saveSettings(patch)
  } catch (error) {
    invalid.value = errorText(error)
  }
}
</script>

<template>
  <label class="field">
    <span class="label">Check for videos</span>
    <select :value="settings.checkEvery" @change="save({ checkEvery: Number(($event.target as HTMLSelectElement).value) })">
      <option v-for="[minutes, label] in INTERVALS" :key="minutes" :value="minutes">{{ label }}</option>
    </select>
  </label>
  <p class="meta">Also checks when SourceTube starts, unless you choose “Only when I ask”.</p>
  <label class="field">
    <span class="label">Keep running</span>
    <span class="check">
      <input type="checkbox" :checked="settings.background" @change="save({ background: ($event.target as HTMLInputElement).checked })" />
      <span class="meta">After you close the last window, keep checking and downloading. An icon next to the clock opens or quits SourceTube.</span>
    </span>
  </label>
  <label class="field">
    <span class="label">Videos shown</span>
    <select :value="settings.feedSize" @change="save({ feedSize: Number(($event.target as HTMLSelectElement).value) as Settings['feedSize'] })">
      <option v-for="size in FEED_SIZES" :key="size" :value="size">{{ size }}</option>
    </select>
  </label>
  <p class="meta">“Show more” in the feed adds the same number again.</p>
  <label class="field">
    <span class="label">Keep free</span>
    <span class="check">
      <input class="text short" type="number" min="0" step="1" :value="settings.keepFreeGb"
        @change="save({ keepFreeGb: ($event.target as HTMLInputElement).valueAsNumber || 0 })" />
      <span class="meta">GB. Automatic downloads wait when less is free.</span>
    </span>
  </label>
  <p v-if="invalid" class="error" role="alert">{{ invalid }}</p>
  <ImportFreeTube />
</template>

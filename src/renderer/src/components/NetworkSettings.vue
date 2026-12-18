<script setup lang="ts">
import { ref } from 'vue'
import { COOKIE_BROWSERS, type Settings } from '../../../shared/settings'
import { errorText, saveSettings } from '../store'

defineProps<{ settings: Settings }>()
const invalid = ref('')

async function save(patch: Partial<Settings>): Promise<void> {
  invalid.value = ''
  try {
    await saveSettings(patch)
  } catch (error) {
    invalid.value = errorText(error)
  }
}
const numeric = (event: Event): number => (event.target as HTMLInputElement).valueAsNumber || 0
const browserName = (name: string): string => (name === 'off' ? 'Off' : name[0]!.toUpperCase() + name.slice(1))
</script>

<template>
  <label class="field">
    <span class="label">Downloads at once</span>
    <select :value="settings.parallelDownloads" @change="save({ parallelDownloads: Number(($event.target as HTMLSelectElement).value) })">
      <option v-for="n in 5" :key="n" :value="n">{{ n }}</option>
    </select>
  </label>
  <label class="field">
    <span class="label">Speed limit</span>
    <span class="check">
      <input class="text short" type="number" min="0" max="10000" step="0.5" :value="settings.speedLimit" @change="save({ speedLimit: numeric($event) })" />
      <span class="meta">MB/s for each download, 0 for no limit</span>
    </span>
  </label>
  <label class="field">
    <span class="label">Retries</span>
    <span class="check">
      <input class="text short" type="number" min="0" max="100" step="1" :value="settings.retries" @change="save({ retries: Math.round(numeric($event)) })" />
      <span class="meta">Attempts after a network error</span>
    </span>
  </label>
  <label class="field">
    <span class="label">Browser cookies</span>
    <select :value="settings.cookiesFrom" @change="save({ cookiesFrom: ($event.target as HTMLSelectElement).value as Settings['cookiesFrom'] })">
      <option v-for="name in COOKIE_BROWSERS" :key="name" :value="name">{{ browserName(name) }}</option>
    </select>
  </label>
  <p :class="settings.cookiesFrom === 'off' ? 'meta' : 'error'">
    Cookies can help with age-restricted videos and bot checks, but they link your downloads to your Google account, even over Tor or a VPN.
  </p>
  <p v-if="invalid" class="error" role="alert">{{ invalid }}</p>
</template>

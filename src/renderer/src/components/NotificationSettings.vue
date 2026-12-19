<script setup lang="ts">
import type { Settings } from '../../../shared/settings'
import { saveSettings } from '../store'

defineProps<{ settings: Settings }>()
const checked = (event: Event): boolean => (event.target as HTMLInputElement).checked
</script>

<template>
  <label class="field">
    <span class="label">Finished downloads</span>
    <span class="check">
      <input type="checkbox" :checked="settings.notifyFinished" @change="saveSettings({ notifyFinished: checked($event) })" />
      <span class="meta">Only for downloads you started yourself</span>
    </span>
  </label>
  <label class="field">
    <span class="label">New videos</span>
    <span class="check">
      <input type="checkbox" :checked="settings.notifyNew" @change="saveSettings({ notifyNew: checked($event) })" />
      <span class="meta">From your subscriptions, without Shorts</span>
    </span>
  </label>
  <p class="meta">Shown by your desktop while you are using another window. SourceTube has to be running.</p>
</template>

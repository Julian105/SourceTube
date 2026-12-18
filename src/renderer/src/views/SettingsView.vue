<script setup lang="ts">
import { onMounted, ref } from 'vue'
import ConnectionSettings from '../components/ConnectionSettings.vue'
import FileSettings from '../components/FileSettings.vue'
import MoveVideos from '../components/MoveVideos.vue'
import NetworkSettings from '../components/NetworkSettings.vue'
import OptionFields from '../components/OptionFields.vue'
import SubscriptionSettings from '../components/SubscriptionSettings.vue'
import type { Theme } from '../../../shared/settings'
import { themeLabels } from '../labels'
import { errorText, saveSettings, store } from '../store'

const version = ref('')
const noDeno = ref(false)
const problem = ref('')
onMounted(async () => {
  try {
    noDeno.value = (await window.api.checkTools()).recommended.includes('deno')
    version.value = await window.api.toolVersion()
  } catch (error) {
    problem.value = errorText(error)
  }
})
</script>

<template>
  <h1>Settings</h1>
  <template v-if="store.settings">
    <section>
      <h2>Downloads</h2>
      <OptionFields :options="store.settings" @change="saveSettings" />
      <p class="meta">Changes apply to new downloads. Videos you already have stay where they are until you move them.</p>
      <MoveVideos />
    </section>
    <section>
      <h2>Files</h2>
      <FileSettings :settings="store.settings" />
    </section>
    <section>
      <h2>Subscriptions</h2>
      <SubscriptionSettings :settings="store.settings" />
    </section>
    <section id="connection">
      <h2>Connection</h2>
      <ConnectionSettings :settings="store.settings" />
    </section>
    <section>
      <h2>Network</h2>
      <NetworkSettings :settings="store.settings" />
    </section>
    <section>
      <h2>Appearance</h2>
      <label class="field">
        <span class="label">Theme</span>
        <select :value="store.settings.theme"
          @change="saveSettings({ theme: ($event.target as HTMLSelectElement).value as Theme })">
          <option v-for="(label, theme) in themeLabels" :key="theme" :value="theme">{{ label }}</option>
        </select>
      </label>
    </section>
    <section>
      <h2>Downloader</h2>
      <p v-if="problem" class="error">{{ problem }}</p>
      <p v-else class="meta">yt-dlp {{ version || '…' }}</p>
      <p class="meta">SourceTube uses the yt-dlp and ffmpeg installed on your system. Keep yt-dlp up to date: old versions often stop working with YouTube.</p>
      <p v-if="noDeno" class="error">deno is not installed. yt-dlp uses it for YouTube, and without it downloads may fail or lack some formats.</p>
    </section>
  </template>
</template>

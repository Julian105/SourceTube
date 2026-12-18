<script setup lang="ts">
import { onMounted, ref } from 'vue'
import ConnectionSettings from '../components/ConnectionSettings.vue'
import FileSettings from '../components/FileSettings.vue'
import MoveVideos from '../components/MoveVideos.vue'
import NetworkSettings from '../components/NetworkSettings.vue'
import OptionFields from '../components/OptionFields.vue'
import SubscriptionSettings from '../components/SubscriptionSettings.vue'
import { errorText, saveSettings, store } from '../store'

const version = ref('')
const problem = ref('')
onMounted(async () => {
  try {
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
          @change="saveSettings({ theme: ($event.target as HTMLSelectElement).value as 'dark' | 'light' })">
          <option value="dark">Dark</option>
          <option value="light">Light</option>
        </select>
      </label>
    </section>
    <section>
      <h2>Downloader</h2>
      <p v-if="problem" class="error">{{ problem }}</p>
      <p v-else class="meta">yt-dlp {{ version || '…' }}</p>
    </section>
  </template>
</template>

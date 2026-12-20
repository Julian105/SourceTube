<script setup lang="ts">
import { onMounted, ref } from 'vue'
import BackupSettings from '../components/BackupSettings.vue'
import ConnectionSettings from '../components/ConnectionSettings.vue'
import FileSettings from '../components/FileSettings.vue'
import MoveVideos from '../components/MoveVideos.vue'
import NetworkSettings from '../components/NetworkSettings.vue'
import NotificationSettings from '../components/NotificationSettings.vue'
import OptionFields from '../components/OptionFields.vue'
import SubscriptionSettings from '../components/SubscriptionSettings.vue'
import { DELETE_DAYS, VIDEO_SIZES, type Settings, type Theme } from '../../../shared/settings'
import { themeLabels, videoSizeLabels } from '../labels'
import { count } from '../format'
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
      <label class="field">
        <span class="label">Download on click</span>
        <span class="check">
          <input type="checkbox" :checked="store.settings.downloadOnOpen"
            @change="saveSettings({ downloadOnOpen: ($event.target as HTMLInputElement).checked })" />
          <span class="meta">Clicking a video starts its download, without pressing the button first</span>
        </span>
      </label>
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
      <h2>Library</h2>
      <label class="field">
        <span class="label">Delete watched</span>
        <select :value="store.settings.deleteWatchedDays"
          @change="saveSettings({ deleteWatchedDays: Number(($event.target as HTMLSelectElement).value) as Settings['deleteWatchedDays'] })">
          <option v-for="days in DELETE_DAYS" :key="days" :value="days">{{ days ? `After ${count(days, 'day')}` : 'Never' }}</option>
        </select>
      </label>
      <p v-if="store.settings.deleteWatchedDays" class="error">
        Deletes the files of videos you watched to the end, including ones you downloaded yourself. The days count from today at the earliest.
        Videos in a playlist, and ones you marked as “Never delete”, stay.
      </p>
      <label class="field">
        <span class="label">Delete unwatched</span>
        <select :value="store.settings.deleteUnwatchedDays"
          @change="saveSettings({ deleteUnwatchedDays: Number(($event.target as HTMLSelectElement).value) as Settings['deleteUnwatchedDays'] })">
          <option v-for="days in DELETE_DAYS" :key="days" :value="days">{{ days ? `After ${count(days, 'day')}` : 'Never' }}</option>
        </select>
      </label>
      <p class="meta">Only for automatic downloads that you have not watched to the end. Ones you downloaded yourself stay.</p>
      <p v-if="store.settings.deleteUnwatchedDays" class="error">
        Counts from the download, or from when you last watched some of it, but from today at the earliest. Videos in a playlist, and ones you marked as “Never delete”, stay.
      </p>
    </section>
    <section>
      <h2>Player</h2>
      <label class="field">
        <span class="label">Speed per channel</span>
        <span class="check">
          <input type="checkbox" :checked="store.settings.speedPerChannel"
            @change="saveSettings({ speedPerChannel: ($event.target as HTMLInputElement).checked })" />
          <span class="meta">Remember the playback speed for each channel, instead of one for all videos</span>
        </span>
      </label>
    </section>
    <section>
      <h2>Notifications</h2>
      <NotificationSettings :settings="store.settings" />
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
      <label class="field">
        <span class="label">Size of videos</span>
        <select :value="store.settings.videoSize"
          @change="saveSettings({ videoSize: Number(($event.target as HTMLSelectElement).value) as Settings['videoSize'] })">
          <option v-for="size in VIDEO_SIZES" :key="size" :value="size">{{ videoSizeLabels[size] }}</option>
        </select>
      </label>
      <p class="meta">Applies to all lists of videos. You can also change it with the magnifiers at the top of the subscription feed.</p>
    </section>
    <section>
      <h2>Backup</h2>
      <BackupSettings />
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

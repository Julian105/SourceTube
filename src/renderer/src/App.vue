<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { back, errorText, go, init, runSearch, store } from './store'
import ConnectionBadge from './components/ConnectionBadge.vue'
import SearchView from './views/SearchView.vue'
import LibraryView from './views/LibraryView.vue'
import HistoryView from './views/HistoryView.vue'
import VideoView from './views/VideoView.vue'
import DownloadsView from './views/DownloadsView.vue'
import SettingsView from './views/SettingsView.vue'

const text = ref('')
const startError = ref('')
const active = computed(() => store.downloads.length)
onMounted(() => init().catch((error) => (startError.value = errorText(error))))
</script>

<template>
  <header class="topbar">
    <button class="icon" aria-label="Back" :disabled="!store.history.length" @click="back">
      <svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" /></svg>
    </button>
    <strong class="brand">SourceTube</strong>
    <form class="searchbar" role="search" @submit.prevent="runSearch(text)">
      <input v-model="text" type="search" aria-label="Search" placeholder="Search, or paste a YouTube link" autofocus />
      <button class="icon" aria-label="Search">
        <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5" /></svg>
      </button>
    </form>
  </header>

  <nav class="sidebar" aria-label="Main">
    <button :aria-current="store.page.name === 'search' ? 'page' : undefined" @click="go({ name: 'search' })">
      <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5" /></svg>Search
    </button>
    <button :aria-current="store.page.name === 'downloads' ? 'page' : undefined" @click="go({ name: 'downloads' })">
      <svg viewBox="0 0 24 24"><path d="M12 4v11m-5-5l5 5 5-5M5 20h14" /></svg>Downloads
      <span v-if="active" class="badge">{{ active }}</span>
    </button>
    <button :aria-current="store.page.name === 'library' ? 'page' : undefined" @click="go({ name: 'library' })">
      <svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M10 9l5 3-5 3z" /></svg>Library
    </button>
    <button :aria-current="store.page.name === 'history' ? 'page' : undefined" @click="go({ name: 'history' })">
      <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></svg>History
    </button>
    <button :aria-current="store.page.name === 'settings' ? 'page' : undefined" @click="go({ name: 'settings' })">
      <svg viewBox="0 0 24 24"><path d="M4 7h9m5 0h2M4 17h2m5 0h9" /><circle cx="15.5" cy="7" r="2.5" /><circle cx="8.5" cy="17" r="2.5" /></svg>Settings
    </button>
    <ConnectionBadge />
  </nav>

  <main>
    <p v-if="startError" class="error" role="alert">SourceTube could not start properly. {{ startError }}</p>
    <p v-if="store.connection?.blocked" class="notice" role="status">
      <strong>No traffic is leaving the app.</strong> {{ store.connection.message }} Downloads continue once the connection is back.
    </p>
    <SearchView v-if="store.page.name === 'search'" />
    <DownloadsView v-else-if="store.page.name === 'downloads'" />
    <LibraryView v-else-if="store.page.name === 'library'" />
    <HistoryView v-else-if="store.page.name === 'history'" />
    <SettingsView v-else-if="store.page.name === 'settings'" />
    <VideoView v-else-if="store.page.name === 'video'" :key="store.page.video.id" :video="store.page.video" />
  </main>
</template>

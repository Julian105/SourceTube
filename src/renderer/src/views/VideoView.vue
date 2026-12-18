<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { DownloadOptions, VideoDetails, VideoSummary } from '../../../shared/types'
import OptionFields from '../components/OptionFields.vue'
import ProgressRow from '../components/ProgressRow.vue'
import { bytes, views } from '../format'
import { download, downloadById, errorText, libraryById, store } from '../store'

const props = defineProps<{ video: VideoSummary }>()
const online = ref<VideoDetails | null>(null)
const detailsError = ref('')
const actionError = ref('')
const playError = ref(false)
const overrides = ref<Partial<DownloadOptions>>({})

const saved = computed(() => {
  const video = libraryById.value.get(props.video.id)
  return video && !video.missing ? video : null
})
const current = computed(() => downloadById.value.get(props.video.id))
const info = computed<VideoSummary & Partial<VideoDetails>>(() => saved.value ?? online.value ?? props.video)
const options = computed(() => store.settings && { ...store.settings, ...overrides.value })
const facts = computed(() =>
  [
    views(info.value.viewCount),
    info.value.uploadDate && new Date(`${info.value.uploadDate}T00:00`).toLocaleDateString('en', { dateStyle: 'medium' }),
    saved.value && `${bytes(saved.value.fileSize)} on disk`
  ].filter(Boolean).join(' · ')
)

async function load(): Promise<void> {
  detailsError.value = ''
  try {
    online.value = await window.api.details(props.video.id)
  } catch (error) {
    detailsError.value = errorText(error)
  }
}

async function act(action: () => Promise<void>): Promise<void> {
  actionError.value = ''
  try {
    await action()
  } catch (error) {
    actionError.value = errorText(error)
  }
}
const start = (): Promise<void> => act(() => download(online.value ?? props.video, overrides.value))
const cancel = (): Promise<void> => window.api.cancelDownload(props.video.id)
const openExternally = (): Promise<void> => window.api.openExternally(props.video.id)
const showInFolder = (): Promise<void> => window.api.showInFolder(props.video.id)

// A downloaded video needs no network at all.
onMounted(() => {
  if (!saved.value) void load()
})
</script>

<template>
  <article class="watch">
    <div class="stage">
      <template v-if="saved">
        <video :src="`media://video/${saved.id}`" :poster="saved.thumbnail" controls autoplay @error="playError = true"></video>
      </template>
      <template v-else>
        <img :src="video.thumbnail" alt="" />
        <div class="overlay">
          <ProgressRow v-if="current" :item="current" />
          <p v-else-if="info.live">Live and upcoming videos can be downloaded once the stream has ended and been processed.</p>
          <button v-if="current && current.status !== 'error'" @click="act(cancel)">Cancel</button>
          <button v-else-if="!info.live" class="primary" @click="start">{{ current ? 'Try again' : 'Download' }}</button>
        </div>
      </template>
    </div>

    <p v-if="playError" class="error" role="alert">The built-in player cannot play this file. Open it in your video player instead.</p>
    <p v-if="actionError" class="error" role="alert">{{ actionError }}</p>

    <h1>{{ info.title || (detailsError ? 'Video' : 'Loading…') }}</h1>
    <p class="channel">{{ info.channel }}</p>
    <p class="meta">{{ facts }}</p>

    <div v-if="saved" class="actions">
      <button @click="act(openExternally)">Open in video player</button>
      <button @click="act(showInFolder)">Show in folder</button>
    </div>
    <details v-else-if="options && !info.live && (!current || current.status === 'error')" class="override">
      <summary>Options for this download</summary>
      <OptionFields :options="options" @change="overrides = { ...overrides, ...$event }" />
    </details>

    <template v-if="detailsError">
      <p class="error" role="alert">{{ detailsError }}</p>
      <button @click="load">Try again</button>
    </template>
    <p v-else-if="info.description" class="description">{{ info.description }}</p>
  </article>
</template>

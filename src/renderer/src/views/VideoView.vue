<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { downloadOptions, type DownloadOptions } from '../../../shared/settings'
import type { VideoDetails, VideoSummary } from '../../../shared/types'
import ChapterList from '../components/ChapterList.vue'
import ChannelLink from '../components/ChannelLink.vue'
import ConfirmButton from '../components/ConfirmButton.vue'
import DownloadButtons from '../components/DownloadButtons.vue'
import LocalPlayer from '../components/LocalPlayer.vue'
import OptionFields from '../components/OptionFields.vue'
import ProgressRow from '../components/ProgressRow.vue'
import SaveTo from '../components/SaveTo.vue'
import VideoComments from '../components/VideoComments.vue'
import VideoDescription from '../components/VideoDescription.vue'
import { bytes, duration, views } from '../format'
import { channelById, download, errorText, showName, starting, store } from '../store'
import { useVideo } from '../useVideo'

const props = defineProps<{ video: VideoSummary }>()
const online = ref<VideoDetails | null>(null)
const detailsError = ref('')
const actionError = ref('')
const playError = ref(false)
const loop = ref(false)
const time = ref(0)
const player = ref<InstanceType<typeof LocalPlayer> | null>(null)
const overrides = ref<Partial<DownloadOptions>>({})

const { saved, current } = useVideo(() => props.video.id)
const info = computed<VideoSummary & Partial<VideoDetails>>(() => saved.value ?? online.value ?? props.video)
const options = computed(() => store.settings && {
  ...downloadOptions(store.settings, channelById.value.get(info.value.channelId ?? '')), ...overrides.value
})
const facts = computed(() =>
  [
    info.value.duration !== null && duration(info.value.duration),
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
const openExternally = (): Promise<void> => window.api.openExternally(props.video.id)
const remove = async (): Promise<void> => {
  await window.api.deleteVideo(props.video.id)
  playError.value = false
}
const showInFolder = (): Promise<void> => window.api.showInFolder(props.video.id)

watch(() => info.value.title, showName, { immediate: true })
// A downloaded video needs no network at all.
watch(() => !saved.value, (needed) => {
  if (needed && !online.value) void load()
}, { immediate: true })
</script>

<template>
  <article class="watch">
    <div class="stage">
      <template v-if="saved">
        <LocalPlayer ref="player" :video="saved" :loop="loop" @time="time = $event" @error="playError = true" />
      </template>
      <template v-else>
        <img :src="video.thumbnail" alt="" />
        <div class="overlay">
          <ProgressRow v-if="current" :item="current" />
          <p v-else-if="info.live">Live and upcoming videos can be downloaded once the stream has ended and been processed.</p>
          <p v-else-if="starting.has(video.id)" role="status">Starting the download…</p>
          <DownloadButtons v-if="current" :item="current" />
          <button v-else-if="!info.live && !starting.has(video.id)" class="primary" @click="start">Download</button>
        </div>
      </template>
    </div>

    <p v-if="playError" class="error" role="alert">The built-in player cannot play this file. Open it in your video player instead.</p>
    <p v-if="actionError" class="error" role="alert">{{ actionError }}</p>

    <ChapterList v-if="saved" :id="video.id" :time="time" @jump="player?.jump($event)" />
    <h1>{{ info.title || (detailsError ? 'Video' : 'Loading…') }}</h1>
    <p class="channel"><ChannelLink :video="info" /></p>
    <p class="meta">{{ facts }}</p>

    <div v-if="saved" class="actions">
      <button :aria-pressed="loop" @click="loop = !loop">Loop</button>
      <button @click="act(openExternally)">Open in video player</button>
      <button @click="act(showInFolder)">Show in folder</button>
      <ConfirmButton label="Delete" question="Delete this video from disk?" confirm="Delete" @confirm="act(remove)" />
    </div>
    <details v-else-if="options && !info.live && !current && !starting.has(video.id)" class="override">
      <summary>Options for this download</summary>
      <OptionFields :options="options" @change="overrides = { ...overrides, ...$event }" />
    </details>

    <SaveTo v-if="info.title" :video="info" />

    <template v-if="detailsError">
      <p class="error" role="alert">{{ detailsError }}</p>
      <button @click="load">Try again</button>
    </template>
    <VideoDescription v-else-if="info.description" :text="info.description" />
    <VideoComments v-if="!info.live" :id="video.id" />
  </article>
</template>

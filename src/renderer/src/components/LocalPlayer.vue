<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { LibraryVideo } from '../../../shared/types'
import { refreshLibrary } from '../store'

const SAVE_EVERY = 5
/** Remembers which subtitles you last switched on. */
const LANGUAGE_KEY = 'subtitles'

const props = defineProps<{ video: LibraryVideo }>()
const emit = defineEmits<{ error: [] }>()
const player = ref<HTMLVideoElement | null>(null)
const { id, position } = props.video
let savedAt = position

function resume(): void {
  if (player.value && position > 3) player.value.currentTime = position
}

async function save(): Promise<void> {
  const video = player.value
  if (!video || !(video.duration > 0) || video.currentTime < 1) return
  savedAt = video.currentTime
  await window.api.saveProgress(id, video.currentTime, video.duration).catch(() => {})
}
const onTime = (): void => {
  if (player.value && Math.abs(player.value.currentTime - savedAt) >= SAVE_EVERY) void save()
}
const onClose = (): void => void save()

/** Adds the subtitles inside the file to the player's own menu. */
async function addSubtitles(): Promise<void> {
  const found = await window.api.subtitles(id).catch(() => [])
  const list = player.value?.textTracks
  if (!player.value || !list) return // Closed meanwhile.
  const names = new Intl.DisplayNames('en', { type: 'language' })
  const used = new Map<string, number>()
  const preferred = localStorage.getItem(LANGUAGE_KEY)
  for (const { language, cues } of found) {
    const name = language === 'und' ? 'Subtitles' : (names.of(language) ?? language)
    const number = (used.get(name) ?? 0) + 1
    used.set(name, number)
    const track = player.value.addTextTrack('subtitles', number > 1 ? `${name} ${number}` : name, language)
    for (const cue of cues) track.addCue(new VTTCue(cue.start, cue.end, cue.text))
    track.mode = track.label === preferred ? 'showing' : 'disabled'
  }
  list.addEventListener('change', () => {
    const shown = [...list].find((track) => track.mode === 'showing')
    if (shown) localStorage.setItem(LANGUAGE_KEY, shown.label)
    else localStorage.removeItem(LANGUAGE_KEY)
  })
}

onMounted(() => {
  if (!props.video.audioOnly) void addSubtitles()
  window.addEventListener('beforeunload', onClose)
  void window.api.setPlaying(id, true)
})
onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', onClose)
  void window.api.setPlaying(id, false)
  void save().then(refreshLibrary)
})
</script>

<template>
  <video ref="player" :src="`media://video/${id}`" :poster="video.thumbnail" controls autoplay
    @loadedmetadata="resume" @timeupdate="onTime" @pause="save" @ended="save" @error="emit('error')"></video>
</template>

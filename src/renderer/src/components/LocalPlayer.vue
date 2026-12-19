<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { LibraryVideo } from '../../../shared/types'
import { parseSpeed, speedKey, WatchProgress } from '../playback'
import { refreshLibrary, store } from '../store'

/** Remembers which subtitles you last switched on. */
const LANGUAGE_KEY = 'subtitles'

const props = defineProps<{ video: LibraryVideo; loop: boolean }>()
const emit = defineEmits<{ error: []; time: [seconds: number] }>()
const player = ref<HTMLVideoElement | null>(null)
const { id, position } = props.video
const progress = new WatchProgress(position, (time, duration) => window.api.saveProgress(id, time, duration).catch(() => {}))

const speed = (): string => speedKey(store.settings?.speedPerChannel ?? false, props.video.channelId)

function resume(): void {
  if (!player.value) return
  if (position > 3) player.value.currentTime = position
  player.value.playbackRate = parseSpeed(localStorage.getItem(speed()))
}
/** The next video plays at the same speed. */
const onSpeed = (): void => {
  if (player.value) localStorage.setItem(speed(), String(player.value.playbackRate))
}

async function save(): Promise<void> {
  if (player.value) await progress.save(player.value.currentTime, player.value.duration)
}
const onTime = (): void => {
  if (!player.value) return
  progress.tick(player.value.currentTime, player.value.duration, props.loop)
  emit('time', player.value.currentTime)
}
const onClose = (): void => {
  void save()
  void window.api.setPlaying(id, false)
}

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

defineExpose({
  jump(seconds: number): void {
    if (!player.value) return
    player.value.currentTime = seconds
    void player.value.play()
  }
})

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
  <video ref="player" :src="`media://video/${id}`" :poster="video.thumbnail" controls autoplay :loop="loop"
    @loadedmetadata="resume" @ratechange="onSpeed" @timeupdate="onTime" @pause="save" @ended="save" @error="emit('error')"></video>
</template>

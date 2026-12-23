<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { LibraryVideo, ScanResult } from '../../../shared/types'
import ConfirmButton from '../components/ConfirmButton.vue'
import ShowMoreOnScroll from '../components/ShowMoreOnScroll.vue'
import TabBar from '../components/TabBar.vue'
import VideoCard from '../components/VideoCard.vue'
import { categorise, categoryTabs, categoryToShow, chosen, NOTHING } from '../categories'
import { bytes, count } from '../format'
import { useGradually } from '../gradually'
import { errorText, store } from '../store'

const SORTS: Record<string, { label: string; compare: (a: LibraryVideo, b: LibraryVideo) => number }> = {
  newest: { label: 'Newest download', compare: (a, b) => b.downloadedAt - a.downloadedAt },
  oldest: { label: 'Oldest download', compare: (a, b) => a.downloadedAt - b.downloadedAt },
  largest: { label: 'Largest file', compare: (a, b) => b.fileSize - a.fileSize },
  title: { label: 'Title', compare: (a, b) => a.title.localeCompare(b.title) },
  channel: { label: 'Channel', compare: (a, b) => a.channel.localeCompare(b.channel) || b.downloadedAt - a.downloadedAt }
}
const sort = ref('newest')
const filter = ref('')
const free = ref<number | null>(null)
const problem = ref('')

const present = computed(() => store.library.filter((video) => !video.missing))
const missing = computed(() => store.library.length - present.value.length)
const used = computed(() => present.value.reduce((sum, video) => sum + video.fileSize, 0))
const tab = computed(() => categoryToShow(chosen.value, categorise(present.value)))
const matching = computed(() => {
  const words = filter.value.toLowerCase().split(/\s+/).filter(Boolean)
  return categorise(present.value
    .filter((video) => words.every((word) => `${video.title} ${video.channel}`.toLowerCase().includes(word)))
    .sort(SORTS[sort.value]!.compare))
})
const shown = computed(() => matching.value[tab.value])
const { visible, more, showMore } = useGradually(() => shown.value, () => [tab.value, sort.value, filter.value].join())

watch([() => store.settings?.folder, used], async ([folder]) => {
  if (folder) free.value = (await window.api.checkFolder(folder)).freeBytes
}, { immediate: true })

async function act(action: () => Promise<void>): Promise<void> {
  problem.value = ''
  try {
    await action()
  } catch (error) {
    problem.value = errorText(error)
  }
}
const scanning = ref(false)
const found = ref<ScanResult | null>(null)
const scanText = computed(() => {
  if (!found.value) return ''
  const { added, relinked, unrecognised } = found.value
  const parts = [
    added && `${count(added, 'video')} added. Missing details are being looked up on YouTube.`,
    relinked && `${count(relinked, 'missing video')} found again.`,
    !added && !relinked && 'No new videos found.',
    unrecognised && `${count(unrecognised, 'file')} skipped, with no YouTube ID in the name.`
  ]
  return parts.filter(Boolean).join(' ')
})
async function scan(): Promise<void> {
  scanning.value = true
  found.value = null
  await act(async () => {
    found.value = await window.api.scanFolder()
  })
  scanning.value = false
}
const remove = (id: string): Promise<void> => act(() => window.api.deleteVideo(id))
const forget = (): Promise<void> => act(() => window.api.forgetMissing())
</script>

<template>
  <h1>Library</h1>
  <p v-if="problem" class="error" role="alert">{{ problem }}</p>
  <p v-if="scanText" role="status">{{ scanText }}</p>
  <template v-if="!store.library.length">
    <p class="meta">No videos yet. Search for one and download it, or scan the download folder for videos you already have.</p>
    <button :disabled="scanning" @click="scan">{{ scanning ? 'Scanning…' : 'Scan folder' }}</button>
  </template>
  <template v-else>
    <p class="meta">
      {{ count(present.length, 'video') }} using {{ bytes(used) }}<template v-if="free !== null">, {{ bytes(free) }} free on the download drive</template>
    </p>
    <div class="tools">
      <input v-model="filter" class="text" type="search" aria-label="Filter the library" placeholder="Filter by title or channel" />
      <select v-model="sort" aria-label="Sort by">
        <option v-for="(item, key) in SORTS" :key="key" :value="key">{{ item.label }}</option>
      </select>
      <button :disabled="scanning" title="Look for videos in the download folder" @click="scan">{{ scanning ? 'Scanning…' : 'Scan folder' }}</button>
    </div>
    <TabBar :tabs="categoryTabs(matching)" :selected="tab" label="Library" @select="chosen = $event" />
    <div class="grid">
      <div v-for="video in visible" :key="video.id" class="item">
        <VideoCard :video="video" in-library />
        <ConfirmButton label="Delete" question="Delete file?" confirm="Delete" @confirm="remove(video.id)" />
      </div>
    </div>
    <ShowMoreOnScroll v-if="more" :shown="visible.length" @more="showMore" />
    <p v-if="!shown.length" class="meta">{{ filter.trim() ? `No videos match “${filter.trim()}” here.` : NOTHING[tab] }}</p>
    <div v-if="missing" class="move">
      <p class="meta">{{ count(missing, 'video') }} hidden: the file was moved or deleted outside SourceTube, or its drive is not connected.</p>
      <ConfirmButton label="Remove from library" question="Remove these entries? Reconnecting the drive will not bring them back." confirm="Remove" @confirm="forget" />
    </div>
  </template>
</template>

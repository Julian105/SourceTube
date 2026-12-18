<script setup lang="ts">
import { computed, ref } from 'vue'
import { COMMENT_LIMITS, type CommentSort, type VideoComment } from '../../../shared/types'
import { compact } from '../format'
import { errorText } from '../store'

const props = defineProps<{ id: string }>()
// Nothing is requested until the button is pressed.
const opened = ref(false)
const comments = ref<VideoComment[]>([])
const sort = ref<CommentSort>('top')
const withReplies = ref(false)
const level = ref(0)
const loading = ref(false)
const problem = ref('')
let request = 0

const threads = computed(() =>
  comments.value
    .filter((comment) => !comment.parent)
    .map((comment) => ({ comment, replies: comments.value.filter((reply) => reply.parent === comment.id) }))
)
const more = computed(() => level.value < COMMENT_LIMITS.length - 1 && threads.value.length >= COMMENT_LIMITS[level.value]!)

async function load(nextLevel: number): Promise<void> {
  const number = ++request
  opened.value = true
  loading.value = true
  problem.value = ''
  try {
    const found = await window.api.comments(props.id, sort.value, COMMENT_LIMITS[nextLevel]!, withReplies.value)
    if (number !== request) return // The sorting was changed meanwhile.
    comments.value = found
    level.value = nextLevel
  } catch (error) {
    if (number === request) problem.value = errorText(error)
  } finally {
    if (number === request) loading.value = false
  }
}
function restart(): void {
  comments.value = []
  void load(0)
}
</script>

<template>
  <section class="comments" aria-label="Comments">
    <button v-if="!opened" @click="load(0)">Show comments</button>
    <template v-else>
      <div class="tools">
        <h2>Comments</h2>
        <select v-model="sort" aria-label="Sort comments" @change="restart">
          <option value="top">Top</option>
          <option value="new">Newest</option>
        </select>
        <label class="check"><input v-model="withReplies" type="checkbox" @change="restart" />Replies (slower)</label>
      </div>
      <ul>
        <li v-for="{ comment, replies } in threads" :key="comment.id">
          <article v-for="item in [comment, ...replies]" :key="item.id" :class="{ reply: item.parent }">
            <p class="meta">
              <strong :class="{ creator: item.byCreator }">{{ item.author }}</strong>
              <template v-if="item.byCreator"> (creator)</template>
              {{ item.time }}<template v-if="item.pinned">, pinned</template>
            </p>
            <p class="text">{{ item.text }}</p>
            <p v-if="item.likes" class="meta">{{ compact(item.likes) }} {{ item.likes === 1 ? 'like' : 'likes' }}</p>
          </article>
        </li>
      </ul>
      <p v-if="loading" class="meta" role="status">Loading comments…</p>
      <template v-else-if="problem">
        <p class="error" role="alert">{{ problem }}</p>
        <button @click="load(level)">Try again</button>
      </template>
      <p v-else-if="!threads.length" class="meta">No comments, or they are turned off for this video.</p>
      <button v-else-if="more" @click="load(level + 1)">Show more</button>
    </template>
  </section>
</template>

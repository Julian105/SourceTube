<script setup lang="ts">
import type { VideoComment } from '../../../shared/types'
import { useComments } from '../comments'
import { compact, count } from '../format'

const props = defineProps<{ id: string }>()
const { state, threads, load, restart, loadReplies } = useComments(props.id)

function repliesLabel(comment: VideoComment, shown: number): string {
  if (state.replies[comment.id]?.loading) return 'Loading replies…'
  if (shown || comment.parent) return 'Show more replies'
  return comment.replyCount ? `Show ${count(comment.replyCount, 'reply', 'replies')}` : 'Show replies'
}
</script>

<template>
  <section class="comments" aria-label="Comments">
    <button v-if="!state.opened" @click="load">Show comments</button>
    <template v-else>
      <div class="tools">
        <h2>Comments</h2>
        <select v-model="state.sort" aria-label="Sort comments" @change="restart">
          <option value="top">Top</option>
          <option value="new">Newest</option>
        </select>
        <label v-if="state.source === 'yt-dlp'" class="check"><input v-model="state.withReplies" type="checkbox" @change="restart" />Replies (slower)</label>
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
            <button v-if="item.parent && item.repliesNext" class="replies" :disabled="state.replies[item.id]?.loading" @click="loadReplies(item.id)">
              {{ repliesLabel(item, 0) }}
            </button>
            <p v-if="item.parent && state.replies[item.id]?.problem" class="error" role="alert">{{ state.replies[item.id]!.problem }}</p>
          </article>
          <button v-if="comment.repliesNext" class="replies" :disabled="state.replies[comment.id]?.loading" @click="loadReplies(comment.id)">
            {{ repliesLabel(comment, replies.length) }}
          </button>
          <p v-if="state.replies[comment.id]?.problem" class="error" role="alert">{{ state.replies[comment.id]!.problem }}</p>
        </li>
      </ul>
      <p v-if="state.loading" class="meta" role="status">Loading comments…</p>
      <template v-else-if="state.problem">
        <p class="error" role="alert">{{ state.problem }}</p>
        <button @click="load">Try again</button>
      </template>
      <p v-else-if="!threads.length" class="meta">No comments, or they are turned off for this video.</p>
      <div v-else-if="state.next" class="tabbar">
        <button class="load" @click="load">Show more</button>
      </div>
    </template>
  </section>
</template>

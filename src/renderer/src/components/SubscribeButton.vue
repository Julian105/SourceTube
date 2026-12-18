<script setup lang="ts">
import { computed, ref } from 'vue'
import { channelById, errorText } from '../store'
import ConfirmButton from './ConfirmButton.vue'

const props = defineProps<{ id: string; name: string }>()
const subscribed = computed(() => channelById.value.has(props.id))
const problem = ref('')

async function act(action: () => Promise<void>): Promise<void> {
  problem.value = ''
  try {
    await action()
  } catch (error) {
    problem.value = errorText(error)
  }
}
const subscribe = (): Promise<void> => act(() => window.api.subscribe(props.id, props.name))
const unsubscribe = (): Promise<void> => act(() => window.api.unsubscribe(props.id))
</script>

<template>
  <ConfirmButton v-if="subscribed" label="Unsubscribe" question="Unsubscribe? Downloaded videos stay." confirm="Unsubscribe" @confirm="unsubscribe" />
  <button v-else class="primary" @click="subscribe">Subscribe</button>
  <p v-if="problem" class="error" role="alert">{{ problem }}</p>
</template>

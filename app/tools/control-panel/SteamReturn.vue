<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { replaceAddress } from '../../lib/page'
import { useQuery } from '../../reference/lists/query'
import { deliverAnswer } from '../server/steam'
import Notice from './ui/Notice.vue'

/** Where Steam sends its window back to. It hands the answer to the panel and closes. */
const state = ref<'working' | 'done' | 'lost'>('working')

let timer: ReturnType<typeof setTimeout> | undefined
let isDelivered = false

// The address of a prerendered page has no query while the page starts, so the answer can come after mounting.
useQuery((params) => {
  if (isDelivered || !params.has('openid.mode')) return
  isDelivered = true
  const answer = location.search.slice(1)
  // It only works once and only for this browser, but there's no reason to keep it in the history.
  replaceAddress(location.pathname)
  waitOrGiveUp()
  deliverAnswer(answer, () => {
    clearTimeout(timer)
    state.value = 'done'
    window.close()
  })
})

function waitOrGiveUp() {
  clearTimeout(timer)
  timer = setTimeout(() => (state.value = 'lost'), 3000)
}

onMounted(() => {
  if (!isDelivered) waitOrGiveUp()
})
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <Notice v-if="state === 'working'" title="Signing in" is-loading />
  <Notice v-else-if="state === 'done'" title="Steam knows you" text="Go on in the window with the Control Panel. You can close this one." />
  <Notice v-else title="The Control Panel isn’t open anymore" text="The window that asked Steam is gone, so sign in again from there.">
    <a class="button primary" href="/tools/control-panel/">Open the Control Panel</a>
  </Notice>
</template>

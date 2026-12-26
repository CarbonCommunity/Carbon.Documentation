<script setup lang="ts">
import { nextTick, ref, shallowRef } from 'vue'
import type { ScreenSource } from '@/tools/map-editor/model/desktop'
import { desktop } from './tool'

/** Asks which window or screen a tool may show. */
const sources = shallowRef<ScreenSource[]>([])
const dialog = ref<HTMLDialogElement>()
let answer: ((id: string | null) => void) | null = null

desktop.onPickScreen((list, pick) => {
  answer?.(null)
  // The game is what people look for.
  const isGame = (x: ScreenSource) => /^rust\b/i.test(x.name)
  sources.value = [...list].sort((a, b) => Number(isGame(b)) - Number(isGame(a)))
  answer = pick
  void nextTick(() => dialog.value?.open || dialog.value?.showModal())
})

function finish(id: string | null) {
  answer?.(id)
  answer = null
  if (dialog.value?.open) dialog.value.close()
  sources.value = []
}
</script>

<template>
  <dialog ref="dialog" class="screens" aria-labelledby="screens-title" @close="finish(null)" @click.self="finish(null)">
    <header>
      <h2 id="screens-title">What do you want to show?</h2>
      <button type="button" class="button small quiet" @click="finish(null)">Cancel</button>
    </header>
    <p v-if="!sources.length">Windows didn’t say what is open. Close this and try again.</p>
    <ul>
      <li v-for="x in sources" :key="x.id">
        <button type="button" @click="finish(x.id)"><span><img v-if="x.picture" :src="x.picture" alt="" /></span>{{ x.name }}</button>
      </li>
    </ul>
  </dialog>
</template>

<style scoped>
.screens {
  width: min(820px, calc(100vw - 48px));
  max-height: calc(100dvh - 48px);
  padding: 0;
  border: 1px solid var(--line-strong);
  background: var(--surface);
  color: var(--text);
  font-size: 13.5px;
}

.screens::backdrop {
  background: rgb(0 0 0 / 0.6);
}

header {
  position: sticky;
  top: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  background: var(--surface);
}

h2 {
  font-size: 16px;
}

p {
  padding: 0 14px 14px;
  color: var(--muted);
}

ul {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 6px;
  padding: 0 14px 14px;
  list-style: none;
}

li button {
  display: block;
  width: 100%;
  padding: 6px;
  overflow: hidden;
  background: var(--raised);
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}

li button:hover {
  box-shadow: inset 0 0 0 1px var(--ember);
}

li span {
  display: grid;
  place-items: center;
  height: 118px;
  margin-bottom: 5px;
  background: var(--bg-sunken);
}

img {
  max-height: 118px;
}
</style>

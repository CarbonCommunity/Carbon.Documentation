<script setup lang="ts">
import { SendHorizontal } from '@lucide/vue'
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue'
import { MAX_TEXT, type SharedMap } from '../share/shared-map'
import { colorOf } from '../share/colors'

const { shared } = defineProps<{ shared: SharedMap }>()
const { chat, people, me } = shared

const text = ref('')
const isAlone = computed(() => people.value.length < 2)
const list = useTemplateRef('list')

function send() {
  if (isAlone.value || !text.value.trim()) return
  shared.say(text.value)
  text.value = ''
}

const toEnd = () => list.value?.scrollTo({ top: list.value.scrollHeight })
onMounted(toEnd)
/** Who has scrolled up to read stays there, unless they write something themselves. */
watch(chat, async (lines) => {
  const box = list.value
  const isAtEnd = !box || box.scrollHeight - box.scrollTop - box.clientHeight < 24
  await nextTick()
  if (isAtEnd || lines.at(-1)?.from === me.value) toEnd()
})
</script>

<template>
  <section>
    <h3>Chat</h3>
    <ol v-if="chat.length" ref="list" role="log" aria-label="Chat" tabindex="0">
      <li v-for="x in chat" :key="x.key" :title="x.time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })"><b :style="{ color: colorOf(x.from) }">{{ x.name }}</b> {{ x.text }}</li>
    </ol>
    <form @submit.prevent="send">
      <input v-model="text" class="field" type="text" :maxlength="MAX_TEXT" :disabled="isAlone" :placeholder="isAlone ? 'Once someone has joined' : 'Write to everyone'" aria-label="Message" autocomplete="off" />
      <button type="submit" class="button" :disabled="isAlone || !text.trim()" aria-label="Send" title="Send (Enter)"><SendHorizontal /></button>
    </form>
  </section>
</template>

<style scoped>
ol {
  overflow: hidden auto;
  max-height: 200px;
  margin: 0;
  padding: 5px 7px;
  background: var(--well);
  list-style: none;
  scrollbar-width: thin;
  scrollbar-color: #55584d transparent;
}

ol:focus-visible {
  outline: 1px solid var(--ember);
  outline-offset: -1px;
}

li {
  font-size: 12.5px;
  line-height: 1.4;
  overflow-wrap: anywhere;
  user-select: text;
}

li + li {
  margin-top: 3px;
}

li b {
  margin-right: 3px;
  font-weight: 650;
}

form {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 5px;
}
</style>

<script setup lang="ts">
import { ArrowRight } from '@lucide/vue'
import { computed } from 'vue'
import { CHAT_CHANNELS } from '../../../server/calls'
import { clock } from '../../format'
import { usePanel } from '../../panel'
import RustText from '../../ui/RustText.vue'
import { useChatSender } from '../../use-chat-sender'

const { entry, session, can, open } = usePanel()
const { text, isSending, send } = useChatSender()

const MAX_SHOWN = 40

/** The newest first: the list is upside down, which keeps it at its end. Channels hidden under Chat are hidden here too. */
const messages = computed(() => {
  const hidden = entry.saved.ChatHiddenChannels
  return session.chat.value.filter((x) => !hidden.includes(CHAT_CHANNELS[x.channel] ? x.channel : -1)).slice(-MAX_SHOWN).reverse()
})
</script>

<template>
  <section class="card" aria-labelledby="chat">
    <header>
      <h3 id="chat">Chat</h3>
      <button type="button" class="more" @click="open('chat')">Whole chat<ArrowRight :size="14" /></button>
    </header>
    <ul v-if="messages.length" class="list messages" tabindex="0" aria-labelledby="chat">
      <li v-for="x in messages" :key="x.id">
        <time class="numbers">{{ clock(x.time).slice(0, 5) }}</time>
        <p>
          <span v-if="x.channel !== 0" class="muted">[{{ CHAT_CHANNELS[x.channel] ?? 'Other' }}] </span><b :style="{ color: x.color }">{{ x.username }}</b>{{ ' ' }}<RustText :text="x.message" />
        </p>
      </li>
    </ul>
    <p v-else class="empty">{{ can('chat_view') ? 'Nobody has said anything.' : 'Your account can’t read the chat.' }}</p>
    <form v-if="can('chat_input')" @submit.prevent="send">
      <input v-model="text" class="field" placeholder="Message to everyone" aria-label="Message to everyone" autocomplete="off" />
      <button type="submit" class="button small" :disabled="!text.trim() || isSending">{{ isSending ? 'Sending' : 'Send' }}</button>
    </form>
  </section>
</template>

<style scoped>
.messages {
  display: flex;
  flex-direction: column-reverse;
  padding-bottom: 6px;
}

.messages:focus-visible {
  outline-offset: -2px;
}

li {
  display: grid;
  flex: none;
  grid-template-columns: 38px minmax(0, 1fr);
  gap: 6px;
  padding: 2px 12px;
  overflow-wrap: anywhere;
}

/* Few messages start at the top. */
li:first-child {
  margin-bottom: auto;
}

time {
  color: var(--faint);
}

b {
  font-weight: 620;
}

form {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 6px;
  padding: 8px 12px;
  border-top: 1px solid var(--line);
}

form .button {
  min-height: 28px;
}
</style>

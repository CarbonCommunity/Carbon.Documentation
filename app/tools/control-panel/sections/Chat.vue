<script setup lang="ts">
import { ArrowDown } from '@lucide/vue'
import { computed, ref, useTemplateRef } from 'vue'
import { CHAT_CHANNELS, chatInput, chatTail } from '../../server/calls'
import { clock, number } from '../format'
import { usePanel } from '../panel'
import type { ChatEntry } from '../session'
import { change, messageOf, toast } from '../toasts'
import Notice from '../ui/Notice.vue'
import RustText from '../ui/RustText.vue'
import VirtualList from '../ui/VirtualList.vue'

const { entry, session, can, open } = usePanel()
const list = useTemplateRef('list')
const search = ref('')
const text = ref('')
const isSending = ref(false)

/** Channels newer than the list here share one number. */
const OTHER = -1
const channelOf = (message: ChatEntry) => (CHAT_CHANNELS[message.channel] ? message.channel : OTHER)
const channelName = (channel: number) => CHAT_CHANNELS[channel] ?? 'Other'
const CHANNEL_COLORS: Record<string, string> = { Team: 'good', Server: 'ember', Clan: 'warn' }

const hidden = computed(() => new Set(entry.saved.ChatHiddenChannels))
/** The channels with messages. Hidden ones stay, so they can always be switched back on. */
const channels = computed(() => {
  const counts = new Map(entry.saved.ChatHiddenChannels.map((x) => [x, 0]))
  for (const message of session.chat.value) counts.set(channelOf(message), (counts.get(channelOf(message)) ?? 0) + 1)
  const order = (channel: number) => (channel === OTHER ? Infinity : channel)
  return [...counts].map(([id, count]) => ({ id, count })).sort((a, b) => order(a.id) - order(b.id))
})
function toggle(channel: number) {
  const list = entry.saved.ChatHiddenChannels
  entry.saved.ChatHiddenChannels = list.includes(channel) ? list.filter((x) => x !== channel) : [...list, channel]
}

const messages = computed(() => {
  const needle = search.value.trim().toLowerCase()
  if (!needle && !hidden.value.size) return session.chat.value
  return session.chat.value.filter((x) => !hidden.value.has(channelOf(x)) && (!needle || x.message.toLowerCase().includes(needle) || x.username.toLowerCase().includes(needle)))
})
/** Carbon can cut longer messages off without a word. */
const SAFE_LENGTH = 256
const isPerson = (message: ChatEntry) => message.userId.length === 17

async function send() {
  const message = text.value.trim()
  if (!message) return
  const { ChatUsername: username, ChatColor: color, ChatUserId: userId } = entry.saved
  const write = () => chatInput(session.link, { username, color, userId, message })
  isSending.value = true
  try {
    if (!can('chat_view')) {
      write()
      toast('info', 'Sent. Your account can’t read the chat, so there’s no way to see it arrive.')
      text.value = ''
      return
    }
    // The server doesn't repeat messages sent from here, so the history shows whether it took it.
    const last = Math.max(0, ...session.chat.value.map((x) => x.time))
    const isSent = await change({
      write,
      check: async () => (await chatTail(session.link, 20)).some((x) => x.time >= last && [message, message.slice(0, SAFE_LENGTH).trim()].includes(x.message.trim())),
      done: 'Message sent',
      failed: 'The message didn’t show up in the server’s chat.',
    })
    if (!isSent) return
    text.value = ''
    await session.refreshChat()
    list.value?.toEnd()
  } catch (error) {
    toast('bad', messageOf(error))
  } finally {
    isSending.value = false
  }
}
</script>

<template>
  <div class="section">
    <div class="toolbar">
      <input v-model="search" type="search" class="field" placeholder="Find a message or a name" aria-label="Find a message or a name" />
      <div v-if="can('chat_view') && channels.length" class="channels" role="group" aria-label="Channels to show">
        <label v-for="{ id, count } in channels" :key="id" :class="{ off: hidden.has(id) }">
          <input type="checkbox" :checked="!hidden.has(id)" @change="toggle(id)" />{{ channelName(id) }} <span class="numbers">{{ number(count) }}</span>
        </label>
      </div>
    </div>

    <div class="output">
      <VirtualList v-if="messages.length" ref="list" :items="messages" :row-height="25" label="Chat" follows-end>
        <template #default="{ item }">
          <p class="message">
            <time class="numbers">{{ clock(item.time) }}</time>
            <span><span class="tag" :class="CHANNEL_COLORS[channelName(item.channel)]">{{ channelName(item.channel) }}</span></span>
            <span>
              <button v-if="isPerson(item) && can('players_view')" type="button" class="name" :style="{ color: item.color }" @click="open('players', item.userId)">{{ item.username }}</button>
              <b v-else class="name" :style="{ color: item.color }">{{ item.username }}</b>
              {{ ' ' }}<RustText :text="item.message" />
            </span>
          </p>
        </template>
      </VirtualList>
      <Notice v-else-if="!can('chat_view')" title="Your account can’t read the chat" text="It can still send messages to the players." />
      <Notice v-else-if="search.trim()" title="No messages match" />
      <Notice v-else-if="session.chat.value.length" title="These channels are hidden"><button type="button" class="button" @click="entry.saved.ChatHiddenChannels = []">Show all channels</button></Notice>
      <Notice v-else title="Nobody has said anything" text="Messages from players show up here." />
      <button v-if="messages.length && list && !list.isAtEnd" type="button" class="button small jump" @click="list.toEnd()"><ArrowDown :size="15" />Newest</button>
    </div>

    <form v-if="can('chat_input')" class="entry" @submit.prevent="send">
      <input v-model="text" class="field" placeholder="Message to everyone" aria-label="Message to everyone" autocomplete="off" />
      <button type="submit" class="button small primary" :disabled="!text.trim() || isSending">{{ isSending ? 'Sending' : 'Send' }}</button>
      <p class="small-text">
        <template v-if="entry.saved.Bridge">
          Sent as <b :style="{ color: entry.saved.ChatColor }">{{ entry.saved.ChatUsername }}</b
          >. <button type="button" class="link" @click="open('settings')">Change</button>
        </template>
        <template v-else>WebRCON always sends as SERVER.</template>
        <span v-if="text.length > SAFE_LENGTH" role="status">{{ ' ' }}{{ text.length }} characters. Some Carbon versions cut off after {{ SAFE_LENGTH }}.</span>
      </p>
    </form>
  </div>
</template>

<style scoped>
.channels {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 12px;
  margin-left: 6px;
}

.channels label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  cursor: pointer;
}

.channels input {
  accent-color: var(--ember);
}

.channels .numbers,
.channels .off {
  color: var(--faint);
}

.output {
  position: relative;
  display: grid;
  min-height: 0;
}

.output :deep(.virtual) {
  padding: 6px 0;
}

.message {
  display: grid;
  grid-template-columns: 66px 74px minmax(0, 1fr);
  padding: 4px 12px;
  overflow-wrap: anywhere;
}

time {
  color: var(--faint);
  font-size: 12.5px;
  line-height: 22px;
}

.name {
  font-weight: 620;
}

button.name:hover {
  text-decoration: underline;
}

.jump {
  position: absolute;
  right: 20px;
  bottom: 14px;
}

.entry {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 6px 6px;
  padding: 8px 12px;
  border-top: 1px solid var(--line);
}

.entry .button {
  min-height: 28px;
}

.entry p {
  grid-column: 1 / -1;
}

@media (max-width: 800px) {
  .channels {
    gap: 0 18px;
    margin-left: 2px;
  }

  .channels label {
    min-height: 32px;
  }

  .channels input {
    width: 18px;
    height: 18px;
  }

  /* One text, so a message has the whole width. */
  .message {
    display: block;
    padding: 5px 14px;
    line-height: 1.45;
  }

  .message > * {
    margin-right: 7px;
  }

  time {
    font-size: 12px;
  }

  .entry {
    padding: 8px 12px;
  }

  .entry .button {
    min-height: 40px;
  }
}
</style>

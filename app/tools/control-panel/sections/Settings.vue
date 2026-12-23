<script setup lang="ts">
import { computed } from 'vue'
import { PERMISSIONS } from '../../server/calls'
import GameFolder from '../GameFolder.vue'
import ServerSettings from '../ServerSettings.vue'
import { bytes, number } from '../format'
import { usePanel } from '../panel'
import { WHAT } from '../rights'
import { signOutHere } from '../sign-out'

const { entry, session, detail, can } = usePanel()
const account = computed(() => session.link.account?.value)
const traffic = computed(() => session.link.traffic)

/** The game takes any color its text tags know. The picker only does six digits. */
const color = computed({
  get: () => {
    const short = /^#([\da-f])([\da-f])([\da-f])$/i.exec(entry.saved.ChatColor)
    if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`
    return /^#[\da-f]{6}$/i.test(entry.saved.ChatColor) ? entry.saved.ChatColor : '#aaff55'
  },
  set: (value) => (entry.saved.ChatColor = value),
})
</script>

<template>
  <div class="scroll settings">
    <div class="column">
      <p v-if="entry.isDemo" class="block muted">This is the demo server. It lives in this tab and nothing about it is saved.</p>
      <ServerSettings :entry="entry" />

      <section v-if="can('chat_input') && entry.saved.Bridge" class="block" aria-labelledby="identity">
        <h3 id="identity">How you show up in the chat</h3>
        <div class="identity">
          <label class="labeled">Name<input v-model="entry.saved.ChatUsername" class="field" maxlength="60" /></label>
          <label class="labeled">Color<input v-model="color" class="field color" type="color" /></label>
          <label class="labeled">Steam ID for the picture<input v-model.trim="entry.saved.ChatUserId" class="field" inputmode="numeric" placeholder="0" /></label>
        </div>
        <p class="preview">
          <b :style="{ color: entry.saved.ChatColor }">{{ entry.saved.ChatUsername }}</b
          >: Restarting in five minutes
        </p>
      </section>

      <GameFolder :is-wanted="detail === 'files'" />

      <section class="block" aria-labelledby="account">
        <h3 id="account">What your account may do</h3>
        <p v-if="account" class="who">
          <span>Signed in as <b>{{ account.name }}</b> <span class="muted numbers">{{ account.steamId }}</span></span>
          <button v-if="!entry.isDemo" type="button" class="button small" @click="signOutHere(entry)">Sign out</button>
        </p>
        <ul>
          <li v-for="name in PERMISSIONS" :key="name" :class="{ no: !can(name) }">
            {{ WHAT[name] }}<span class="tag" :class="can(name) ? 'good' : ''">{{ can(name) ? 'Yes' : 'No' }}</span>
          </li>
        </ul>
        <p v-if="account?.isOwner" class="small-text">You’re the owner. What others may do is under <b>Accounts</b>.</p>
        <p v-else-if="account" class="small-text">The owner of the server decides this.</p>
        <p v-else-if="entry.saved.Bridge" class="small-text">You’re connected with a password. Its rights are under <code>WebAccounts</code> in <code>carbon/config.webpanel.json</code>. To use Steam instead, get an account from the owner and turn the password off above. That needs an up-to-date Carbon.</p>
        <p v-else class="small-text">This is all WebRCON can do.</p>
      </section>

      <section class="block" aria-labelledby="traffic">
        <h3 id="traffic">Data used since you opened the page</h3>
        <dl class="facts numbers">
          <dt>Received</dt>
          <dd>{{ bytes(traffic.received) }} in {{ number(traffic.messagesReceived) }} messages</dd>
          <dt>Sent</dt>
          <dd>{{ bytes(traffic.sent) }} in {{ number(traffic.messagesSent) }} messages</dd>
        </dl>
      </section>

      <section class="block keys" aria-labelledby="keys">
        <h3 id="keys">Keyboard</h3>
        <p class="muted"><kbd>Alt</kbd> + <kbd>1</kbd> to <kbd>0</kbd> opens a section. <kbd>Esc</kbd> closes details. <kbd>Up</kbd> in the console brings back earlier commands.</p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.settings {
  height: 100%;
}

.column {
  max-width: 660px;
}

.identity {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 64px minmax(0, 1fr);
  gap: 12px;
}

.color {
  padding: 3px;
}

.who {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
}

.preview {
  margin-top: 14px;
}

ul {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 4px 32px;
  margin-bottom: 14px;
  padding: 0;
  list-style: none;
}

li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 28px;
}

.no {
  color: var(--faint);
}

.keys {
  border: 0;
}

@media (max-width: 700px) {
  .identity {
    grid-template-columns: minmax(0, 1fr) 64px;
  }

  .identity > :last-child {
    grid-column: 1 / -1;
  }
}
</style>

<script setup lang="ts">
import { Check, Copy } from '@lucide/vue'
import { onBeforeUnmount, ref } from 'vue'
import { type SharedMap, steamIdIn } from '../share/shared-map'
import { colorOf } from '../share/colors'
import ChatBox from './ChatBox.vue'
import JoinField from './JoinField.vue'

const { shared } = defineProps<{ shared: SharedMap }>()
const emit = defineEmits<{ start: []; join: [token: string]; find: [id: number] }>()
const { role, isReachable, isStarting, people, me, link, problem, name, steamId } = shared

const isWrong = ref(false)
function setSteamId(event: Event) {
  const field = event.target as HTMLInputElement
  const found = steamIdIn(field.value)
  isWrong.value = !!field.value.trim() && !found
  if (isWrong.value) return
  steamId.value = field.value = found ?? ''
}

const isCopied = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
async function copy(event: Event) {
  const field = (event.currentTarget as HTMLElement).closest('section')?.querySelector('input')
  try {
    await navigator.clipboard.writeText(link.value)
    isCopied.value = true
    clearTimeout(timer)
    timer = setTimeout(() => (isCopied.value = false), 2000)
  } catch {
    // Not allowed here. Selected, it can be copied by hand.
    field?.select()
  }
}
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <div class="panel-body">
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
    <label class="named">Your name <input :value="name" class="field" type="text" maxlength="32" placeholder="Shown to the others" autocomplete="off" @change="name = ($event.target as HTMLInputElement).value.trim()" /></label>
    <label class="named">Steam ID <input :value="steamId" class="field" type="text" placeholder="7656119…" autocomplete="off" spellcheck="false" title="17 digits, or the address of your Steam profile. The others see your player with the face the game gives you" @change="setSteamId" /></label>
    <p v-if="isWrong" class="problem" role="alert">A Steam ID has 17 digits and starts with 7656119. It’s in Steam under Account details.</p>
    <template v-if="role === 'none'">
      <section>
        <h3>Share this map</h3>
        <p class="note">Others open your link and edit this map with you. It goes straight from your computer to theirs, so keep this page open while they work.</p>
        <button type="button" class="button primary" :disabled="isStarting" @click="emit('start')">{{ isStarting ? 'Making a link' : 'Make an invite link' }}</button>
      </section>
      <section>
        <h3>Join someone</h3>
        <JoinField @join="(token) => emit('join', token)" />
      </section>
    </template>
    <template v-else>
      <section v-if="role === 'host'">
        <h3>Invite link</h3>
        <div class="link"><input class="field" type="text" readonly :value="link" aria-label="Invite link" @focus="($event.target as HTMLInputElement).select()" /><button type="button" class="button" @click="copy"><component :is="isCopied ? Check : Copy" /> {{ isCopied ? 'Copied' : 'Copy' }}</button></div>
        <p v-if="!isReachable" class="problem" role="status">New people can’t join right now. Whoever is here already isn’t affected.</p>
        <p v-else class="note">Whoever has it can change the map and sees your IP address. It works until you stop sharing or close this page.</p>
      </section>
      <section>
        <h3>Here now</h3>
        <ul>
          <li v-for="x in people" :key="x.id" :style="{ '--who': colorOf(x.id) }"><button v-if="x.id !== me" type="button" class="go" :title="`Go to ${x.name}`" @click="emit('find', x.id)">{{ x.name }}</button><template v-else>{{ x.name }}</template> <small v-if="x.id === me">you</small><small v-if="x.id === 0 && me !== 0">host</small></li>
        </ul>
        <p v-if="role === 'host' && people.length < 2" class="note">Nobody has joined yet.</p>
        <p v-if="role === 'guest'" class="note">Save the map whenever you want a file of your own. You keep a copy when you leave.</p>
        <button type="button" class="button danger" @click="shared.leave()">{{ role === 'host' ? 'Stop sharing' : 'Leave' }}</button>
      </section>
      <ChatBox :shared="shared" />
    </template>
  </div>
</template>

<style scoped>
.link {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 5px;
}

ul {
  display: grid;
  gap: 3px;
  margin: 0;
  padding: 0;
  list-style: none;
}

li::before {
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-right: 7px;
  background: var(--who);
  content: '';
}

li .go {
  text-decoration: underline;
}

li small {
  margin-left: 4px;
  color: var(--faint);
}
</style>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { noPermissions, saveAccount, setAccountGroups, type Account, type AccountGroup, type Permission } from '../server/calls'
import { usePanel } from './panel'
import RightsPicker from './RightsPicker.vue'
import { areasOf, rightsFrom } from './rights'
import { messageOf, toast } from './toasts'
import Modal from './ui/Modal.vue'

/** Adds an account, or changes the one it gets. Groups are null on servers that have none yet. */
const props = defineProps<{ account: Account | null; known: Account[]; groups: AccountGroup[] | null; available: Permission[] }>()
const emit = defineEmits<{ saved: []; close: [] }>()
const { session } = usePanel()

/** It still has a password, and a Steam ID takes its place. */
const isReplacing = props.account !== null && !props.account.steamId

const steamText = ref(props.account?.steamId ?? '')
const name = ref(props.account?.name ?? '')
const rights = ref(props.account ? { ...props.account.permissions } : noPermissions())
const inGroups = ref([...(props.account?.groups ?? [])])
const from = computed(() => rightsFrom(inGroups.value, props.groups ?? []))
const problem = ref('')
const isSaving = ref(false)

/** People paste the link to a profile too. */
const steamId = computed(() => /(?<!\d)7656119\d{10}(?!\d)/.exec(steamText.value)?.[0] ?? '')
/** Those who are on the server, to pick from. */
const players = computed(() => session.data.players?.online ?? [])
if (session.can('players_view') && !session.data.players) void session.refreshPlayers().catch(() => {})

const count = computed(() => props.available.filter((x) => rights.value[x] || from.value[x]).length)

async function save() {
  problem.value = ''
  if (!steamId.value) {
    problem.value = 'That isn’t a Steam ID. It has 17 digits and starts with 7656119. A link with a custom name doesn’t have it.'
    return
  }
  if (!props.account?.steamId && props.known.some((x) => x.steamId === steamId.value)) {
    problem.value = 'There is an account with this Steam ID already.'
    return
  }
  isSaving.value = true
  try {
    await saveAccount(session.link, { steamId: steamId.value, name: name.value.trim(), permissions: rights.value }, props.available, isReplacing ? props.account!.name : undefined)
    if (props.groups) await setAccountGroups(session.link, steamId.value, inGroups.value)
    toast('good', `Saved ${name.value.trim() || steamId.value}`)
    emit('saved')
  } catch (error) {
    problem.value = messageOf(error)
  }
  isSaving.value = false
}
</script>

<template>
  <Modal is-wide :title="isReplacing ? `Move ${account!.name} to Steam` : account ? `Change ${account.name}` : 'Add a person'" @close="emit('close')">
    <form @submit.prevent="save">
      <div class="person">
        <label class="labeled">
          Steam ID or link to the profile
          <input v-model.trim="steamText" class="field" required :disabled="!!account?.steamId" list="account-players" placeholder="7656119…" autocomplete="off" spellcheck="false" />
        </label>
        <datalist id="account-players"><option v-for="x in players" :key="String(x.steamId)" :value="String(x.steamId)">{{ x.name }}</option></datalist>
        <label class="labeled">Name<input v-model="name" class="field" maxlength="60" placeholder="Only for you to know who it is" autocomplete="off" /></label>
      </div>
      <p v-if="isReplacing" class="warning" role="status">Their password stops working when you save. From then on they sign in with Steam.</p>

      <div v-if="groups?.length" class="groups" role="group" aria-labelledby="account-groups">
        <h3 id="account-groups">Groups</h3>
        <label v-for="group in groups" :key="group.name" class="check" :title="areasOf(group.permissions).join(', ') || 'No rights'"><input v-model="inGroups" type="checkbox" :value="group.name" /> <span>{{ group.name }}</span></label>
      </div>
      <RightsPicker v-model="rights" :title="groups?.length ? 'Rights besides the groups' : 'What they may do'" :from="from" :available="available">
        <p v-if="inGroups.length" class="given small-text">What the groups allow is ticked already. Change that in the group.</p>
      </RightsPicker>

      <footer>
        <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
        <p v-else class="small-text numbers">{{ count }} of {{ available.length }} rights</p>
        <button type="button" class="button quiet" @click="emit('close')">Cancel</button>
        <button type="submit" class="button primary" :disabled="isSaving">{{ isSaving ? 'Saving' : 'Save' }}</button>
      </footer>
    </form>
  </Modal>
</template>

<style scoped>
.person {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(260px, 100%), 1fr));
  gap: 14px 16px;
}

.groups {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 20px;
  margin-top: 20px;
}

h3 {
  width: 100%;
  font-size: 15px;
}

.given {
  margin-bottom: 10px;
}

.warning {
  margin-top: 14px;
  padding-left: 14px;
  border-left: 2px solid var(--warn);
  font-size: 14.5px;
}

/* Stays in view when the dialog is taller than the screen. */
footer {
  position: sticky;
  bottom: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 14px -24px -24px;
  padding: 14px 24px;
  border-top: 1px solid var(--line);
  background: var(--surface);
}

footer p {
  flex: 1;
  min-width: 0;
}

.problem {
  color: var(--bad);
  font-size: 14px;
}
</style>

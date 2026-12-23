<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { PERMISSIONS, saveAccount, type Account, type AccountPermissions } from '../server/calls'
import { usePanel } from './panel'
import { FULL_CONTROL, GROUPS, WHAT } from './rights'
import { messageOf, toast } from './toasts'
import Modal from './ui/Modal.vue'

/** Adds an account, or changes the one it gets. */
const props = defineProps<{ account: Account | null; known: Account[] }>()
const emit = defineEmits<{ saved: []; close: [] }>()
const { session } = usePanel()

/** It still has a password, and a Steam ID takes its place. */
const isReplacing = props.account !== null && !props.account.steamId

const steamText = ref(props.account?.steamId ?? '')
const name = ref(props.account?.name ?? '')
const rights = reactive<AccountPermissions>(props.account ? { ...props.account.permissions } : (Object.fromEntries(PERMISSIONS.map((x) => [x, false])) as AccountPermissions))
const problem = ref('')
const isSaving = ref(false)

/** People paste the link to a profile too. */
const steamId = computed(() => /(?<!\d)7656119\d{10}(?!\d)/.exec(steamText.value)?.[0] ?? '')
/** Those who are on the server, to pick from. */
const players = computed(() => session.data.players?.online ?? [])
if (session.can('players_view') && !session.data.players) void session.refreshPlayers().catch(() => {})

const hasFullControl = computed(() => FULL_CONTROL.some((x) => rights[x]))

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
    await saveAccount(session.link, { steamId: steamId.value, name: name.value.trim(), permissions: rights }, isReplacing ? props.account!.name : undefined)
    toast('good', `Saved ${name.value.trim() || steamId.value}`)
    emit('saved')
  } catch (error) {
    problem.value = messageOf(error)
  }
  isSaving.value = false
}
</script>

<template>
  <Modal :title="isReplacing ? `Move ${account!.name} to Steam` : account ? `Change ${account.name}` : 'Add an account'" @close="emit('close')">
    <form @submit.prevent="save">
      <label class="labeled">
        Steam ID or link to the profile
        <input v-model.trim="steamText" class="field" required :disabled="!!account?.steamId" list="account-players" placeholder="7656119…" autocomplete="off" spellcheck="false" />
      </label>
      <datalist id="account-players"><option v-for="x in players" :key="String(x.steamId)" :value="String(x.steamId)">{{ x.name }}</option></datalist>
      <label class="labeled">Name<input v-model="name" class="field" maxlength="60" placeholder="Only for you to know who it is" autocomplete="off" /></label>
      <fieldset v-for="group in GROUPS" :key="group.label">
        <legend>{{ group.label }}</legend>
        <label v-for="right in group.names" :key="right" class="check"><input v-model="rights[right]" type="checkbox" /> <span>{{ WHAT[right] }}</span></label>
      </fieldset>
      <p v-if="isReplacing" class="warning" role="status">Their password stops working when you save. From then on they sign in with Steam.</p>
      <p v-if="hasFullControl" class="warning" role="status">Running commands, loading plugins and changing permissions each amount to full control of the server. Only give them to people you trust with all of it.</p>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <button type="submit" class="button primary" :disabled="isSaving">Save</button>
    </form>
  </Modal>
</template>

<style scoped>
form {
  display: grid;
  gap: 14px;
}

fieldset {
  display: grid;
  gap: 4px;
  margin: 0;
  padding: 0;
  border: 0;
}

legend {
  margin-bottom: 4px;
  font-size: 13.5px;
  font-weight: 540;
}

.warning {
  padding-left: 14px;
  border-left: 2px solid var(--warn);
  font-size: 14.5px;
}

.problem {
  color: var(--bad);
}

.button {
  justify-self: end;
}
</style>

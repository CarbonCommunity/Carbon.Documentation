<script setup lang="ts">
import { ShieldAlert } from '@lucide/vue'
import { computed, reactive, ref } from 'vue'
import { PERMISSIONS, saveAccount, type Account, type AccountPermissions, type Permission } from '../server/calls'
import { usePanel } from './panel'
import { FULL_CONTROL, GROUPS, PRESETS, WHAT } from './rights'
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

const count = computed(() => PERMISSIONS.filter((x) => rights[x]).length)
const isPreset = (names: Permission[]) => PERMISSIONS.every((x) => rights[x] === names.includes(x))
const usePreset = (names: Permission[]) => PERMISSIONS.forEach((x) => (rights[x] = names.includes(x)))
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
  <Modal is-wide :title="isReplacing ? `Move ${account!.name} to Steam` : account ? `Change ${account.name}` : 'Add an account'" @close="emit('close')">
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

      <div class="start">
        <h3>What they may do</h3>
        <div class="segments" role="group" aria-label="Start from">
          <button v-for="preset in PRESETS" :key="preset.label" type="button" :title="preset.what" :aria-pressed="isPreset(preset.rights)" @click="usePreset(preset.rights)">{{ preset.label }}</button>
        </div>
      </div>
      <div class="rights">
        <div v-for="(group, i) in GROUPS" :key="group.label" class="choices" role="group" :aria-labelledby="`rights-${i}`">
          <span :id="`rights-${i}`" class="choices-name">{{ group.label }}</span>
          <div class="choices-list">
            <label v-for="(text, right) in group.rights" :key="right" class="check" :title="WHAT[right]">
              <input v-model="rights[right]" type="checkbox" />
              <span>{{ text }}<ShieldAlert v-if="FULL_CONTROL.includes(right)" class="full" :size="14" role="img" aria-label="Full control" /></span>
            </label>
          </div>
        </div>
      </div>
      <p class="note small-text" :class="{ active: hasFullControl }"><ShieldAlert class="full" :size="15" aria-hidden="true" /> Each of these amounts to full control of the server. Only give them to people you trust with all of it.</p>

      <footer>
        <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
        <p v-else class="small-text numbers">{{ count }} of {{ PERMISSIONS.length }} rights</p>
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

.start {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  margin: 22px 0 10px;
}

h3 {
  font-size: 15px;
}

.rights {
  --choices-name: 140px;
  --choice: 150px;

  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--bg-sunken);
}

.rights .choices {
  padding: 6px 8px 6px 14px;
}

.rights .choices:last-child {
  border: 0;
}

.full {
  display: inline-block;
  flex: none;
  color: var(--warn);
  vertical-align: -2px;
}

.check .full {
  margin-left: 5px;
}

.note {
  display: flex;
  gap: 8px;
  margin-top: 10px;
}

.note .full {
  margin-top: 2px;
}

.note.active {
  color: var(--text);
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

@media (max-width: 700px) {
  .start .segments {
    width: 100%;
  }

  .start .segments button {
    flex: auto;
    padding-inline: 6px;
  }
}
</style>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { noPermissions, saveGroup, type Account, type AccountGroup, type Permission } from '../server/calls'
import { plural } from './format'
import { usePanel } from './panel'
import RightsPicker from './RightsPicker.vue'
import { countOf } from './rights'
import { messageOf, toast } from './toasts'
import Modal from './ui/Modal.vue'

/** Adds a group, or changes the one it gets. */
const props = defineProps<{ group: AccountGroup | null; accounts: Account[]; available: Permission[] }>()
const emit = defineEmits<{ saved: []; close: [] }>()
const { session } = usePanel()

/** The owner can do everything anyway, and the ones with a password can't be in a group. */
const staff = computed(() => props.accounts.filter((x) => x.steamId && !x.isOwner))

const name = ref(props.group?.name ?? '')
const rights = ref(props.group ? { ...props.group.permissions } : noPermissions())
const members = ref(staff.value.filter((x) => props.group && x.groups.includes(props.group.name)).map((x) => x.steamId))
const problem = ref('')
const isSaving = ref(false)

async function save() {
  problem.value = ''
  isSaving.value = true
  try {
    await saveGroup(session.link, { name: name.value.trim(), permissions: rights.value }, props.available, members.value, props.group?.name)
    toast('good', `Saved ${name.value.trim()}`)
    emit('saved')
  } catch (error) {
    problem.value = messageOf(error)
  }
  isSaving.value = false
}
</script>

<template>
  <Modal is-wide :title="group ? `Change ${group.name}` : 'Add a group'" @close="emit('close')">
    <form @submit.prevent="save">
      <label class="labeled">Name<input v-model.trim="name" class="field" required maxlength="60" placeholder="Moderators" autocomplete="off" /></label>
      <div class="members" role="group" aria-labelledby="group-members">
        <h3 id="group-members">Who is in it</h3>
        <label v-for="account in staff" :key="account.steamId" class="check" :title="account.steamId"><input v-model="members" type="checkbox" :value="account.steamId" /> <span>{{ account.name }}</span></label>
        <p v-if="!staff.length" class="small-text">There are no accounts besides the owner yet. You can put them in the group when you add them.</p>
      </div>
      <RightsPicker v-model="rights" title="What they may do" :available="available" />

      <footer>
        <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
        <p v-else class="small-text numbers">{{ countOf(rights) }} of {{ available.length }} rights for {{ plural(members.length, 'account') }}</p>
        <button type="button" class="button quiet" @click="emit('close')">Cancel</button>
        <button type="submit" class="button primary" :disabled="isSaving">{{ isSaving ? 'Saving' : 'Save' }}</button>
      </footer>
    </form>
  </Modal>
</template>

<style scoped>
.members {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  margin-top: 12px;
}

h3 {
  width: 100%;
  font-size: 13px;
}

/* Stays in view when the dialog is taller than the screen. */
footer {
  position: sticky;
  bottom: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 10px -16px -16px;
  padding: 10px 16px;
  border-top: 1px solid var(--line);
  background: var(--surface);
}

footer p {
  flex: 1;
  min-width: 0;
}

.problem {
  color: var(--bad);
  font-size: 13px;
}
</style>

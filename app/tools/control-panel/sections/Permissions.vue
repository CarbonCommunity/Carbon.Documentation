<script setup lang="ts">
import { Plus } from '@lucide/vue'
import { computed, ref, shallowRef, watch } from 'vue'
import * as calls from '../../server/calls'
import { ask } from '../ask'
import { quote } from '../format'
import { usePanel } from '../panel'
import { change, messageOf, toast } from '../toasts'
import Notice from '../ui/Notice.vue'
import PermissionList from './PermissionList.vue'

const { session, can, detail, pick } = usePanel()
const canEdit = computed(() => can('permissions_edit'))

const metadata = shallowRef<calls.PermissionsMetadata | null>(null)
const isMissing = ref(false)

/** A group or a user: "group:admin", "user:7656…". */
const isUsers = computed(() => detail.value.startsWith('user:'))
const target = computed(() => detail.value.slice(detail.value.indexOf(':') + 1))
const owners = computed(() => [...(metadata.value?.plugins ?? []), ...(metadata.value?.modules ?? [])].filter((x) => x.permissions.length > 0))

async function load() {
  isMissing.value = false
  try {
    metadata.value = await calls.permissionsMetadata(session.link)
    if (!detail.value) pick(`group:${metadata.value.groups[0] ?? ''}`)
  } catch {
    isMissing.value = true
  }
}
void load()

// ---------- What the picked one has ----------

const granted = shallowRef<string[] | null>(null)
const groups = shallowRef<string[]>([])
const problem = ref('')
/** What is being changed right now. */
const busy = ref('')

/** Asks for one group or player, and shows it if it's still the picked one. */
async function refresh(wanted: string) {
  const name = wanted.slice(wanted.indexOf(':') + 1)
  const answer: { permissions: string[]; groups: string[] } = wanted.startsWith('user:')
    ? await calls.userPermissions(session.link, name)
    : { permissions: await calls.groupPermissions(session.link, name), groups: [] }
  if (wanted === detail.value) {
    granted.value = answer.permissions
    groups.value = answer.groups
  }
  return answer
}

watch(
  [detail, metadata],
  async () => {
    granted.value = null
    groups.value = []
    problem.value = ''
    if (!metadata.value || !target.value) return
    const wanted = detail.value
    try {
      await refresh(wanted)
    } catch (error) {
      if (wanted !== detail.value) return
      if (!(error instanceof RangeError) && isUsers.value) problem.value = canEdit.value ? 'The server doesn’t know this player. They have to join once first.' : 'Some Carbon versions only show players to accounts with permissions_edit.'
      else problem.value = messageOf(error)
    }
  },
  { immediate: true }
)

async function apply(name: string, options: Parameters<typeof change>[0]) {
  busy.value = name
  await change(options)
  busy.value = ''
}

function toggle(permission: string, owner: string) {
  const [wanted, who, isUser] = [detail.value, target.value, isUsers.value]
  const had = granted.value!.includes(permission)
  return apply(permission, {
    write: () => (isUser ? calls.toggleUserPermission(session.link, who, permission) : calls.togglePermission(session.link, who, permission, owner)),
    check: async () => (await refresh(wanted)).permissions.includes(permission) !== had,
    done: had ? `Took ${permission}` : `Gave ${permission}`,
    failed: had && !isUser ? `${who} still has ${permission}. It probably comes from a parent group, so take it there.` : `The server didn’t change ${permission}.`,
  })
}

async function toggleAll(owner: calls.PermissionOwner, isGranted: boolean) {
  const [wanted, group] = [detail.value, target.value]
  const answer = await ask({
    title: `${isGranted ? 'Give' : 'Take'} all of ${owner.name}?`,
    text: `${group} ${isGranted ? 'gets' : 'loses'} every permission of ${owner.name}, and so does everyone in it.`,
    confirm: isGranted ? 'Give all' : 'Take all',
    isDangerous: !isGranted,
  })
  if (answer === null) return
  await apply(owner.name, {
    write: () => calls.togglePermission(session.link, group, isGranted ? 'grantall' : 'revokeall', owner.name),
    check: async () => {
      const { permissions } = await refresh(wanted)
      return owner.permissions.every((x) => permissions.includes(x) === isGranted)
    },
    done: `${group} ${isGranted ? 'has' : 'lost'} all permissions of ${owner.name}`,
    failed: isGranted ? 'Not all of them arrived.' : 'Some are still there. They probably come from a parent group.',
  })
}

function toggleGroup(group: string) {
  const [wanted, who] = [detail.value, target.value]
  const had = groups.value.includes(group)
  return apply(group, {
    write: () => calls.toggleUserGroup(session.link, who, group),
    check: async () => (await refresh(wanted)).groups.includes(group) !== had,
    done: had ? `Taken out of ${group}` : `Added to ${group}`,
    failed: 'The server didn’t change the groups.',
  })
}

// ---------- Groups ----------

async function addGroup() {
  const name = (await ask({ title: 'New group', text: 'Its members get the permissions you give the group.', confirm: 'Make group', input: { label: 'Name, without spaces', value: '' } }))?.trim()
  if (!name) return
  const isMade = await change({
    write: () => session.run(`c.group add ${quote(name)}`),
    check: async () => {
      metadata.value = await calls.permissionsMetadata(session.link)
      return metadata.value.groups.some((x) => x.toLowerCase() === name.toLowerCase())
    },
    done: `Made the group ${name}`,
    failed: `The server didn’t make ${name}. The console shows what it said.`,
  })
  if (isMade) pick(`group:${metadata.value!.groups.find((x) => x.toLowerCase() === name.toLowerCase())}`)
}

async function removeGroup() {
  const name = target.value
  const answer = await ask({ title: `Delete the group ${name}?`, text: 'Its members lose everything the group gave them.', confirm: 'Delete', isDangerous: true })
  if (answer === null) return
  const isGone = await change({
    write: () => session.run(`c.group remove ${quote(name)}`),
    check: async () => {
      const next = await calls.permissionsMetadata(session.link)
      if (next.groups.includes(name)) return false
      metadata.value = next
      return true
    },
    done: `Deleted ${name}`,
    failed: `${name} is still there. The console shows what the server said.`,
  })
  if (isGone && detail.value === `group:${name}`) pick(`group:${metadata.value!.groups[0] ?? ''}`)
}

// ---------- Users ----------

const search = ref('')
const found = shallowRef<{ name: string; steamId: string }[] | null>(null)
const isSearching = ref(false)
const names = computed(() => new Map(found.value?.map((x) => [x.steamId, x.name])))
const nameOfUser = computed(() => names.value.get(target.value) ?? [...(session.data.players?.online ?? []), ...(session.data.players?.sleeping ?? [])].find((x) => x.steamId === target.value)?.name)

async function searchUsers() {
  isSearching.value = true
  try {
    found.value = await calls.searchUsers(session.link, search.value.trim())
  } catch (error) {
    toast('bad', messageOf(error))
  }
  isSearching.value = false
}
const MAX_FOUND = 100
</script>

<template>
  <Notice v-if="isMissing" title="This server doesn’t offer its permissions" text="They come from Carbon’s Oxide part. Vanilla doesn’t have it, and Minimal only offers it in newer versions.">
    <button type="button" class="button" @click="load">Try again</button>
  </Notice>
  <Notice v-else-if="!metadata" title="Loading permissions" is-loading />
  <div v-else class="split">
    <aside aria-label="Whose permissions">
      <div class="side-top">
        <div class="segments" role="group" aria-label="Groups or players">
          <button type="button" :aria-pressed="!isUsers" @click="pick(`group:${metadata.groups[0] ?? ''}`)">Groups</button>
          <button type="button" :aria-pressed="isUsers" @click="pick('user:')">Players</button>
        </div>
        <form v-if="isUsers" class="search" @submit.prevent="searchUsers">
          <input v-model="search" type="search" class="field" placeholder="Name or full Steam ID" aria-label="Find a player by name or full Steam ID" />
          <button type="submit" class="button small" :disabled="isSearching || !search.trim()">{{ isSearching ? 'Looking' : 'Find' }}</button>
        </form>
      </div>
      <div class="names">
        <template v-if="!isUsers">
          <button v-for="group in metadata.groups" :key="group" type="button" class="row-button ellipsis" :title="group" :aria-pressed="group === target" @click="pick(`group:${group}`)">{{ group }}</button>
          <button v-if="canEdit && can('console_input')" type="button" class="row-button new" @click="addGroup"><Plus :size="15" />New group</button>
        </template>
        <template v-else-if="found">
          <button v-for="user in found.slice(0, MAX_FOUND)" :key="user.steamId" type="button" class="row-button ellipsis" :aria-pressed="user.steamId === target" :title="user.steamId" @click="pick(`user:${user.steamId}`)">{{ user.name || user.steamId }}</button>
          <p v-if="found.length === 0" class="hint small-text">Nobody by that name has been on this server.</p>
          <p v-if="found.length > MAX_FOUND" class="hint small-text">These are the first {{ MAX_FOUND }} of {{ found.length }}. Type more of the name.</p>
        </template>
      </div>
    </aside>

    <div class="scroll">
      <Notice v-if="isUsers && !target" title="Find a player" text="Everyone who has been on the server can be found, online or not." />
      <template v-else-if="target">
        <div class="who">
          <h2>{{ isUsers ? (nameOfUser ?? target) : target }}</h2>
          <span v-if="isUsers && nameOfUser" class="small-text numbers">{{ target }}</span>
          <p class="small-text">{{ isUsers ? 'Ticked is what this player was given directly, not what they get from their groups.' : 'Includes what it gets from parent groups.' }}<template v-if="!canEdit"> Your account can look at permissions, not change them.</template></p>
          <button v-if="!isUsers && canEdit && can('console_input')" type="button" class="button small quiet danger" @click="removeGroup">Delete group</button>
        </div>
        <p v-if="problem" class="state muted">{{ problem }}</p>
        <p v-else-if="!granted" class="state muted" role="status">Loading</p>
        <PermissionList v-else :owners="owners" :granted="granted" :can-edit="canEdit" :busy="busy" :has-all="!isUsers" @toggle="toggle" @all="toggleAll">
          <section v-if="isUsers" class="choices groups" aria-label="Groups">
            <h3 class="choices-name">Groups</h3>
            <div class="choices-list">
              <label v-for="group in metadata.groups" :key="group" class="check"><input type="checkbox" :checked="groups.includes(group)" :disabled="!canEdit || busy !== ''" @click.prevent="toggleGroup(group)" />{{ group }}</label>
            </div>
          </section>
        </PermissionList>
      </template>
    </div>
  </div>
</template>

<style scoped>
.split {
  display: grid;
  grid-template-columns: 220px minmax(0, 1fr);
  height: 100%;
  min-height: 0;
}

aside {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-right: 1px solid var(--line);
}

.side-top {
  display: grid;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--line);
}

.side-top .segments > button {
  flex: 1;
}

.search {
  display: flex;
  gap: 6px;
}

.search .field {
  flex: 1;
  min-width: 0;
}

.search .button {
  min-height: 34px;
}

.names {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}

.names .row-button {
  padding: 8px 16px;
  font-size: 14.5px;
}

.names .new {
  display: flex;
  align-items: center;
  gap: 6px;
  border: 0;
  color: var(--muted);
}

.names .new:hover {
  color: var(--text);
}

.hint {
  padding: 12px 16px;
}

.who {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 14px;
  padding: 12px 20px 4px;
}

.who .button {
  margin-left: auto;
}

h2 {
  font-size: 19px;
  overflow-wrap: anywhere;
}

.state {
  padding: 14px 20px;
}

.groups {
  background: var(--surface);
}

/* Who it's about goes on top, in a row. */
@media (max-width: 900px) {
  .split {
    grid-template: auto minmax(0, 1fr) / minmax(0, 1fr);
  }

  aside {
    border-right: 0;
  }

  .names {
    display: flex;
    flex: none;
    border-bottom: 1px solid var(--line);
  }

  .names:empty {
    display: none;
  }

  .names .row-button {
    flex: none;
    width: auto;
    border: 0;
  }

  .names .row-button[aria-pressed='true'] {
    box-shadow: inset 0 -2px var(--ember);
  }
}

@media (max-width: 700px) {
  .who,
  .state {
    padding-inline: 14px;
  }
}
</style>

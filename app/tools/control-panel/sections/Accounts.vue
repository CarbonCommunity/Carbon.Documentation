<script setup lang="ts">
import { KeyRound, Plus, UserRound, Users } from '@lucide/vue'
import { computed, ref } from 'vue'
import SortHead from '../../../lib/SortHead.vue'
import { useSort } from '../../../lib/sort'
import { accounts, removeAccount, removeGroup, signOutAccount, type Account, type AccountGroup, type AccountPermissions, type Permission } from '../../server/calls'
import AccountForm from '../AccountForm.vue'
import GroupForm from '../GroupForm.vue'
import { allRights, areasOf, countOf } from '../rights'
import { ask } from '../ask'
import { date, plural } from '../format'
import { usePanel, usePoll } from '../panel'
import { messageOf, toast } from '../toasts'
import Notice from '../ui/Notice.vue'

/** Who can sign in to the panel of this server. Only the owner gets here. */
const { session } = usePanel()
const list = ref<Account[] | null>(null)
/** Null on servers from before there were groups. */
const groups = ref<AccountGroup[] | null>(null)
/** The rights this server knows. */
const available = ref<Permission[]>([])
const problem = ref('')
/** The account in the form, or a new one. */
const edited = ref<Account | 'new' | null>(null)
const editedGroup = ref<AccountGroup | 'new' | null>(null)

async function load() {
  try {
    const all = await accounts(session.link)
    list.value = all.accounts
    groups.value = all.groups
    available.value = all.available
    problem.value = ''
  } catch (error) {
    problem.value = messageOf(error)
  }
}
usePoll(load, 10_000)

/** With everything each account may do. */
const rows = computed(() => (list.value ?? []).map((account) => ({ account, rights: allRights(account, groups.value ?? []) })))
type Row = (typeof rows.value)[number]
const byName = { label: 'Name', value: (x: Row) => x.account.name }
const byRights = { label: 'What they may do', value: (x: Row) => (x.account.isOwner ? Infinity : countOf(x.rights)), isDown: true }
const peopleSort = useSort<Row, 'name' | 'groups' | 'rights' | 'devices'>({
  name: byName,
  groups: { label: 'Groups', value: (x) => x.account.groups.join(', ') },
  rights: byRights,
  devices: { label: 'Signed in on', value: (x) => (x.account.devices.length ? Math.max(...x.account.devices.map((device) => device.lastUsed)) : null), isDown: true, hint: 'By when they were last here' },
})
const oldSort = useSort<Row, 'name' | 'rights'>({ name: byName, rights: byRights })
const groupSort = useSort<AccountGroup, 'name' | 'members' | 'rights'>({
  name: { label: 'Group', value: (x) => x.name },
  members: { label: 'Who is in it', value: (x) => membersOf(x).length, isDown: true, hint: 'By how many are in it' },
  rights: { label: 'What it allows', value: (x) => countOf(x.permissions), isDown: true },
})
const people = computed(() => peopleSort.apply(rows.value.filter((x) => x.account.steamId)))
/** From before Steam. They have no groups and no browsers. */
const withPassword = computed(() => oldSort.apply(rows.value.filter((x) => !x.account.steamId)))
const summaryOf = (rights: AccountPermissions) => (countOf(rights) >= available.value.length ? 'Every right' : `${countOf(rights)} of ${available.value.length} rights`)
const detailOf = (rights: AccountPermissions) => (countOf(rights) < available.value.length ? areasOf(rights).join(', ') : '')
const membersOf = (group: AccountGroup) => (list.value ?? []).filter((x) => x.groups.includes(group.name))

async function run(work: Promise<void>, done: string) {
  try {
    await work
    toast('good', done)
  } catch (error) {
    toast('bad', messageOf(error))
  }
  await load()
}

async function signOut(account: Account) {
  const answer = await ask({ title: `Sign ${account.name} out everywhere?`, text: 'Every browser has to sign in with Steam again. The account stays.', confirm: 'Sign out' })
  if (answer !== null) await run(signOutAccount(session.link, account.steamId), `${account.name} is signed out`)
}

async function drop(account: Account) {
  const answer = await ask({ title: `Remove ${account.name}?`, text: 'They’re disconnected right away and can’t sign in anymore.', confirm: 'Remove', isDangerous: true })
  if (answer !== null) await run(removeAccount(session.link, account), `Removed ${account.name}`)
}

async function dropGroup(group: AccountGroup) {
  const count = membersOf(group).length
  const text = count ? `${plural(count, 'account')} in it can’t do what it allowed anymore. The accounts stay.` : 'Nobody is in it.'
  const answer = await ask({ title: `Remove ${group.name}?`, text, confirm: 'Remove', isDangerous: true })
  if (answer !== null) await run(removeGroup(session.link, group.name), `Removed ${group.name}`)
}

function saved() {
  edited.value = null
  editedGroup.value = null
  void load()
}
</script>

<template>
  <div class="scroll accounts">
    <Notice v-if="!list && problem" title="The accounts didn’t load" :text="problem">
      <button type="button" class="button" @click="load">Try again</button>
    </Notice>
    <Notice v-else-if="!list" title="Loading the accounts" is-loading />
    <div v-else class="cards">
      <section aria-labelledby="accounts-people">
        <header>
          <UserRound class="kind" :size="20" aria-hidden="true" />
          <div>
            <h3 id="accounts-people">People <span class="count numbers">{{ people.length }}</span></h3>
            <p class="small-text">Who gets in. They sign in with Steam.</p>
          </div>
          <button type="button" class="button small primary" @click="edited = 'new'"><Plus :size="15" /> Add a person</button>
        </header>
        <div class="table people" role="table" aria-labelledby="accounts-people">
          <div class="line heads" role="row">
            <SortHead :sort="peopleSort" by="name" /><SortHead :sort="peopleSort" by="groups" /><SortHead :sort="peopleSort" by="rights" /><SortHead :sort="peopleSort" by="devices" /><span role="columnheader"><span class="unseen">Actions</span></span>
          </div>
          <div v-for="{ account, rights } in people" :key="account.steamId" class="line" role="row">
            <div role="cell">
              <p class="top">
                <b class="ellipsis" :title="account.name">{{ account.name }}</b>
                <span v-if="account.isOwner" class="tag ember">Owner</span>
                <span v-if="account.isConnected" class="tag good">Connected</span>
              </p>
              <a class="link small-text numbers" :href="`https://steamcommunity.com/profiles/${account.steamId}`" target="_blank" rel="noopener">{{ account.steamId }}</a>
            </div>
            <div role="cell" data-label="Groups">
              <p v-if="account.groups.length" class="tags"><span v-for="name in account.groups" :key="name" class="tag"><Users :size="12" aria-hidden="true" />{{ name }}</span></p>
              <p v-else class="small-text">{{ account.isOwner ? 'Doesn’t need any' : 'None' }}</p>
            </div>
            <div role="cell" data-label="What they may do">
              <p>{{ account.isOwner ? 'Everything' : summaryOf(rights) }}</p>
              <p v-if="!account.isOwner && detailOf(rights)" class="small-text">{{ detailOf(rights) }}</p>
            </div>
            <div role="cell" data-label="Signed in on">
              <p v-for="(device, i) in account.devices" :key="i">{{ device.name || 'A browser' }} <span class="small-text">{{ date(device.lastUsed) }}</span></p>
              <p v-if="!account.devices.length" class="small-text">Nowhere</p>
            </div>
            <div role="cell" class="tools">
              <button v-if="account.devices.length" type="button" class="button small quiet" :title="`Signs out ${plural(account.devices.length, 'browser')}`" @click="signOut(account)">Sign out</button>
              <template v-if="!account.isOwner">
                <button type="button" class="button small" @click="edited = account">Change</button>
                <button type="button" class="button small danger" @click="drop(account)">Remove</button>
              </template>
            </div>
          </div>
        </div>
        <p class="hint small-text">The owner can only be changed in the server console, with <code>c.webpanel.setowner</code>.</p>
      </section>

      <section v-if="groups" aria-labelledby="accounts-groups">
        <header>
          <Users class="kind" :size="20" aria-hidden="true" />
          <div>
            <h3 id="accounts-groups">Groups <span class="count numbers">{{ groups.length }}</span></h3>
            <p class="small-text">Rights for several people at once. Everyone in a group can do what it allows.</p>
          </div>
          <button type="button" class="button small" @click="editedGroup = 'new'"><Plus :size="15" /> Add a group</button>
        </header>
        <div v-if="groups.length" class="table groups" role="table" aria-labelledby="accounts-groups">
          <div class="line heads" role="row">
            <SortHead :sort="groupSort" by="name" /><SortHead :sort="groupSort" by="members" /><SortHead :sort="groupSort" by="rights" /><span role="columnheader"><span class="unseen">Actions</span></span>
          </div>
          <div v-for="group in groupSort.apply(groups)" :key="group.name" class="line" role="row">
            <p role="cell" class="top"><b class="ellipsis" :title="group.name">{{ group.name }}</b></p>
            <div role="cell" data-label="Who is in it">
              <p v-if="membersOf(group).length" class="tags"><span v-for="x in membersOf(group)" :key="x.steamId" class="tag"><UserRound :size="12" aria-hidden="true" />{{ x.name }}</span></p>
              <p v-else class="small-text">Nobody yet</p>
            </div>
            <div role="cell" data-label="What it allows">
              <p>{{ summaryOf(group.permissions) }}</p>
              <p v-if="detailOf(group.permissions)" class="small-text">{{ detailOf(group.permissions) }}</p>
            </div>
            <div role="cell" class="tools">
              <button type="button" class="button small" @click="editedGroup = group">Change</button>
              <button type="button" class="button small danger" @click="dropGroup(group)">Remove</button>
            </div>
          </div>
        </div>
        <p v-else class="hint small-text">None yet. With a group, you set the rights once for all your moderators, for example.</p>
      </section>

      <section v-if="withPassword.length" aria-labelledby="accounts-old">
        <header>
          <KeyRound class="kind" :size="20" aria-hidden="true" />
          <div>
            <h3 id="accounts-old">Old accounts with a password <span class="count numbers">{{ withPassword.length }}</span></h3>
            <p class="small-text">From before signing in with Steam. A password works until you add a Steam ID or turn passwords off.</p>
          </div>
        </header>
        <div class="table old" role="table" aria-labelledby="accounts-old">
          <div class="line heads" role="row">
            <SortHead :sort="oldSort" by="name" /><SortHead :sort="oldSort" by="rights" /><span role="columnheader"><span class="unseen">Actions</span></span>
          </div>
          <div v-for="{ account, rights } in withPassword" :key="account.name" class="line" role="row">
            <p role="cell" class="top">
              <b class="ellipsis" :title="account.name">{{ account.name }}</b>
              <span v-if="account.isConnected" class="tag good">Connected</span>
            </p>
            <div role="cell" data-label="What they may do">
              <p>{{ summaryOf(rights) }}</p>
              <p v-if="detailOf(rights)" class="small-text">{{ detailOf(rights) }}</p>
            </div>
            <div role="cell" class="tools">
              <button type="button" class="button small" @click="edited = account">Add Steam ID</button>
              <button type="button" class="button small danger" @click="drop(account)">Remove</button>
            </div>
          </div>
        </div>
      </section>
    </div>
    <GroupForm v-if="editedGroup" :group="editedGroup === 'new' ? null : editedGroup" :accounts="list ?? []" :available="available" @saved="saved" @close="editedGroup = null" />
    <AccountForm v-if="edited" :account="edited === 'new' ? null : edited" :known="list ?? []" :groups="groups" :available="available" @saved="saved" @close="edited = null" />
  </div>
</template>

<style scoped>
.accounts {
  height: 100%;
}

.cards {
  display: grid;
  gap: 16px;
  max-width: 1320px;
  padding: 12px;
}

section {
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: var(--radius-large);
  background: var(--surface);
  overflow: hidden;
}

header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 10px;
  padding: 10px 12px;
}

header > div {
  flex: 1 1 200px;
  min-width: 0;
}

.kind {
  flex: none;
  color: var(--ember);
}

h3 {
  font-size: 14px;
}

.count {
  margin-left: 4px;
  color: var(--faint);
  font-weight: 400;
}

.table {
  display: grid;
  background: var(--bg);
}

.people {
  grid-template-columns: minmax(190px, 1.1fr) minmax(110px, 0.8fr) minmax(170px, 1.4fr) minmax(190px, 1.2fr) auto;
}

.groups {
  grid-template-columns: minmax(150px, 0.8fr) minmax(170px, 1.2fr) minmax(170px, 1.4fr) auto;
}

.old {
  grid-template-columns: minmax(150px, 0.8fr) minmax(170px, 2.6fr) auto;
}

.line {
  display: grid;
  grid-template-columns: subgrid;
  grid-column: 1 / -1;
  align-items: start;
  gap: 6px 16px;
  padding: 8px 12px;
  border-top: 1px solid var(--line);
  font-size: 13px;
}

.line > * {
  min-width: 0;
}

.heads {
  padding-block: 5px;
  color: var(--faint);
  font-size: 12.5px;
}

.top {
  display: flex;
  align-items: center;
  gap: 6px;
}

.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.tags .tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  overflow-wrap: anywhere;
}

.tags svg {
  flex: none;
  color: var(--faint);
}

.tools {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}

.hint {
  padding: 7px 12px;
  border-top: 1px solid var(--line);
}

.unseen {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}

/* Too narrow for columns, so every part says what it is. */
@media (max-width: 1150px) {
  .table {
    grid-template-columns: minmax(0, 1fr);
  }

  .heads {
    display: flex;
    flex-wrap: wrap;
  }

  [data-label] {
    display: grid;
    grid-template-columns: 130px minmax(0, 1fr);
    column-gap: 12px;
  }

  [data-label]::before {
    content: attr(data-label);
    grid-row: 1 / span 9;
    color: var(--faint);
    font-size: 13px;
  }

  [data-label] > * {
    grid-column: 2;
  }

  .tools {
    justify-content: flex-start;
  }
}

@media (max-width: 700px) {
  .cards {
    gap: 16px;
    padding: 12px;
  }

  .line,
  header,
  .hint {
    padding-inline: 14px;
  }
}
</style>

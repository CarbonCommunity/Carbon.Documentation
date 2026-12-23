<script setup lang="ts">
import { Plus } from '@lucide/vue'
import { ref } from 'vue'
import { PERMISSIONS, accounts, removeAccount, signOutAccount, type Account, type Permission } from '../../server/calls'
import AccountForm from '../AccountForm.vue'
import { GROUPS } from '../rights'
import { ask } from '../ask'
import { date, plural } from '../format'
import { usePanel, usePoll } from '../panel'
import { messageOf, toast } from '../toasts'
import Notice from '../ui/Notice.vue'

/** Who can sign in to the panel of this server. Only the owner gets here. */
const { session } = usePanel()
const list = ref<Account[] | null>(null)
const problem = ref('')
/** The account in the form, or a new one. */
const edited = ref<Account | 'new' | null>(null)

async function load() {
  try {
    list.value = await accounts(session.link)
    problem.value = ''
  } catch (error) {
    problem.value = messageOf(error)
  }
}
usePoll(load, 10_000)

/** The parts of the panel it can do something in. */
const areasOf = (account: Account) => GROUPS.filter((x) => (Object.keys(x.rights) as Permission[]).some((right) => account.permissions[right])).map((x) => x.label)
const rightsOf = (account: Account) => PERMISSIONS.filter((x) => account.permissions[x]).length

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

function saved() {
  edited.value = null
  void load()
}
</script>

<template>
  <div class="scroll accounts">
    <div class="toolbar">
      <p class="muted">Only the accounts here get in. They sign in with Steam.</p>
      <button type="button" class="button small primary end" @click="edited = 'new'"><Plus :size="15" /> Add an account</button>
    </div>
    <Notice v-if="!list && problem" title="The accounts didn’t load" :text="problem">
      <button type="button" class="button" @click="load">Try again</button>
    </Notice>
    <Notice v-else-if="!list" title="Loading the accounts" is-loading />
    <ul v-else>
      <li v-for="account in list" :key="account.steamId || account.name">
        <div class="who">
          <p class="top">
            <b class="ellipsis">{{ account.name }}</b>
            <span v-if="account.isOwner" class="tag ember">Owner</span>
            <span v-if="account.isConnected" class="tag good">Connected</span>
            <span v-if="!account.steamId" class="tag warn">Password</span>
          </p>
          <p class="small-text">
            <a v-if="account.steamId" class="link numbers" :href="`https://steamcommunity.com/profiles/${account.steamId}`" target="_blank" rel="noopener">{{ account.steamId }}</a>
            <template v-else>From before signing in with Steam. Its password works until you add a Steam ID or turn passwords off.</template>
          </p>
        </div>
        <div class="what">
          <p>{{ account.isOwner ? 'Can do everything' : `${rightsOf(account)} of ${PERMISSIONS.length} rights` }}</p>
          <p v-if="!account.isOwner && rightsOf(account) < PERMISSIONS.length" class="small-text">{{ areasOf(account).join(', ') }}</p>
        </div>
        <div v-if="account.steamId" class="where">
          <p v-for="(device, i) in account.devices" :key="i">{{ device.name || 'A browser' }} <span class="small-text">{{ date(device.lastUsed) }}</span></p>
          <p v-if="!account.devices.length" class="small-text">Not signed in anywhere</p>
        </div>
        <div v-else></div>
        <div class="tools">
          <button v-if="!account.isOwner" type="button" class="button small" @click="edited = account">{{ account.steamId ? 'Change' : 'Add Steam ID' }}</button>
          <button v-if="account.devices.length" type="button" class="button small quiet" :title="`Signs out ${plural(account.devices.length, 'browser')}`" @click="signOut(account)">Sign out</button>
          <button v-if="!account.isOwner" type="button" class="button small danger" @click="drop(account)">Remove</button>
        </div>
      </li>
    </ul>
    <p class="block small-text">The owner can only be changed in the server console, with <code>c.webpanel.setowner</code>.</p>
    <AccountForm v-if="edited" :account="edited === 'new' ? null : edited" :known="list ?? []" @saved="saved" @close="edited = null" />
  </div>
</template>

<style scoped>
.accounts {
  height: 100%;
}

ul {
  display: grid;
  grid-template-columns: minmax(200px, 1.1fr) minmax(160px, 1fr) minmax(200px, 1fr) auto;
  margin: 0;
  padding: 0;
  list-style: none;
}

li {
  display: grid;
  grid-template-columns: subgrid;
  grid-column: 1 / -1;
  align-items: start;
  gap: 8px 24px;
  padding: 12px 20px;
  border-bottom: 1px solid var(--line);
  font-size: 14.5px;
}

li > * {
  min-width: 0;
}

.top {
  display: flex;
  align-items: center;
  gap: 8px;
}

.tools {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}

@media (max-width: 1100px) {
  ul {
    grid-template-columns: minmax(0, 1fr);
  }

  li > :empty {
    display: none;
  }

  .tools {
    justify-content: flex-start;
  }
}

@media (max-width: 700px) {
  li {
    padding-inline: 14px;
  }
}

.accounts > .block {
  border: 0;
}
</style>

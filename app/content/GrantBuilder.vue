<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import CopyButton from './CopyButton.vue'

type Task = 'group' | 'player' | 'revoke' | 'look'
const TASKS: [Task, string][] = [
  ['group', 'Set up a group'],
  ['player', 'Allow one player'],
  ['revoke', 'Take something away'],
  ['look', 'Look someone up'],
]

const task = ref<Task>('group')
const form = reactive({ group: 'vip', title: 'VIP', perms: 'myplugin.use', players: '', player: '', from: 'group' as 'group' | 'user', show: 'user' as 'user' | 'group' | 'perm' })

const list = (text: string) => text.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean)
/** Console words with a space need quotes. */
const word = (text: string) => {
  const clean = text.trim().replace(/["\n]/g, '')
  return /\s/.test(clean) ? `"${clean}"` : clean
}
const isId = (text: string) => /^7656\d{13}$/.test(text)

const perms = computed(() => list(form.perms))
const players = computed(() => (task.value === 'group' ? list(form.players) : list(form.player)))

const commands = computed(() => {
  const group = word(form.group)
  switch (task.value) {
    case 'group':
      if (!group) return []
      return [
        `c.group add ${group}${form.title.trim() ? ` ${word(form.title)}` : ''}`,
        ...perms.value.map((perm) => `c.grant group ${group} ${word(perm)}`),
        ...players.value.map((player) => `c.usergroup add ${word(player)} ${group}`),
      ]
    case 'player':
      return players.value.flatMap((player) => perms.value.map((perm) => `c.grant user ${word(player)} ${word(perm)}`))
    case 'revoke': {
      const names = form.from === 'group' ? [group].filter(Boolean) : players.value.map(word)
      return names.flatMap((name) => perms.value.map((perm) => `c.revoke ${form.from} ${name} ${word(perm)}`))
    }
    default: {
      const names = form.show === 'user' ? players.value.map(word) : form.show === 'group' ? [group].filter(Boolean) : perms.value.map(word)
      return names.map((name) => `c.show ${form.show} ${name}`)
    }
  }
})

const usesPlayers = computed(() => task.value === 'player' || (task.value === 'revoke' && form.from === 'user') || (task.value === 'look' && form.show === 'user'))
const usesGroup = computed(() => task.value === 'group' || (task.value === 'revoke' && form.from === 'group') || (task.value === 'look' && form.show === 'group'))
const usesPerms = computed(() => task.value !== 'look' || form.show === 'perm')

const hint = computed(() => {
  if (!usesPlayers.value && task.value !== 'group') return ''
  const badId = players.value.find((x) => /^\d{8,}$/.test(x) && !isId(x))
  if (badId) return `${badId} isn’t a SteamID64. Those have 17 digits and start with 7656.`
  if (players.value.some((x) => !isId(x))) return 'A name works for players who have joined before, and Carbon takes the first one that contains it. A SteamID64 always finds the right person.'
  return ''
})
</script>

<template>
  <div class="builder">
    <div class="tasks">
      <div class="segments" role="group" aria-label="What do you want to do?">
        <button v-for="[value, label] in TASKS" :key="value" type="button" :aria-pressed="task === value" @click="task = value">{{ label }}</button>
      </div>
    </div>
    <div class="form">
      <div v-if="task === 'revoke'" class="wide segments" role="group" aria-label="Take it from">
        <button type="button" :aria-pressed="form.from === 'group'" @click="form.from = 'group'">From a group</button>
        <button type="button" :aria-pressed="form.from === 'user'" @click="form.from = 'user'">From a player</button>
      </div>
      <div v-if="task === 'look'" class="wide segments" role="group" aria-label="Look up">
        <button type="button" :aria-pressed="form.show === 'user'" @click="form.show = 'user'">A player</button>
        <button type="button" :aria-pressed="form.show === 'group'" @click="form.show = 'group'">A group</button>
        <button type="button" :aria-pressed="form.show === 'perm'" @click="form.show = 'perm'">A permission</button>
      </div>
      <label v-if="usesGroup">Group <input v-model="form.group" class="field" spellcheck="false" /></label>
      <label v-if="task === 'group'">Title to show <input v-model="form.title" class="field" /></label>
      <label v-if="usesPlayers">Player <input v-model="form.player" class="field" spellcheck="false" placeholder="SteamID64 or name" /></label>
      <label v-if="usesPerms" :class="{ wide: task === 'group' }">Permissions <input v-model="form.perms" class="field" spellcheck="false" placeholder="Separate several with a comma" /></label>
      <label v-if="task === 'group'" class="wide">Players to put in it <input v-model="form.players" class="field" spellcheck="false" placeholder="SteamID64 or name, separated by commas" /></label>
      <p v-if="hint" class="wide hint">{{ hint }}</p>
    </div>
    <div class="output" aria-live="polite">
      <p v-if="!commands.length">Fill in the fields to get the command.</p>
      <template v-else>
        <pre><code v-for="command in commands" :key="command">{{ command }}</code></pre>
        <CopyButton :text="commands.join('\n')" label="Copy the commands" />
      </template>
    </div>
  </div>
</template>

<style scoped>
.builder {
  margin-top: 24px;
  overflow: hidden;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-large);
  background: var(--panel);
  box-shadow: var(--lift);
}

.tasks {
  padding: 16px 20px 0;
}

.segments {
  flex-wrap: wrap;
}

.form {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px 16px;
  padding: 16px 20px 20px;
}

.wide {
  grid-column: 1 / -1;
}

.wide.segments {
  justify-self: start;
}

label {
  color: var(--muted);
  font-size: 14px;
}

.field {
  margin-top: 5px;
  color: var(--text);
}

.hint {
  margin: 0;
  color: var(--muted);
  font-size: 14px;
  line-height: 1.55;
}

.output {
  display: flex;
  gap: 12px;
  align-items: start;
  padding: 14px 12px 14px 20px;
  border-top: 1px solid var(--line-strong);
  background: var(--bg-sunken);
}

.output p {
  margin: 0;
  color: var(--faint);
  font-size: 14.5px;
}

pre {
  flex: 1;
  min-width: 0;
  padding: 4px 0;
  overflow-x: auto;
}

.output pre code {
  display: block;
  padding: 0;
  background: none;
  font-size: 13.5px;
  line-height: 1.8;
  overflow-wrap: normal;
}

@media (max-width: 560px) {
  .form {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>

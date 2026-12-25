<script setup lang="ts">
import { Search } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import CopyButton from '../../content/CopyButton.vue'
import SortHead from '../../lib/SortHead.vue'
import { useSort } from '../../lib/sort'
import { EDITIONS, type Edition } from '../../lib/prefs'
import { useQuery } from '../lists/query'
import RichText from '../lists/RichText'
import { data as commands, type CommandRow } from './commands.data'

const KINDS = [
  { id: '', name: 'All' },
  { id: 'console', name: 'Console' },
  { id: 'chat', name: 'Chat' },
  { id: 'variable', name: 'Variables' },
]
const KIND_NAMES: Record<CommandRow['kind'], string> = { console: 'Console', chat: 'Chat', both: 'Chat and console', variable: 'Variable' }
const LEVELS = ['Any player', 'Moderator', 'Owner']

const groups = [...new Set(commands.map((x) => x.group))].sort((a, b) => a.localeCompare(b))
const editions = Object.entries(EDITIONS) as [Edition, (typeof EDITIONS)[Edition]][]

const text = ref('')
const kind = ref('')
const group = ref('')
const level = ref('')
const edition = ref('')
const modded = ref(false)

const known = (value: string | null, values: string[]) => (value && values.includes(value) ? value : '')

const writeQuery = useQuery((params) => {
  text.value = params.get('q') ?? params.get('s') ?? ''
  kind.value = known(params.get('kind'), ['console', 'chat', 'variable'])
  group.value = known(params.get('group'), groups)
  level.value = known(params.get('level'), ['0', '1', '2'])
  edition.value = known(params.get('edition'), Object.keys(EDITIONS))
  modded.value = params.has('modded')
})

watch([text, kind, group, level, edition, modded], () =>
  writeQuery({ q: text.value.trim(), kind: kind.value, group: group.value, level: level.value, edition: edition.value, modded: modded.value ? '1' : '' })
)

const isIn = (command: CommandRow, name: string) => (name === 'vanilla' ? command.inVanilla : name === 'minimal' ? command.inMinimal : true)

/** Until a heading is pressed, what fits the search best is on top. */
const sort = useSort<CommandRow, 'name' | 'help' | 'auth'>({
  name: { label: 'Name', value: (x) => x.name },
  help: { label: 'What it does', value: (x) => x.help },
  auth: { label: 'Who can use it', value: (x) => (x.module && !x.auth ? null : x.auth) },
})
const shown = computed(() => sort.apply(found.value))
const found = computed(() => {
  const words = text.value.toLowerCase().split(/\s+/).filter(Boolean)
  return commands
    .filter(
      (x) =>
        (!kind.value || x.kind === kind.value || (x.kind === 'both' && kind.value !== 'variable')) &&
        (!group.value || x.group === group.value) &&
        (!level.value || x.auth === Number(level.value)) &&
        isIn(x, edition.value) &&
        (!modded.value || x.modded)
    )
    .map((command) => {
      const name = command.name.toLowerCase()
      const all = `${name} ${command.help?.toLowerCase() ?? ''} ${command.group.toLowerCase()}`
      const score = !words.every((word) => all.includes(word)) ? 0 : name === words[0] ? 3 : words.every((word) => name.includes(word)) ? 2 : 1
      return { command, score }
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.command)
})

function clear() {
  text.value = kind.value = group.value = level.value = edition.value = ''
  modded.value = false
}

const missingFrom = (command: CommandRow) => (command.inVanilla ? (command.inMinimal ? null : 'Not in Minimal') : command.inMinimal ? 'Not in Vanilla' : 'Only in Carbon + Oxide')
</script>

<template>
  <div class="commands">
    <form role="search" @submit.prevent>
      <label class="search">
        <span class="sr-only">Find a command</span>
        <Search :size="17" />
        <input v-model="text" class="field" type="search" placeholder="reload, permission, crafting" autocomplete="off" spellcheck="false" />
      </label>
      <div class="segments" role="group" aria-label="Kind">
        <button v-for="x in KINDS" :key="x.id" type="button" :aria-pressed="kind === x.id" @click="kind = x.id">{{ x.name }}</button>
      </div>
      <div class="selects">
        <label
          ><span class="sr-only">Subject</span>
          <select v-model="group" class="field">
            <option value="">Every subject</option>
            <option v-for="x in groups" :key="x">{{ x }}</option>
          </select>
        </label>
        <label
          ><span class="sr-only">Who can use it</span>
          <select v-model="level" class="field">
            <option value="">Any auth level</option>
            <option value="0">Any player</option>
            <option value="1">Moderator (1)</option>
            <option value="2">Owner (2)</option>
          </select>
        </label>
        <label
          ><span class="sr-only">Edition</span>
          <select v-model="edition" class="field">
            <option value="">Any edition</option>
            <option v-for="[id, x] in editions" :key="id" :value="id">{{ x.name }}</option>
          </select>
        </label>
        <label class="check"><input v-model="modded" type="checkbox" /> Marks the server as modded</label>
      </div>
    </form>

    <p class="count" aria-live="polite">{{ shown.length === commands.length ? `${commands.length} commands and variables` : `${shown.length} of ${commands.length}` }}</p>

    <table v-if="shown.length" role="table">
      <thead role="rowgroup">
        <tr role="row">
          <SortHead v-for="(_, key) in sort.columns" :key="key" as="th" :sort="sort" :by="key" />
        </tr>
      </thead>
      <tbody role="rowgroup">
        <tr v-for="command in shown" :id="command.name" :key="command.name" role="row">
          <td role="cell" class="name">
            <span>
              <a class="plain" :href="`#${command.name}`" :aria-label="`Link to ${command.name}`"
                ><code>{{ command.kind === 'chat' ? '/' : '' }}{{ command.name }}</code></a
              >
              <CopyButton :text="(command.kind === 'chat' ? '/' : '') + command.name" />
            </span>
            <small
              >{{ KIND_NAMES[command.kind] }}<template v-if="command.type">, {{ command.type }}</template
              ><template v-if="command.default">, starts as {{ command.default }}</template></small
            >
          </td>
          <td role="cell" class="what">
            <p v-if="command.help"><RichText :text="command.help" /></p>
            <p v-if="command.module">
              Part of the <a :href="`/modules/${command.module.slug}`">{{ command.module.name }}</a
              ><template v-if="command.setting">. Rename it with <code>{{ command.setting }}</code> in the module’s config</template>.
            </p>
            <p v-if="command.modded || missingFrom(command)" class="tags">
              <span v-if="command.modded" class="tag warn">Marks your server as modded unless it’s -1</span>
              <span v-if="missingFrom(command)" class="tag">{{ missingFrom(command) }}</span>
            </p>
          </td>
          <td role="cell" class="who">
            <template v-if="command.module && !command.auth">The module decides</template>
            <template v-else
              >{{ LEVELS[command.auth] }}<small v-if="command.auth">Auth level {{ command.auth }}</small></template
            >
          </td>
        </tr>
      </tbody>
    </table>
    <p v-else class="none">Nothing matches. <button type="button" class="button small" @click="clear">Clear the filters</button></p>
  </div>
</template>

<style scoped>
.commands {
  margin-top: 28px;
}

form {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 14px;
  align-items: center;
}

.search {
  position: relative;
  flex: 1 1 280px;
}

.search svg {
  position: absolute;
  top: 12px;
  left: 12px;
  color: var(--faint);
}

.search .field {
  padding-left: 38px;
}

.selects {
  display: flex;
  flex: 1 1 100%;
  flex-wrap: wrap;
  gap: 10px 14px;
  align-items: center;
}

.selects .field {
  width: 184px;
}

.check {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--muted);
  font-size: 14px;
  cursor: pointer;
}

.check input {
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: var(--ember-deep);
}

.count {
  color: var(--faint);
  font-size: 13.5px;
}

table {
  display: table;
  table-layout: fixed;
  margin-top: 8px;
}

tr {
  scroll-margin-top: calc(var(--bar) + 16px);
}

tr:target {
  background: var(--ember-tint);
  box-shadow: inset 2px 0 var(--ember);
}

.name,
th:first-child {
  width: 35%;
}

.name span {
  display: flex;
  gap: 4px;
  align-items: center;
}

.name code {
  padding: 0;
  background: none;
  font-size: 13.5px;
  font-weight: 560;
  overflow-wrap: anywhere;
}

.name a:hover {
  color: var(--ember);
}

small {
  display: block;
  color: var(--faint);
  font-size: 13px;
}

.what p {
  margin: 0;
}

.what p + p {
  margin-top: 4px;
}

.what .tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}

.tag {
  white-space: normal;
}

.who,
th:last-child {
  width: 130px;
}

.who {
  color: var(--muted);
}

tr:target td {
  padding-left: 12px;
}

@media (max-width: 720px) {
  table,
  tbody,
  tr,
  td {
    display: block;
    width: 100%;
  }

  thead {
    display: block;
  }

  thead tr {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
  }

  .commands th {
    width: auto;
    padding: 0;
    border: 0;
  }

  tr {
    padding: 12px 0;
    border-bottom: 1px solid var(--line);
  }

  .commands td {
    width: 100%;
    padding: 2px 0;
    border: 0;
  }

  .who small {
    display: inline;
    margin-left: 6px;
  }

  .selects label {
    flex: 1 1 140px;
  }

  .selects .field {
    width: 100%;
  }
}
</style>

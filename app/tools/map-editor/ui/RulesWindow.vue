<script setup lang="ts">
import { Download, LoaderCircle, Plus, RotateCcw, Search, Trash2, Upload, X } from '@lucide/vue'
import { computed, onMounted, ref, shallowRef, useTemplateRef } from 'vue'
import type { AssetClient } from '../../rust-files/client'
import type { WorldRules } from '../../rust-files/world-rules'
import { downloadText } from '../../lib/download'
import { takesCustoms } from '../generate/custom-monument'
import { countChanges, emptyPlan, EVERY_TIER, fieldOf, keysOf, PLAIN_BIOMES, PLAIN_TIERS, type PrefabChange, TIER_NAMES } from '../generate/plan'
import { type FieldInfo, fieldsOf, RULE_GROUPS } from '../generate/rule-fields'
import { customPrefabs, importCustomPrefab, readCustomPrefabs } from '../model/custom-prefabs'
import { dropPlan, keepPlan, plan, planFromFile, plans, planToFile, readPlans, usePlan } from '../model/plans'
import { readableName } from '../model/prefabs'
import CustomMonumentFields from './CustomMonumentFields.vue'
import LayerField from './LayerField.vue'

/** What a new map is made by: the game's rules, what they place, and somebody's own monuments. */
const props = defineProps<{ client: AssetClient | null; /** Rust itself makes the map, so everything counts. */ isRust: boolean }>()
const emit = defineEmits<{ close: [] }>()

const window = useTemplateRef('window')
const world = shallowRef<WorldRules | null>(null)
const problem = ref('')
const query = ref('')
/** The key of a rule, `own:` and the number of a monument, or `shares`. */
const shown = ref('')

onMounted(async () => {
  window.value?.showModal()
  await Promise.all([readPlans(), readCustomPrefabs()])
  try {
    if (!props.client) throw new Error('Open Rust’s folder first. The rules are in the game’s own files.')
    world.value = await props.client.worldRules()
    shown.value ||= rules.value.find((x) => x.rule.name === 'Main Monuments')?.key ?? rules.value[0]?.key ?? ''
  } catch (ex) {
    problem.value = (ex as Error).message
  }
})

const rules = computed(() => {
  if (!world.value) return []
  const keys = keysOf(world.value.rules)
  return world.value.rules.map((rule, i) => {
    const key = keys[i]
    const number = key.match(/#(\d+)$/)?.[1]
    return { key, rule, name: number ? `${rule.name} ${number}` : rule.name, group: RULE_GROUPS.findIndex(([, has]) => has(rule.script)), words: `${rule.name} ${Object.values(rule.folders).flat().map(readableName).join(' ')}`.toLowerCase() }
  })
})
const listed = computed(() => {
  const wanted = query.value.trim().toLowerCase()
  const found = rules.value.filter((x) => x.words.includes(wanted))
  return RULE_GROUPS.map(([name], i) => ({ name, rules: found.filter((x) => x.group === i) })).filter((x) => x.rules.length)
})
const picked = computed(() => rules.value.find((x) => x.key === shown.value) ?? null)
const own = computed(() => (shown.value.startsWith('own:') ? plan.value.customs.find((x) => x.id === shown.value.slice(4)) : undefined))
const changes = computed(() => countChanges(plan.value))

// ---------- A rule ----------

const change = computed(() => (picked.value ? plan.value.rules[picked.value.key] : undefined))
const groups = computed(() => (picked.value ? fieldsOf(picked.value.rule) : []))
const plainValue = (x: FieldInfo) => fieldOf(picked.value!.rule.data, x.path) ?? 0
const valueOf = (x: FieldInfo) => change.value?.fields[x.path] ?? plainValue(x)
const isChanged = (x: FieldInfo) => change.value?.fields[x.path] !== undefined
/** What the game has, for the tip on the button that brings it back. */
const shownPlain = (x: FieldInfo) => (x.kind === 'number' ? `${round(plainValue(x))}${x.unit ? ` ${x.unit}` : ''}` : x.kind === 'choice' ? `“${x.choices?.[plainValue(x)] ?? plainValue(x)}”` : 'the game’s value')
const round = (x: number) => Math.round(x * 1000) / 1000

function tidy(key: string) {
  const x = plan.value.rules[key]
  if (x && !x.isOff && !Object.keys(x.fields).length) delete plan.value.rules[key]
}

function set(field: FieldInfo, value: number) {
  if (!Number.isFinite(value)) return
  const { key } = picked.value!
  const { fields } = (plan.value.rules[key] ??= { fields: {} })
  const next = Math.max(field.min ?? -Infinity, value)
  if (Math.abs(next - plainValue(field)) < 1e-6) delete fields[field.path]
  else fields[field.path] = next
  tidy(key)
}

function flipRule(key: string) {
  const x = (plan.value.rules[key] ??= { fields: {} })
  if (x.isOff) delete x.isOff
  else x.isOff = true
  tidy(key)
}

const isRuleChanged = (key: string, folders: Record<string, string[]>) => !!plan.value.rules[key] || Object.values(folders).flat().some((x) => plan.value.prefabs[x])

function resetRule(key: string, folders: Record<string, string[]>) {
  delete plan.value.rules[key]
  for (const x of Object.values(folders).flat()) delete plan.value.prefabs[x]
}

// ---------- What a rule places ----------

const isMonument = computed(() => !!picked.value?.rule.script.startsWith('PlaceMonuments'))
const prefabs = computed(() => [...new Set(Object.values(picked.value?.rule.folders ?? {}).flat())].flatMap((path) => {
  const plain = world.value!.prefabs[path]
  return plain ? [{ path, plain, name: readableName(path), change: plan.value.prefabs[path] as PrefabChange | undefined }] : []
}))
const ownHere = computed(() => plan.value.customs.filter((x) => x.rule === picked.value?.key))
type PrefabNumber = 'count' | 'tier' | 'priority' | 'minWorldSize'

function setPrefab(path: string, key: PrefabNumber, value: number) {
  if (!Number.isFinite(value) || value < 0 && key !== 'tier') return
  const x = (plan.value.prefabs[path] ??= {})
  if (value === world.value!.prefabs[path][key]) delete x[key]
  else x[key] = value
  if (!Object.keys(x).length) delete plan.value.prefabs[path]
}

function flipPrefab(path: string) {
  const x = (plan.value.prefabs[path] ??= {})
  if (x.isOff) delete x.isOff
  else x.isOff = true
  if (!Object.keys(x).length) delete plan.value.prefabs[path]
}

const flipTier = (path: string, tier: number, bit: number) => (tier & EVERY_TIER) !== bit && setPrefab(path, 'tier', (tier & EVERY_TIER) ^ bit)

// ---------- Own monuments ----------

const input = useTemplateRef('input')
const canTake = computed(() => rules.value.filter((x) => takesCustoms(x.rule)))

function add(event: Event) {
  const select = event.target as HTMLSelectElement
  const prefab = customPrefabs.value.find((x) => x.id === select.value)
  select.value = ''
  const rule = canTake.value.find((x) => x.key === picked.value?.key) ?? canTake.value.find((x) => x.rule.name === 'Main Monuments') ?? canTake.value[0]
  if (!prefab || !rule) return
  const id = crypto.randomUUID()
  plan.value.customs.push({ id, prefab: prefab.id, rule: rule.key, count: 1, tier: EVERY_TIER, priority: 3, minWorldSize: 0, radius: 0, slack: 6, land: prefab.land ? 'saved' : 'flat', ways: [-1, -1, -1, -1], keepsBuildersOut: true })
  shown.value = `own:${id}`
}

function remove() {
  plan.value.customs = plan.value.customs.filter((x) => x !== own.value)
  shown.value = rules.value[0]?.key ?? ''
}

const nameOf = (id: string) => customPrefabs.value.find((x) => x.id === id)?.name ?? 'Deleted prefab'

// ---------- Shares ----------

const shares = [
  { key: 'tiers', name: 'Tiers', plain: PLAIN_TIERS, names: TIER_NAMES },
  { key: 'biomes', name: 'Biomes', plain: PLAIN_BIOMES, names: ['Arid', 'Temperate', 'Tundra', 'Arctic'] },
] as const
const shareOf = (key: 'tiers' | 'biomes', plain: readonly number[]) => plan.value[key] ?? plain
function setShare(key: 'tiers' | 'biomes', plain: readonly number[], at: number, value: number) {
  const next = [...shareOf(key, plain)]
  next[at] = Math.max(0, value || 0)
  if (!next.some(Boolean)) return
  if (next.every((x, i) => x === plain[i])) delete plan.value[key]
  else plan.value[key] = next
}
const partOf = (list: readonly number[], at: number) => Math.round((list[at] / list.reduce((a, b) => a + b, 0)) * 100)

// ---------- Files ----------

const name = ref('')
const isNaming = ref(false)
const isResetting = ref(false)

async function read() {
  problem.value = ''
  for (const file of input.value?.files ?? []) {
    try {
      const text = await file.text()
      if (/"carbon-map-prefab"/.test(text.slice(0, 200))) importCustomPrefab(text)
      else planFromFile(text)
    } catch (ex) {
      problem.value = (ex as Error).message
    }
  }
  input.value!.value = ''
}

function load(event: Event) {
  const select = event.target as HTMLSelectElement
  const found = plans.value.find((x) => x.name === select.value)
  if (found) {
    usePlan(found.plan)
    name.value = found.name
  }
  select.value = ''
}

function saveAs() {
  if (!name.value.trim()) return
  keepPlan(name.value.trim())
  isNaming.value = false
}

function reset() {
  if (isResetting.value) usePlan(emptyPlan())
  isResetting.value = !isResetting.value
}
</script>

<template>
  <dialog ref="window" class="rules" aria-labelledby="rules-title" @close="emit('close')" @click.self="window?.close()">
    <header>
      <h2 id="rules-title">Rules and monuments</h2>
      <span class="count">{{ changes ? `${changes} ${changes === 1 ? 'change' : 'changes'}` : 'As the game has them' }}</span>
      <select v-if="plans.length" aria-label="Saved rules" @change="load"><option value="">Saved rules…</option><option v-for="x in plans" :key="x.name">{{ x.name }}</option></select>
      <form v-if="isNaming" @submit.prevent="saveAs">
        <input v-model="name" placeholder="Name" aria-label="Name for these rules" maxlength="60" autofocus />
        <button type="submit">Save</button>
        <button v-if="plans.some((x) => x.name === name.trim())" type="button" class="icon" title="Delete the ones saved under this name" aria-label="Delete the ones saved under this name" @click="(dropPlan(name.trim()), (isNaming = false))"><Trash2 :size="13" /></button>
      </form>
      <button v-else type="button" :disabled="!changes" @click="isNaming = true">Save as…</button>
      <button type="button" class="icon" title="Open rules or a prefab from a file" aria-label="Open rules or a prefab from a file" @click="input?.click()"><Upload :size="14" /></button>
      <button type="button" class="icon" title="Save these rules as a file" aria-label="Save these rules as a file" :disabled="!changes" @click="downloadText('map-rules.json', planToFile(), 'application/json')"><Download :size="14" /></button>
      <button type="button" class="icon wide" :disabled="!changes" title="Reset everything to the game’s values. Your own monuments go too, the prefabs stay" @click="reset" @blur="isResetting = false"><RotateCcw :size="14" />{{ isResetting ? 'Really reset all?' : 'Reset all' }}</button>
      <button type="button" class="icon" title="Close (Esc)" aria-label="Close" @click="window?.close()"><X :size="14" /></button>
      <input ref="input" type="file" accept=".json" multiple hidden @change="read" />
    </header>
    <p v-if="problem" class="warn bar" role="alert">{{ problem }}</p>
    <p v-if="!world && !problem" class="state" role="status"><LoaderCircle :size="14" class="spin" /> Reading the game’s rules…</p>
    <div v-if="world" class="both">
      <nav aria-label="Rules">
        <label class="search"><Search :size="13" /><input v-model="query" type="search" placeholder="Search rules and prefabs" aria-label="Search rules and prefabs" /></label>
        <div class="list">
          <h3>Your own monuments</h3>
          <button v-for="x in plan.customs" :key="x.id" type="button" class="item changed" :aria-current="shown === `own:${x.id}`" @click="shown = `own:${x.id}`">{{ nameOf(x.prefab) }}</button>
          <label v-if="customPrefabs.length" class="add"><Plus :size="13" /><select aria-label="Add one of your prefabs" @change="add"><option value="">Add one of your prefabs</option><option v-for="x in customPrefabs" :key="x.id" :value="x.id">{{ x.name }}</option></select></label>
          <p v-else class="hint">Select objects on a map and pick “Save as prefab”. Then they can be a monument here. You can also open a prefab from a file.</p>
          <template v-if="isRust">
            <h3>All of the map</h3>
            <button type="button" class="item" :class="{ changed: plan.tiers || plan.biomes }" :aria-current="shown === 'shares'" @click="shown = 'shares'">Tiers and biomes</button>
          </template>
          <template v-for="g in listed" :key="g.name">
            <h3>{{ g.name }}</h3>
            <div v-for="x in g.rules" :key="x.key" class="item" :class="{ changed: isRuleChanged(x.key, x.rule.folders), off: plan.rules[x.key]?.isOff }" :aria-current="shown === x.key">
              <input type="checkbox" :checked="!plan.rules[x.key]?.isOff" :aria-label="`Use ${x.name}`" @change="flipRule(x.key)" /><button type="button" @click="shown = x.key">{{ x.name }}</button>
              <button v-if="isRuleChanged(x.key, x.rule.folders)" type="button" class="icon back" :title="`Reset ${x.name} to the game’s values`" :aria-label="`Reset ${x.name} to the game’s values`" @click="resetRule(x.key, x.rule.folders)"><RotateCcw :size="12" /></button>
            </div>
          </template>
          <p v-if="!listed.length" class="hint">Nothing has that in its name.</p>
        </div>
      </nav>

      <main>
        <CustomMonumentFields v-if="own" :key="own.id" :custom="own" :rules="world" @remove="remove" />
        <div v-else-if="shown === 'shares'">
          <section v-for="x in shares" :key="x.key">
            <header><h3>{{ x.name }}</h3><button v-if="plan[x.key]" type="button" class="link" @click="delete plan[x.key]"><RotateCcw :size="12" /> Reset to the game’s values</button></header>
            <label v-for="(n, i) in x.names" :key="n" class="line" :class="{ changed: plan[x.key] && plan[x.key]![i] !== x.plain[i] }"><span>{{ n }}</span><input type="number" min="0" step="5" :value="shareOf(x.key, x.plain)[i]" @change="setShare(x.key, x.plain, i, Number(($event.target as HTMLInputElement).value))" /><i>{{ partOf(shareOf(x.key, x.plain), i) }}% of the map</i></label>
          </section>
          <p class="hint">Jungle grows on a part of the temperate land, and has no share of its own.</p>
        </div>
        <template v-else-if="picked">
          <header><h3>{{ picked.name }}</h3><button v-if="isRuleChanged(picked.key, picked.rule.folders)" type="button" class="link" @click="resetRule(picked.key, picked.rule.folders)"><RotateCcw :size="12" /> Reset to the game’s values</button></header>
          <p v-if="change?.isOff" class="hint">This rule is off, so nothing below gets on the map.</p>
          <section v-for="g in groups" :key="g.name">
            <h4 v-if="g.name">{{ g.name }}</h4>
            <component :is="f.kind === 'layers' ? 'div' : 'label'" v-for="f in g.fields" :key="f.path" class="line" :class="{ changed: isChanged(f) }" :title="f.about">
              <span>{{ f.name }}<em v-if="f.isRustOnly && !isRust" title="The editor’s own generator goes without this. Rust’s uses it.">Rust only</em></span>
              <LayerField v-if="f.kind === 'layers'" :label="f.name" :layers="f.layers!" :is-all-by-default="f.isAllByDefault" :model-value="valueOf(f)" @update:model-value="set(f, $event)" />
              <select v-else-if="f.kind === 'choice'" :value="valueOf(f)" @change="set(f, Number(($event.target as HTMLSelectElement).value))"><option v-for="(x, i) in f.choices" :key="x" :value="i">{{ x }}</option></select>
              <input v-else-if="f.kind === 'switch'" type="checkbox" :checked="!!valueOf(f)" @change="set(f, Number(($event.target as HTMLInputElement).checked))" />
              <input v-else type="number" :min="f.min" :step="f.step ?? 1" :value="round(valueOf(f))" @change="set(f, Number(($event.target as HTMLInputElement).value))" />
              <i v-if="f.unit">{{ f.unit }}</i>
              <button v-if="isChanged(f)" type="button" class="icon back" :title="`Reset to ${shownPlain(f)}`" :aria-label="`Reset ${f.name} to the game’s value`" @click.prevent="set(f, plainValue(f))"><RotateCcw :size="12" /></button>
            </component>
          </section>
          <section v-if="prefabs.length || ownHere.length">
            <h4>What it places</h4>
            <table>
              <thead><tr><th scope="col">Prefab</th><th scope="col" title="Up to this many of it. In decoration, how often it is picked next to the others">Count</th><template v-if="isMonument"><th scope="col">Tiers</th><th scope="col" title="What goes first gets the best places">Goes first</th><th scope="col">Maps from</th></template><th scope="col" class="end" /></tr></thead>
              <tbody>
                <tr v-for="x in prefabs" :key="x.path" :class="{ changed: x.change, off: x.change?.isOff }">
                  <th scope="row"><label :title="x.path"><input type="checkbox" :checked="!x.change?.isOff" @change="flipPrefab(x.path)" />{{ x.name }}</label></th>
                  <td><input type="number" min="0" :aria-label="`Count of ${x.name}`" :value="x.change?.count ?? x.plain.count" @change="setPrefab(x.path, 'count', Number(($event.target as HTMLInputElement).value))" /></td>
                  <template v-if="isMonument">
                    <td class="tiers"><button v-for="(t, i) in TIER_NAMES" :key="t" type="button" :title="t" :aria-label="`${x.name} in ${t}`" :aria-pressed="((x.change?.tier ?? x.plain.tier) & (1 << i)) !== 0" @click="flipTier(x.path, x.change?.tier ?? x.plain.tier, 1 << i)">{{ i }}</button></td>
                    <td><select :aria-label="`When ${x.name} is placed`" :value="x.change?.priority ?? x.plain.priority" @change="setPrefab(x.path, 'priority', Number(($event.target as HTMLSelectElement).value))"><option v-for="(p, i) in ['Last', 'Late', 'Normal', 'Early', 'First of all']" :key="p" :value="i">{{ p }}</option></select></td>
                    <td><input type="number" min="0" step="250" :aria-label="`Smallest map for ${x.name}`" :value="x.change?.minWorldSize ?? x.plain.minWorldSize" @change="setPrefab(x.path, 'minWorldSize', Number(($event.target as HTMLInputElement).value))" /></td>
                  </template>
                  <td class="end"><button v-if="x.change" type="button" class="icon back" :title="`Reset ${x.name} to the game’s values`" :aria-label="`Reset ${x.name} to the game’s values`" @click="delete plan.prefabs[x.path]"><RotateCcw :size="12" /></button></td>
                </tr>
                <tr v-for="x in ownHere" :key="x.id" class="changed"><th scope="row"><button type="button" class="link" @click="shown = `own:${x.id}`">{{ nameOf(x.prefab) }}</button></th><td>{{ x.count }}</td><td colspan="4">Your own{{ x.replaces ? `, in place of ${readableName(x.replaces)}` : '' }}</td></tr>
              </tbody>
            </table>
          </section>
        </template>
      </main>
    </div>
  </dialog>
</template>

<style scoped>
.rules {
  display: flex;
  flex-direction: column;
  width: min(960px, calc(100vw - 24px));
  height: min(720px, calc(100dvh - 48px));
  margin: auto;
  padding: 0;
  border: 1px solid var(--line-strong);
  border-radius: 0;
  background: var(--surface);
  color: var(--text);
  font-size: 13px;
}

.rules::backdrop {
  background: rgb(0 0 0 / 0.45);
}

.rules > header {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 7px 7px 7px 12px;
  border-bottom: 1px solid var(--line);
}

.rules > header form {
  display: flex;
  gap: 2px;
}

h2 {
  font-size: 14px;
  font-weight: 640;
}

.count {
  margin: 0 auto 0 8px;
  color: var(--muted);
}

.rules :is(select, input:not([type='checkbox'])),
.rules > header button:not(.icon) {
  height: 26px;
  padding: 0 8px;
  border: 0;
  border-radius: 0;
  outline: 0;
  background: var(--well);
  color: var(--text);
}

.rules > header button:not(.icon) {
  background: var(--raised);
}

.rules button:disabled {
  opacity: 0.4;
}

.rules :is(select, input, button):focus-visible {
  outline: 1px solid var(--ember);
  outline-offset: -1px;
}

.rules .wide {
  display: flex;
  gap: 5px;
  width: auto;
  min-width: 24px;
  padding: 0 5px;
}

.rules input[type='checkbox'] {
  accent-color: var(--ember);
}

.both {
  display: grid;
  flex: 1;
  grid-template-columns: 264px minmax(0, 1fr);
  min-height: 0;
}

nav {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-right: 1px solid var(--line);
}

.search,
.add {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 8px;
  padding-left: 8px;
  background: var(--well);
  color: var(--muted);
}

.search input,
.add select {
  flex: 1;
  min-width: 0;
  background: none;
}

.add {
  margin: 2px 8px;
}

.add select option {
  background: var(--surface);
}

.list,
main {
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
}

.list {
  flex: 1;
  padding-bottom: 10px;
}

.list h3 {
  padding: 9px 12px 3px;
}

.item {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  min-height: 25px;
  padding: 0 12px;
  border-left: 2px solid transparent;
  color: var(--text);
  text-align: left;
}

.item button {
  flex: 1;
  min-height: 25px;
  text-align: left;
}

.item .back {
  flex: none;
  min-height: 0;
  height: 22px;
  text-align: center;
}

.back {
  color: var(--listed);
}

.item:hover {
  background: var(--hover);
}

.item[aria-current='true'] {
  background: var(--picked);
}

.item.changed,
.line.changed {
  border-left-color: var(--ember);
}

.off :is(button, label, input:not([type='checkbox']), select) {
  opacity: 0.5;
}

main {
  padding: 10px 14px 16px;
}

main > header,
section > header,
main :deep(.own > header) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
}

main > header h3,
section > header h3,
main :deep(.own h3) {
  color: var(--text);
  font-size: 15px;
  font-weight: 640;
}

h4 {
  margin: 14px 0 4px;
  color: var(--faint);
  font-size: 12px;
  font-weight: 600;
}

.line,
main :deep(.line) {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  margin-left: -10px;
  padding: 1px 0 1px 8px;
  border-left: 2px solid transparent;
}

.line > span,
main :deep(.line > span) {
  flex: 0 0 218px;
  color: var(--muted);
}

.line em {
  margin-left: 6px;
  color: var(--faint);
  font-size: 11.5px;
  font-style: normal;
}

.line i,
main :deep(.line > i) {
  color: var(--faint);
  font-style: normal;
}

.line input[type='number'],
main :deep(.line input[type='number']) {
  width: 92px;
}

main :deep(.line select) {
  min-width: 0;
}

main :deep(.chips) {
  display: flex;
  gap: 2px;
}

main :deep(.chips button) {
  height: 26px;
  padding: 0 10px;
  background: var(--well);
  color: var(--muted);
}

main :deep(.chips button[aria-pressed='true']) {
  background: var(--picked);
  color: var(--text);
}

main :deep(.ways) {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 3px 12px;
}

main :deep(.ways label) {
  display: grid;
  grid-template-columns: 42px auto;
  align-items: center;
  color: var(--faint);
}

main :deep(.about) {
  margin: 0 0 8px;
  color: var(--muted);
}

.link,
main :deep(.link) {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--listed);
}

.link:hover,
main :deep(.link:hover) {
  text-decoration: underline;
}

table {
  width: 100%;
  border-collapse: collapse;
}

table th {
  font-weight: 400;
  text-align: left;
}

thead th {
  color: var(--faint);
  font-size: 12px;
}

tbody tr {
  border-top: 1px solid var(--line);
}

tbody th {
  max-width: 260px;
  box-shadow: inset 2px 0 transparent;
}

tbody tr.changed th {
  box-shadow: inset 2px 0 var(--ember);
}

tbody th > * {
  display: flex;
  align-items: center;
  gap: 7px;
  padding-left: 8px;
}

td {
  padding: 2px 8px 2px 0;
}

.end {
  width: 26px;
  padding: 0;
}

td input[type='number'] {
  width: 68px;
}

.tiers {
  white-space: nowrap;
}

.tiers button {
  width: 22px;
  height: 24px;
  margin-right: 1px;
  background: var(--well);
  color: var(--faint);
}

.tiers button[aria-pressed='true'] {
  background: var(--picked);
  color: var(--text);
}

.hint {
  margin: 4px 0;
  color: var(--muted);
}

.list .hint {
  margin: 4px 12px;
}

.warn,
main :deep(.warn) {
  color: #f0b27a;
}

.bar {
  margin: 0;
  padding: 7px 12px;
  border-bottom: 1px solid var(--line);
}

.state {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin: auto;
  color: var(--muted);
}

.spin {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to {
    rotate: 1turn;
  }
}

@media (prefers-reduced-motion: reduce) {
  .spin {
    animation: none;
  }
}

@media (max-width: 700px) {
  .both {
    grid-template-columns: 1fr;
    grid-template-rows: 40% 1fr;
  }

  nav {
    border-right: 0;
    border-bottom: 1px solid var(--line);
  }
}
</style>

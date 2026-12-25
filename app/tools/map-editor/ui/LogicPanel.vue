<script setup lang="ts">
import { Check, Crosshair, Pencil, Trash2, X } from '@lucide/vue'
import { computed, inject, ref, watch } from 'vue'
import type { PrefabFacts } from '../../rust-files/catalog'
import { editorKey, type LogicTab } from '../editor'
import { type BradleyPath, type Connection, WIRE_COLORS } from '../model/logic'
import { readableName } from '../model/prefabs'
import { lengthOf } from '../model/routes'
import LootFields from './LootFields.vue'
import NpcFields from './NpcFields.vue'
import RangeField from './RangeField.vue'
import RulesFields from './RulesFields.vue'
import ShopFields from './ShopFields.vue'
import { HAS_NEXT_CARBON } from '../model/awaited'
import ZoneFields from './ZoneFields.vue'

const editor = inject(editorKey)!
const { logic, prefabs } = editor

const TABS: { id: LogicTab; name: string; about: string }[] = [
  { id: 'cargo', name: 'Cargo ship', about: 'The way the cargo ship takes around the map, in place of the one the server works out.' },
  { id: 'bradley', name: 'Bradley', about: 'Places for more Bradleys to patrol, anywhere on the map.' },
  { id: 'wires', name: 'Wires', about: 'Connects switches, doors, lights, pumps and the like that are on the map.' },
  { id: 'loot', name: 'Loot', about: 'What is in crates, barrels and boxes. Make a list here, then select crates and pick it for them.' },
  { id: 'shops', name: 'Shops', about: 'What vending machines sell. Make a shop here, then select machines and pick it for them.' },
  ...(HAS_NEXT_CARBON ? [{ id: 'npcs' as const, name: 'NPCs', about: 'Health, weapons and more for scientists and other NPCs, and routes for them to walk.' }] : []),
  ...(HAS_NEXT_CARBON ? [{ id: 'zones' as const, name: 'Zones', about: 'Areas with rules: no building or PvP, radiation, messages, NPCs, or a way to somewhere else.' }] : []),
  { id: 'rules', name: 'Rules', about: 'What happens to everything you place, after players got to it.' },
]
const tab = computed(() => TABS.find((x) => x.id === logic.tab)!)

const items = computed(() => {
  const document = editor.document.value
  void document?.revision.value
  return [...(document?.logic.values() ?? [])]
})
const cargo = computed(() => items.value.find((x) => x.kind === 'cargo') ?? null)
const bradleys = computed(() => items.value.filter((x): x is BradleyPath => x.kind === 'bradley'))
const bradley = computed(() => bradleys.value.find((x) => x.key === logic.key) ?? null)
const wires = computed(() => items.value.filter((x): x is Connection => x.kind === 'wire'))
/** Maps can have thousands, so it's those of the object at hand, or the first few. */
const MOST_WIRES = 50
const listed = computed(() => (logic.object === null ? wires.value.slice(0, MOST_WIRES) : wires.value.filter((x) => x.from === logic.object || x.to === logic.object)))

function edit(name: string, change: Partial<BradleyPath>, series = '') {
  const document = editor.document.value!
  document.edit(name, () => document.change('logic', [{ ...bradley.value!, ...change }]), series)
}

function remove(name: string, key: number) {
  const document = editor.document.value!
  document.edit(name, () => document.change('logic', [], [key]))
  if (logic.key === key) logic.key = null
}

function draw() {
  logic.key = null
  logic.isDrawing = true
}

// ---------- Wires ----------

const objectOf = (key: number | null) => {
  const document = editor.document.value
  void document?.revision.value
  return key === null ? null : document?.objects.get(key) ?? null
}
const object = computed(() => objectOf(logic.object))
const facts = ref<PrefabFacts | null>(null)
const isReading = ref(false)
watch(() => object.value?.prefab, async (id) => {
  facts.value = null
  const path = id === undefined ? undefined : prefabs.pathOf(id)
  if (!path) return
  isReading.value = true
  const found = await editor.factsOf(path)
  if (object.value?.prefab !== id) return
  facts.value = found
  isReading.value = false
}, { immediate: true })

const nameOf = (key: number) => {
  const found = objectOf(key)
  const path = found && prefabs.pathOf(found.prefab)
  return path ? readableName(path) : 'Unknown object'
}
/** The type of the output that was picked: electricity doesn't go into a hose. */
const fromType = ref(-1)
const usedBy = (side: 'from' | 'to', index: number) => wires.value.find((x) => x[side] === logic.object && (side === 'from' ? x.output : x.input) === index)
const canTake = (type: number) => !!logic.from && logic.from.object !== logic.object && (type === fromType.value || type === 3 || fromType.value === 3)

function start(output: number, type: number) {
  const isSame = logic.from?.object === logic.object && logic.from?.output === output
  logic.from = isSame ? null : { object: logic.object!, output }
  fromType.value = type
}

function connect(input: number) {
  const document = editor.document.value!
  const { from } = logic
  if (!from) return
  // One wire to each end, like in the game.
  const old = wires.value.filter((x) => (x.from === from.object && x.output === from.output) || (x.to === logic.object && x.input === input)).map((x) => x.key)
  document.edit('Connect', () => document.change('logic', [{ key: document.nextKey(), kind: 'wire', from: from.object, output: from.output, to: logic.object!, input, color: logic.color, points: [] }], old))
  logic.from = null
}

function look(key: number) {
  const found = objectOf(key)
  if (!found) return
  logic.object = key
  editor.focus(found.position, 25)
}
</script>

<template>
  <div class="panel-body logic-panel">
    <div class="choices parts" role="group" aria-label="What to set up">
      <button v-for="x in TABS" :key="x.id" type="button" :aria-pressed="logic.tab === x.id" @click="(logic.tab = x.id), (logic.key = null), editor.cancelDrawing()">{{ x.name }}</button>
    </div>
    <p class="note">{{ tab.about }} Needs a server with Carbon. Others ignore it.</p>

    <LootFields v-if="logic.tab === 'loot'" />
    <ShopFields v-if="logic.tab === 'shops'" />
    <NpcFields v-if="logic.tab === 'npcs'" />
    <ZoneFields v-if="logic.tab === 'zones'" />
    <RulesFields v-if="logic.tab === 'rules'" />

    <template v-if="logic.tab === 'cargo' || logic.tab === 'bradley'">
      <div v-if="logic.isDrawing" class="two">
        <button type="button" class="button small primary" :disabled="logic.points < (logic.tab === 'cargo' ? 3 : 2)" @click="editor.finishDrawing()"><Check :size="15" /> Finish</button>
        <button type="button" class="button small quiet" @click="editor.cancelDrawing()"><X :size="15" /> Cancel</button>
      </div>
      <button v-else type="button" class="button small primary main" @click="draw"><Pencil :size="15" /> {{ logic.tab === 'cargo' ? (cargo ? 'Draw a new route' : 'Draw the route') : 'Draw a patrol' }}</button>
      <p v-if="logic.isDrawing" class="note">Click around the {{ logic.tab === 'cargo' ? 'island, on the water. The ship is 150 m long and turns slowly, so keep well away from land.' : 'place it should patrol.' }} Enter or a double click finishes.</p>
    </template>

    <section v-if="logic.tab === 'cargo' && cargo">
      <h3>Ship route</h3>
      <p class="note">{{ (lengthOf([...cargo.nodes, cargo.nodes[0]]) / 1000).toFixed(1) }} km around. Click it on the map, then its points to move them.</p>
      <div class="two">
        <button type="button" class="button small" :aria-pressed="logic.key === cargo.key" @click="logic.key = cargo.key">Edit points</button>
        <button type="button" class="button small danger" @click="remove('Delete ship route', cargo.key)"><Trash2 :size="15" /> Delete</button>
      </div>
    </section>

    <template v-if="logic.tab === 'bradley'">
      <section v-if="bradley">
        <label class="named">Name <input class="field" :value="bradley.name" maxlength="40" @change="edit('Rename patrol', { name: ($event.target as HTMLInputElement).value.trim() || bradley.name })" /></label>
        <label class="check"><input type="checkbox" :checked="bradley.isLoop" @change="edit('Change patrol', { isLoop: ($event.target as HTMLInputElement).checked })" /> Closed loop</label>
        <RangeField :model-value="bradley.respawnMinutes" label="New one after" :min="0" :max="240" unit="min" @update:model-value="(x) => edit('Change patrol', { respawnMinutes: x }, 'respawn')" />
        <p class="note">{{ bradley.respawnMinutes ? 'Counted from when it was destroyed.' : 'At 0 it follows the server’s own setting, bradley.respawndelayminutes.' }}</p>
        <button type="button" class="button small danger" @click="remove('Delete patrol', bradley.key)"><Trash2 :size="15" /> Delete</button>
      </section>
      <section v-if="bradleys.length">
        <h3>Patrols</h3>
        <ul class="items">
          <li v-for="x in bradleys" :key="x.key">
            <button type="button" :aria-pressed="logic.key === x.key" @click="logic.key = x.key"><span>{{ x.name }}</span><small>{{ x.nodes.length }} points</small></button>
            <button type="button" class="icon" :aria-label="`Look at ${x.name}`" @click="(logic.key = x.key), editor.focus(x.nodes[0], 120)"><Crosshair :size="14" /></button>
          </li>
        </ul>
      </section>
    </template>

    <template v-if="logic.tab === 'wires'">
      <p v-if="!prefabs.isKnown.value" class="note">Open Rust’s folder first, so the editor can read which sockets things have.</p>
      <label class="named" title="Of the wires you connect from now on">Color
        <select v-model="logic.color" class="field"><option v-for="x in WIRE_COLORS" :key="x" :value="x">{{ x === 'LightBlue' ? 'Light blue' : x === 'Invisible' ? 'Can’t be seen' : x }}</option></select>
      </label>
      <p v-if="logic.from" class="busy">From {{ nameOf(logic.from.object) }}. Click what it goes to, then pick an input. <button type="button" class="link" @click="logic.from = null">Cancel</button></p>
      <section v-if="object">
        <h3>{{ nameOf(object.key) }}</h3>
        <p v-if="isReading" class="note">Reading its sockets</p>
        <p v-else-if="!facts?.inputs && !facts?.outputs" class="note">This has nothing to connect.</p>
        <template v-else>
          <div v-if="facts.inputs?.length" class="sockets">
            <h4>Inputs</h4>
            <button v-for="(x, i) in facts.inputs" :key="i" type="button" :disabled="!canTake(x.type)" :class="{ used: usedBy('to', i) }" @click="connect(i)"><span>{{ x.name || `Input ${i + 1}` }}</span><small>{{ usedBy('to', i) ? nameOf(usedBy('to', i)!.from) : 'free' }}</small></button>
          </div>
          <div v-if="facts.outputs?.length" class="sockets">
            <h4>Outputs</h4>
            <button v-for="(x, i) in facts.outputs" :key="i" type="button" :aria-pressed="logic.from?.object === object.key && logic.from?.output === i" :class="{ used: usedBy('from', i) }" @click="start(i, x.type)"><span>{{ x.name || `Output ${i + 1}` }}</span><small>{{ usedBy('from', i) ? nameOf(usedBy('from', i)!.to) : 'free' }}</small></button>
          </div>
        </template>
      </section>
      <p v-else class="note">Click a switch, a door controller or anything else with sockets. Pick an output, click the next thing, and pick its input.</p>
      <section v-if="listed.length">
        <h3>{{ logic.object === null ? `Wires (${wires.length.toLocaleString('en-US')})` : 'Its wires' }}</h3>
        <ul class="items">
          <li v-for="x in listed" :key="x.key">
            <button type="button" @click="look(x.from)"><span>{{ nameOf(x.from) }} to {{ nameOf(x.to) }}</span></button>
            <button type="button" class="icon" aria-label="Delete this wire" @click="remove('Delete wire', x.key)"><Trash2 :size="14" /></button>
          </li>
        </ul>
        <p v-if="logic.object === null && wires.length > MOST_WIRES" class="note">Click something on the map to see the wires it has.</p>
      </section>
    </template>
  </div>
</template>

<style scoped>
.logic-panel.panel-body.panel-body .parts {
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0;
  background: var(--well);
}

.logic-panel.panel-body.panel-body .parts button {
  justify-content: center;
  padding: 0 4px;
  color: var(--muted);
  font-weight: 560;
}

.logic-panel.panel-body.panel-body .parts button:hover,
.logic-panel.panel-body.panel-body .parts button[aria-pressed='true'] {
  color: #fff;
}

h4 {
  margin: 8px 0 4px;
  color: var(--faint);
  font-size: 12.5px;
  font-weight: 560;
}

.sockets {
  display: grid;
  gap: 4px;
}

.sockets button {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  min-height: 24px;
  padding: 2px 6px;
  border: 1px solid var(--line-strong);
  background: var(--well);
  text-align: left;
}

.sockets button:not(:disabled):hover {
  border-color: var(--faint);
}

.sockets button[aria-pressed='true'] {
  border-color: var(--ember);
  background: var(--ember-tint);
}

.sockets small {
  color: var(--faint);
}

.sockets .used small {
  color: var(--good);
}

.busy {
  color: var(--warn);
}

.link {
  text-decoration: underline;
}
</style>

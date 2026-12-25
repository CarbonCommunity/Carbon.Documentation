<script setup lang="ts">
import { Check, Copy, Crosshair, Pencil, Plus, Trash2, X } from '@lucide/vue'
import { computed, inject } from 'vue'
import ItemPicker from '../../layout-designer/ui/inspector/ItemPicker.vue'
import { editorKey } from '../editor'
import type { NpcProfile, NpcRoute } from '../model/logic'
import { lengthOf } from '../model/routes'
import RangeField from './RangeField.vue'
import { useProfiles } from './use-profiles'

type Amount = 'health' | 'sees' | 'hears' | 'loses' | 'roams'

/** What is left empty stays as the game has it. */
const AMOUNTS: { id: Amount; name: string; about: string; least: number; most: number }[] = [
  { id: 'health', name: 'Health', about: 'Most scientists have 150 to 215', least: 1, most: 100000 },
  { id: 'sees', name: 'Sees (m)', about: 'How far away it can see someone', least: 1, most: 500 },
  { id: 'hears', name: 'Hears (m)', about: 'How far away it can hear someone', least: 0, most: 500 },
  { id: 'loses', name: 'Gives up (m)', about: 'How far away someone has to be for it to let go of them', least: 1, most: 1000 },
  { id: 'roams', name: 'Roams (m)', about: 'How far it walks away from its place. 0 is not at all. With a route it walks that instead', least: 0, most: 500 },
]

const editor = inject(editorKey)!
const { logic } = editor
const { all, open, key, add, change, rename, remove, wearers, show } = useProfiles<NpcProfile>('npc', () => ({ outfit: [], weapon: 0, damage: 1, spread: 1 }), 'NPC')

const loots = computed(() => {
  void editor.document.value?.revision.value
  return [...(editor.document.value?.logic.values() ?? [])].flatMap((x) => (x.kind === 'loot' ? [x.name] : []))
})

const textOf = (event: Event) => (event.target as HTMLInputElement).value
const digits = (event: Event) => textOf(event).replace(/\D/g, '') || undefined

function setAmount({ id, least, most }: (typeof AMOUNTS)[number], event: Event) {
  const text = textOf(event).trim()
  const amount = text === '' || !Number.isFinite(Number(text)) ? undefined : Math.min(most, Math.max(least, Number(text)))
  change('Change NPC', { [id]: amount })
  ;(event.target as HTMLInputElement).value = String(amount ?? '')
}

function setClothes(index: number, by: Partial<NpcProfile['outfit'][number]>) {
  change('Change outfit', { outfit: open.value!.outfit.map((x, i) => (i === index ? { ...x, ...by } : x)) })
}

// ---------- Routes ----------

const routes = useProfiles<NpcRoute>('route', () => ({ nodes: [], isLoop: false }), 'Route')
const allRoutes = routes.all
const route = computed(() => allRoutes.value.find((x) => x.key === logic.key) ?? null)

function pickRoute(x: NpcRoute) {
  routes.key.value = logic.key = x.key
}

/** Picked on the map, the list doesn't know of it yet. */
function onRoute(run: () => void) {
  routes.key.value = logic.key
  run()
}

function draw() {
  logic.key = null
  logic.isDrawing = true
}

function look(x: NpcRoute) {
  pickRoute(x)
  editor.focusSelection()
}
</script>

<template>
  <div class="fields">
    <div class="row">
      <button type="button" class="button small primary" @click="add()"><Plus :size="15" /> New NPC</button>
      <button v-if="open" type="button" class="button small" @click="add(open)"><Copy :size="15" /> Copy</button>
      <button v-if="open" type="button" class="button small danger" @click="remove"><Trash2 :size="15" /> Delete</button>
    </div>
    <label v-if="all.length > 1" class="named">NPC
      <select class="field" :value="open?.key" @change="key = Number(textOf($event))"><option v-for="x in all" :key="x.key" :value="x.key">{{ x.name }}</option></select>
    </label>
    <section v-if="open">
      <label class="named">Name <input class="field" :value="open.name" maxlength="40" @change="rename(textOf($event))" /></label>
      <p class="note">{{ wearers.length ? `${wearers.length} on the map ${wearers.length === 1 ? 'has' : 'have'} it.` : 'Select an NPC on the map, then pick it under Settings.' }} <button v-if="wearers.length" type="button" class="link" @click="show">Select them</button></p>
      <label v-for="x in AMOUNTS" :key="x.id" class="named" :title="x.about">{{ x.name }}
        <input class="field" type="number" :min="x.least" :max="x.most" :value="open[x.id] ?? ''" placeholder="As the game has it" @change="setAmount(x, $event)" />
      </label>
      <label class="named">Corpse loot
        <select class="field" :value="open.loot ?? ''" @change="change('Change NPC', { loot: textOf($event) || undefined })">
          <option value="">As the game has it</option>
          <option v-if="open.loot && !loots.includes(open.loot)" :value="open.loot">{{ open.loot }} (missing)</option>
          <option v-for="x in loots" :key="x" :value="x">{{ x }}</option>
        </select>
      </label>
    </section>
    <section v-if="open">
      <h3>Weapon</h3>
      <div class="line">
        <ItemPicker :value="open.weapon" label="Weapon" @change="(weapon) => change('Change weapon', { weapon })" />
        <input v-if="open.weapon" class="field skin" inputmode="numeric" maxlength="20" placeholder="Skin ID" aria-label="Skin ID of the weapon" :value="open.weaponSkin ?? ''" @change="change('Change weapon', { weaponSkin: digits($event) })" />
        <button v-if="open.weapon" type="button" class="icon" aria-label="Leave it its own weapon" title="Its own weapon" @click="change('Change weapon', { weapon: 0, weaponSkin: undefined })"><X :size="14" /></button>
      </div>
      <p v-if="!open.weapon" class="note">It has its own until you pick one.</p>
      <RangeField :model-value="open.damage" label="Damage" title="How many times as much as it has in the game" :min="0" :max="5" :step="0.1" unit="×" @update:model-value="(damage) => change('Change weapon', { damage }, 'damage')" />
      <RangeField :model-value="open.spread" label="Aim spread" title="Less hits more often" :min="0.1" :max="5" :step="0.1" unit="×" @update:model-value="(spread) => change('Change weapon', { spread }, 'spread')" />
    </section>
    <section v-if="open">
      <h3>Outfit</h3>
      <p class="note">{{ open.outfit.length ? 'The newer scientists (scientist2) keep their own clothes and weapon skins.' : 'It has its own clothes.' }}</p>
      <div v-for="(x, i) in open.outfit" :key="i" class="line">
        <ItemPicker :value="x.item" label="Clothing" @change="(item) => setClothes(i, { item })" />
        <input class="field skin" inputmode="numeric" maxlength="20" placeholder="Skin ID" aria-label="Skin ID" :value="x.skin ?? ''" @change="setClothes(i, { skin: digits($event) })" />
        <button type="button" class="icon" aria-label="Take it off" @click="change('Change outfit', { outfit: open.outfit.filter((_, at) => at !== i) })"><X :size="14" /></button>
      </div>
      <button type="button" class="button small" @click="change('Change outfit', { outfit: [...open.outfit, { item: 0 }] })"><Plus :size="15" /> Add clothing</button>
    </section>

    <section>
      <h3>Routes</h3>
      <div v-if="logic.isDrawing" class="two">
        <button type="button" class="button small primary" :disabled="logic.points < 2" @click="editor.finishDrawing()"><Check :size="15" /> Finish</button>
        <button type="button" class="button small quiet" @click="editor.cancelDrawing()"><X :size="15" /> Cancel</button>
      </div>
      <button v-else type="button" class="button small main" @click="draw"><Pencil :size="15" /> Draw a route</button>
      <p class="note">{{ logic.isDrawing ? 'Click where they should walk, also on floors. Back at the first point it becomes a loop. Enter or a double click finishes.' : 'Pick it for an NPC on the map, under Route. Several can share one.' }}</p>
      <ul v-if="allRoutes.length" class="items">
        <li v-for="x in allRoutes" :key="x.key">
          <button type="button" :aria-pressed="logic.key === x.key" @click="pickRoute(x)"><span>{{ x.name }}</span><small>{{ Math.round(lengthOf(x.isLoop ? [...x.nodes, x.nodes[0]] : x.nodes)).toLocaleString('en-US') }} m</small></button>
          <button type="button" class="icon" :aria-label="`Look at ${x.name}`" title="Look at it" @click="look(x)"><Crosshair :size="14" /></button>
        </li>
      </ul>
      <template v-if="route">
        <label class="named">Name <input class="field" :value="route.name" maxlength="40" @change="onRoute(() => routes.rename(textOf($event)))" /></label>
        <label class="check" title="Else they go back and forth"><input type="checkbox" :checked="route.isLoop" @change="onRoute(() => routes.change('Change route', { isLoop: ($event.target as HTMLInputElement).checked }))" /> Closed loop</label>
        <button type="button" class="button small danger" @click="onRoute(routes.remove), (logic.key = null)"><Trash2 :size="15" /> Delete route</button>
      </template>
    </section>
  </div>
</template>

<style scoped>
.link {
  text-decoration: underline;
}

.line {
  display: flex;
  align-items: center;
  gap: 4px;
}

.line .skin {
  flex: 0 0 84px;
  width: 84px;
  min-width: 0;
  padding: 2px 5px;
}

.line :deep(.picker input) {
  height: 25px;
  border-color: var(--line-strong);
  background: var(--well);
}

.icon {
  flex: none;
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  color: var(--faint);
}

.icon:hover {
  color: var(--text);
}
</style>

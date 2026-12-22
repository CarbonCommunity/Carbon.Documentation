<script setup lang="ts">
import { computed, reactive } from 'vue'
import CopyButton from './CopyButton.vue'

interface Speed {
  id: string
  name: string
  covers: string
  convars: string[]
  /** Most values multiply how long something takes. This one divides it. */
  isRate?: boolean
}

const STOPS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 5, 10]
const NORMAL = STOPS.indexOf(1)

const speeds: Speed[] = [
  { id: 'furnaces', name: 'Furnaces', covers: 'Every furnace: small, large and electric', convars: ['c.ovenblacklistspeedmultiplier'] },
  { id: 'ovens', name: 'Campfires, grills and refineries', covers: 'Everything that cooks and is not a furnace', convars: ['c.ovenspeedmultiplier'] },
  { id: 'recycler', name: 'Recyclers', covers: 'At monuments', convars: ['c.recycletickmultiplier'] },
  { id: 'safezone', name: 'Safe zone recyclers', covers: 'At Outpost, Bandit Camp and other safe zones', convars: ['c.safezonerecycletickmultiplier'] },
  {
    id: 'crafting',
    name: 'Crafting',
    covers: 'With and without a workbench',
    convars: ['c.craftingspeedmultiplier_nowb', 'c.craftingspeedmultiplier_wb1', 'c.craftingspeedmultiplier_wb2', 'c.craftingspeedmultiplier_wb3'],
  },
  { id: 'mixing', name: 'Mixing table', covers: 'Teas, explosives, gunpowder', convars: ['c.mixingspeedmultiplier'], isRate: true },
  { id: 'research', name: 'Research table', covers: 'Turning an item into a blueprint', convars: ['c.researchdurationmultiplier'] },
  { id: 'vending', name: 'Vending machines', covers: 'The wait after you press buy', convars: ['c.vendingbuydurationmultiplier'] },
  { id: 'excavator', name: 'Giant Excavator', covers: 'Resources per minute. Applies after a restart', convars: ['c.excavatortimeforfullresourcesmultiplier'] },
]

const switches = [
  { id: 'techtree', name: 'Switch off tech tree unlocks', convar: 'c.notechtreeunlock' },
  { id: 'give', name: 'Hide the chat message when an admin gives items', convar: 'c.nogivenotices' },
  { id: 'green', name: 'Show admin names in the normal chat color', convar: 'c.noadminchatcolor' },
]

const stops = reactive<Record<string, number>>(Object.fromEntries(speeds.map((speed) => [speed.id, NORMAL])))
stops.furnaces = STOPS.indexOf(2)
const on = reactive<Record<string, boolean>>({})

const changed = computed(() => speeds.filter((speed) => stops[speed.id] !== NORMAL))
const lines = computed(() => [
  ...changed.value.flatMap((speed) => speed.convars.map((convar) => `${convar} ${valueOf(speed)}`)),
  ...switches.filter((item) => on[item.id]).map((item) => `${item.convar} 1`),
])

function valueOf(speed: Speed) {
  const times = STOPS[stops[speed.id]]
  return String(Number((speed.isRate ? times : 1 / times).toFixed(3)))
}

function say(times: number) {
  if (times === 1) return 'as in Rust'
  if (times === 2) return 'twice as fast'
  if (times === 0.5) return 'half as fast'
  return times > 1 ? `${times} times as fast` : `${times * 100}% speed`
}

function reset() {
  for (const speed of speeds) stops[speed.id] = NORMAL
  for (const item of switches) on[item.id] = false
}
</script>

<template>
  <section class="tuner" aria-label="Command builder">
    <div class="speeds">
      <div v-for="speed in speeds" :key="speed.id" class="speed" :class="{ changed: stops[speed.id] !== NORMAL }">
        <label :for="`tune-${speed.id}`">{{ speed.name }}<small>{{ speed.covers }}</small></label>
        <input :id="`tune-${speed.id}`" v-model.number="stops[speed.id]" type="range" min="0" :max="STOPS.length - 1" step="1" :aria-valuetext="say(STOPS[stops[speed.id]])" />
        <output :for="`tune-${speed.id}`">{{ say(STOPS[stops[speed.id]]) }}</output>
      </div>
    </div>

    <div class="switches">
      <label v-for="item in switches" :key="item.id"><input v-model="on[item.id]" type="checkbox" /> {{ item.name }}</label>
    </div>

    <div class="result" aria-live="polite">
      <header>
        <span>Type this in the server console</span>
        <span v-if="changed.length" class="tag warn">Lists you as Modded</span>
        <span v-else-if="lines.length" class="tag good">Allowed on Community</span>
        <button type="button" class="button quiet small" :disabled="!lines.length" @click="reset">Reset</button>
        <CopyButton v-if="lines.length" :text="lines.join('\n')" label="Copy the commands" />
      </header>
      <pre v-if="lines.length"><code>{{ lines.join('\n') }}</code></pre>
      <p v-else>Move a slider. Everything that says “as in Rust” is left alone.</p>
    </div>
  </section>
</template>

<style scoped>
.tuner {
  margin-top: 24px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-large);
  background: var(--panel);
  box-shadow: var(--lift);
}

.speeds {
  padding: 10px 20px;
}

.speed {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 190px 124px;
  gap: 6px 20px;
  align-items: center;
  padding: 9px 0;
}

.speed + .speed {
  border-top: 1px solid var(--line);
}

label {
  font-size: 15px;
  font-weight: 560;
  line-height: 1.4;
}

small {
  display: block;
  color: var(--faint);
  font-size: 13px;
  font-weight: 400;
}

input {
  accent-color: var(--ember);
}

input[type='range'] {
  width: 100%;
  margin: 0;
  cursor: pointer;
}

output {
  color: var(--faint);
  font-size: 14px;
}

.changed output {
  color: var(--ember);
  font-weight: 560;
}

.switches {
  display: grid;
  gap: 8px;
  padding: 16px 20px;
  border-top: 1px solid var(--line);
}

.switches label {
  display: flex;
  gap: 10px;
  align-items: baseline;
  font-weight: 400;
  cursor: pointer;
}

.result {
  border-top: 1px solid var(--line-strong);
  border-radius: 0 0 var(--radius-large) var(--radius-large);
  background: var(--bg-sunken);
}

header {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 10px;
  align-items: center;
  min-height: 48px;
  padding: 8px 12px 0 20px;
  color: var(--muted);
  font-size: 13.5px;
}

header .button {
  margin-left: auto;
}

.tuner pre {
  padding: 6px 20px 18px;
  overflow-x: auto;
  font-size: 14px;
  line-height: 1.75;
}

.tuner .result p {
  margin: 0;
  padding: 6px 20px 18px;
  color: var(--faint);
  font-size: 14.5px;
}

@media (max-width: 640px) {
  .speed {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .speed label {
    grid-column: 1 / -1;
  }
}

.tuner pre code {
  padding: 0;
  background: none;
}
</style>

<script setup lang="ts">
import { Check, CircleAlert, CircleCheck, Crosshair, Info, ListChecks, Replace, TriangleAlert, Wrench, X } from '@lucide/vue'
import { computed, inject, onMounted, ref } from 'vue'
import { editorKey } from '../editor'
import { KINDS } from '../model/kinds'
import type { MapCheck } from './checker'
import type { Finding } from './checks'

/** What would go wrong with this map on a server, with a way to each place and a repair where there is one. */
const props = defineProps<{ check: MapCheck }>()
const { findings, progress, isOld, problem } = props.check
const editor = inject(editorKey)!
const ICONS = { bad: CircleAlert, warn: TriangleAlert, info: Info }
const isFine = computed(() => !!findings.value && !findings.value.some((x) => x.level !== 'info'))
const isFixing = ref('')
/** Which of its places a finding showed last. */
const shown = ref<Record<string, number>>({})

onMounted(() => props.check.glance())

type Places = Pick<Finding, 'id' | 'keys' | 'places'>
const placesOf = (x: Places) => x.keys?.filter((key) => editor.document.value?.objects.has(key)).length ?? x.places?.length ?? 0

/** One place after the other with each click. */
function go(x: Places) {
  const count = placesOf(x)
  if (!count) return
  const at = ((shown.value[x.id] ?? -1) + 1) % count
  shown.value[x.id] = at
  const document = editor.document.value!
  if (!x.keys) return editor.focus(x.places![at], 160)
  const object = document.objects.get(x.keys.filter((key) => document.objects.has(key))[at])!
  editor.tool.value = 'select'
  editor.select([object.key])
  // The middle of a monument is often inside of something.
  if (KINDS[1].has(editor.prefabs.pathOf(object.prefab) ?? '')) editor.focus(object.position, 260)
  else editor.focusSelection()
}

function selectAll(x: Finding) {
  editor.tool.value = 'select'
  editor.select(x.keys!)
}

/** What the game doesn't have any more, the commonest kind first. Each kind was something else, so each gets its own replacement. */
function goneOf(x: Finding) {
  const kinds = new Map<number, number[]>()
  for (const key of x.keys ?? []) {
    const object = editor.document.value?.objects.get(key)
    if (!object || editor.prefabs.pathOf(object.prefab)) continue
    const keys = kinds.get(object.prefab)
    if (keys) keys.push(key)
    else kinds.set(object.prefab, [key])
  }
  return [...kinds.values()].sort((a, b) => b.length - a.length)
}
const gone = computed(() => {
  void editor.document.value?.revision.value
  const unknown = findings.value?.find((x) => x.id === 'unknown')
  return unknown ? goneOf(unknown) : []
})

function replaceGone() {
  editor.tool.value = 'select'
  editor.select(gone.value[0])
  editor.focusSelection()
  editor.quick.value = { use: 'replace', at: null }
}

async function fix(x: Finding) {
  isFixing.value = x.id
  await props.check.fix(x)
  isFixing.value = ''
}
</script>

<template>
  <div class="panel-body">
    <div class="top">
      <button type="button" class="button small" :class="{ primary: !findings || isOld }" :disabled="!!progress" @click="check.start()"><ListChecks :size="15" /> {{ findings ? 'Check again' : 'Check the map' }}</button>
      <p class="note" role="status">{{ progress ? progress.text : isOld && findings ? 'The map changed since.' : '' }}</p>
    </div>
    <span class="bar" :style="{ '--part': progress?.part ?? 0 }" :class="{ on: progress }" />
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
    <p v-if="!findings && !progress" class="note">Finds what keeps players from spawning, breaks loot or can’t load, before your players do.</p>
    <p v-if="isFine" class="fine"><CircleCheck :size="17" /> Nothing found that would keep this map from working.</p>
    <ul v-if="findings">
      <li v-for="x in findings" :key="x.id" :class="x.level">
        <component :is="ICONS[x.level]" :size="16" :aria-label="x.level === 'bad' ? 'Serious' : x.level === 'warn' ? 'Worth a look' : 'Good to know'" />
        <div>
          <h4>{{ x.title }}</h4>
          <p>{{ x.text }}</p>
          <div v-for="list in x.lists" :key="list.title" class="list" :class="{ good: list.isGood }">
            <h5>{{ list.title }}</h5>
            <template v-for="(row, i) in list.rows" :key="i">
              <button v-if="placesOf({ id: '', keys: row.keys ?? [] })" type="button" title="Each click goes to the next one" @click="go({ id: `${x.id} ${list.title} ${i}`, keys: row.keys })"><component :is="list.isGood ? Check : X" :size="13" /><span>{{ row.text }}</span><b v-if="row.count">{{ row.count.toLocaleString('en-US') }}</b><Crosshair :size="13" /></button>
              <p v-else><component :is="list.isGood ? Check : X" :size="13" /><span>{{ row.text }}</span><b v-if="row.count">{{ row.count.toLocaleString('en-US') }}</b></p>
            </template>
          </div>
          <div v-if="x.fix || placesOf(x)" class="row">
            <button v-if="placesOf(x)" type="button" class="button small" :title="placesOf(x) > 1 ? 'Each click goes to the next one' : 'Go to where it is'" @click="go(x)"><Crosshair :size="13" /> Go there<small v-if="placesOf(x) > 1">{{ shown[x.id] === undefined ? '' : `${shown[x.id] + 1} of ` }}{{ placesOf(x).toLocaleString('en-US') }}</small></button>
            <button v-if="x.keys && placesOf(x) > 1" type="button" class="button small" @click="selectAll(x)">Select all</button>
            <button v-if="x.id === 'unknown' && gone.length" type="button" class="button small" title="Goes there and asks what to put in their place" @click="replaceGone"><Replace :size="13" /> {{ gone.length > 1 && gone[0].length > 1 ? `Replace ${gone[0].length.toLocaleString('en-US')} alike` : 'Replace' }}</button>
            <button v-if="x.fix" type="button" class="button small primary" title="Ctrl Z takes it back" :disabled="!!progress || !!isFixing" @click="fix(x)"><Wrench :size="13" /> {{ isFixing === x.id ? 'Working on it' : x.fix.name }}</button>
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.top {
  display: flex;
  align-items: center;
  gap: 9px;
}

.bar {
  height: 2px;
  opacity: 0;
  transition: opacity 0.2s;
}

.bar.on {
  opacity: 1;
}

.bar::after {
  display: block;
  height: 100%;
  background: var(--ember);
  transform: scaleX(var(--part));
  transform-origin: left;
  content: '';
}

.fine {
  display: flex;
  gap: 7px;
  padding: 3px 0;
}

.fine svg {
  flex: none;
  color: var(--good);
}

ul {
  display: grid;
  gap: 11px;
  margin: 0;
  padding: 0;
  list-style: none;
}

li {
  display: grid;
  grid-template-columns: 23px minmax(0, 1fr);
}

li > svg {
  margin-top: 1px;
  color: var(--faint);
}

.bad > svg {
  color: var(--bad);
}

.warn > svg {
  color: var(--warn);
}

h4 {
  color: var(--text);
  font-size: 13px;
  font-weight: 620;
  line-height: 1.35;
  text-wrap: wrap;
}

li p {
  margin: 1px 0 5px;
  color: var(--muted);
  line-height: 1.42;
}

.list {
  margin: 4px 0 8px;
}

h5 {
  margin: 0 0 2px;
  color: var(--faint);
  font-size: 11px;
  font-weight: 620;
}

.list p,
.list button {
  display: flex;
  gap: 6px;
  width: 100%;
  margin: 0;
  padding: 2px 4px 2px 0;
  border: 0;
  background: none;
  color: var(--muted);
  font: inherit;
  line-height: 1.42;
  text-align: left;
}

.list button {
  cursor: pointer;
}

.list button:hover {
  background: var(--hover);
  color: var(--text);
}

.list span {
  flex: 1;
  min-width: 0;
}

.list svg {
  flex: none;
  margin-top: 3px;
  color: var(--faint);
}

.list b {
  color: var(--text);
  font-weight: 560;
  font-variant-numeric: tabular-nums;
}

.good svg:first-child {
  color: var(--good);
}

small {
  margin-left: 2px;
  color: var(--faint);
  font-variant-numeric: tabular-nums;
}
</style>

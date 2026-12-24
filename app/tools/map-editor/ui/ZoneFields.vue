<script setup lang="ts">
import { Check, Circle, Copy, Crosshair, Pencil, Pentagon, Square, Trash2, X } from '@lucide/vue'
import { type Component, computed, inject, nextTick, useTemplateRef, watch } from 'vue'
import { editorKey } from '../editor'
import { changeZone, duplicateZone, pickedZone, removeZone, renameZone } from '../model/zone-actions'
import { doesNothing, isCrossed, type MapZone, outlineOf, reshaped, ZONE_NPCS, ZONE_PRESETS, ZONE_RULES, type ZoneNpcs, type ZoneRule, type ZoneShape, zonesIn, zoneText } from '../model/zones'
import RangeField from './RangeField.vue'

const SHAPES: { id: ZoneShape; name: string; about: string; icon: Component }[] = [
  { id: 'sphere', name: 'Ball', about: 'Press where its middle is and drag outward.', icon: Circle },
  { id: 'box', name: 'Box', about: 'Press at one corner and drag to the other.', icon: Square },
  { id: 'outline', name: 'Outline', about: 'Click its corners one after another. Enter or a double click finishes.', icon: Pentagon },
]

const editor = inject(editorKey)!
const { logic, zones: options } = editor
const shape = computed(() => SHAPES.find((x) => x.id === options.shape)!)
const preset = computed(() => ZONE_PRESETS.find((x) => x.id === options.preset) ?? ZONE_PRESETS[0])

const all = computed(() => {
  void editor.document.value?.revision.value
  return zonesIn(editor.document.value?.logic.values() ?? [])
})
const zone = computed(() => {
  void editor.document.value?.revision.value
  return pickedZone(editor)
})
const others = computed(() => all.value.filter((x) => x.key !== zone.value?.key))
const isLost = computed(() => !!zone.value?.target && !others.value.some((x) => x.name === zone.value!.target))

const change = (by: Partial<MapZone>, series = '') => changeZone(editor, 'Change zone', by, series)
const heightAt = (x: number, z: number) => editor.document.value!.heightAt(x, z)
const reshape = (by: Partial<MapZone>, series: string) => change(reshaped(zone.value!, by, heightAt), series)
const textOf = (event: Event) => (event.target as HTMLInputElement).value
const isOn = (event: Event) => (event.target as HTMLInputElement).checked

/** Picked on the map, it can be anywhere in the list. */
const list = useTemplateRef('list')
watch(() => logic.key, () => nextTick(() => {
  const row = list.value?.querySelector<HTMLElement>('[aria-pressed="true"]')?.parentElement
  if (!row || !list.value) return
  const [top, bottom] = [row.offsetTop - list.value.offsetTop, row.offsetTop - list.value.offsetTop + row.offsetHeight]
  if (top < list.value.scrollTop) list.value.scrollTop = top
  else if (bottom > list.value.scrollTop + list.value.clientHeight) list.value.scrollTop = bottom - list.value.clientHeight
}), { immediate: true })

function draw() {
  logic.key = null
  logic.isDrawing = true
}

function look(x: MapZone) {
  logic.key = x.key
  editor.focusSelection()
}

function setRule(id: ZoneRule, on: boolean) {
  change({ rules: ZONE_RULES.map((x) => x.id).filter((x) => (x === id ? on : zone.value!.rules.includes(x))) })
}

/** Over the ground in the middle, which says more than over the sea. */
const ground = computed(() => (zone.value ? heightAt(zone.value.position[0], zone.value.position[2]) : 0))
const tenth = (x: number) => Math.round(x * 10) / 10

function setNpcs(by: Partial<ZoneNpcs>, series = '') {
  const { npcs } = zone.value!
  change({ npcs: by.prefab === '' ? null : { prefab: ZONE_NPCS[0].prefab, count: 3, respawnMinutes: 15, ...npcs, ...by } }, series)
}
</script>

<template>
  <div class="fields">
    <div class="segments shapes" role="group" aria-label="Shape">
      <button v-for="x in SHAPES" :key="x.id" type="button" class="shape" :aria-pressed="options.shape === x.id" :title="x.about" @click="(options.shape = x.id), editor.cancelDrawing()"><component :is="x.icon" :size="13" /> {{ x.name }}</button>
    </div>
    <label class="named" :title="preset.about">Starts as
      <select v-model="options.preset" class="field"><option v-for="x in ZONE_PRESETS" :key="x.id" :value="x.id" :title="x.about">{{ x.name }}</option></select>
    </label>
    <div v-if="logic.isDrawing" class="two">
      <button v-if="options.shape === 'outline'" type="button" class="button small primary" :disabled="logic.points < 3" @click="editor.finishDrawing()"><Check :size="15" /> Finish</button>
      <button type="button" class="button small quiet" @click="editor.cancelDrawing()"><X :size="15" /> Cancel</button>
    </div>
    <button v-else type="button" class="button small primary main" @click="draw"><Pencil :size="15" /> Draw a zone</button>
    <p class="note">{{ logic.isDrawing ? shape.about : preset.about }}</p>

    <section v-if="all.length">
      <h3>Zones</h3>
      <ul ref="list" class="items zones">
        <li v-for="x in all" :key="x.key">
          <button type="button" :aria-pressed="logic.key === x.key" :title="zoneText(x)" @click="logic.key = x.key"><i :style="{ background: x.color }" /><span>{{ x.name }}</span><small>{{ zoneText(x) }}</small></button>
          <button type="button" class="icon" :aria-label="`Look at ${x.name}`" title="Look at it" @click="look(x)"><Crosshair :size="14" /></button>
        </li>
      </ul>
    </section>

    <template v-if="zone">
      <section>
        <label class="named">Name
          <span class="titled">
            <input type="color" aria-label="Color" title="Color, in here and on the map players see" :value="zone.color" @change="change({ color: textOf($event) })" />
            <input class="field" :value="zone.name" maxlength="40" @change="renameZone(editor, textOf($event)), (($event.target as HTMLInputElement).value = zone!.name)" />
          </span>
        </label>
        <template v-if="zone.shape === 'sphere'">
          <RangeField :model-value="zone.radius" label="Radius" :min="1" :max="500" unit="m" @update:model-value="(radius) => reshape({ radius }, 'radius')" />
          <RangeField :model-value="tenth(zone.position[1] - ground)" label="Over the ground" :min="-100" :max="300" unit="m" @update:model-value="(y) => reshape({ position: [zone!.position[0], ground + y, zone!.position[2]] }, 'height')" />
        </template>
        <template v-else>
          <template v-if="zone.shape === 'box'">
            <RangeField :model-value="zone.size[0]" label="Width" :min="1" :max="1000" unit="m" @update:model-value="(x) => reshape({ size: [x, zone!.size[1]] }, 'width')" />
            <RangeField :model-value="zone.size[1]" label="Depth" :min="1" :max="1000" unit="m" @update:model-value="(x) => reshape({ size: [zone!.size[0], x] }, 'depth')" />
            <RangeField :model-value="zone.turn" label="Turned by" :min="0" :max="359" unit="°" @update:model-value="(turn) => reshape({ turn }, 'turn')" />
          </template>
          <RangeField :model-value="tenth(zone.top - ground)" label="Up to" :min="-100" :max="300" unit="m" @update:model-value="(x) => change({ top: Math.max(zone!.bottom + 1, tenth(ground + x)) }, 'top')" />
          <RangeField :model-value="tenth(ground - zone.bottom)" label="Down to" :min="-300" :max="200" unit="m" @update:model-value="(x) => change({ bottom: Math.min(zone!.top - 1, tenth(ground - x)) }, 'bottom')" />
          <p class="note">From the ground in the middle, {{ tenth(ground) }} m high.</p>
        </template>
        <p v-if="zone.shape === 'outline' && isCrossed(outlineOf(zone))" class="note problem">Its sides cross each other, so parts of it count as outside.</p>
        <div class="two">
          <button type="button" class="button small" title="Ctrl D" @click="duplicateZone(editor)"><Copy :size="15" /> Duplicate</button>
          <button type="button" class="button small danger" title="Del" @click="removeZone(editor)"><Trash2 :size="15" /> Delete</button>
        </div>
        <p v-if="doesNothing(zone)" class="note problem">It does nothing yet. Set something below.</p>
      </section>

      <section>
        <h3>Rules</h3>
        <label v-for="x in ZONE_RULES" :key="x.id" class="check" :title="x.about"><input type="checkbox" :checked="zone.rules.includes(x.id)" @change="setRule(x.id, isOn($event))" /> {{ x.name }}</label>
      </section>

      <section>
        <h3>Air</h3>
        <RangeField :model-value="zone.radiation" label="Radiation" :min="0" :max="100" title="Before clothes help. 10 needs a little, 25 a good set, 50 a hazmat suit." @update:model-value="(radiation) => change({ radiation }, 'radiation')" />
        <RangeField :model-value="zone.comfort" label="Comfort" :min="0" :max="1" :step="0.01" :scale="100" unit="%" @update:model-value="(comfort) => change({ comfort }, 'comfort')" />
        <label class="check" title="In place of the weather"><input type="checkbox" :checked="zone.temperature !== null" @change="change({ temperature: isOn($event) ? 21 : null })" /> Fixed temperature</label>
        <RangeField v-if="zone.temperature !== null" :model-value="zone.temperature" label="Temperature" :min="-50" :max="80" unit="°C" @update:model-value="(temperature) => change({ temperature }, 'temperature')" />
      </section>

      <section>
        <h3>What players see</h3>
        <label class="named">Coming in <input class="field" :value="zone.enter" maxlength="160" placeholder="No message" title="{player} and {zone} become names" @change="change({ enter: textOf($event).trim() })" /></label>
        <label class="named">Leaving <input class="field" :value="zone.leave" maxlength="160" placeholder="No message" title="{player} and {zone} become names" @change="change({ leave: textOf($event).trim() })" /></label>
        <label class="named">On the map
          <select class="field" :value="zone.map" @change="change({ map: textOf($event) as MapZone['map'] })">
            <option value="none">Nothing</option>
            <option value="name">Its name</option>
            <option value="area">A circle</option>
            <option value="both">Name and circle</option>
          </select>
        </label>
        <label class="check" title="Players see its name above their health as long as they are in it"><input type="checkbox" :checked="zone.status" @change="change({ status: isOn($event) })" /> Name above the health</label>
      </section>

      <section>
        <h3>Teleport</h3>
        <label class="named">Sends players to
          <select class="field" :value="zone.target" @change="change({ target: textOf($event) })">
            <option value="">Nowhere</option>
            <option v-if="isLost" :value="zone.target">{{ zone.target }} (gone)</option>
            <option v-for="x in others" :key="x.key" :value="x.name">{{ x.name }}</option>
          </select>
        </label>
        <template v-if="zone.target">
          <RangeField :model-value="zone.targetSeconds" label="After staying" :min="0" :max="60" unit="s" @update:model-value="(targetSeconds) => change({ targetSeconds }, 'seconds')" />
          <p class="note">They arrive in its middle, and only go back after they stepped out of it once.</p>
        </template>
        <p v-else-if="!others.length" class="note">Draw a second zone to send them to.</p>
      </section>

      <section>
        <h3>NPCs</h3>
        <label class="named">Who
          <select class="field" :value="zone.npcs?.prefab ?? ''" @change="setNpcs({ prefab: textOf($event) })">
            <option value="">Nobody</option>
            <option v-if="zone.npcs && !ZONE_NPCS.some((x) => x.prefab === zone!.npcs!.prefab)" :value="zone.npcs.prefab">{{ zone.npcs.prefab.split('/').at(-1) }}</option>
            <option v-for="x in ZONE_NPCS" :key="x.prefab" :value="x.prefab">{{ x.name }}</option>
          </select>
        </label>
        <template v-if="zone.npcs">
          <RangeField :model-value="zone.npcs.count" label="How many" :min="1" :max="20" @update:model-value="(count) => setNpcs({ count }, 'npc-count')" />
          <RangeField :model-value="zone.npcs.respawnMinutes" label="New one after" :min="0" :max="240" unit="min" @update:model-value="(respawnMinutes) => setNpcs({ respawnMinutes }, 'npc-minutes')" />
          <p class="note">{{ zone.npcs.respawnMinutes ? 'Counted from when one died. They appear on the ground, out of the way of players.' : 'At 0 they come once, when the server starts.' }}</p>
        </template>
      </section>
    </template>
    <p v-else-if="all.length && !logic.isDrawing" class="note">Click a zone on the map to change it. Where several lie over each other, click again for the next.</p>
  </div>
</template>

<style scoped>
.shapes {
  margin-top: 3px;
}

.shape {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
}

/* Long texts are cut off, not scrolled to. */
.zones {
  grid-template-columns: minmax(0, 1fr);
}

/* What it does gets the room its name leaves. */
.zones span {
  flex: none;
  max-width: 60%;
}

.zones small {
  flex: 1;
  overflow: hidden;
  text-align: right;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.titled {
  display: grid;
  grid-template-columns: 24px minmax(0, 1fr);
  gap: 3px;
}

.titled input[type='color'] {
  width: 24px;
  height: var(--control);
  padding: 2px;
  border: 0;
  background: var(--well);
  cursor: pointer;
}

.titled input[type='color']:focus-visible {
  outline: 1px solid var(--ember);
}
</style>

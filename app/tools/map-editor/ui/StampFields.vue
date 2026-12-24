<script setup lang="ts">
import { CopyPlus, Dices, FileImage, Trash2 } from '@lucide/vue'
import { computed, inject, onMounted, ref, useTemplateRef } from 'vue'
import { editorKey } from '../editor'
import { readHeights } from '../model/height-tasks'
import { stampOf } from '../terrain/height-map'
import { LANDFORMS, type StampMode } from '../terrain/landforms'
import RangeField from './RangeField.vue'
import StampPicture from './StampPicture.vue'

defineSlots<{ /** More switches at the end. */ default?(): unknown }>()
const { stamp } = inject(editorKey)!
const input = useTemplateRef('input')
const problem = ref('')
const isReading = ref(false)
onMounted(() => void stamp.start())

const MODES: { id: StampMode; name: string; about: string }[] = [
  { id: 'add', name: 'Add', about: 'On top of the land that is there, bumps and all' },
  { id: 'highest', name: 'Up', about: 'Only where it is higher than the land' },
  { id: 'lowest', name: 'Down', about: 'Only where it is lower than the land' },
  { id: 'replace', name: 'Replace', about: 'Instead of the land that is there' },
]
const own = computed(() => stamp.mine.find((x) => x.stamp.id === stamp.picked))
const landform = computed(() => LANDFORMS.find((x) => x.id === stamp.picked))

async function read(event: Event) {
  const field = event.target as HTMLInputElement
  const file = field.files?.[0]
  field.value = ''
  if (!file) return
  problem.value = ''
  isReading.value = true
  try {
    stamp.add(stampOf(await readHeights(file), file.name.replace(/\.\w+$/, '')), { radius: 200, height: 80, mode: 'add', fade: 0.15, paints: false })
  } catch (ex) {
    problem.value = (ex as Error).message
  }
  isReading.value = false
}
</script>

<template>
  <div class="fields">
    <div class="stamps" role="group" aria-label="Shape of the land">
      <button v-for="x in LANDFORMS" :key="x.id" type="button" :aria-pressed="stamp.picked === x.id && !stamp.isCopying" :title="x.about" @click="stamp.pick(x)"><StampPicture :landform="x.id" />{{ x.name }}</button>
      <button v-for="x in stamp.mine" :key="x.stamp.id" type="button" :aria-pressed="stamp.picked === x.stamp.id && !stamp.isCopying" :title="x.stamp.name" @click="stamp.use(x)"><StampPicture :stamp="x.stamp" /><span>{{ x.stamp.name }}</span></button>
    </div>
    <div class="row acts">
      <button type="button" class="button small" :class="{ primary: stamp.isCopying }" :aria-pressed="stamp.isCopying" title="Drag a circle on the map. The land in it becomes a stamp, with its ground" @click="stamp.isCopying = !stamp.isCopying"><CopyPlus :size="15" /> Copy land</button>
      <button type="button" class="button small" :disabled="isReading" title="A PNG with 8 or 16 bits, or a RAW file. The brighter, the higher" @click="input!.click()"><FileImage :size="15" /> Picture</button>
      <button v-if="own" type="button" class="button small danger" title="Take it off the list" @click="stamp.remove(own.stamp.id)"><Trash2 :size="15" /> Remove</button>
      <button v-else type="button" class="button small" title="The same kind of land in another shape" @click="stamp.again()"><Dices :size="15" /> Another</button>
    </div>
    <input ref="input" type="file" accept=".png,.raw,.r16,.jpg,.jpeg,.webp" hidden @change="read" />
    <p v-if="problem" class="note problem" role="alert">{{ problem }}</p>
    <p class="note" role="status">{{ stamp.isCopying ? 'Drag a circle around the land to copy.' : 'Click to stamp it. Or press and drag to size and turn it first, with Ctrl for its height.' }}</p>
    <section>
      <RangeField v-model="stamp.radius" label="Size" :min="4" :max="700" unit="m" title="Shift and the wheel, or hold S and move sideways" />
      <RangeField v-model="stamp.height" label="Height" :min="1" :max="500" :step="0.5" unit="m" title="Ctrl and the wheel, or hold S and move up and down" />
      <RangeField v-model="stamp.turn" label="Turn (R)" :min="0" :max="359" unit="°" title="R turns it by 15°, Alt and the wheel by 5°" />
      <RangeField v-model="stamp.fade" label="Soft edge" :min="0" :max="1" :step="0.01" :scale="100" unit="%" />
      <div class="named"><span>Changes land</span><div class="segments" role="group" aria-label="How it goes together with the land">
        <button v-for="x in MODES" :key="x.id" type="button" :aria-pressed="stamp.mode === x.id" :title="x.about" @click="stamp.mode = x.id">{{ x.name }}</button>
      </div></div>
    </section>
    <section>
      <template v-if="stamp.mode !== 'add'">
        <label class="check" title="Else it stands on the ground around it"><input v-model="stamp.standsOnSea" type="checkbox" /> Set its bottom</label>
        <RangeField v-if="stamp.standsOnSea" v-model="stamp.base" label="Bottom at" :min="-100" :max="400" unit="m" />
      </template>
      <label class="check" title="Mountains become holes, and holes mountains"><input v-model="stamp.isFlipped" type="checkbox" /> Upside down</label>
      <label v-if="landform?.id === 'lake'" class="check" title="Fresh water almost up to the rim, and the game knows it’s a lake"><input v-model="stamp.isFilled" type="checkbox" /> Fill with water</label>
      <label class="check" :title="own?.stamp.ground ? 'Brings the ground it was copied with' : 'Rock where it is steep, sand at the sea'"><input v-model="stamp.paints" type="checkbox" /> Paint the ground</label>
      <label v-if="landform" class="check" title="Every stamp comes out a little different"><input v-model="stamp.varies" type="checkbox" /> New each time</label>
      <slot />
    </section>
  </div>
</template>

<style scoped>
.stamps,
.acts {
  margin-top: 5px;
}

.acts .button {
  flex: 1;
}

.stamps {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  grid-auto-rows: max-content;
  gap: 3px;
  max-height: 212px;
  overflow-y: auto;
  scrollbar-width: thin;
}

.stamps button {
  min-width: 0;
  overflow: hidden;
  padding: 2px 2px 1px;
  color: var(--muted);
  font-size: 11.5px;
  line-height: 1.3;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.stamps button:hover {
  background: var(--raised);
  color: var(--text);
}

.stamps button[aria-pressed='true'] {
  background: var(--picked);
  color: #fff;
}
</style>

<script setup lang="ts">
import { computed, reactive, ref, useTemplateRef } from 'vue'
import CopyButton from './CopyButton.vue'
import LuiScreen from './LuiScreen.vue'
import { CANVAS, PRESETS, presetOf, toRustColor, type Rect, type UiElement } from './ui/lui'

/** Place a rectangle by hand and read the C# that makes it. */
const SIDES = ['xMin', 'yMin', 'xMax', 'yMax'] as const
const GRID = Object.keys(PRESETS).filter((name) => name !== 'Full')

const at = reactive<Rect>([1, 1, 1, 1])
const offset = reactive<Rect>([-240, -90, -20, -20])
const color = ref('#cb3520')
const alpha = ref(0.95)
const parentSize = ref(100)
const builder = ref<'lui' | 'cui'>('lui')
const screen = useTemplateRef<InstanceType<typeof LuiScreen>>('screen')

const parent = computed(() => ({ width: (CANVAS.width * parentSize.value) / 100, height: (CANVAS.height * parentSize.value) / 100 }))
const preset = computed(() => presetOf(at))
const span = (side: number) => (side % 2 ? parent.value.height : parent.value.width)

/** Where the edges are, in pixels from the lower left corner of the parent. */
const edges = computed(() => at.map((value, i) => value * span(i) + offset[i]) as Rect)
const size = computed(() => [edges.value[2] - edges.value[0], edges.value[3] - edges.value[1]].map(Math.round))

const elements = computed<UiElement[]>(() => {
  const inset = (100 - parentSize.value) / 200
  return [
    { id: 'parent', at: [inset, inset, 1 - inset, 1 - inset], color: parentSize.value < 100 ? 'rgb(16 15 14 / 0.6)' : undefined },
    { parent: 'parent', at: [...at] as Rect, offset: [...offset] as Rect, color: `color-mix(in srgb, ${color.value} ${alpha.value * 100}%, transparent)` },
  ]
})

/** The rectangle stays where it is, the offsets are worked out again. */
function anchorTo(next: Rect) {
  const before = [...edges.value]
  next.forEach((value, i) => {
    at[i] = value
    offset[i] = Math.round(before[i] - value * span(i))
  })
}

const nudge = (sides: number[], x: number, y: number) => sides.forEach((side) => (offset[side] = Math.round(offset[side] + (side % 2 ? y : x))))

const HANDLES = [
  { name: 'upper left', sides: [0, 3], cursor: 'nwse-resize' },
  { name: 'upper right', sides: [2, 3], cursor: 'nesw-resize' },
  { name: 'lower left', sides: [0, 1], cursor: 'nesw-resize' },
  { name: 'lower right', sides: [2, 1], cursor: 'nwse-resize' },
]
const WHOLE = [0, 1, 2, 3]

function drag(event: PointerEvent, sides: number[]) {
  const target = event.currentTarget as HTMLElement
  const scale = CANVAS.width / ((screen.value?.$el as HTMLElement).clientWidth || 1)
  const start = [...offset]
  target.setPointerCapture(event.pointerId)
  const move = (now: PointerEvent) =>
    sides.forEach((side) => (offset[side] = Math.round(start[side] + (side % 2 ? event.clientY - now.clientY : now.clientX - event.clientX) * scale)))
  target.addEventListener('pointermove', move)
  target.addEventListener('lostpointercapture', () => target.removeEventListener('pointermove', move), { once: true })
}

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }
function press(event: KeyboardEvent, sides: number[]) {
  const arrow = ARROWS[event.key]
  if (!arrow) return
  event.preventDefault()
  const step = event.shiftKey ? 10 : 1
  nudge(sides, arrow[0] * step, arrow[1] * step)
}

const box = computed(() => {
  const inset = (100 - parentSize.value) / 200
  const [x0, y0, x1, y1] = edges.value
  const pick = (x: number, y: number) => ({ left: `${((inset * CANVAS.width + x) / CANVAS.width) * 100}%`, bottom: `${((inset * CANVAS.height + y) / CANVAS.height) * 100}%` })
  return {
    frame: { ...pick(x0, y0), width: `${(Math.max(x1 - x0, 0) / CANVAS.width) * 100}%`, height: `${(Math.max(y1 - y0, 0) / CANVAS.height) * 100}%` },
    corners: HANDLES.map(({ sides }) => pick(edges.value[sides[0]], edges.value[sides[1]])),
    anchors: [
      [0, 1],
      [2, 1],
      [0, 3],
      [2, 3],
    ].map(([x, y]) => {
      const { left, bottom } = pick(at[x] * parent.value.width, at[y] * parent.value.height)
      return { left: `clamp(9px, ${left}, 100% - 9px)`, bottom: `clamp(9px, ${bottom}, 100% - 9px)` }
    }),
  }
})

const float = (value: number) => (Number.isInteger(value) ? `${value}` : `${value}f`)
const code = computed(() => {
  const rust = toRustColor(color.value, alpha.value)
  if (builder.value === 'lui') {
    const position = preset.value ? `LuiPosition.${preset.value}` : `new LuiPosition(${at.map(float).join(', ')})`
    const pixels = offset.every((x) => !x) ? 'LuiOffset.None' : `new LuiOffset(${offset.map(float).join(', ')})`
    return `cui.v2.CreatePanel(parent, ${position},\n\t${pixels}, "${rust}");`
  }
  const named = (names: string[], values: Rect, defaults: Rect) => names.map((name, i) => [name, values[i], defaults[i]] as const).filter(([, value, usual]) => value !== usual).map(([name, value]) => `${name}: ${float(value)}`)
  const lines = [
    named(['xMin', 'xMax', 'yMin', 'yMax'], [at[0], at[2], at[1], at[3]], [0, 1, 0, 1]),
    named(['OxMin', 'OxMax', 'OyMin', 'OyMax'], [offset[0], offset[2], offset[1], offset[3]], [0, 0, 0, 0]),
  ].filter((line) => line.length)
  return `cui.CreatePanel(container, parent, "${rust}"${lines.map((line) => `,\n\t${line.join(', ')}`).join('')});`
})

const typed = (list: Rect, side: number, event: Event) => {
  const value = (event.target as HTMLInputElement).valueAsNumber
  if (!Number.isNaN(value)) list[side] = value
}
</script>

<template>
  <div class="playground">
    <LuiScreen ref="screen" :elements="elements" label="The rectangle on a 1280 by 720 screen" hud>
      <i v-for="(style, i) in box.anchors" :key="i" class="anchor" :style="style" />
      <button type="button" class="frame" :style="box.frame" aria-label="Rectangle. Move it with the arrow keys, hold Shift for steps of 10" @pointerdown.prevent="drag($event, WHOLE)" @keydown="press($event, WHOLE)">
        <span>{{ size[0] }} x {{ size[1] }}</span>
      </button>
      <button
        v-for="(handle, i) in HANDLES"
        :key="handle.name"
        type="button"
        class="handle"
        :style="{ ...box.corners[i], cursor: handle.cursor }"
        :aria-label="`The ${handle.name} corner. Resize with the arrow keys`"
        @pointerdown.prevent="drag($event, handle.sides)"
        @keydown="press($event, handle.sides)"
      />
    </LuiScreen>

    <div class="controls">
      <fieldset class="anchors">
        <legend>Anchor <small>the point or area of the parent it holds on to</small></legend>
        <div class="presets">
          <div class="grid">
            <button v-for="name in GRID" :key="name" type="button" :aria-pressed="preset === name" :aria-label="name" :title="name" @click="anchorTo(PRESETS[name])"><i /></button>
          </div>
          <button type="button" class="full" :aria-pressed="preset === 'Full'" @click="anchorTo(PRESETS.Full)">Full</button>
        </div>
        <div class="numbers">
          <label v-for="(side, i) in SIDES" :key="side">{{ side }}<input type="number" class="field" min="0" max="1" step="0.05" :value="at[i]" @change="typed(at, i, $event)" /></label>
        </div>
      </fieldset>
      <fieldset>
        <legend>Offset <small>pixels from there</small></legend>
        <div class="numbers">
          <label v-for="(side, i) in SIDES" :key="side">{{ side }}<input type="number" class="field" :value="offset[i]" @input="typed(offset, i, $event)" /></label>
        </div>
        <div class="more">
          <label>Color <input v-model="color" type="color" /></label>
          <label>Parent size <input v-model.number="parentSize" type="range" min="40" max="100" step="5" /> <output>{{ parentSize }}%</output></label>
        </div>
      </fieldset>
    </div>

    <div class="code">
      <header>
        <div class="segments" role="group" aria-label="Builder">
          <button type="button" :aria-pressed="builder === 'lui'" @click="builder = 'lui'">LUI</button>
          <button type="button" :aria-pressed="builder === 'cui'" @click="builder = 'cui'">CUI</button>
        </div>
        <CopyButton :text="code" label="Copy the code" />
      </header>
      <pre tabindex="0"><code>{{ code }}</code></pre>
    </div>
  </div>
</template>

<style scoped>
.playground {
  margin-top: 24px;
  overflow: hidden;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-large);
  background: var(--panel);
  box-shadow: var(--lift);
}

.playground > .screen {
  border: 0;
  border-bottom: 1px solid var(--line);
  border-radius: 0;
}

.frame {
  position: absolute;
  display: grid;
  place-items: center;
  border: 1px solid rgb(255 255 255 / 0.55);
  cursor: move;
  touch-action: none;
}

.frame span {
  padding: 0 6px;
  border-radius: var(--radius);
  background: rgb(0 0 0 / 0.55);
  color: #fff;
  font: 12px/1.5 var(--mono);
  white-space: nowrap;
}

.handle {
  position: absolute;
  width: 24px;
  height: 24px;
  margin: 0 0 -12px -12px;
  touch-action: none;
}

.handle::before {
  position: absolute;
  inset: 7px;
  border: 1px solid #1a1a1a;
  background: #fff;
  content: '';
}

.anchor {
  position: absolute;
  width: 14px;
  height: 14px;
  margin: 0 0 -7px -7px;
  border: 2px solid #ffd166;
  border-radius: 50%;
  box-shadow: 0 0 0 1px rgb(0 0 0 / 0.6);
  pointer-events: none;
}

.controls {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(270px, 1fr));
  gap: 20px 32px;
  padding: 18px 20px 20px;
}

fieldset {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

legend {
  margin-bottom: 10px;
  padding: 0;
  font-size: 14.5px;
  font-weight: 600;
}

small {
  color: var(--faint);
  font-size: 13px;
  font-weight: 400;
}

.presets {
  display: flex;
  align-items: stretch;
  gap: 10px;
  margin-bottom: 14px;
}

.grid {
  display: grid;
  grid-template-columns: repeat(3, 32px);
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--bg-sunken);
}

.grid button {
  display: grid;
  place-items: center;
  height: 24px;
}

.grid i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--faint);
}

.grid button:hover i {
  background: var(--text);
}

.grid button[aria-pressed='true'] i {
  width: 12px;
  height: 12px;
  border: 2px solid #ffd166;
  background: none;
}

.full {
  width: 74px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--bg-sunken);
  color: var(--muted);
  font-size: 13.5px;
}

.full[aria-pressed='true'] {
  border: 2px solid #ffd166;
  color: var(--text);
}

.numbers {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.numbers label {
  color: var(--faint);
  font: 12px/1.7 var(--mono);
}

.numbers .field {
  min-height: 34px;
  padding: 4px 6px;
  color: var(--text);
  font: 13.5px/1.5 var(--mono);
}

.more {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px 24px;
  margin-top: 18px;
  color: var(--muted);
  font-size: 14px;
}

.more label {
  display: flex;
  align-items: center;
  gap: 10px;
}

.more input[type='range'] {
  width: 110px;
  accent-color: var(--ember);
}

.more input[type='color'] {
  width: 40px;
  height: 28px;
  padding: 2px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--bg-sunken);
}

.more output {
  min-width: 4ch;
  font: 13px var(--mono);
}

.code {
  border-top: 1px solid var(--line);
  background: var(--bg-sunken);
}

.code header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px 0;
}

.code pre {
  padding: 12px 20px 18px;
  overflow-x: auto;
  font-size: 13.5px;
  line-height: 1.7;
  tab-size: 4;
}
</style>

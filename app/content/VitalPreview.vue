<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import CopyButton from './CopyButton.vue'

/** Type the texts of a vital, see it above the health bar, take the C#. */
const FORMATS = [
  { value: 'm\\\\:ss', parts: (d: number, h: number, m: number, s: number) => `${m}:${pad(s)}` },
  { value: 'mm\\\\:ss', parts: (d: number, h: number, m: number, s: number) => `${pad(m)}:${pad(s)}` },
  { value: 'h\\\\:mm\\\\:ss', parts: (d: number, h: number, m: number, s: number) => `${h}:${pad(m)}:${pad(s)}` },
  { value: 'm\\\\m\\\\ s\\\\s', parts: (d: number, h: number, m: number, s: number) => `${m}m ${s}s` },
  { value: 's', parts: (d: number, h: number, m: number, s: number) => `${s}` },
]
const pad = (value: number) => String(value).padStart(2, '0')

const left = ref('Airdrop inbound')
const right = ref('')
const isCounting = ref(true)
const format = ref(FORMATS[0].value)
const total = ref(307)
const background = ref('#26262e')
const text = ref('#ffffff')
const passed = ref(0)
let ticker = 0

onMounted(() => (ticker = window.setInterval(() => passed.value++, 1000)))
onUnmounted(() => window.clearInterval(ticker))

const show = (value: string, seconds: number) => FORMATS.find((x) => x.value === value)!.parts(Math.floor(seconds / 86400), Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60)
const rightShown = computed(() => (isCounting.value ? show(format.value, Math.max(total.value - passed.value, 0)) : right.value))

const color = (hex: string, alpha?: number) => {
  if (hex === '#ffffff' && !alpha) return 'Color.white'
  const parts = [1, 3, 5].map((i) => `${+(parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(2)}f`)
  return `new Color(${[...parts, ...(alpha ? [`${alpha}f`] : [])].join(', ')})`
}
const quoted = (value: string) => `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
const code = computed(() => {
  const lines = [`\tbackgroundColor: ${color(background.value, 0.9)}`, `\tleftText: ${quoted(left.value)}, leftTextColor: ${color(text.value)}`]
  if (isCounting.value) lines.push(`\trightText: "{timeleft:${format.value}}", rightTextColor: ${color(text.value)}`, `\ttimeLeft: ${total.value}`)
  else if (right.value) lines.push(`\trightText: ${quoted(right.value)}, rightTextColor: ${color(text.value)}`)
  return `var info = CustomVitalManager.RentVitalInfo(\n${lines.join(',\n')});`
})

const setTotal = (event: Event) => {
  const value = (event.target as HTMLInputElement).valueAsNumber
  if (value > 0) total.value = Math.min(Math.round(value), 86399)
  passed.value = 0
}
</script>

<template>
  <div class="vital-preview">
    <div class="game">
      <div class="bars" role="img" :aria-label="`The vital: ${left}, ${rightShown}`">
        <div class="vital" :style="{ background: `color-mix(in srgb, ${background} 90%, transparent)`, color: text }">
          <span>{{ left }}</span><span>{{ rightShown }}</span>
        </div>
        <div v-for="bar in ['health', 'water', 'food']" :key="bar" :class="['bar', bar]"><i /></div>
      </div>
    </div>
    <form @submit.prevent>
      <label>Left text <input v-model="left" class="field" maxlength="28" /></label>
      <div class="right">
        <div class="segments" role="group" aria-label="Right side">
          <button type="button" :aria-pressed="isCounting" @click="isCounting = true">Countdown</button>
          <button type="button" :aria-pressed="!isCounting" @click="isCounting = false">Text</button>
        </div>
        <template v-if="isCounting">
          <label>Seconds <input type="number" class="field" min="1" max="86399" :value="total" @change="setTotal" /></label>
          <label>
            Shown as
            <select v-model="format" class="field">
              <option v-for="x in FORMATS" :key="x.value" :value="x.value">{{ show(x.value, 307) }}</option>
            </select>
          </label>
        </template>
        <label v-else>Right text <input v-model="right" class="field" maxlength="12" placeholder="x3" /></label>
      </div>
      <div class="colors">
        <label><input v-model="background" type="color" /> Background</label>
        <label><input v-model="text" type="color" /> Text</label>
      </div>
    </form>
    <div class="code">
      <CopyButton :text="code" label="Copy the code" />
      <pre tabindex="0"><code>{{ code }}</code></pre>
    </div>
  </div>
</template>

<style scoped>
.vital-preview {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(280px, 100%), 1fr));
  margin-top: 24px;
  overflow: hidden;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-large);
  background: var(--panel);
  box-shadow: var(--lift);
}

.game {
  display: flex;
  align-items: flex-end;
  justify-content: flex-end;
  min-height: 250px;
  padding: 20px;
  background: linear-gradient(#46545c, #7d8078 58%, #3c4438 58%, #262c25);
}

.bars {
  display: grid;
  gap: 4px;
  width: 250px;
}

.vital,
.bar {
  height: 32px;
}

.vital {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 10px;
  font-size: 15px;
  font-stretch: 80%;
  font-weight: 600;
  white-space: nowrap;
}

.bar {
  padding: 4px 4px 4px 34px;
  background: rgb(220 215 205 / 0.18);
}

.bar i {
  display: block;
  height: 100%;
  background: #89a64b;
}

.water i {
  width: 72%;
  background: #4a8fb8;
}

.food i {
  width: 58%;
  background: #c1703a;
}

form {
  display: grid;
  align-content: start;
  gap: 14px;
  padding: 18px 20px;
  color: var(--muted);
  font-size: 14px;
}

form .field {
  margin-top: 4px;
  color: var(--text);
}

.right {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px 14px;
}

.right .segments {
  grid-column: 1 / -1;
  justify-self: start;
}

.colors {
  display: flex;
  gap: 22px;
}

.colors label {
  display: flex;
  align-items: center;
  gap: 8px;
}

.colors input {
  width: 40px;
  height: 28px;
  padding: 2px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--bg-sunken);
}

.code {
  position: relative;
  grid-column: 1 / -1;
  min-width: 0;
  border-top: 1px solid var(--line);
  background: var(--bg-sunken);
}

.code > :first-child {
  position: absolute;
  top: 8px;
  right: 10px;
  background: var(--bg-sunken);
}

.code pre {
  padding: 16px 52px 16px 20px;
  overflow-x: auto;
  font-size: 13.5px;
  line-height: 1.7;
  tab-size: 4;
}
</style>

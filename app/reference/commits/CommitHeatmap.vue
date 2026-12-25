<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { dayName, dayOf, plural } from './days'

const props = defineProps<{ counts: Map<string, number> }>()
const picked = defineModel<string>({ required: true })

const WEEKS = 53
const scroller = ref<HTMLElement>()

const days = computed(() => {
  const today = new Date()
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (WEEKS - 1) * 7 - ((today.getDay() + 6) % 7))
  return Array.from({ length: WEEKS * 7 }, (_, index) => {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index)
    const day = dayOf(date)
    return { day, count: props.counts.get(day) ?? 0, month: date.getDate() === 1 ? date.toLocaleDateString('en-GB', { month: 'short' }) : '', column: Math.floor(index / 7) + 1 }
  }).filter((x) => x.day <= dayOf(today))
})

const months = computed(() => days.value.filter((x) => x.month))
const most = computed(() => Math.max(1, ...days.value.map((x) => x.count)))
const total = computed(() => days.value.reduce((sum, x) => sum + x.count, 0))
/** A busy day would make every other one look empty, so the steps get wider towards the top. */
const levelOf = (count: number) => (count ? Math.max(1, Math.ceil(Math.sqrt(count / most.value) * 4)) : 0)

/** One day takes part in Tab order, the arrow keys go through the rest. */
const reachable = computed(() => (days.value.some((x) => x.day === picked.value) ? picked.value : days.value.at(-1)?.day))
const focused = ref('')

function move(event: KeyboardEvent, index: number) {
  const by = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }[event.key]
  const next = by && days.value[index + by]
  if (!next) return
  event.preventDefault()
  focused.value = next.day
  nextTick(() => scroller.value?.querySelector<HTMLElement>(`[data-day="${next.day}"]`)?.focus())
}

const pick = (day: string, count: number) => (picked.value = picked.value === day || !count ? '' : day)

onMounted(() => scroller.value?.scrollTo(scroller.value.scrollWidth, 0))
</script>

<template>
  <figure>
    <figcaption>{{ plural(total, 'commit') }} in the last year. Pick a day to see only that day.</figcaption>
    <div ref="scroller" class="scroller">
      <div class="months" aria-hidden="true">
        <span v-for="x in months" :key="x.day" :style="{ gridColumn: x.column }">{{ x.month }}</span>
      </div>
      <div class="days" role="group" aria-label="Commits per day">
        <button
          v-for="(x, index) in days"
          :key="x.day"
          type="button"
          :data-day="x.day"
          :data-level="levelOf(x.count)"
          :tabindex="x.day === (focused || reachable) ? 0 : -1"
          :aria-pressed="picked === x.day"
          :aria-label="`${plural(x.count, 'commit')} on ${dayName(x.day)}`"
          :title="`${plural(x.count, 'commit')} on ${dayName(x.day)}`"
          @click="pick(x.day, x.count)"
          @keydown="move($event, index)"
        ></button>
      </div>
    </div>
  </figure>
</template>

<style scoped>
figure {
  margin-top: 36px;
}

figcaption {
  color: var(--muted);
  font-size: 14.5px;
}

.scroller {
  padding: 10px 4px 8px;
  margin: 0 -4px;
  overflow-x: auto;
  scrollbar-width: thin;
}

.months,
.days {
  display: grid;
  grid-template-columns: repeat(53, minmax(12px, 1fr));
  gap: 3px;
  min-width: 792px;
}

.months span {
  width: 0;
  color: var(--faint);
  font-size: 12.5px;
  white-space: nowrap;
}

.days {
  grid-auto-flow: column;
  grid-template-rows: repeat(7, auto);
}

button {
  aspect-ratio: 1;
  border-radius: var(--radius);
  background: var(--raised);
}

button[data-level='0'] {
  cursor: default;
}

button[data-level='1'] {
  background: color-mix(in srgb, var(--ember) 28%, var(--bg));
}

button[data-level='2'] {
  background: color-mix(in srgb, var(--ember) 50%, var(--bg));
}

button[data-level='3'] {
  background: color-mix(in srgb, var(--ember) 74%, var(--bg));
}

button[data-level='4'] {
  background: var(--ember);
}

button[aria-pressed='true'] {
  outline: 2px solid var(--text);
  outline-offset: 1px;
}
</style>

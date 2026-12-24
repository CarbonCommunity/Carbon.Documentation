<script setup lang="ts">
import { ArrowLeft, ArrowRight, Check, GraduationCap, Lightbulb, X } from '@lucide/vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { Box } from '../ui/workspace'
import ActPicture from './ActPicture.vue'
import type { Guide } from './guide'
import { LESSONS } from './lessons'

/** The card a lesson is on, the ring around what it is about, and the tips. Never in the way: everything below goes on working. */
const props = defineProps<{ guide: Guide; center: Box }>()
const { guide } = props
const { lesson, step, ask, progress, isDone, isFinished, isOffering, path, place, kept, tips } = guide
const { now: tip } = tips

const current = computed(() => lesson.value?.steps[step.value])
/** W A S D stays on one line. */
const together = (text: string) => text.replace(/\b([A-Z]) (?=[A-Z]\b)/g, '$1\u00a0')
const others = computed(() => LESSONS.filter((x) => x.id !== lesson.value?.id))

// ---------- The ring ----------

const ring = ref<{ left: string; top: string; width: string; height: string } | null>(null)
const root = ref<HTMLElement | null>(null)

/** Windows can be moved, closed and scrolled at any time, so where things are is looked up again and again while it matters. */
function aim() {
  const area = root.value?.parentElement?.getBoundingClientRect()
  const found = ask.value.at && !isDone.value && !isFinished.value ? [...(root.value?.closest('.map-editor')?.querySelectorAll(ask.value.at) ?? [])].map((x) => x.getBoundingClientRect()).find((x) => x.width > 0 && x.height > 0) : undefined
  if (!area || !found) return void (ring.value = null)
  // Windows at the edge of the screen keep their ring inside it.
  const [left, top] = [Math.max(3, found.left - 4), Math.max(3, found.top - 4)]
  const next = { left: `${Math.round(left)}px`, top: `${Math.round(top)}px`, width: `${Math.round(Math.min(innerWidth - 3, found.right + 4) - left)}px`, height: `${Math.round(Math.min(innerHeight - 3, found.bottom + 4) - top)}px` }
  if (JSON.stringify(next) !== JSON.stringify(ring.value)) ring.value = next
}
let timer: ReturnType<typeof setInterval> | undefined
watch(() => !!lesson.value, (isOn) => {
  clearInterval(timer)
  if (isOn) timer = setInterval(aim, 120)
  else ring.value = null
}, { immediate: true })
watch(ask, aim, { flush: 'post' })
onBeforeUnmount(() => clearInterval(timer))

const cardPlace = computed(() => {
  const { center } = props
  const width = Math.min(326, center.width - 20)
  return { left: `${center.x + 10}px`, width: `${width}px`, bottom: `calc(100% - ${center.y + center.height - 42}px)` }
})
const tipPlace = computed(() => ({ left: `${props.center.x}px`, width: `${props.center.width}px`, bottom: `calc(100% - ${props.center.y + props.center.height - 42}px)` }))

function showMe() {
  const { value } = tip
  tips.hide()
  if (value?.lesson) guide.start(value.lesson)
}
</script>

<template>
  <div ref="root" class="guide">
    <Transition name="ring"><span v-if="ring" class="ring" :style="ring" /></Transition>

    <aside v-if="isOffering" class="card" :style="cardPlace" aria-label="Introduction">
      <h2><GraduationCap :size="16" /> New here?</h2>
      <p>Learn to fly, shape, paint and place on this map, in a few short steps. You can stop at any time.</p>
      <div class="row">
        <button type="button" class="go" @click="guide.start('first')">Show me</button>
        <button type="button" class="quiet" @click="guide.decline()">No thanks</button>
      </div>
      <small>Help has it later too.</small>
    </aside>

    <aside v-else-if="lesson && isFinished" class="card" :style="cardPlace" aria-label="Lesson" role="status">
      <h2><Check :size="16" /> That’s it</h2>
      <button type="button" class="close" aria-label="Close" title="Close" @click="guide.leave()"><X :size="14" /></button>
      <p v-if="lesson.id === 'first'">You know the basics. Ctrl K finds everything else, and these go deeper:</p>
      <p v-else>That was {{ lesson.name.toLowerCase() }}. There is more to see:</p>
      <div class="more"><button v-for="x in others" :key="x.id" type="button" :title="x.about" @click="guide.start(x.id)"><Check v-if="kept.finished.includes(x.id)" :size="12" />{{ x.name }}</button></div>
    </aside>

    <aside v-else-if="lesson && current" class="card" :class="{ done: isDone }" :style="cardPlace" aria-label="Lesson">
      <div class="top"><span>{{ lesson.name }}</span><span class="count">{{ place + 1 }} of {{ path.length }}</span></div>
      <button type="button" class="close" aria-label="Leave the lesson" title="Leave. Help goes on from here" @click="guide.leave()"><X :size="14" /></button>
      <ol class="dots" aria-hidden="true"><li v-for="(i, at) in path" :key="i" :class="{ past: at < place || (at === place && isDone), now: at === place && !isDone }" /></ol>
      <div class="what" role="status">
        <div>
          <h2><Check v-if="isDone" class="tick" :size="16" /> {{ current.title }}</h2>
          <p>{{ together(ask.text) }}</p>
        </div>
        <ActPicture v-if="ask.act" :act="ask.act" />
      </div>
      <button v-if="ask.help" type="button" class="go" @click="ask.help.run()">{{ ask.help.name }}</button>
      <span class="bar" :style="{ '--part': isDone ? 1 : progress }" />
      <div class="row">
        <button type="button" class="quiet" :disabled="!place" @click="guide.back()"><ArrowLeft :size="13" /> Back</button>
        <button type="button" class="quiet end" @click="guide.next()">{{ current.skip ?? 'Skip' }} <ArrowRight :size="13" /></button>
      </div>
    </aside>

    <div v-if="tip && !lesson && !isOffering" class="tips" :style="tipPlace">
      <Transition name="tip" appear>
        <p :key="tip.id" class="tip" role="status" @pointerenter="tips.stay(true)" @pointerleave="tips.stay()">
          <Lightbulb :size="14" />
          <span><kbd v-if="tip.keys">{{ tip.keys }}</kbd> {{ tip.text }}</span>
          <button v-if="tip.lesson" type="button" class="link" @click="showMe">Show me</button>
          <button v-if="tip.run" type="button" class="link" @click="(tip.run.act(), tips.hide())">{{ tip.run.name }}</button>
          <button type="button" class="link faint" title="Turns all tips off. Help turns them on again" @click="tips.turnOff()">No tips</button>
          <button type="button" class="shut" aria-label="Close" title="Close" @click="tips.hide()"><X :size="13" /></button>
        </p>
      </Transition>
    </div>
  </div>
</template>

<style scoped>
/* No box of its own, so that nothing below is covered. */
.guide {
  display: contents;
}

.ring {
  position: fixed;
  z-index: 85;
  border: 2px solid var(--ember);
  border-radius: 5px;
  pointer-events: none;
  transition: left 0.22s var(--ease), top 0.22s var(--ease), width 0.22s var(--ease), height 0.22s var(--ease);
}

.ring::after {
  position: absolute;
  inset: -2px;
  border-radius: 5px;
  box-shadow: 0 0 0 5px rgb(147 184 79 / 0.32);
  content: '';
  animation: breathe 1.8s ease-in-out infinite;
}

@keyframes breathe {
  50% {
    opacity: 0.15;
  }
}

.ring-enter-from,
.ring-leave-to {
  opacity: 0;
}

.card {
  position: absolute;
  z-index: 58;
  display: grid;
  gap: 7px;
  padding: 10px 12px 9px;
  border: 1px solid var(--line-strong);
  border-radius: 5px;
  background: rgb(35 36 31 / 0.96);
  box-shadow: 0 10px 34px rgb(0 0 0 / 0.45);
}

.card h2 {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--text);
  font-size: 15px;
  font-weight: 680;
  line-height: 1.3;
}

.card h2 svg,
.more svg {
  flex: none;
  color: var(--ember);
}

.card p {
  color: var(--muted);
  font-size: 13px;
  line-height: 1.42;
}

.card small {
  color: var(--faint);
}

.top {
  display: flex;
  gap: 8px;
  padding-right: 22px;
  color: var(--faint);
  font-size: 11.5px;
}

.count {
  margin-left: auto;
  font-variant-numeric: tabular-nums;
}

.close {
  position: absolute;
  top: 5px;
  right: 5px;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 3px;
  color: var(--faint);
}

.close:hover {
  background: var(--raised);
  color: var(--text);
}

.dots {
  display: flex;
  gap: 3px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dots li {
  flex: 1;
  height: 3px;
  border-radius: 2px;
  background: var(--line-strong);
}

.dots .past {
  background: var(--ember);
}

.dots .now {
  background: var(--ember-line);
}

.what {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 62px;
}

.what > div {
  display: grid;
  flex: 1;
  gap: 3px;
  min-width: 0;
}

/* Fills up while the step is being done. */
.bar {
  height: 3px;
  overflow: hidden;
  border-radius: 2px;
  background: var(--well);
}

.bar::after {
  display: block;
  height: 100%;
  background: var(--ember);
  transform: scaleX(var(--part));
  transform-origin: left;
  transition: transform 0.2s ease-out;
  content: '';
}

.row {
  display: flex;
  gap: 6px;
}

.end {
  margin-left: auto;
}

.go,
.quiet {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 25px;
  padding: 0 10px;
  border-radius: 3px;
  font-weight: 560;
}

.go {
  justify-self: start;
  background: var(--ember-deep);
  color: #fff;
}

.go:hover {
  background: color-mix(in srgb, var(--ember-deep) 78%, #fff);
}

.quiet {
  padding: 0 6px;
  color: var(--faint);
}

.quiet:not(:disabled):hover {
  color: var(--text);
}

.quiet:disabled {
  opacity: 0.4;
}

.more {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.more button {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 25px;
  padding: 0 9px;
  border-radius: 3px;
  background: var(--raised);
}

.more button:hover {
  background: var(--picked);
  color: #fff;
}

.tick {
  animation: pop 0.25s var(--ease);
}

@keyframes pop {
  from {
    transform: scale(0.3);
  }
}

.tips {
  position: absolute;
  z-index: 57;
  display: flex;
  justify-content: center;
  pointer-events: none;
}

.tip {
  display: flex;
  align-items: center;
  gap: 9px;
  max-width: calc(100% - 20px);
  min-height: 30px;
  padding: 4px 5px 4px 10px;
  border: 1px solid var(--ember-line);
  border-radius: 4px;
  background: rgb(35 36 31 / 0.96);
  color: var(--text);
  pointer-events: auto;
}

.tip > svg {
  flex: none;
  color: var(--ember);
}

.tip kbd {
  margin-right: 2px;
  padding: 1px 6px;
  border-radius: 3px;
  background: var(--raised);
  color: #fff;
  font: inherit;
  font-weight: 650;
}

.link {
  flex: none;
  color: var(--listed);
  text-decoration: underline;
  text-underline-offset: 2px;
  white-space: nowrap;
}

.link:hover {
  color: #fff;
}

.faint {
  color: var(--faint);
  text-decoration: none;
}

.shut {
  display: grid;
  flex: none;
  place-items: center;
  width: 22px;
  height: 22px;
  color: var(--faint);
}

.shut:hover {
  color: var(--text);
}

.tip-enter-active,
.ring-enter-active,
.ring-leave-active {
  transition: opacity 0.18s, transform 0.18s;
}

.tip-enter-from {
  opacity: 0;
  transform: translateY(6px);
}

@media (prefers-reduced-motion: reduce) {
  .ring,
  .tick,
  .ring::after {
    animation: none;
    transition: none;
  }
}
</style>

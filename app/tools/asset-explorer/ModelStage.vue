<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import type { AnimationInfo } from '../rust-files/animations'
import type { Catalog } from '../rust-files/catalog'
import type { AssetClient } from '../rust-files/client'
import type { EffectData } from '../rust-files/effect'
import { splitSkin } from '../rust-files/skin'
import { PrefabView } from '../rust-files/render/prefab-view'
import { candidatesFor } from './animation-models'
import ClipList from './ClipList.vue'
import { useEffectSounds } from './effect-sounds'
import type { Section } from './kinds'
import { playback } from './look'
import ModelPicker from './ModelPicker.vue'
import PlaybackBar from './PlaybackBar.vue'
import type { Thumbnails } from './thumbnails'

/** A prefab or model to turn around, a material on a ball, an animation on a model it fits, or a skin, whose path is that of its prefab `withSkin`. */
const props = defineProps<{ path: string; section: Section; catalog: Catalog; client: AssetClient; thumbnails: Thumbnails; isEffect: boolean }>()
const emit = defineEmits<{ facts: [facts: [string, string][]] }>()

const canvas = useTemplateRef('canvas')
const state = ref<'loading' | 'shown' | 'empty' | 'failed'>('loading')
const problem = ref('')
const progress = ref({ done: 0, total: 0 })
let view: PrefabView | null = null
let observer: ResizeObserver | undefined
let isGone = false

const sounds = useEffectSounds(props.client)
const effect = shallowRef<EffectData | null>(null)
const clips = shallowRef<AnimationInfo[]>([])
const clip = shallowRef<AnimationInfo | null>(null)
/** Seconds. */
const length = ref(0)
const time = ref(0)
const isPlaying = ref(false)
/** Why a clip doesn't move anything. */
const clipProblem = ref('')
/** What an animation is shown on. */
const model = ref('')

const isMaterial = computed(() => props.section === 'material')
const isAnimation = computed(() => props.section === 'animation')
const hasEffect = computed(() => !!effect.value && (!!effect.value.sounds.length || effect.value.systems.some((x) => x.look)))
const isSkin = computed(() => !!splitSkin(props.path).id)
const isPlayable = computed(() => (clip.value ? state.value === 'shown' && !clipProblem.value : hasEffect.value && (state.value === 'shown' || state.value === 'empty')))
const metres = (value: number) => (value < 10 ? value.toFixed(2) : Math.round(value).toString())
/** Nothing starts by itself for people who don't want things to move. */
const isStill = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** Only what hasn't been waited for too long: a sound that is late is worse than none. */
const inTime = (pending: Promise<unknown>) => Promise.race([pending, new Promise((resolve) => setTimeout(resolve, 1500))])

async function show() {
  state.value = 'loading'
  problem.value = ''
  pause()
  props.thumbnails.pause(true)
  try {
    view ??= open()
    const onProgress = (done: number, total: number) => (progress.value = { done, total })
    if (isMaterial.value) {
      const key = await props.client.materialKey(props.path)
      if (isGone) return
      const size = key && (await view.showMaterial(key, onProgress))
      if (isGone || size === undefined) return
      state.value = size ? 'shown' : 'empty'
      return
    }
    const isPrefab = props.section === 'prefab'
    const [foundClips, foundEffect] = await Promise.all([isSkin.value ? [] : props.client.animations(props.path).catch(() => []), isPrefab ? props.client.effect(props.path).catch(() => null) : null])
    if (isGone) return
    clips.value = foundClips.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))
    effect.value = foundEffect
    if (isAnimation.value && !model.value) {
      const wanted = candidatesFor(props.catalog, props.path)
      for (const { key } of clips.value.slice(0, 3)) {
        model.value ||= (await props.client.modelFor(key, wanted)) ?? ''
        if (isGone) return
      }
    }
    const shown = isAnimation.value ? model.value : props.path
    const prepared = effect.value ? inTime(sounds.prepare(effect.value.sounds)) : null
    const size = shown ? await view.show([{ paths: [shown], position: [0, 0, 0], rotation: [0, 0, 0] }], onProgress, { isRigged: clips.value.length > 0, effect: effect.value }) : null
    await prepared
    if (isGone || size === undefined) return
    state.value = size ? 'shown' : 'empty'
    if (isAnimation.value) {
      const first = clip.value ?? clips.value[0]
      if (first) await pick(first)
    } else {
      emit('facts', factsOf(size))
      if (hasEffect.value && isStill()) view.showPeak()
      else if (hasEffect.value) play()
    }
  } catch (ex) {
    if (isGone) return
    problem.value = ex instanceof Error ? ex.message : String(ex)
    state.value = 'failed'
  } finally {
    if (!isGone) props.thumbnails.pause(false)
  }
}

function open() {
  const made = new PrefabView(canvas.value!, props.client)
  made.events = {
    onTime: (x) => (time.value = x),
    onStart: () => {
      if (effect.value?.sounds.length && !clip.value) void sounds.start(effect.value.sounds)
    },
    onEnd: () => (isPlaying.value = false),
  }
  Object.assign(made, { speed: playback.speed, isLooping: playback.isLooping })
  return made
}

function factsOf(size: [number, number, number] | null): [string, string][] {
  const out: [string, string][] = []
  const systems = effect.value?.systems.filter((x) => x.look).length ?? 0
  // How far particles fly isn't a size.
  if (size && !systems) out.push(['Size', `${size.map(metres).join(' × ')} m`])
  if (systems) out.push(['Particle systems', String(systems)])
  if (effect.value?.sounds.length) out.push(['Sounds with it', String(effect.value.sounds.length)])
  return out
}

/** Plays a clip, or puts everything back when it is the one that already plays. */
async function pick(next: AnimationInfo) {
  pause()
  clipProblem.value = ''
  time.value = 0
  if (next === clip.value && !isAnimation.value) {
    clip.value = null
    view?.setClip(null)
    return
  }
  clip.value = next
  const data = await props.client.clip(next.key).catch(() => null)
  if (isGone || clip.value !== next) return
  length.value = data?.duration ?? 0
  if (isAnimation.value) {
    const bones = new Set(data?.tracks.map((x) => x.path)).size
    emit('facts', data?.tracks.length ? [['Length', `${data.duration.toFixed(2)} s`], ['Bones it moves', String(bones)]] : [])
  }
  if (!data?.tracks.length) {
    clipProblem.value = 'This one is stored for any human body, which can’t be played here yet.'
  } else if (state.value === 'shown' && !view!.setClip(data, isAnimation.value ? '' : next.below)) {
    clipProblem.value = 'This model doesn’t have the bones it moves.'
  }
  if (clipProblem.value) view?.setClip(null)
  else if (state.value === 'shown' && !isStill()) play()
}

function onModel(path: string) {
  model.value = path
  void show()
}

function play() {
  if (!view) return
  isPlaying.value = true
  if (state.value === 'shown') return view.play()
  // Only sounds.
  if (effect.value) void sounds.start(effect.value.sounds).then(() => (isPlaying.value = false))
}

function pause() {
  isPlaying.value = false
  view?.pause()
  sounds.stop()
}

function restart() {
  pause()
  if (state.value !== 'shown') return play()
  isPlaying.value = true
  view?.restart()
}

function seek(to: number) {
  pause()
  time.value = to
  view?.seek(to)
}

watch(
  () => [playback.speed, playback.isLooping] as const,
  ([speed, isLooping]) => view && Object.assign(view, { speed, isLooping })
)

onMounted(() => {
  observer = new ResizeObserver(() => view?.resize())
  observer.observe(canvas.value!)
  void show()
})
onBeforeUnmount(() => {
  isGone = true
  observer?.disconnect()
  view?.dispose()
  props.thumbnails.pause(false)
})

const emptyText = computed(() => {
  if (isMaterial.value) return 'This material can’t be drawn on its own.'
  if (isAnimation.value) return model.value ? 'There is nothing to see in this model.' : 'No model near it has the bones it moves. Pick one below.'
  if (effect.value?.sounds.length) return 'Nothing to see in this effect, but it has a sound.'
  return props.isEffect ? 'This effect has nothing that shows or sounds by itself.' : 'There is no model in it.'
})
</script>

<template>
  <div class="stage">
    <canvas
      ref="canvas"
      :class="{ shown: state === 'shown' }"
      role="img"
      :aria-label="`${isAnimation ? model : splitSkin(path).name} in 3D. The left and right arrow keys turn it.`"
      :tabindex="state === 'shown' ? 0 : -1"
      @keydown.left.prevent="view?.turn(-0.3)"
      @keydown.right.prevent="view?.turn(0.3)"
    />
    <div v-if="state === 'loading'" class="loading" role="status">
      <div class="bar"><i :style="{ transform: `scaleX(${progress.total ? progress.done / progress.total : 0.04})` }" /></div>
      <p>{{ progress.total ? `${progress.done} of ${progress.total} models and textures` : 'Reading it' }}</p>
    </div>
    <p v-else-if="state === 'empty'" class="message">{{ emptyText }}</p>
    <p v-else-if="state === 'failed'" class="message" role="alert">It couldn’t be drawn. {{ problem }} <button type="button" @click="show">Try again</button></p>
    <p v-if="clipProblem && state === 'shown'" class="clip-problem" role="status">{{ clipProblem }}</p>
  </div>
  <PlaybackBar v-if="isPlayable" :is-playing="isPlaying" :time="time" :length="clip ? length : null" :has-sound="!clip && !!effect?.sounds.length" @toggle="isPlaying ? pause() : play()" @restart="restart" @seek="seek" />
  <ModelPicker v-if="isAnimation && state !== 'loading'" :catalog="catalog" :path="model" @pick="onModel" />
  <ClipList v-if="clips.length && state !== 'loading' && (!isAnimation || clips.length > 1)" :clips="clips" :current="clip" @pick="pick" />
</template>

<style scoped>
.stage {
  position: relative;
  display: grid;
  height: clamp(260px, 42dvh, 460px);
  border-bottom: 1px solid var(--line);
  background: radial-gradient(circle at 50% 42%, #55504a, #2b2826 78%);
  color: rgb(255 255 255 / 0.75);
  font-size: 13.5px;
}

canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: grab;
  transition: opacity 0.25s;
}

canvas.shown {
  opacity: 1;
}

canvas:active {
  cursor: grabbing;
}

canvas:focus-visible {
  outline-offset: -3px;
}

.loading {
  position: relative;
  display: grid;
  gap: 7px;
  align-self: end;
  padding: 0 20px 16px;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}

.bar {
  height: 3px;
  overflow: hidden;
  background: rgb(255 255 255 / 0.16);
}

.bar i {
  display: block;
  height: 100%;
  background: var(--ember);
  transform-origin: left;
  transition: transform 0.2s;
}

.message {
  position: relative;
  place-self: center;
  max-width: 30ch;
  text-align: center;
}

.clip-problem {
  position: absolute;
  inset: auto 0 0;
  padding: 10px 20px;
  background: rgb(15 14 14 / 0.6);
  text-align: center;
}

.message button {
  text-decoration: underline;
}
</style>

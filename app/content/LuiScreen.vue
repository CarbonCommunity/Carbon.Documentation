<script setup lang="ts">
import { computed, h, type FunctionalComponent, type VNode } from 'vue'
import { CANVAS, toCss, type UiElement } from './ui/lui'

/**
 * Draws Rust UI from the same anchors and offsets the C# uses.
 * Give it a view (x, y, width, height from the top left of the 1280x720 canvas) to show only that part.
 */
const props = defineProps<{ elements: UiElement[]; view?: [number, number, number, number]; label: string; hud?: boolean }>()

const view = computed(() => props.view ?? [0, 0, CANVAS.width, CANVAS.height])
const unit = (value: number) => `calc(${value} * var(--u))`
const FLEX = { Left: 'flex-start', Center: 'center', Right: 'flex-end', Upper: 'flex-start', Middle: 'center', Lower: 'flex-end' } as const

function draw(element: UiElement): VNode {
  const [x0, y0, x1, y1] = element.at
  const [ox0, oy0, ox1, oy1] = element.offset ?? [0, 0, 0, 0]
  const [, vertical, horizontal] = (element.align ?? 'MiddleCenter').match(/^(Upper|Middle|Lower)(.*)$/) as unknown as [string, keyof typeof FLEX, keyof typeof FLEX]
  const children: (VNode | string)[] = props.elements.filter((x) => element.id && x.parent === element.id).map(draw)

  return h(
    'div',
    {
      style: {
        position: 'absolute',
        left: `calc(${x0 * 100}% + ${ox0} * var(--u))`,
        right: `calc(${(1 - x1) * 100}% - ${ox1} * var(--u))`,
        bottom: `calc(${y0 * 100}% + ${oy0} * var(--u))`,
        top: `calc(${(1 - y1) * 100}% - ${oy1} * var(--u))`,
        background: toCss(element.color),
        overflow: element.clip ? 'hidden' : undefined,
        ...(element.text && {
          display: 'flex',
          alignItems: FLEX[vertical],
          justifyContent: FLEX[horizontal],
          color: toCss(element.textColor) ?? '#fff',
          fontSize: unit(element.size ?? 14),
          fontStretch: '75%',
          fontWeight: element.bold ? 700 : 450,
          lineHeight: 1.2,
          textAlign: horizontal.toLowerCase() as 'left',
          whiteSpace: 'pre',
        }),
      },
    },
    element.text ? [element.text, ...children] : children
  )
}

const Elements: FunctionalComponent = () => props.elements.filter((x) => !x.parent).map(draw)
</script>

<template>
  <div class="screen" role="img" :aria-label="label" :style="{ aspectRatio: `${view[2]} / ${view[3]}` }">
    <div class="canvas" :style="{ '--u': `calc(100cqw / ${view[2]})`, left: unit(-view[0]), top: unit(-view[1]), width: unit(CANVAS.width), height: unit(CANVAS.height) }">
      <div v-if="hud" class="hud"><i v-for="n in 6" :key="n" /><b v-for="n in 3" :key="n" /></div>
      <Elements />
      <slot />
    </div>
  </div>
</template>

<style scoped>
.screen {
  position: relative;
  container-type: inline-size;
  overflow: hidden;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: #23282a;
}

/* Two hills at dusk. */
.canvas {
  position: absolute;
  background:
    radial-gradient(110% 62% at 22% 100%, #2a342e 60%, transparent 60.3%), radial-gradient(90% 74% at 96% 100%, #37423a 60%, transparent 60.3%),
    linear-gradient(#46545c, #8a8a7f 70%);
}

.hud {
  position: absolute;
  inset: 0;
  opacity: 0.5;
}

.hud i,
.hud b {
  position: absolute;
  bottom: calc(18 * var(--u));
  background: rgb(220 215 205 / 0.22);
}

.hud i {
  width: calc(60 * var(--u));
  height: calc(60 * var(--u));
}

.hud i:nth-of-type(1) {
  left: calc(440 * var(--u));
}
.hud i:nth-of-type(2) {
  left: calc(504 * var(--u));
}
.hud i:nth-of-type(3) {
  left: calc(568 * var(--u));
}
.hud i:nth-of-type(4) {
  left: calc(632 * var(--u));
}
.hud i:nth-of-type(5) {
  left: calc(696 * var(--u));
}
.hud i:nth-of-type(6) {
  left: calc(760 * var(--u));
}

.hud b {
  right: calc(16 * var(--u));
  width: calc(192 * var(--u));
  height: calc(26 * var(--u));
}

.hud b:nth-of-type(2) {
  bottom: calc(48 * var(--u));
}
.hud b:nth-of-type(3) {
  bottom: calc(78 * var(--u));
}
</style>

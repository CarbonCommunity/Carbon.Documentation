<script setup lang="ts">
import { computed, useId } from 'vue'
import type { Paint } from '../model/paint'

const props = defineProps<{ paint: Paint; scale: number }>()
const filterId = `tint-${useId()}`

const textStyle = computed(() => (props.paint.textStyle ? { ...props.paint.textStyle, fontSize: `${props.paint.fontSize * props.scale}px` } : undefined))
</script>

<template>
  <div v-if="paint.isBlurred" class="layer" :style="{ backdropFilter: `blur(${6 * scale}px)` }" />
  <div v-if="paint.color" class="layer" :style="{ backgroundColor: paint.color }" />
  <div v-if="paint.image" class="layer" :style="{ opacity: `calc(${paint.image.alpha} * var(--design-opacity, 1))` }">
    <svg v-if="paint.image.tint" class="filter" aria-hidden="true">
      <filter :id="filterId" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" :values="paint.image.tint" /></filter>
    </svg>
    <img :src="paint.image.url" :style="{ objectFit: paint.image.isIcon ? 'contain' : 'fill', filter: paint.image.tint ? `url(#${filterId})` : undefined }" alt="" draggable="false" loading="lazy" />
  </div>
  <div v-if="paint.placeholder" class="layer placeholder"><span>{{ paint.placeholder }}</span></div>
  <div v-if="paint.text !== null" class="layer text" :class="{ overflows: paint.overflows }" :style="textStyle">{{ paint.text }}</div>
</template>

<style scoped>
.layer {
  position: absolute;
  inset: 0;
  opacity: var(--design-opacity, 1);
  pointer-events: none;
}

/* Has to be drawn for the filter to work, so it can't be hidden. */
.filter {
  position: absolute;
  width: 0;
  height: 0;
}

img {
  width: 100%;
  height: 100%;
}

.placeholder {
  display: grid;
  place-items: center;
  overflow: hidden;
  container-type: inline-size;
  border: 1px dashed rgb(255 255 255 / 0.3);
  background: rgb(255 255 255 / 0.06);
  color: rgb(255 255 255 / 0.6);
  text-align: center;
}

/* The longest word of an item's name fits in a small box too. */
.placeholder span {
  font: min(11px, 19cqw) / 1.1 var(--font);
}

.text {
  display: flex;
  overflow: hidden;
  line-height: 1.1;
  white-space: pre-wrap;
  word-break: break-word;
}

.overflows {
  overflow: visible;
}
</style>

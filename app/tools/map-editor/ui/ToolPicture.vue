<script setup lang="ts">
/** What a tool does, drawn in a few lines that move. */
defineProps<{ tool: string }>()
</script>

<template>
  <svg viewBox="0 0 196 66" :class="tool" class="picture">
    <template v-if="tool === 'select'">
      <path class="land" d="M0 50 Q50 40 98 47 T196 44 V66 H0Z" />
      <g class="slide"><rect class="thing" x="66" y="25" width="24" height="22" /><rect class="frame" x="61" y="20" width="34" height="32" /><path class="arrow red" d="M95 36h26m-6-5 7 5-7 5" /><path class="arrow green" d="M78 20V6m-5 5 5-7 5 7" /></g>
    </template>
    <template v-else-if="tool === 'place'">
      <path class="land" d="M0 48 Q50 38 98 45 T196 42 V66 H0Z" />
      <g v-for="(x, i) in [40, 92, 146]" :key="x" class="drop" :style="{ animationDelay: `${i * 0.45}s` }"><path class="leaf" :d="`M${x} 12l12 28h-24z`" /><path class="trunk" :d="`M${x} 40v7`" /></g>
    </template>
    <template v-else-if="tool === 'sculpt'">
      <path class="land rise" d="M0 54 C44 54 62 14 98 14 S152 54 196 54 V66 H0Z" />
      <ellipse class="brush" cx="98" cy="52" rx="40" ry="7" />
    </template>
    <template v-else-if="tool === 'paint'">
      <path class="land" d="M0 44 Q50 34 98 41 T196 38 V66 H0Z" />
      <path class="stroke" d="M26 51 C60 42 96 56 168 46" />
    </template>
    <template v-else-if="tool === 'paths'">
      <path class="land" d="M0 20 Q50 12 98 18 T196 14 V66 H0Z" />
      <path class="road" d="M14 56 C60 56 60 32 104 34 S150 50 184 26" />
      <circle v-for="[x, y] in [[14, 56], [61, 45], [104, 34], [184, 26]]" :key="x" class="dot" :cx="x" :cy="y" r="3.5" />
    </template>
    <template v-else>
      <rect class="sea" width="196" height="66" />
      <path class="land" d="M72 33 q6 -17 28 -14 t28 13 q-2 15 -29 15 t-27 -14Z" />
      <ellipse class="route" cx="98" cy="33" rx="74" ry="25" />
      <circle class="ship" r="4.5" />
    </template>
  </svg>
</template>

<style scoped>
.picture {
  display: block;
  width: 100%;
  border-radius: 3px;
  background: #22303a;
}

.land {
  fill: #5c7440;
}

.sea {
  fill: #274a68;
}

.thing {
  fill: #b9ae98;
}

.frame,
.brush,
.route {
  fill: none;
  stroke: #d6e8b4;
  stroke-width: 1.5;
}

.arrow {
  fill: none;
  stroke-width: 2.5;
}

.red {
  stroke: #ef6b62;
}

.green {
  stroke: #8fc46f;
}

.slide {
  animation: slide 2.4s ease-in-out infinite;
}

@keyframes slide {
  50% {
    transform: translateX(34px);
  }
}

.leaf {
  fill: #8db35a;
}

.trunk {
  stroke: #7a5b3d;
  stroke-width: 3;
}

.drop {
  animation: drop 2.7s ease-out infinite both;
}

@keyframes drop {
  0% {
    opacity: 0;
    transform: translateY(-14px);
  }

  14%,
  82% {
    opacity: 1;
    transform: none;
  }

  100% {
    opacity: 0;
  }
}

.rise {
  transform-origin: 0 100%;
  animation: rise 2.6s ease-in-out infinite;
}

@keyframes rise {
  0%,
  100% {
    transform: scaleY(0.35);
  }

  55% {
    transform: none;
  }
}

.stroke {
  fill: none;
  stroke: #d8c08a;
  stroke-width: 11;
  stroke-linecap: round;
  stroke-dasharray: 150;
  animation: draw 2.4s ease-in-out infinite;
}

.road {
  fill: none;
  stroke: #a39c90;
  stroke-width: 7;
  stroke-dasharray: 200;
  animation: draw 2.8s ease-in-out infinite;
}

@keyframes draw {
  0% {
    stroke-dashoffset: 200;
  }

  60%,
  100% {
    stroke-dashoffset: 0;
  }
}

.dot {
  fill: #fff;
}

.route {
  stroke-dasharray: 5 4;
}

.ship {
  fill: #fff;
  offset-path: path('M24 33a74 25 0 1 1 148 0a74 25 0 1 1 -148 0');
  animation: sail 5s linear infinite;
}

@keyframes sail {
  to {
    offset-distance: 100%;
  }
}

@media (prefers-reduced-motion: reduce) {
  .picture * {
    animation: none;
  }
}
</style>

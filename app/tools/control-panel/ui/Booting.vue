<script setup lang="ts">
import { computed } from 'vue'
import Notice from './Notice.vue'

/** Takes the place of a section that has nothing to show until the server has started. */
const props = defineProps<{ section: string }>()

const TITLES: Record<string, string> = {
  chat: 'The chat opens once the server is up',
  players: 'Players show up once the server is up',
  entities: 'Entities show up once the server is up',
  map: 'The map shows up once the server is up',
}
const title = computed(() => TITLES[props.section] ?? 'This opens once the server is up')

/** Widths of the made-up rows, in percent. */
const ROWS = [34, 22, 41, 28, 37, 19, 31, 44, 25, 36, 29, 40, 23, 33]
</script>

<template>
  <div class="booting">
    <div v-if="section === 'map'" class="shape" aria-hidden="true" />
    <div v-else class="rows" aria-hidden="true">
      <div v-for="(width, i) in ROWS" :key="i"><i :style="{ width: `${width}%` }" /><i class="short" /><i class="short" /></div>
    </div>
    <Notice :title="title" text="It’s still starting. This opens by itself." is-loading />
  </div>
</template>

<style scoped>
.booting {
  position: relative;
  display: grid;
  align-content: center;
  height: 100%;
  min-height: 260px;
  overflow: hidden;
}

.rows,
.shape {
  position: absolute;
  inset: 0;
  filter: blur(7px);
  opacity: 0.55;
}

.rows {
  padding: 12px 20px;
}

.rows div {
  display: flex;
  align-items: center;
  gap: 24px;
  height: 52px;
  border-bottom: 1px solid var(--line);
}

i {
  height: 13px;
  margin-right: auto;
  border-radius: var(--radius);
  background: var(--line-strong);
}

.short {
  width: 64px;
  margin: 0;
}

.shape {
  filter: blur(26px);
  background:
    radial-gradient(34% 30% at 40% 42%, #39452f 60%, transparent 62%),
    radial-gradient(26% 32% at 62% 58%, #4a4434 60%, transparent 62%),
    radial-gradient(16% 14% at 66% 28%, #48505a 60%, transparent 62%),
    #10202a;
}

.booting > .notice {
  position: relative;
}
</style>

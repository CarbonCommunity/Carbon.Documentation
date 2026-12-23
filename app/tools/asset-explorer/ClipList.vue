<script setup lang="ts">
import { computed, ref } from 'vue'
import type { AnimationInfo } from '../rust-files/animations'

const props = defineProps<{ clips: AnimationInfo[]; current: AnimationInfo | null }>()
defineEmits<{ pick: [clip: AnimationInfo] }>()

/** From here on it takes looking for one. */
const MANY = 12

const query = ref('')
const shown = computed(() => {
  const words = query.value.toLowerCase().split(/\s+/).filter(Boolean)
  return props.clips.filter((x) => words.every((word) => x.name.toLowerCase().includes(word)))
})
</script>

<template>
  <section class="clips" aria-label="Animations">
    <header>
      <h4>{{ clips.length }} {{ clips.length === 1 ? 'animation' : 'animations' }}</h4>
      <input v-if="clips.length > MANY" v-model="query" type="text" class="field" spellcheck="false" autocomplete="off" aria-label="Search animations" placeholder="Try idle, reload" />
    </header>
    <div class="list">
      <button v-for="x in shown" :key="x.key + x.below" type="button" :aria-pressed="x === current" :title="x.name" @click="$emit('pick', x)">{{ x.name }}</button>
      <p v-if="!shown.length">None is called “{{ query }}”.</p>
    </div>
  </section>
</template>

<style scoped>
.clips {
  border-bottom: 1px solid var(--line);
}

header {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  min-height: 44px;
  padding: 6px 12px 0 20px;
}

h4 {
  margin: 0;
  color: var(--muted);
  font-size: 13px;
  font-weight: 540;
  white-space: nowrap;
}

.field {
  width: 170px;
  height: 32px;
  font-size: 13px;
}

.list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  max-height: 156px;
  padding: 8px 20px 14px;
  overflow-y: auto;
  scrollbar-width: thin;
}

.list button {
  max-width: 100%;
  padding: 3px 10px;
  overflow: hidden;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  color: var(--muted);
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.list button:hover {
  color: var(--text);
}

.list button[aria-pressed='true'] {
  border-color: var(--ember-deep);
  background: var(--ember-deep);
  color: #fff;
}

.list p {
  color: var(--faint);
  font-size: 13px;
}
</style>

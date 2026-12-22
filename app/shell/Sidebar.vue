<script setup lang="ts">
import { useRoute } from '../lib/page'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { prefs } from '../lib/prefs'
import { isCurrent } from '../lib/path'
import { sidebars } from '../nav'
import SetupPicker from './SetupPicker.vue'

const route = useRoute()
const groups = computed(() => sidebars[prefs.audience])
const root = ref<HTMLElement>()

function reveal() {
  nextTick(() => {
    const active = root.value?.querySelector<HTMLElement>('[aria-current]')
    const box = root.value
    if (!active || !box) return
    const top = active.offsetTop - box.scrollTop
    if (top < 60 || top > box.clientHeight - 60) box.scrollTop = active.offsetTop - box.clientHeight / 2
  })
}

onMounted(reveal)
watch(() => route.path, reveal)
</script>

<template>
  <nav ref="root" class="sidebar" aria-label="Pages">
    <SetupPicker />
    <section v-for="group in groups" :key="group.text">
      <h2>{{ group.text }}</h2>
      <a v-for="item in group.items" :key="item.link" :href="item.link" :aria-current="isCurrent(route.path, item.link) ? 'page' : undefined">{{ item.text }}</a>
    </section>
  </nav>
</template>

<style scoped>
.sidebar {
  position: relative;
  padding: 24px 20px 64px 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
}

section + section {
  margin-top: 26px;
}

h2 {
  margin-bottom: 5px;
  color: var(--text);
  font-size: 13.5px;
  font-weight: 640;
  letter-spacing: 0;
}

a {
  display: block;
  margin-left: 1px;
  padding: 4px 12px;
  border-left: 1px solid var(--line);
  color: var(--muted);
  font-size: 14.5px;
  line-height: 1.5;
  transition: color 0.12s;
}

a:hover {
  color: var(--text);
}

a[aria-current] {
  border-left: 2px solid var(--ember);
  margin-left: 0;
  color: var(--text);
  font-weight: 560;
}
</style>

<script setup lang="ts">
import { computed } from 'vue'
import { findRelease, major, useReleases } from '../lib/releases'

const releases = useReleases()
const stable = computed(() => findRelease(releases.value, 'production_build'))
const isThree = computed(() => major(stable.value) >= 3)
</script>

<template>
  <p class="line">
    <span>Stable is {{ stable?.version }}.</span>
    <template v-if="!isThree"> Carbon 3.0 replaces it with the Rust update on 7 January 2027, and this site already describes 3.0.</template>
    <a href="/carbon-3">What’s new in 3.0</a>
    <a href="/references/release-notes/">Release notes</a>
  </p>
</template>

<style scoped>
.line {
  max-width: 31rem;
  color: var(--faint);
  font-size: 14px;
  line-height: 1.6;
}

span {
  color: var(--muted);
}

a {
  margin-left: 6px;
  text-decoration: underline;
  text-decoration-color: var(--line-strong);
  text-underline-offset: 3px;
}

a:hover {
  color: var(--text);
}
</style>

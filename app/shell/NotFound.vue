<script setup lang="ts">
import { openPalette } from '../lib/palette'
</script>

<template>
  <div class="missing">
    <h1>That page isn’t here</h1>
    <p>The link may be old, or the page got a new name. Search usually finds it.</p>
    <div>
      <button type="button" class="button primary" @click="openPalette()">Search the site</button>
      <a class="button" href="/">Go to the start</a>
    </div>
  </div>
</template>

<style scoped>
.missing {
  max-width: 560px;
  margin: 0 auto;
  padding: 18vh 24px 4vh;
}

h1 {
  font-size: 38px;
}

p {
  margin: 14px 0 24px;
  color: var(--muted);
}

.missing > div {
  display: flex;
  gap: 10px;
}
</style>

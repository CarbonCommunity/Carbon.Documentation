<script setup lang="ts">
import { ref } from 'vue'
import { nameOfItem } from '../items'

const props = defineProps<{ shortName: string }>()
/** New items don't have a picture right away. */
const failed = ref('')
const loaded = ref('')
</script>

<template>
  <span v-if="failed === props.shortName" class="name">{{ nameOfItem(shortName) }}</span>
  <template v-else>
    <span v-if="loaded !== shortName" class="wait" />
    <img :key="shortName" :src="`https://cdn.carbonmod.gg/items/${shortName}.png`" alt="" draggable="false" :class="{ loaded: loaded === shortName }" @load="loaded = shortName" @error="failed = shortName" />
  </template>
</template>

<style scoped>
img {
  width: 86%;
  height: 86%;
  object-fit: contain;
  opacity: 0;
  transition: opacity 0.2s;
}

.loaded {
  opacity: 1;
}

/* While the picture is on its way. */
.wait {
  position: absolute;
  inset: 28%;
  border-radius: var(--radius);
  background: rgb(236 232 226 / 0.14);
  animation: wait 0.8s ease-in-out infinite alternate;
}

@keyframes wait {
  to {
    opacity: 0.3;
  }
}

.name {
  padding: 0 4px;
  overflow-wrap: anywhere;
  font-size: 10.5px;
  line-height: 1.2;
  text-align: center;
}
</style>

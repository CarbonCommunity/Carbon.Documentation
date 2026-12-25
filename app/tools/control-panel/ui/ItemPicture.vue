<script setup lang="ts">
import ItemIcon from '../../rust-files/ItemIcon.vue'
import { nameOfItem } from '../items'

/** An item in a slot. New items don't have a picture right away, so those show their name. */
defineProps<{ shortName: string }>()
</script>

<template>
  <ItemIcon class="item-picture" :short-name="shortName">
    <template #waiting><span class="wait" /></template>
    <template #missing
      ><span class="name">{{ nameOfItem(shortName) }}</span></template
    >
  </ItemIcon>
</template>

<style scoped>
.item-picture {
  width: 86%;
  height: 86%;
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
  overflow-wrap: anywhere;
  font-size: 10.5px;
  line-height: 1.2;
  text-align: center;
}
</style>

<script setup lang="ts">
import { Flag } from '@lucide/vue'
import { ref, watch } from 'vue'
import type { ClanSummary } from '../../server/calls'
import type { ClanLogos } from '../use-clan-logos'

const props = defineProps<{ clan: Pick<ClanSummary, 'id' | 'logoSize' | 'color'>; logoOf: ClanLogos }>()
const url = ref('')

watch(
  () => `${props.clan.id}:${props.clan.logoSize}`,
  async (key) => {
    const found = await props.logoOf(props.clan).catch(() => '')
    if (key === `${props.clan.id}:${props.clan.logoSize}`) url.value = found
  },
  { immediate: true }
)
</script>

<template>
  <span class="logo" :style="{ borderColor: clan.color || 'var(--line-strong)' }">
    <img v-if="url" :src="url" alt="" draggable="false" @error="url = ''" />
    <Flag v-else :style="{ color: clan.color || 'var(--muted)' }" aria-hidden="true" />
  </span>
</template>

<style scoped>
.logo {
  display: grid;
  flex: none;
  place-items: center;
  width: 36px;
  aspect-ratio: 1;
  overflow: hidden;
  border: 2px solid;
  border-radius: var(--radius);
  background: var(--raised);
}

img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

svg {
  width: 50%;
  height: 50%;
}
</style>

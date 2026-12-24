<script setup lang="ts">
import { computed, ref } from 'vue'
import { tokenIn } from '../share/invite'

const emit = defineEmits<{ join: [token: string] }>()
const text = ref('')
const token = computed(() => tokenIn(text.value))
</script>

<template>
  <form class="join" @submit.prevent="token && emit('join', token)">
    <input v-model="text" class="field" type="text" placeholder="Paste an invite link" aria-label="Invite link" autocomplete="off" spellcheck="false" />
    <button type="submit" class="button small" :disabled="!token">Join</button>
    <p v-if="text.trim() && !token" class="note">That isn’t an invite link. It ends in #join= and 32 letters and numbers.</p>
  </form>
</template>

<style scoped>
.join {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 5px;
}

.note {
  grid-column: 1 / -1;
}
</style>

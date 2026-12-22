<script setup lang="ts">
import { ref } from 'vue'

/** Changes count when the field is left or Enter is pressed. `lines` makes it a larger field, where Enter is a new line. */
defineProps<{ value: string; label?: string; placeholder?: string; lines?: number; disabled?: boolean; mono?: boolean }>()
const emit = defineEmits<{ change: [value: string] }>()

const field = ref<HTMLInputElement | HTMLTextAreaElement | null>(null)
const onChange = (e: Event) => emit('change', (e.target as HTMLInputElement).value)

defineExpose({
  focus() {
    field.value?.focus()
    field.value?.select()
  },
})
</script>

<template>
  <textarea v-if="lines" ref="field" :rows="lines" :value="value" :aria-label="label" :placeholder="placeholder" :disabled="disabled" @change="onChange" />
  <input v-else ref="field" type="text" :class="{ mono }" :value="value" :aria-label="label" :placeholder="placeholder" :disabled="disabled" spellcheck="false" autocomplete="off" @change="onChange" @keydown.enter="($event.target as HTMLInputElement).blur()" />
</template>

<style scoped>
input,
textarea {
  flex: 1;
  width: 100%;
  min-width: 0;
  height: 30px;
  padding: 0 8px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--bg-sunken);
}

textarea {
  height: auto;
  padding: 6px 8px;
  line-height: 1.45;
  resize: vertical;
}

.mono {
  font-family: var(--mono);
  font-size: 12.5px;
}

:is(input, textarea):hover:enabled {
  border-color: var(--line-strong);
}

:is(input, textarea):focus {
  outline: none;
  border-color: var(--ember);
}

:disabled {
  color: var(--faint);
}

::placeholder {
  color: var(--faint);
}
</style>

<script setup lang="ts">
import { X } from '@lucide/vue'
import { nextTick, ref, watch } from 'vue'
import { notice, question } from '../state/dialogs'
import DialogBox from './DialogBox.vue'

const value = ref('')
const input = ref<HTMLInputElement | null>(null)

watch(question, async (next) => {
  value.value = next?.field?.value ?? ''
  if (!next?.field) return
  await nextTick()
  await nextTick()
  input.value?.focus()
  input.value?.select()
})

const canAnswer = () => !question.value?.field || question.value.field.canBeEmpty || !!value.value.trim()

function answer() {
  if (canAnswer()) question.value?.answer(value.value.trim())
}
</script>

<template>
  <DialogBox v-if="question" :title="question.title" @close="question?.answer(null)">
    <form @submit.prevent="answer">
      <p v-if="question.text">{{ question.text }}</p>
      <label v-if="question.field">
        {{ question.field.label }}
        <input ref="input" v-model="value" class="field" list="designer-suggestions" autocomplete="off" />
        <datalist id="designer-suggestions"><option v-for="x in question.field.suggestions" :key="x" :value="x" /></datalist>
        <small v-if="question.field.hint">{{ question.field.hint }}</small>
      </label>
      <div class="actions">
        <button type="button" class="button" @click="question.answer(null)">Cancel</button>
        <button type="submit" class="button" :class="question.danger ? 'danger' : 'primary'" :disabled="!canAnswer()">{{ question.confirm }}</button>
      </div>
    </form>
  </DialogBox>

  <div class="notices" aria-live="polite">
    <div v-if="notice" class="notice" :class="{ bad: notice.isBad }">
      {{ notice.text }}
      <button type="button" aria-label="Close" @click="notice = null"><X :size="15" /></button>
    </div>
  </div>
</template>

<style scoped>
form {
  display: grid;
  gap: 16px;
}

p {
  color: var(--muted);
  font-size: 15px;
}

label {
  display: grid;
  gap: 6px;
  font-size: 14px;
  font-weight: 560;
}

small {
  color: var(--faint);
  font-size: 13px;
  font-weight: 400;
}

.actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.notices {
  position: fixed;
  bottom: 20px;
  left: 50%;
  z-index: 80;
  translate: -50%;
}

.notice {
  display: flex;
  align-items: center;
  gap: 12px;
  max-width: min(560px, calc(100vw - 32px));
  padding: 10px 12px 10px 16px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--raised);
  box-shadow: 0 12px 34px rgb(0 0 0 / 0.5);
  font-size: 14.5px;
}

.notice.bad {
  border-color: rgb(239 107 98 / 0.5);
}

.notice button {
  color: var(--faint);
}

.notice button:hover {
  color: var(--text);
}
</style>

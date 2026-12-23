<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { question } from '../ask'
import Modal from './Modal.vue'

const text = ref('')
const typed = ref('')
const isReady = computed(() => !question.value?.typed || typed.value.trim() === question.value.typed)

watch(question, (next) => {
  text.value = next?.input?.value ?? ''
  typed.value = ''
})
</script>

<template>
  <Modal v-if="question" :title="question.title" @close="question?.answer(null)">
    <form @submit.prevent="isReady && question.answer(text)">
      <p>{{ question.text }}</p>
      <label v-if="question.input">
        {{ question.input.label }}
        <input v-model="text" class="field" :maxlength="question.input.maxLength ?? 150" :list="question.input.suggestions && 'question-suggestions'" autocomplete="off" autofocus />
        <datalist v-if="question.input.suggestions" id="question-suggestions">
          <option v-for="x in question.input.suggestions" :key="x" :value="x" />
        </datalist>
      </label>
      <label v-if="question.typed">
        <span
          >Type <b>{{ question.typed }}</b> to go ahead</span
        >
        <input v-model="typed" class="field" autocomplete="off" spellcheck="false" autofocus />
      </label>
      <div class="actions">
        <button type="button" class="button quiet" :autofocus="!question.input && !question.typed" @click="question.answer(null)">Cancel</button>
        <button type="submit" class="button" :class="question.isDangerous ? 'danger' : 'primary'" :disabled="!isReady">{{ question.confirm }}</button>
      </div>
    </form>
  </Modal>
</template>

<style scoped>
p {
  color: var(--muted);
  font-size: 15.5px;
}

label {
  display: grid;
  gap: 6px;
  margin-top: 16px;
  font-size: 14px;
  font-weight: 540;
}

b {
  font-family: var(--mono);
}

.actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 24px;
}
</style>

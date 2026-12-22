<script setup lang="ts">
import { ref } from 'vue'
import { gridSize, constrain } from '../state/document'
import { canRedo, canUndo, clearHistory, historyBytes, historyLimitKb, historySteps, preserveHistory } from '../state/history'
import { bindingFor, comboFromEvent, comboLabel, conflict, KEY_ACTIONS, resetAll, setBinding, type KeyActionId } from '../state/keybinds'
import DialogBox from './DialogBox.vue'

defineEmits<{ close: [] }>()

const waiting = ref<KeyActionId | null>(null)
const problem = ref('')

function record(e: KeyboardEvent, id: KeyActionId) {
  if (waiting.value !== id || e.key === 'Tab') return
  e.preventDefault()
  e.stopPropagation()
  if (e.key === 'Escape') return (waiting.value = null)
  const combo = comboFromEvent(e)
  if (!combo) return
  const taken = conflict(id, combo)
  problem.value = taken ? `${comboLabel(combo)} already does “${KEY_ACTIONS.find((x) => x.id === taken)!.label}”.` : ''
  if (taken) return
  setBinding(id, combo)
  waiting.value = null
}

const size = (bytes: number) => (bytes < 1024 ? `${bytes} B` : `${Math.round(bytes / 1024)} KB`)
</script>

<template>
  <DialogBox title="Settings" @close="$emit('close')">
    <section>
      <h3>Dragging</h3>
      <label class="row">Grid, in pixels<input v-model.number="gridSize" class="field" type="number" min="1" max="64" /></label>
      <label class="check"><input v-model="constrain" type="checkbox" />Stop at the edges of the parent</label>
    </section>

    <section>
      <h3>Undo</h3>
      <label class="check"><input v-model="preserveHistory" type="checkbox" />Keep the steps when you switch to another layout</label>
      <label class="row">Room for each layout, in KB<input v-model.number="historyLimitKb" class="field" type="number" min="16" max="4096" step="16" /></label>
      <div class="row">
        <span>{{ historySteps }} steps for this layout, {{ size(historyBytes) }}</span>
        <button type="button" class="button small" :disabled="!canUndo && !canRedo" @click="clearHistory">Forget them</button>
      </div>
    </section>

    <section>
      <h3>Keys</h3>
      <p>Pick one, then press the new keys. The arrow keys always move what is selected, and Shift makes the steps larger.</p>
      <div v-for="action in KEY_ACTIONS" :key="action.id" class="row">
        <span>{{ action.label }}</span>
        <button type="button" class="key" :class="{ waiting: waiting === action.id }" :aria-label="`${action.label}: ${comboLabel(bindingFor(action.id))}. Change it.`" @click="((waiting = action.id), (problem = ''))" @keydown="record($event, action.id)" @blur="waiting = null">
          {{ waiting === action.id ? 'Press the keys' : comboLabel(bindingFor(action.id)) }}
        </button>
      </div>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <button type="button" class="button small" @click="resetAll">Back to the usual keys</button>
    </section>
  </DialogBox>
</template>

<style scoped>
section {
  display: grid;
  gap: 9px;
  padding-bottom: 22px;
  font-size: 14.5px;
}

section:last-child {
  padding-bottom: 0;
}

h3 {
  font-size: 15px;
}

.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}

.row .field {
  width: 96px;
  min-height: 34px;
  padding: 4px 9px;
}

.check {
  display: flex;
  align-items: center;
  gap: 9px;
}

.check input {
  accent-color: var(--ember-deep);
}

.key {
  min-width: 104px;
  padding: 3px 10px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--bg-sunken);
  font-family: var(--mono);
  font-size: 13px;
}

.key.waiting {
  border-color: var(--ember);
  color: var(--ember);
}

p {
  color: var(--muted);
}

.problem {
  color: var(--warn);
}

section > .button {
  justify-self: start;
}
</style>

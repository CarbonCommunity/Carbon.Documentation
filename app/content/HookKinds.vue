<script setup lang="ts">
/** Shows when a hook is patched into the game, and what the game gets back when plugins answer. */
import { computed, ref } from 'vue'

const kinds = {
  dynamic: { name: 'Dynamic', about: 'Almost every hook. Patched while a loaded plugin has a method with its name.' },
  static: { name: 'Static', about: 'Patched from the start, because Carbon needs the call itself.' },
  patch: { name: 'Patch', about: 'A change to the game that other hooks need. It has no plugin method to call.' },
  metadata: { name: 'Metadata only', about: 'Nothing is patched. Carbon’s own code calls the hook, and the class only documents it.' },
} as const

type Kind = keyof typeof kinds

const kind = ref<Kind>('dynamic')
const plugins = ref([
  { name: 'Armchair', loaded: true, answer: '1' },
  { name: 'HardSeats', loaded: false, answer: '0.2' },
])

const loaded = computed(() => plugins.value.filter((p) => p.loaded))
const answers = computed(() => loaded.value.filter((p) => p.answer))
const isPatched = computed(() => kind.value === 'static' || kind.value === 'patch' || (kind.value === 'dynamic' && loaded.value.length > 0))
const isCalled = computed(() => kind.value !== 'patch' && loaded.value.length > 0)
const isConflict = computed(() => isCalled.value && new Set(answers.value.map((p) => p.answer)).size > 1)
const result = computed(() => (isCalled.value ? (answers.value.at(-1)?.answer ?? 'null') : 'null'))
const warning = computed(
  () => ` Hook conflict while calling 'OnChairComfort[3306666476]': ${answers.value.map((p) => `${p.name} 1.0.0 [${p.answer}]`).join(' and ')}`
)
</script>

<template>
  <div class="hook-kinds">
    <div class="segments" role="group" aria-label="Kind of hook">
      <button v-for="(k, id) in kinds" :key="id" type="button" :aria-pressed="kind === id" @click="kind = id">{{ k.name }}</button>
    </div>
    <p>{{ kinds[kind].about }}</p>

    <fieldset v-for="plugin in plugins" :key="plugin.name" :class="{ off: !plugin.loaded }">
      <label class="toggle"><input v-model="plugin.loaded" type="checkbox" /> {{ plugin.name }} is loaded</label>
      <label class="answer">
        returns
        <select v-model="plugin.answer" class="field" :disabled="!plugin.loaded" :aria-label="`What ${plugin.name} returns`">
          <option value="">nothing</option>
          <option value="1">1f</option>
          <option value="0.2">0.2f</option>
        </select>
      </label>
    </fieldset>

    <dl aria-live="polite">
      <div>
        <dt>The game’s method</dt>
        <dd>
          <span class="tag" :class="{ ember: isPatched }">{{ isPatched ? 'Patched' : 'Original' }}</span>
          {{ kind === 'dynamic' && !isPatched ? 'The hook costs nothing' : '' }}
        </dd>
      </div>
      <div>
        <dt>Plugins called</dt>
        <dd>{{ isCalled ? loaded.map((p) => p.name).join(', then ') : 'None' }}</dd>
      </div>
      <div>
        <dt>The caller gets</dt>
        <dd>
          <code>{{ result }}</code>
        </dd>
      </div>
    </dl>
    <pre v-if="isConflict">{{ warning }}</pre>
  </div>
</template>

<style scoped>
.hook-kinds {
  display: grid;
  gap: 14px;
  margin: 24px 0;
  padding: 20px;
  border: 1px solid var(--line);
  border-radius: var(--radius-large);
  background: var(--panel);
  box-shadow: var(--lift);
}

.segments {
  flex-wrap: wrap;
  justify-self: start;
}

.hook-kinds p {
  margin: 0;
  color: var(--muted);
  font-size: 15px;
  line-height: 1.55;
}

fieldset {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 20px;
  min-width: 0;
  margin: 0;
  padding: 8px 14px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
}

fieldset.off {
  border-style: dashed;
}

label {
  display: flex;
  align-items: center;
  gap: 9px;
  font-size: 15px;
}

.toggle {
  cursor: pointer;
}

input {
  width: 16px;
  height: 16px;
  accent-color: var(--ember);
}

.answer {
  color: var(--muted);
}

.off .answer {
  opacity: 0.5;
}

.answer .field {
  width: auto;
}

dl {
  display: grid;
  gap: 8px;
  margin: 16px 0 0;
  font-size: 15px;
}

dl > div {
  display: grid;
  grid-template-columns: 160px 1fr;
  align-items: center;
  min-height: 26px;
}

dt {
  color: var(--muted);
  font-weight: 400;
}

dd {
  margin: 0;
}

pre {
  margin: 0;
  padding: 10px 14px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--bg-sunken);
  color: var(--warn);
  font: 13px/1.6 var(--mono);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>

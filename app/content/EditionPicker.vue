<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { EDITIONS, prefs, type Edition } from '../lib/prefs'

/** Two questions that end with an edition. The answer is remembered for the whole site. */
type Plugins = 'any' | 'vanilla' | 'unsure'

const PLUGINS: { value: Plugins; label: string; note: string }[] = [
  { value: 'any', label: 'Plugins I download or already have', note: 'From OxideMod, Codefling, a friend, your old Oxide server.' },
  { value: 'vanilla', label: 'Only plugins written for Carbon Vanilla', note: 'The author says so, or their class is a VanillaPlugin.' },
  { value: 'unsure', label: 'I don’t know yet', note: 'Then keep every door open.' },
]
const PANEL = [
  { value: true, label: 'Yes, give me the admin panel and modules', note: 'Manage plugins and players in game. Vanish, whitelist, gather rates and more are included.' },
  { value: false, label: 'No, I bring my own tools', note: 'Plugins and the console are enough for me.' },
]
const GROUPS = [
  { value: true, label: 'Yes, some players get more than others', note: 'A VIP group, helpers, single commands for single people.' },
  { value: false, label: 'No, server owners are enough', note: 'Or the plugins sort it out themselves.' },
]

const id = useId()
const plugins = ref<Plugins | null>(null)
const wantsPanel = ref<boolean | null>(null)
const wantsGroups = ref<boolean | null>(null)

const result = computed<{ edition: Edition; why: string } | null>(() => {
  if (plugins.value === 'vanilla') {
    if (wantsGroups.value === null) return null
    return wantsGroups.value
      ? { edition: 'carbon', why: 'Groups and permissions are part of the Oxide package, which Vanilla leaves out. Plugins written for Vanilla run here too.' }
      : { edition: 'vanilla', why: 'You get Carbon, the admin panel and all modules, with no Oxide code underneath.' }
  }
  if (!plugins.value || wantsPanel.value === null) return null
  return wantsPanel.value
    ? { edition: 'carbon', why: 'It runs every kind of plugin and has everything else switched on or one command away.' }
    : { edition: 'minimal', why: 'It runs every kind of plugin and leaves out the admin panel, the optional modules and the gameplay settings.' }
})

watch(result, (value) => {
  if (value) prefs.edition = value.edition
})

function restart() {
  plugins.value = wantsPanel.value = wantsGroups.value = null
}
</script>

<template>
  <div class="picker">
    <fieldset>
      <legend>Which plugins will you run?</legend>
      <label v-for="option in PLUGINS" :key="option.value">
        <input v-model="plugins" type="radio" :name="`${id}-plugins`" :value="option.value" />
        <span>{{ option.label }}<small>{{ option.note }}</small></span>
      </label>
    </fieldset>

    <fieldset v-if="plugins === 'vanilla'">
      <legend>Do you need groups and permissions?</legend>
      <label v-for="option in GROUPS" :key="option.label">
        <input v-model="wantsGroups" type="radio" :name="`${id}-groups`" :value="option.value" />
        <span>{{ option.label }}<small>{{ option.note }}</small></span>
      </label>
    </fieldset>
    <fieldset v-else-if="plugins">
      <legend>Do you want Carbon’s own admin tools?</legend>
      <label v-for="option in PANEL" :key="option.label">
        <input v-model="wantsPanel" type="radio" :name="`${id}-panel`" :value="option.value" />
        <span>{{ option.label }}<small>{{ option.note }}</small></span>
      </label>
    </fieldset>

    <div aria-live="polite">
      <div v-if="result" :class="['result', result.edition]">
        <strong>{{ EDITIONS[result.edition].name }}</strong>
        <p>{{ result.why }} The site is set to it now.</p>
        <div class="actions">
          <a class="button primary" href="/owners/install">Install it</a>
          <button type="button" class="button quiet" @click="restart">Start over</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.picker {
  margin-top: 28px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-large);
  background: var(--panel);
  box-shadow: var(--lift);
}

fieldset {
  min-width: 0;
  margin: 0;
  padding: 20px;
  border: 0;
}

fieldset + fieldset {
  border-top: 1px solid var(--line);
}

legend {
  float: left;
  width: 100%;
  margin-bottom: 10px;
  padding: 0;
  font-size: 18px;
  font-stretch: 108%;
  font-weight: 640;
}

label {
  display: flex;
  clear: both;
  gap: 12px;
  align-items: baseline;
  margin: 0 -10px;
  padding: 9px 10px;
  border-radius: var(--radius);
  line-height: 1.5;
  cursor: pointer;
}

label:hover,
label:has(:checked) {
  background: var(--raised);
}

input {
  flex: none;
  margin: 0;
  accent-color: var(--ember);
}

small {
  display: block;
  color: var(--muted);
  font-size: 14px;
}

.result {
  --tone: var(--edition-carbon);
  padding: 20px;
  border-top: 1px solid var(--line);
  box-shadow: inset 3px 0 var(--tone);
}

.vanilla {
  --tone: var(--edition-vanilla);
}

.minimal {
  --tone: var(--edition-minimal);
}

.result strong {
  color: var(--tone);
  font-size: 24px;
  font-stretch: 112%;
  line-height: 1.3;
}

.result p {
  margin-top: 6px;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 16px;
}
</style>

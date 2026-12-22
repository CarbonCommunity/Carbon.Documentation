<script setup lang="ts">
import { Download } from '@lucide/vue'
import { computed, reactive } from 'vue'
import { EDITIONS, prefs, type Edition } from '../lib/prefs'
import CopyButton from './CopyButton.vue'
import { buildPlugin, colorize, toClassName } from './pluginStarter'

/** Writes a complete plugin file from a few choices. Follows the edition picked on the site. */
const form = reactive({ name: 'Greeter', author: 'You', chat: true, permission: false, hook: true, config: false, timer: false })

const parts = [
  { id: 'chat', name: 'Chat command' },
  { id: 'permission', name: 'Only for players I allow' },
  { id: 'hook', name: 'Runs when a player joins' },
  { id: 'config', name: 'Settings file' },
  { id: 'timer', name: 'Runs every few minutes' },
] as const

const editions = Object.keys(EDITIONS) as Edition[]
const className = computed(() => toClassName(form.name))
const code = computed(() => buildPlugin({ ...form, edition: prefs.edition }))
const tokens = computed(() => colorize(code.value))

function download() {
  const url = URL.createObjectURL(new Blob([code.value], { type: 'text/plain' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${className.value}.cs`
  link.click()
  URL.revokeObjectURL(url)
}
</script>

<template>
  <section class="starter" aria-label="Plugin starter">
    <div class="options">
      <label>Name <input v-model="form.name" class="field" maxlength="40" spellcheck="false" autocomplete="off" /></label>
      <label>Author <input v-model="form.author" class="field" maxlength="40" spellcheck="false" autocomplete="off" /></label>
      <div class="edition">
        <span id="starter-edition">Runs on</span>
        <div class="segments" role="group" aria-labelledby="starter-edition">
          <button
            v-for="edition in editions"
            :key="edition"
            type="button"
            :aria-pressed="prefs.edition === edition"
            :title="EDITIONS[edition].name"
            @click="prefs.edition = edition"
          >
            {{ EDITIONS[edition].short }}
          </button>
        </div>
      </div>
      <fieldset>
        <legend>What it does</legend>
        <label v-for="part in parts" :key="part.id" class="check">
          <input v-model="form[part.id]" type="checkbox" :disabled="part.id === 'permission' && !form.chat" />
          {{ part.name }}
        </label>
      </fieldset>
    </div>
    <div class="file">
      <header>
        <code>carbon/plugins/{{ className }}.cs</code>
        <CopyButton :text="code" label="Copy the plugin" />
        <button type="button" class="button small" @click="download"><Download :size="14" /> Download</button>
      </header>
      <pre tabindex="0" aria-label="The plugin file"><code><span v-for="(token, index) in tokens" :key="index" :class="token.kind">{{ token.text }}</span></code></pre>
    </div>
  </section>
</template>

<style scoped>
.starter {
  margin-top: 24px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-large);
  background: var(--panel);
  box-shadow: var(--lift);
  overflow: hidden;
}

.options {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
  padding: 18px 20px;
}

label,
.edition > span,
legend {
  color: var(--muted);
  font-size: 14px;
  font-weight: 540;
}

label .field {
  margin-top: 6px;
  color: var(--text);
}

.edition,
fieldset {
  grid-column: 1 / -1;
}

.edition {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
}

fieldset {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 22px;
  margin: 0;
  padding: 0;
  border: 0;
}

legend {
  margin-bottom: 8px;
  padding: 0;
}

.check {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--text);
  font-size: 15px;
  cursor: pointer;
}

.check:has(:disabled) {
  color: var(--faint);
  cursor: not-allowed;
}

.check input {
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: var(--ember-deep);
}

header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px 8px 20px;
  border-block: 1px solid var(--line);
}

header code {
  margin-right: auto;
  overflow: hidden;
  background: none !important;
  padding: 0 !important;
  color: var(--muted);
  text-overflow: ellipsis;
  white-space: nowrap;
}

header .button,
header svg {
  flex: none;
}

pre {
  max-height: 520px;
  padding: 16px 20px;
  overflow: auto;
  background: var(--bg-sunken);
  font-size: 13.5px;
  line-height: 1.7;
  tab-size: 4;
}

.comment {
  color: var(--faint);
}

.string {
  color: #9fd6c1;
}

.keyword {
  color: var(--muted);
}

.call {
  color: #ffbf85;
}

@media (max-width: 560px) {
  .options {
    grid-template-columns: 1fr;
  }
}
</style>

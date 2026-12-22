<script setup lang="ts">
import { computed, reactive } from 'vue'
import CopyButton from './CopyButton.vue'

const form = reactive({ goal: '', actual: '', error: '', tried: '', version: '' })

const os = computed(() => /\/(windows|linux)\b/i.exec(form.version)?.[1])

const parts = computed(() => {
  const fence = '```'
  return [
    form.goal && `**I want to:** ${form.goal.trim()}`,
    form.actual && `**What happens:** ${form.actual.trim()}`,
    form.error && `**From the log:**\n${fence}\n${form.error.trim()}\n${fence}`,
    form.tried && `**Tried:** ${form.tried.trim()}`,
    form.version && `**c.version:** \`${form.version.trim().replace(/`/g, '')}\``,
  ].filter(Boolean) as string[]
})

const message = computed(() => parts.value.join('\n'))
const missing = computed(() =>
  [
    [form.goal, 'what you want to do'],
    [form.actual, 'what happens'],
    [form.version, 'the c.version line'],
  ]
    .filter(([value]) => !value)
    .map(([, name]) => name)
)
</script>

<template>
  <div class="help">
    <form @submit.prevent>
      <label>What do you want to do?<input v-model="form.goal" class="field" placeholder="Give the vip group access to /home" /></label>
      <label>What happens instead?<input v-model="form.actual" class="field" placeholder="Players get “You don't have permission”" /></label>
      <label>The error or log lines, if there are any<textarea v-model="form.error" class="field" rows="4" spellcheck="false" placeholder="All of it, not only the first line" /></label>
      <label>What have you tried?<input v-model="form.tried" class="field" placeholder="Reloaded the plugin, checked c.show group vip" /></label>
      <label>What <code>c.version</code> prints<input v-model="form.version" class="field" spellcheck="false" placeholder="Carbon 3.0..." /></label>
    </form>
    <div class="result">
      <header>
        <span v-if="!parts.length">Your message builds up here.</span>
        <span v-else-if="missing.length">Still missing: {{ missing.join(', ') }}.</span>
        <span v-else class="ready">That is everything people need{{ os ? '' : ', plus whether you run Windows or Linux' }}.</span>
        <CopyButton v-if="message" :text="message" label="Copy the message" />
      </header>
      <pre v-if="message">{{ message }}</pre>
    </div>
  </div>
</template>

<style scoped>
.help {
  margin-top: 24px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-large);
  background: var(--panel);
  box-shadow: var(--lift);
}

form {
  display: grid;
  gap: 14px;
  padding: 20px;
}

label {
  color: var(--muted);
  font-size: 14.5px;
}

.field {
  display: block;
  margin-top: 4px;
  color: var(--text);
}

textarea {
  font-family: var(--mono);
  font-size: 13px;
  resize: vertical;
}

.result {
  border-top: 1px solid var(--line-strong);
  border-radius: 0 0 var(--radius-large) var(--radius-large);
  background: var(--bg-sunken);
}

header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  min-height: 48px;
  padding: 6px 12px 6px 20px;
  color: var(--faint);
  font-size: 14px;
}

.ready {
  color: var(--good);
}

pre {
  max-height: 320px;
  padding: 2px 20px 18px;
  overflow: auto;
  font-size: 13px;
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>

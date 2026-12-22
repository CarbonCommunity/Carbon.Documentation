<script setup lang="ts">
import { Dices, Download } from '@lucide/vue'
import { computed, reactive, useId } from 'vue'
import { prefs } from '../lib/prefs'
import CopyButton from './CopyButton.vue'

const id = useId()
const form = reactive({
  name: 'My Rust server',
  identity: 'myserver',
  port: 28015,
  players: 50,
  size: 3500,
  seed: '',
  rconPort: 28016,
  rconPassword: '',
  update: true,
  steamcmd: '',
  restart: true,
  commands: '',
  plugins: '',
})

const isWindows = computed(() => prefs.os === 'windows')
const steamcmd = computed(() => form.steamcmd.trim() || (isWindows.value ? 'C:\\steamcmd\\steamcmd.exe' : '~/steamcmd/steamcmd.sh'))
const clash = computed(() => form.port === form.rconPort)

/** A value in double quotes that the shell passes on as typed. */
function quote(value: string) {
  const text = value.replace(/[\r\n]/g, ' ')
  // Neither cmd nor the server can take a double quote inside a value.
  if (isWindows.value) return `"${text.replace(/"/g, "'").replace(/%/g, '%%').replace(/\\+$/, '')}"`
  return `"${text.replace(/"/g, "'").replace(/[\\$`]/g, '\\$&')}"`
}

/** A ~ at the start only works outside quotes. */
const linuxPath = (path: string) => (/^~?[\w./-]+$/.test(path) ? path : path.startsWith('~/') ? `~/${quote(path.slice(2))}` : quote(path))

const args = computed(() => {
  const list = [
    '-batchmode',
    `+server.hostname ${quote(form.name)}`,
    `+server.identity ${quote(form.identity.trim().replace(/[^\w-]+/g, '-') || 'myserver')}`,
    `+server.port ${form.port}`,
    `+server.maxplayers ${form.players}`,
    `+server.worldsize ${form.size}`,
  ]
  if (/^\d+$/.test(form.seed.trim())) list.push(`+server.seed ${form.seed.trim()}`)
  if (form.rconPassword.trim()) list.push('+rcon.web 1', `+rcon.port ${form.rconPort}`, `+rcon.password ${quote(form.rconPassword.trim())}`)
  if (form.plugins.trim()) list.push(`-carbon.scriptdir ${quote(form.plugins.trim())}`)
  const commands = form.commands.split('\n').map((line) => line.trim()).filter(Boolean)
  if (commands.length) list.push(`+carbon.onserverinit ${quote(commands.join('|'))}`)
  return list
})

const script = computed(() => {
  if (isWindows.value) {
    const lines = ['@echo off', 'cd /d "%~dp0"', '']
    if (form.restart) lines.push(':start')
    if (form.update) lines.push(`${quote(steamcmd.value)} +force_install_dir "%~dp0." +login anonymous +app_update 258550 +quit`)
    lines.push(['RustDedicated.exe', ...args.value].join(' ^\n  '))
    if (form.restart) lines.push('', 'echo The server stopped and starts again in 10 seconds. Close this window to keep it off.', 'timeout /t 10', 'goto start')
    return lines.join('\n') + '\n'
  }
  const run: string[] = []
  if (form.update) run.push(`${linuxPath(steamcmd.value)} +force_install_dir "$PWD" +login anonymous +app_update 258550 +quit`)
  run.push(['bash ./carbon.sh', ...args.value].join(' \\\n  '))
  const lines = ['#!/usr/bin/env bash', 'cd "$(dirname "${BASH_SOURCE[0]}")" || exit 1', '']
  if (!form.restart) return [...lines, ...run].join('\n') + '\n'
  run.push('', 'echo "The server stopped and starts again in 10 seconds. Press Ctrl+C to keep it off."', 'sleep 10')
  return [...lines, 'while true; do', ...run.map((x) => (x ? x.replace(/^/gm, '  ') : x)), 'done'].join('\n') + '\n'
})

const file = computed(() => (isWindows.value ? 'start.bat' : 'start.sh'))

function randomPassword() {
  const letters = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  form.rconPassword = Array.from(crypto.getRandomValues(new Uint32Array(20)), (n) => letters[n % letters.length]).join('')
}

function download() {
  const url = URL.createObjectURL(new Blob([isWindows.value ? script.value.replace(/\n/g, '\r\n') : script.value]))
  Object.assign(document.createElement('a'), { href: url, download: file.value }).click()
  setTimeout(() => URL.revokeObjectURL(url))
}
</script>

<template>
  <div class="script">
    <div class="form">
      <div class="wide system">
        <span :id="`${id}-os`">System</span>
        <div class="segments" role="group" :aria-labelledby="`${id}-os`">
          <button type="button" :aria-pressed="isWindows" @click="prefs.os = 'windows'">Windows</button>
          <button type="button" :aria-pressed="!isWindows" @click="prefs.os = 'linux'">Linux</button>
        </div>
      </div>
      <label class="wide">Name in the server list <input v-model="form.name" class="field" maxlength="100" /></label>
      <label>Folder name for the save <input v-model="form.identity" class="field" spellcheck="false" /></label>
      <label>Port <input v-model.number="form.port" class="field" type="number" min="1" max="65535" /></label>
      <label>Player slots <input v-model.number="form.players" class="field" type="number" min="1" /></label>
      <label>Map size <input v-model.number="form.size" class="field" type="number" min="1000" max="6000" step="250" /></label>
      <label>Map seed <input v-model="form.seed" class="field" inputmode="numeric" placeholder="Rust’s default" /></label>
      <label>RCON port <input v-model.number="form.rconPort" class="field" type="number" min="1" max="65535" /></label>
      <div class="wide password">
        <label>RCON password <input v-model="form.rconPassword" class="field" spellcheck="false" autocomplete="off" placeholder="Empty leaves RCON out" /></label>
        <button type="button" class="button" @click="randomPassword"><Dices :size="17" /> Random</button>
      </div>
      <p v-if="clash" class="wide clash" role="alert">The game and RCON need different ports.</p>
      <label class="check wide"><input v-model="form.update" type="checkbox" /> Update Rust on every start</label>
      <label v-if="form.update" class="wide">Where SteamCMD is <input v-model="form.steamcmd" class="field" spellcheck="false" :placeholder="steamcmd" /></label>
      <label class="check wide"><input v-model="form.restart" type="checkbox" /> Start again after a crash or restart</label>
      <details class="wide">
        <summary>Carbon switches</summary>
        <label>Console commands to run once the server is up, one per line <textarea v-model="form.commands" class="field" rows="3" spellcheck="false" placeholder="c.setmodule Vanish true" /></label>
        <label>Another plugin folder, for example one that several servers share <input v-model="form.plugins" class="field" spellcheck="false" placeholder="carbon/plugins" /></label>
      </details>
    </div>

    <div class="output">
      <header>
        <strong>{{ file }}</strong>
        <button type="button" class="button small" @click="download"><Download :size="15" /> Save file</button>
        <CopyButton :text="script" :label="`Copy ${file}`" />
      </header>
      <pre tabindex="0" :aria-label="file"><code>{{ script }}</code></pre>
    </div>
  </div>
</template>

<style scoped>
.script {
  margin-top: 24px;
  overflow: hidden;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-large);
  background: var(--panel);
  box-shadow: var(--lift);
}

.form {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
  align-items: end;
  padding: 20px;
}

.wide {
  grid-column: 1 / -1;
}

label,
.system > span {
  color: var(--muted);
  font-size: 14px;
  line-height: 1.5;
}

.field {
  margin-top: 5px;
  color: var(--text);
}

textarea {
  display: block;
  font-family: var(--mono);
  font-size: 13.5px;
  resize: vertical;
}

.system {
  display: flex;
  gap: 16px;
  align-items: center;
}

.password {
  display: flex;
  gap: 8px;
  align-items: end;
}

.password label {
  flex: 1;
}

.check {
  display: flex;
  gap: 10px;
  align-items: center;
  color: var(--text);
  font-size: 15px;
  cursor: pointer;
}

.check input {
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: var(--ember);
}

.clash {
  margin: 0;
  color: var(--bad);
  font-size: 14px;
}

summary {
  color: var(--text);
  font-size: 15px;
  cursor: pointer;
}

details label {
  display: block;
  margin-top: 14px;
}

.output {
  border-top: 1px solid var(--line-strong);
  background: var(--bg-sunken);
}

header {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 10px 12px 0 20px;
}

header strong {
  margin-right: auto;
  font: 13px/1.5 var(--mono);
}

pre {
  padding: 12px 20px 18px;
  overflow-x: auto;
  font-size: 13px;
  line-height: 1.7;
}

.output pre code {
  padding: 0;
  background: none;
  font-size: inherit;
  overflow-wrap: normal;
}

@media (max-width: 640px) {
  .form {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>

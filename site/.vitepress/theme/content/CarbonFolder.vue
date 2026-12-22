<script setup lang="ts">
import { File, Folder } from '@lucide/vue'
import { ref } from 'vue'

interface Entry {
  name: string
  depth: number
  what: string
  edit: 'yes' | 'no' | 'delete'
  backup: boolean
  /** More to know, and where. */
  link?: [text: string, href: string]
  /** Classes that show it to some readers only, as <For> does. */
  only?: string
  dir?: boolean
}

const dir = true
const entries: Entry[] = [
  { name: 'winhttp.dll', depth: 0, only: 'for-windows', what: 'Rust loads this file when it starts, and it loads Carbon. Without it the server runs without Carbon.', edit: 'no', backup: false },
  { name: 'doorstop_config.ini', depth: 0, only: 'for-windows', what: 'Settings for winhttp.dll. Set enabled = false to start Rust once without Carbon.', edit: 'yes', backup: false },
  { name: 'carbon.sh', depth: 0, only: 'for-linux', what: 'Starts Rust with Carbon. Everything you write after it goes to RustDedicated.', edit: 'no', backup: false },
  { name: 'libdoorstop.so', depth: 0, only: 'for-linux', what: 'carbon.sh has Rust load this file, and it loads Carbon.', edit: 'no', backup: false },
  { name: 'Carbon.targets', depth: 0, what: 'For people who write plugins: it tells their code editor where Carbon and Rust are. The server doesn’t use it.', edit: 'no', backup: false },
  { name: 'carbon', depth: 0, dir, what: 'Everything Carbon and your plugins need, apart from the few files next to it.', edit: 'yes', backup: true },
  { name: 'plugins', depth: 1, dir, what: 'Your plugins, one .cs or .cszip file each. A file you put here loads, one you save reloads, one you delete unloads.', edit: 'yes', backup: true, link: ['Add your first plugin', '/owners/plugins'] },
  { name: 'backups', depth: 2, dir, what: 'Where c.uninstallplugin puts plugins. Nothing in here loads.', edit: 'yes', backup: false },
  { name: 'configs', depth: 1, dir, only: 'for-carbon for-minimal', what: 'The settings of your plugins, one .json file each. A plugin writes its file the first time it loads.', edit: 'yes', backup: true, link: ['Change a plugin’s settings', '/owners/plugins#change-its-settings'] },
  { name: 'data', depth: 1, dir, what: 'What plugins remember: homes, balances, cooldowns. Unload a plugin before you edit its file. Every edition except Vanilla keeps groups and permissions here too, as carbon.users.data and carbon.groups.data.', edit: 'yes', backup: true },
  { name: 'lang', depth: 1, dir, only: 'for-carbon for-minimal', what: 'The texts plugins show to players, one folder per language.', edit: 'yes', backup: true },
  { name: 'modules', depth: 1, dir, what: 'Settings of the modules that come with Carbon, one folder each with a config.json.', edit: 'yes', backup: true, link: ['All modules', '/modules/'] },
  { name: 'extensions', depth: 1, dir, what: 'Extensions: .dll files that some plugins need.', edit: 'yes', backup: true, link: ['Extensions and Harmony mods', '/owners/extensions'] },
  { name: 'modifiers', depth: 1, dir, what: 'Modifiers, for plugins that use them. Empty on most servers.', edit: 'yes', backup: true },
  { name: 'logs', depth: 1, dir, what: 'What Carbon wrote to the console. Carbon.Core.log is the one to open first. Older ones move to archive.', edit: 'delete', backup: false, link: ['Which log says what', '/owners/troubleshooting#where-the-logs-are'] },
  { name: 'profiles', depth: 1, dir, what: 'Recordings from the profiler.', edit: 'delete', backup: false, link: ['Find what causes lag', '/owners/performance'] },
  { name: 'temp', depth: 1, dir, what: 'Emptied on every start. Take a file from c.devdump out before you restart.', edit: 'delete', backup: false },
  { name: 'managed', depth: 1, dir, what: 'Carbon itself. Updates replace what’s in here.', edit: 'no', backup: false, link: ['Updates', '/owners/updates'] },
  { name: 'native', depth: 1, dir, what: 'The part of Carbon that isn’t C#. Updates replace it.', edit: 'no', backup: false },
  { name: 'tools', depth: 1, dir, only: 'for-linux', what: 'environment.sh, which carbon.sh reads. Use it when you write your own start script.', edit: 'no', backup: false, link: ['Your own start script', '/owners/hosting#keep-your-own-linux-start-script'] },
  { name: 'config.json', depth: 1, what: 'Carbon’s own settings.', edit: 'yes', backup: true, link: ['Carbon settings', '/owners/config'] },
  { name: 'config.auto.json', depth: 1, only: 'for-carbon for-vanilla', what: 'Gameplay settings such as smelting speed. The server writes this file when it saves, so change them in the console and not in here.', edit: 'no', backup: true, link: ['Gameplay tweaks', '/owners/gameplay'] },
  { name: 'config.profiler.json', depth: 1, what: 'Settings of the profiler.', edit: 'yes', backup: true, link: ['Find what causes lag', '/owners/performance'] },
  { name: 'config.webpanel.json', depth: 1, what: 'Accounts and passwords for the web control panel. Keep it to yourself.', edit: 'yes', backup: true, link: ['Manage it from a browser', '/owners/web-panel'] },
  { name: 'HarmonyMods', depth: 0, dir, what: 'Rust’s own folder for Harmony mods. It works with and without Carbon.', edit: 'yes', backup: true, link: ['Extensions and Harmony mods', '/owners/extensions'] },
  { name: 'server/<identity>', depth: 0, dir, what: 'Rust’s folder for your map, your players and cfg/server.cfg. Carbon adds the next two files to it.', edit: 'yes', backup: true },
  { name: 'carbon.vault', depth: 1, what: 'Keys and passwords you keep for your plugins.', edit: 'no', backup: true, link: ['Keep keys in the vault', '/owners/vault'] },
  { name: 'carbon.id', depth: 1, what: 'The number of your server. The vault is locked with it: without this file its encrypted entries can’t be read.', edit: 'no', backup: true },
]

const picked = ref(entries.find((x) => x.name === 'plugins')!)
const EDIT = { yes: ['good', 'Yours to change'], no: ['bad', 'Leave alone'], delete: ['', 'Safe to delete'] } as const
</script>

<template>
  <div class="folder">
    <ul aria-label="Files and folders on your server">
      <li v-for="entry in entries" :key="entry.name" :class="entry.only" :style="{ '--depth': entry.depth }">
        <button type="button" :aria-pressed="picked === entry" @click="picked = entry">
          <Folder v-if="entry.dir" :size="16" /><File v-else :size="16" />
          {{ entry.name }}<span v-if="entry.backup" class="dot" title="Back this up"><span class="sr-only">, back this up</span></span>
        </button>
      </li>
    </ul>
    <div class="about" aria-live="polite">
      <h4>{{ picked.name }}</h4>
      <p class="tags">
        <span :class="['tag', EDIT[picked.edit][0]]">{{ EDIT[picked.edit][1] }}</span>
        <span :class="['tag', { ember: picked.backup }]">{{ picked.backup ? 'Back it up' : 'No backup needed' }}</span>
      </p>
      <p>{{ picked.what }}</p>
      <p v-if="picked.link"><a :href="picked.link[1]">{{ picked.link[0] }}</a></p>
      <p class="legend"><span class="dot" /> in the list means: put it in your backup</p>
    </div>
  </div>
</template>

<style scoped>
.folder {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr);
  margin-top: 24px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-large);
  background: var(--bg-sunken);
}

.folder ul {
  margin: 0;
  padding: 10px;
  list-style: none;
}

.folder li {
  margin: 0;
}

button {
  display: flex;
  gap: 9px;
  align-items: center;
  width: 100%;
  padding: 4px 10px 4px calc(10px + var(--depth) * 20px);
  border-radius: var(--radius);
  color: var(--muted);
  font: 13.5px/1.6 var(--mono);
  text-align: left;
}

button svg {
  flex: none;
  color: var(--faint);
}

button:hover {
  background: var(--surface);
  color: var(--text);
}

button[aria-pressed='true'] {
  background: var(--raised);
  color: var(--text);
}

button[aria-pressed='true'] svg {
  color: var(--ember);
}

.dot {
  display: inline-block;
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ember);
}

button .dot {
  margin-left: auto;
}

.about {
  position: sticky;
  top: calc(var(--bar) + 16px);
  align-self: start;
  padding: 20px 22px;
}

.about h4 {
  margin: 0;
  font: 600 17px/1.4 var(--mono);
  letter-spacing: 0;
  overflow-wrap: anywhere;
}

.about p {
  margin-top: 12px;
  font-size: 15.5px;
  line-height: 1.6;
}

.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.about .legend {
  margin-top: 24px;
  color: var(--faint);
  font-size: 13.5px;
}

.legend .dot {
  margin: 0 3px 2px 0;
}

@media (max-width: 640px) {
  .folder {
    grid-template-columns: minmax(0, 1fr);
  }

  /* Stays in view while the list scrolls under it. */
  .about {
    top: auto;
    bottom: 0;
    border-top: 1px solid var(--line-strong);
    background: var(--surface);
    padding: 14px 18px;
  }

  .about .legend {
    display: none;
  }
}
</style>

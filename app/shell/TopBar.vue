<script setup lang="ts">
import { ChevronDown, Download, Menu, Search, X } from '@lucide/vue'
import { useRoute } from '../lib/page'
import { computed, defineAsyncComponent, onMounted, ref, watch } from 'vue'
import { isUnder } from '../lib/path'
import { prefs } from '../lib/prefs'
import { openPalette } from '../lib/palette'
import { rustlas, tools, topNav } from '../nav'
import { DOWNLOAD } from '../tools/map-editor/model/desktop'
import AudienceSwitch from './AudienceSwitch.vue'
import Rotor from './Rotor.vue'
import Sidebar from './Sidebar.vue'
import SteamButton from './SteamButton.vue'

// Only for those who open the menu: it brings what reads the game's files with it.
const FolderManager = defineAsyncComponent(() => import('../tools/rust-files/FolderManager.vue'))

const route = useRoute()
const links = computed(() => topNav[prefs.audience])
const isMenuOpen = ref(false)
const isMac = ref(false)
const toolsMenu = ref<HTMLDetailsElement>()
const isToolsOpen = ref(false)

onMounted(() => (isMac.value = /Mac|iPhone|iPad/.test(navigator.platform)))

function closeTools(event?: FocusEvent) {
  // Focus goes nowhere when a system window opens or the button that had it is gone. The menu stays for both.
  if (event && (!event.relatedTarget || toolsMenu.value?.contains(event.relatedTarget as Node))) return
  toolsMenu.value?.removeAttribute('open')
}

watch(
  () => route.path,
  () => {
    isMenuOpen.value = false
    closeTools()
  }
)
watch(isMenuOpen, (open) => (document.documentElement.style.overflow = open ? 'hidden' : ''))
</script>

<template>
  <header class="bar">
    <a class="home" href="/" aria-label="Carbon, home"><Rotor /><span>Carbon</span></a>

    <AudienceSwitch class="audience" />

    <nav class="links" aria-label="Main">
      <a v-for="link in links" :key="link.link" :href="link.link" :aria-current="isUnder(route.path, link.link) ? 'true' : undefined">{{ link.text }}</a>
      <details ref="toolsMenu" @focusout="closeTools" @keydown.esc="closeTools()" @toggle="isToolsOpen = !!toolsMenu?.open">
        <summary :aria-current="isUnder(route.path, '/tools') ? 'true' : undefined">Tools <ChevronDown :size="14" /></summary>
        <div class="menu">
          <div>
            <a v-for="tool in tools" :key="tool.link" :href="tool.link"
              ><component :is="tool.icon" :size="18" aria-hidden="true" /><span
                ><strong>{{ tool.text }}</strong
                >{{ tool.summary }}</span
              ></a
            >
          </div>
          <div class="rust">
            <p>Rust data, on Rustlas</p>
            <a v-for="link in rustlas" :key="link.link" :href="link.link" target="_blank" rel="noopener"><component :is="link.icon" :size="16" aria-hidden="true" />{{ link.text }}</a>
            <section class="suite" aria-labelledby="menu-suite">
              <h2 id="menu-suite">Carbon Suite</h2>
              <p>All tools in one app for Windows. <a href="/tools/#carbon-suite">About it</a></p>
              <a class="button small primary" :href="DOWNLOAD"><Download :size="15" aria-hidden="true" />Download</a>
            </section>
          </div>
          <section class="files" aria-labelledby="menu-game-files">
            <h2 id="menu-game-files">Rust’s files on this computer</h2>
            <FolderManager v-if="isToolsOpen" />
          </section>
        </div>
      </details>
    </nav>

    <button type="button" class="search" @click="openPalette()">
      <Search :size="16" /><span>Search</span><kbd>{{ isMac ? '⌘' : 'Ctrl' }} K</kbd>
    </button>
    <SteamButton />
    <button type="button" class="toggle" :aria-expanded="isMenuOpen" aria-label="Menu" @click="isMenuOpen = !isMenuOpen">
      <X v-if="isMenuOpen" :size="22" /><Menu v-else :size="22" />
    </button>

    <div v-if="isMenuOpen" class="drawer">
      <AudienceSwitch />
      <div class="shortcuts">
        <a href="/tools/">Tools</a>
        <a href="/news/">News</a>
        <a href="https://discord.gg/carbonmod" target="_blank" rel="noopener">Discord</a>
        <a href="https://github.com/CarbonCommunity/Carbon" target="_blank" rel="noopener">GitHub</a>
      </div>
      <Sidebar />
    </div>
  </header>
</template>

<style scoped>
.bar {
  position: sticky;
  top: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  gap: 20px;
  height: var(--bar);
  padding: 0 24px;
  border-bottom: 1px solid var(--line);
  background: var(--bg);
}

.home {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 18px;
  font-stretch: 112%;
  font-weight: 700;
  letter-spacing: -0.015em;
}

.home .rotor {
  width: 24px;
  color: var(--ember);
}

.links {
  display: flex;
  gap: 2px;
}

.links > a,
summary {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 11px;
  border-radius: var(--radius);
  color: var(--muted);
  font-size: 14.5px;
  font-weight: 530;
  line-height: 1.5;
  cursor: pointer;
  list-style: none;
  transition: color 0.12s;
}

summary::-webkit-details-marker {
  display: none;
}

.links > a:hover,
summary:hover,
details[open] summary,
.links [aria-current] {
  color: var(--text);
}

details {
  position: relative;
}

details[open] summary::before {
  position: fixed;
  inset: 0;
  z-index: -1;
  content: '';
}

.menu {
  position: absolute;
  top: calc(100% + 10px);
  left: -60px;
  display: grid;
  grid-template-columns: 360px 250px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-large);
  background: var(--surface);
  box-shadow: 0 24px 60px rgb(0 0 0 / 0.5);
  overflow: hidden;
}

.menu > div {
  padding: 10px;
}

.menu a {
  display: flex;
  gap: 12px;
  padding: 8px 12px;
  border-radius: var(--radius);
  color: var(--muted);
  font-size: 13.5px;
  line-height: 1.45;
}

.menu a:hover {
  background: var(--raised);
}

.menu a svg {
  flex: none;
  margin-top: 2px;
  color: var(--muted);
  transition: color 0.12s;
}

.menu a:hover svg {
  color: var(--ember);
}

.menu strong {
  display: block;
  color: var(--text);
  font-size: 14.5px;
  font-weight: 600;
}

.rust {
  background: var(--bg-sunken);
}

.rust p {
  padding: 8px 12px 6px;
  color: var(--faint);
  font-size: 13px;
}

.files {
  grid-column: 1 / -1;
  min-height: 118px;
  padding: 14px 22px 18px;
  border-top: 1px solid var(--line-strong);
  color: var(--muted);
  font-size: 13.5px;
  line-height: 1.5;
}

.suite h2,
.files h2 {
  margin-bottom: 4px;
  color: var(--text);
  font-size: 14.5px;
  font-stretch: normal;
  font-weight: 600;
  letter-spacing: normal;
}

.rust a {
  gap: 10px;
  padding-block: 6px;
  color: var(--text);
}

.rust {
  display: flex;
  flex-direction: column;
}

.suite {
  margin-top: auto;
  padding: 14px 12px 8px;
  border-top: 1px solid var(--line);
}

.suite p {
  padding: 0 0 10px;
  color: var(--muted);
  font-size: 13.5px;
  line-height: 1.45;
}

.suite p a {
  display: inline;
  padding: 0;
  text-decoration: underline;
}

.suite p a:hover {
  background: none;
}

.suite .button {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 6px 12px;
  color: #fff;
}

.suite .button svg,
.suite .button:hover svg {
  margin: 0;
  color: inherit;
}

.suite .button:hover {
  background: #dc4029;
}

.search {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 208px;
  height: 36px;
  margin-left: auto;
  padding: 0 8px 0 11px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--bg-sunken);
  color: var(--muted);
  font-size: 14px;
  transition: border-color 0.15s;
}

.search:hover {
  border-color: var(--faint);
}

.search kbd {
  margin-left: auto;
}

.toggle,
.drawer {
  display: none;
}

/* Too narrow to hang from its button: it keeps to the right edge of the bar instead. */
@media (max-width: 1260px) {
  details {
    position: static;
  }

  .menu {
    top: calc(100% - 4px);
    right: 24px;
    left: auto;
  }
}

@media (max-width: 1080px) {
  .search {
    min-width: 0;
    padding: 0 11px;
  }

  .search :is(span, kbd) {
    display: none;
  }
}

@media (max-width: 900px) {
  .bar {
    gap: 14px;
    padding: 0 16px;
  }

  .links,
  .search span {
    display: none;
  }

  .search {
    width: 40px;
    height: 40px;
    justify-content: center;
    padding: 0;
  }

  .toggle {
    display: grid;
    width: 40px;
    height: 40px;
    place-items: center;
  }

  .drawer {
    position: fixed;
    inset: var(--bar) 0 0;
    display: block;
    padding: 16px 20px 48px;
    overflow-y: auto;
    background: var(--bg);
  }

  .drawer .sidebar {
    overflow: visible;
    padding-right: 0;
  }

  .shortcuts {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1px;
    margin-top: 16px;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--line);
    overflow: hidden;
  }

  .shortcuts a {
    padding: 11px 14px;
    background: var(--surface);
    font-size: 15px;
  }
}

@media (max-width: 560px) {
  .bar > .audience {
    display: none;
  }
}
</style>

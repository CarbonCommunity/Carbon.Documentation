<script setup lang="ts">
import { Check, Minus } from '@lucide/vue'
import { EDITIONS, prefs, type Edition } from '../lib/prefs'

type Cell = true | false | string
interface Row {
  what: string
  link?: string
  note?: string
  cells: Record<Edition, Cell>
}

const row = (what: string, carbon: Cell, vanilla: Cell, minimal: Cell, extra: Partial<Row> = {}): Row => ({ what, cells: { carbon, vanilla, minimal }, ...extra })

const groups: { name: string; rows: Row[] }[] = [
  {
    name: 'Plugins',
    rows: [
      row('Plugins for Oxide', true, false, true, { note: 'RustPlugin, CovalencePlugin' }),
      row('Plugins for Carbon', true, false, true, { note: 'CarbonPlugin' }),
      row('Plugins for Carbon Vanilla', true, true, true, { note: 'VanillaPlugin' }),
      row('Groups and permissions', true, false, true, { link: '/owners/permissions' }),
      row('Config, data and language files for plugins', true, false, true),
      row('Extensions and Harmony mods', true, true, true, { link: '/owners/extensions' }),
    ],
  },
  {
    name: 'Tools for you',
    rows: [
      row('Admin panel in game', true, 'No permissions tab', false, { link: '/owners/admin-panel' }),
      row('Optional modules', true, true, false, { link: '/modules/', note: 'Vanish, whitelist, gather rates, stack sizes' }),
      row('Gameplay settings', true, true, false, { link: '/owners/gameplay', note: 'Faster smelting, recycling, crafting' }),
      row('Web control panel', true, 'No permissions page', true, { link: '/owners/web-panel' }),
      row('Profiler', true, true, true, { link: '/owners/performance' }),
      row('Vault', true, true, true, { link: '/owners/vault' }),
      row('Copies your Oxide server over', true, false, true, { link: '/owners/from-oxide' }),
    ],
  },
]
const editions = Object.keys(EDITIONS) as Edition[]
</script>

<template>
  <div class="scroll" tabindex="0" role="region" aria-label="Editions compared">
    <table>
      <thead>
        <tr>
          <th scope="col"><span class="sr-only">Feature</span></th>
          <th v-for="id in editions" :key="id" scope="col" :class="id">
            <button type="button" :aria-pressed="prefs.edition === id" :title="`Set the site to ${EDITIONS[id].name}`" @click="prefs.edition = id">{{ EDITIONS[id].name }}</button>
          </th>
        </tr>
      </thead>
      <tbody v-for="group in groups" :key="group.name">
        <tr class="group">
          <th colspan="4" scope="colgroup">{{ group.name }}</th>
        </tr>
        <tr v-for="line in group.rows" :key="line.what">
          <th scope="row">
            <a v-if="line.link" :href="line.link">{{ line.what }}</a><template v-else>{{ line.what }}</template>
            <small v-if="line.note">{{ line.note }}</small>
          </th>
          <td v-for="id in editions" :key="id" :class="id">
            <template v-if="typeof line.cells[id] === 'string'"><Check :size="17" class="yes" /><small>{{ line.cells[id] }}</small></template>
            <template v-else-if="line.cells[id]"><Check :size="17" class="yes" /><span class="sr-only">Yes</span></template>
            <template v-else><Minus :size="17" class="no" /><span class="sr-only">No</span></template>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.scroll {
  position: relative;
  margin-top: 24px;
  overflow-x: auto;
}

table {
  display: table;
  min-width: 560px;
  margin: 0;
  overflow: visible;
}

.scroll th,
.scroll td {
  padding: 10px 12px;
  border-bottom: 1px solid var(--line);
  vertical-align: top;
}

.scroll thead th {
  padding: 0 0 8px;
}

.scroll th[scope='row'] {
  padding-left: 0;
  color: var(--text);
  font-size: 15px;
  font-weight: 540;
  white-space: normal;
}

.scroll .group th {
  padding: 24px 0 8px;
  border-color: var(--line-strong);
}

.scroll td {
  width: 19%;
}

button {
  padding: 8px 12px;
  border-bottom: 2px solid transparent;
  color: var(--muted);
  font-size: 14.5px;
  font-weight: 640;
  white-space: nowrap;
}

button:hover {
  color: var(--text);
}

small {
  display: block;
  color: var(--muted);
  font-size: 13px;
  font-weight: 400;
}

a {
  text-decoration: underline;
  text-decoration-color: var(--ember);
  text-underline-offset: 3px;
}

.yes {
  color: var(--good);
}

.no {
  color: var(--faint);
}

/* The column of the edition the reader picked. */
html[data-edition='carbon'] td.carbon,
html[data-edition='vanilla'] td.vanilla,
html[data-edition='minimal'] td.minimal {
  background: var(--surface);
}

html[data-edition='carbon'] .carbon button {
  border-color: var(--edition-carbon);
  color: var(--text);
}

html[data-edition='vanilla'] .vanilla button {
  border-color: var(--edition-vanilla);
  color: var(--text);
}

html[data-edition='minimal'] .minimal button {
  border-color: var(--edition-minimal);
  color: var(--text);
}
</style>

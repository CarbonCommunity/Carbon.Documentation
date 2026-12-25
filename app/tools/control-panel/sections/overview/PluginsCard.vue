<script setup lang="ts">
import { ArrowRight, RotateCw } from '@lucide/vue'
import { computed } from 'vue'
import type { Plugin } from '../../../server/calls'
import { number, withoutExtension } from '../../format'
import { usePanel } from '../../panel'
import { usePluginActions } from '../../plugin-actions'
import { MUCH_TIME, percent, type PluginCost } from '../../use-plugin-costs'

const props = defineProps<{ costOf: (plugin: Plugin) => PluginCost | undefined }>()
const { session, can, open } = usePanel()
const { busy, reload } = usePluginActions(session, () => can('console_input'))

/** What takes the most is first. */
const plugins = computed(() =>
  (session.data.plugins?.loaded ?? []).map((plugin) => ({ plugin, cost: props.costOf(plugin) })).sort((a, b) => (b.cost?.share ?? -1) - (a.cost?.share ?? -1) || a.plugin.name.localeCompare(b.plugin.name))
)
/** A full bar. Small shares stay small as long as nothing takes much. */
const most = computed(() => Math.max(MUCH_TIME, plugins.value[0]?.cost?.share ?? 0))
const isBusy = (plugin: Plugin) => busy.has(withoutExtension(plugin.file))
</script>

<template>
  <section class="card" aria-labelledby="plugins">
    <header>
      <h3 id="plugins">Plugins</h3>
      <span v-if="plugins.length" class="muted numbers" title="Part of the server’s time that went into their hooks since they were loaded">{{ number(plugins.length) }}, by server time</span>
      <button type="button" class="more" @click="open('plugins')">All plugins<ArrowRight :size="14" /></button>
    </header>
    <ul v-if="plugins.length" class="list">
      <li v-for="{ plugin, cost } in plugins" :key="plugin.file">
        <button type="button" class="line" :title="plugin.description || undefined" @click="open('plugins', plugin.name)">
          <b class="ellipsis">{{ plugin.name }}</b>
          <i class="bar"><i v-if="cost" :class="{ much: cost.share > MUCH_TIME }" :style="{ width: `${(cost.share / most) * 100}%` }" /></i>
          <span class="numbers muted">{{ cost ? percent(cost.share) : '' }}</span>
        </button>
        <button v-if="can('plugins_edit')" type="button" class="reload" :class="{ busy: isBusy(plugin) }" :disabled="isBusy(plugin)" :aria-label="`Reload ${plugin.name}`" title="Reload" @click="reload(plugin)"><RotateCw :size="14" /></button>
      </li>
    </ul>
    <p v-else class="empty">{{ session.data.plugins ? 'No plugin is loaded.' : 'Loading plugins' }}</p>
  </section>
</template>

<style scoped>
li {
  display: flex;
}

li:hover {
  background: var(--surface);
}

.line {
  display: grid;
  flex: 1;
  grid-template-columns: minmax(0, 1fr) minmax(40px, 0.6fr) 58px;
  gap: 8px;
  align-items: center;
  min-width: 0;
  min-height: 28px;
  padding: 3px 0 3px 12px;
  text-align: left;
}

:is(.line, .reload):focus-visible {
  outline-offset: -2px;
}

.line b {
  font-weight: 560;
}

.line span {
  text-align: right;
}

.bar,
.bar i {
  display: block;
  height: 4px;
}

.bar {
  background: var(--line);
}

.bar i {
  min-width: 1px;
  background: var(--info);
}

.bar .much {
  background: var(--warn);
}

.reload {
  display: grid;
  flex: none;
  place-items: center;
  width: 36px;
  color: var(--faint);
}

.reload:hover {
  color: var(--text);
}

.busy svg {
  animation: turn 0.9s linear infinite;
}

@keyframes turn {
  to {
    transform: rotate(1turn);
  }
}

@media (pointer: coarse) {
  .line {
    min-height: 40px;
  }

  .reload {
    width: 44px;
  }
}
</style>

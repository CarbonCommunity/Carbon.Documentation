<script setup lang="ts">
import { clearLog, log } from '../state/log'
</script>

<template>
  <div class="log">
    <p v-if="!log.length" class="empty">Everything the live preview sends to a player shows up here.</p>
    <template v-else>
      <button type="button" class="button small" @click="clearLog">Clear</button>
      <ol reversed>
        <li v-for="entry in [...log].reverse()" :key="entry.id" :class="entry.kind">
          <details v-if="entry.detail">
            <summary><time>{{ entry.time }}</time><b>{{ entry.kind }}</b>{{ entry.summary }}</summary>
            <pre>{{ entry.detail }}</pre>
          </details>
          <template v-else><time>{{ entry.time }}</time><b v-if="entry.kind.endsWith('Ui')">{{ entry.kind }}</b>{{ entry.summary }}</template>
        </li>
      </ol>
    </template>
  </div>
</template>

<style scoped>
.log {
  padding: 10px 12px 24px;
}

.empty {
  color: var(--muted);
  font-size: 14px;
}

ol {
  margin-top: 10px;
  padding: 0;
  font: 12.5px/1.6 var(--mono);
  list-style: none;
}

li {
  padding: 4px 0;
  border-top: 1px solid var(--line);
  overflow-wrap: anywhere;
}

.error {
  color: var(--bad);
}

.info {
  color: var(--muted);
}

time {
  margin-right: 10px;
  color: var(--faint);
}

b {
  margin-right: 10px;
  font-weight: 560;
}

summary {
  cursor: pointer;
}

pre {
  max-height: 320px;
  margin: 6px 0;
  padding: 10px;
  overflow: auto;
  background: var(--bg-sunken);
  font-size: 12px;
}
</style>

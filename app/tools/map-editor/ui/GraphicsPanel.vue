<script setup lang="ts">
import { Search } from '@lucide/vue'
import { computed, inject, ref } from 'vue'
import { editorKey } from '../editor'
import SettingFields from './SettingFields.vue'
import { findSettings, settingGroups } from './settings-list'
import type { Workspace } from './workspace'

/** All settings at once, in as many columns as fit. */
const props = defineProps<{ workspace: Workspace }>()
const editor = inject(editorKey)!
const { stats } = editor
const query = ref('')
const groups = settingGroups(editor, props.workspace)
const found = computed(() => findSettings(groups, query.value))
</script>

<template>
  <div class="search"><Search :size="13" /><input v-model="query" class="field" type="search" placeholder="Search settings" aria-label="Search settings" /></div>
  <div class="panel-body settings">
    <div v-for="group in found" :key="group.title" class="group-of" role="group" :aria-label="group.title">
      <h2>{{ group.title }}</h2>
      <SettingFields :group="group" />
    </div>
    <p v-if="!found.length" class="note">No setting is called that. Ctrl K searches everything else.</p>
  </div>
  <p v-if="stats" class="note now">{{ stats.fps }} frames per second{{ stats.scale < 1 ? `, picture at ${Math.round(stats.scale * 100)}%` : '' }}{{ stats.least > 0 ? ', less in the background' : '' }}{{ stats.reach < 1 ? `, small things up to ${Math.round(stats.reach * 100)}% as far` : '' }}</p>
</template>

<style scoped>
/* Stays while the rest scrolls below it. */
.search {
  position: sticky;
  z-index: 1;
  top: 0;
  padding: 2px 9px 7px;
  background: var(--panel);
}

.search svg {
  position: absolute;
  top: 8px;
  left: 17px;
  color: var(--faint);
}

.search input.field.field.field {
  height: 26px;
  min-height: 26px;
  padding-left: 27px;
}

.map-editor .panel-body.settings {
  display: block;
  columns: 236px;
  column-gap: 27px;
  column-rule: 1px solid var(--line);
  padding: 4px 11px 4px;
}

.group-of {
  display: grid;
  gap: 5px;
  margin-bottom: 15px;
  break-inside: avoid;
}

h2 {
  font-size: 13.5px;
  font-weight: 680;
}

/* Its name is enough of a line above the first part. */
.map-editor .settings .group-of > h2 + :deep(section) {
  margin-top: 0;
  padding-top: 0;
  border-top: 0;
}

.now {
  padding: 0 11px 9px;
  font-variant-numeric: tabular-nums;
}
</style>

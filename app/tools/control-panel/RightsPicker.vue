<script setup lang="ts">
import { ShieldAlert } from '@lucide/vue'
import { computed, useId } from 'vue'
import type { AccountPermissions, Permission } from '../server/calls'
import { FULL_CONTROL, GROUPS, PRESETS, WHAT } from './rights'

/** Rights to tick. The ones someone has from a group are ticked already and can't be changed here. */
const { from = {}, available } = defineProps<{ title: string; available: Permission[]; from?: Partial<Record<Permission, string[]>> }>()
const rights = defineModel<AccountPermissions>({ required: true })
const id = useId()

/** Older servers don't have all of them. */
const groups = computed(() =>
  GROUPS.map(({ label, rights }) => ({ label, rights: (Object.entries(rights) as [Permission, string][]).filter(([x]) => available.includes(x)) })).filter((x) => x.rights.length)
)
const isPreset = (names: Permission[]) => available.every((x) => rights.value[x] === names.includes(x))
const usePreset = (names: Permission[]) => available.forEach((x) => (rights.value[x] = names.includes(x)))
const hasFullControl = computed(() => FULL_CONTROL.some((x) => rights.value[x] || from[x]))
const hint = (right: Permission) => (from[right] ? `${WHAT[right]}, from ${from[right].join(' and ')}` : WHAT[right])
</script>

<template>
  <div>
    <div class="start">
      <h3>{{ title }}</h3>
      <div class="segments" role="group" aria-label="Start from">
        <button v-for="preset in PRESETS" :key="preset.label" type="button" :title="preset.what" :aria-pressed="isPreset(preset.rights)" @click="usePreset(preset.rights)">{{ preset.label }}</button>
      </div>
    </div>
    <slot />
    <div class="rights">
      <div v-for="(group, i) in groups" :key="group.label" class="choices" role="group" :aria-labelledby="`${id}-${i}`">
        <span :id="`${id}-${i}`" class="choices-name">{{ group.label }}</span>
        <div class="choices-list">
          <label v-for="[right, text] in group.rights" :key="right" class="check" :class="{ given: from[right] }" :title="hint(right)">
            <input type="checkbox" :checked="rights[right] || !!from[right]" :disabled="!!from[right]" @change="rights[right] = ($event.target as HTMLInputElement).checked" />
            <span>{{ text }}<ShieldAlert v-if="FULL_CONTROL.includes(right)" class="full" :size="14" role="img" aria-label="Full control" /></span>
          </label>
        </div>
      </div>
    </div>
    <p class="note small-text" :class="{ active: hasFullControl }"><ShieldAlert class="full" :size="15" aria-hidden="true" /> Each of these amounts to full control of the server. Only give them to people you trust with all of it.</p>
  </div>
</template>

<style scoped>
.start {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  margin: 22px 0 10px;
}

h3 {
  font-size: 15px;
}

.rights {
  --choices-name: 140px;
  --choice: 150px;

  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--bg-sunken);
}

.rights .choices {
  padding: 6px 8px 6px 14px;
}

.rights .choices:last-child {
  border: 0;
}

.given {
  color: var(--muted);
}

.full {
  display: inline-block;
  flex: none;
  color: var(--warn);
  vertical-align: -2px;
}

.check .full {
  margin-left: 5px;
}

.note {
  display: flex;
  gap: 8px;
  margin-top: 10px;
}

.note .full {
  margin-top: 2px;
}

.note.active {
  color: var(--text);
}

@media (max-width: 700px) {
  .start .segments {
    width: 100%;
  }

  .start .segments button {
    flex: auto;
    padding-inline: 6px;
  }
}
</style>

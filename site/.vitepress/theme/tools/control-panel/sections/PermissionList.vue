<script setup lang="ts">
import { computed, ref } from 'vue'
import type { PermissionOwner } from '../../server/calls'
import { number } from '../format'

/** Permissions by the plugin or module they belong to, with the ones someone has ticked. */
const props = defineProps<{
  owners: PermissionOwner[]
  granted: string[]
  canEdit: boolean
  /** The permission, or the name of the plugin, that is being changed. */
  busy: string
  hasAll?: boolean
}>()
const emit = defineEmits<{ toggle: [permission: string, owner: string]; all: [owner: PermissionOwner, isGranted: boolean] }>()

const search = ref('')
const set = computed(() => new Set(props.granted))
const shown = computed(() => {
  const needle = search.value.trim().toLowerCase()
  return props.owners
    .map((owner) => ({ ...owner, permissions: [...new Set(owner.permissions)].filter((x) => !needle || x.toLowerCase().includes(needle) || owner.name.toLowerCase().includes(needle)), all: owner }))
    .filter((x) => x.permissions.length > 0)
})
const countOf = (owner: PermissionOwner) => new Set(owner.permissions.filter((x) => set.value.has(x))).size
</script>

<template>
  <div>
    <div class="find"><input v-model="search" type="search" class="field" placeholder="Find a permission or plugin" aria-label="Find a permission or plugin" /></div>
    <p v-if="shown.length === 0" class="none muted">{{ search.trim() ? 'No permission matches.' : 'No loaded plugin has permissions.' }}</p>
    <section v-for="owner in shown" :key="owner.name">
      <header>
        <h3>{{ owner.name }}</h3>
        <span class="small-text numbers">{{ number(countOf(owner.all)) }} of {{ number(new Set(owner.all.permissions).size) }}</span>
        <template v-if="hasAll && canEdit">
          <button type="button" class="button small quiet end" :disabled="busy !== ''" :aria-label="`Give all of ${owner.name}`" @click="emit('all', owner.all, true)">Give all</button>
          <button type="button" class="button small quiet" :disabled="busy !== ''" :aria-label="`Take all of ${owner.name}`" @click="emit('all', owner.all, false)">Take all</button>
        </template>
      </header>
      <label v-for="permission in owner.permissions" :key="permission" class="check" :class="{ waiting: busy === permission }">
        <input type="checkbox" :checked="set.has(permission)" :disabled="!canEdit || busy !== ''" @click.prevent="emit('toggle', permission, owner.name)" />
        <span class="mono">{{ permission }}</span>
      </label>
    </section>
  </div>
</template>

<style scoped>
.find,
.none {
  padding: 14px 20px 0;
}

.find .field {
  max-width: 320px;
}

section {
  padding: 14px 20px;
  border-bottom: 1px solid var(--line);
}

header {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 32px;
}

h3 {
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: 15px;
}

header .numbers,
header .button {
  flex: none;
}

.end {
  margin-left: auto;
}

.check {
  align-items: center;
  min-height: 30px;
  overflow-wrap: anywhere;
}

.check input {
  margin: 0;
}

.waiting {
  opacity: 0.5;
}

@media (max-width: 700px) {
  .find,
  .none,
  section {
    padding-inline: 14px;
  }
}
</style>

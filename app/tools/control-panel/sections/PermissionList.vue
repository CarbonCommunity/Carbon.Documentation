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
const isOnlyGiven = ref(false)
const set = computed(() => new Set(props.granted))
const rows = computed(() =>
  props.owners.map((owner) => {
    const all = [...new Set(owner.permissions)]
    return { owner, all, given: all.filter((x) => set.value.has(x)).length }
  })
)
const total = computed(() => rows.value.reduce((sum, x) => sum + x.all.length, 0))
const given = computed(() => rows.value.reduce((sum, x) => sum + x.given, 0))
const shown = computed(() => {
  const needle = search.value.trim().toLowerCase()
  const fits = (text: string) => text.toLowerCase().includes(needle)
  return rows.value
    .map((row) => ({ ...row, permissions: row.all.filter((x) => (!isOnlyGiven.value || set.value.has(x)) && (!needle || fits(x) || fits(row.owner.name))) }))
    .filter((x) => x.permissions.length > 0)
})
const nothing = computed(() => (total.value === 0 ? 'No loaded plugin has permissions.' : search.value.trim() ? 'No permission matches.' : 'Nothing is given yet.'))

/** Most start with the name of their plugin, which is already beside them. */
function parts(permission: string) {
  const dot = permission.indexOf('.') + 1
  return [permission.slice(0, dot), permission.slice(dot)]
}
</script>

<template>
  <div>
    <div class="find">
      <input v-model="search" type="search" class="field" placeholder="Find a permission or plugin" aria-label="Find a permission or plugin" />
      <div class="segments numbers" role="group" aria-label="Which permissions">
        <button type="button" :aria-pressed="!isOnlyGiven" @click="isOnlyGiven = false">All {{ number(total) }}</button>
        <button type="button" :aria-pressed="isOnlyGiven" @click="isOnlyGiven = true">Given {{ number(given) }}</button>
      </div>
    </div>
    <slot />
    <p v-if="shown.length === 0" class="none muted">{{ nothing }}</p>
    <section v-for="{ owner, all, given: has, permissions } in shown" :key="owner.name" class="choices" :aria-label="owner.name">
      <div class="choices-name">
        <h3>{{ owner.name }}</h3>
        <p class="numbers">
          <span :class="{ some: has > 0 }">{{ number(has) }} of {{ number(all.length) }}</span>
          <template v-if="hasAll && canEdit">
            <button type="button" :disabled="busy !== '' || has === all.length" :aria-label="`Give all of ${owner.name}`" @click="emit('all', owner, true)">Give all</button>
            <button type="button" :disabled="busy !== '' || has === 0" :aria-label="`Take all of ${owner.name}`" @click="emit('all', owner, false)">Take all</button>
          </template>
        </p>
      </div>
      <div class="choices-list">
        <label v-for="permission in permissions" :key="permission" class="check" :class="{ waiting: busy === permission || busy === owner.name }">
          <input type="checkbox" :checked="set.has(permission)" :disabled="!canEdit || busy !== ''" @click.prevent="emit('toggle', permission, owner.name)" />
          <span class="mono"><span class="prefix">{{ parts(permission)[0] }}</span>{{ parts(permission)[1] }}</span>
        </label>
      </div>
    </section>
  </div>
</template>

<style scoped>
.find {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 7px 12px;
  border-bottom: 1px solid var(--line);
  background: var(--bg);
}

.find .field {
  flex: 1 1 200px;
  max-width: 360px;
}

.none {
  padding: 10px 12px;
}

h3 {
  font-size: 13px;
  line-height: 1.5;
}

.choices-name p {
  display: flex;
  flex-wrap: wrap;
  gap: 0 8px;
  color: var(--faint);
  font-size: 12.5px;
  font-weight: 400;
}

.some {
  color: var(--good);
}

.choices-name button {
  color: var(--muted);
}

.choices-name button:hover:not(:disabled) {
  color: var(--text);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.choices {
  --choice: 300px;
}

.choices .check {
  align-items: center;
}

.check input {
  margin: 0;
}

.prefix {
  color: var(--faint);
}

.waiting {
  opacity: 0.5;
}

@media (max-width: 700px) {
  .find,
  .none {
    padding-inline: 14px;
  }

  .find .field {
    flex-basis: 100%;
    max-width: none;
  }
}
</style>

<script setup lang="ts">
import { computed, ref } from 'vue'
import CopyButton from '../../content/CopyButton.vue'
import InlineText from '../api/InlineText.vue'

defineProps<{ permissions: { name: string; summary?: string }[] }>()

const kind = ref<'group' | 'user'>('group')
const names = ref({ group: 'admin', user: '' })

const target = computed(() => {
  const name = names.value[kind.value].trim() || (kind.value === 'user' ? '<steamid>' : '<group>')
  return `${kind.value} ${/\s/.test(name) ? `"${name}"` : name}`
})
</script>

<template>
  <div>
    <div class="target">
      <div class="segments" role="group" aria-label="Who gets the permission">
        <button type="button" :aria-pressed="kind === 'group'" @click="kind = 'group'">A group</button>
        <button type="button" :aria-pressed="kind === 'user'" @click="kind = 'user'">A player</button>
      </div>
      <input v-model="names[kind]" class="field" type="text" :aria-label="kind === 'group' ? 'Group name' : 'Steam ID or full name'" :placeholder="kind === 'group' ? 'Group name' : 'Steam ID or full name'" autocomplete="off" spellcheck="false" />
    </div>
    <ul>
      <li v-for="permission in permissions" :key="permission.name">
        <code>c.grant {{ target }} {{ permission.name }}</code>
        <CopyButton :text="`c.grant ${target} ${permission.name}`" />
        <p v-if="permission.summary"><InlineText :text="permission.summary" /></p>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.target {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  margin-top: 20px;
}

.target .field {
  flex: 1 1 12rem;
  max-width: 18rem;
}

ul {
  padding: 0;
  margin-top: 14px;
  list-style: none;
}

li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  margin: 0;
  padding: 7px 0;
  border-top: 1px solid var(--line);
}

li code {
  padding: 0;
  background: none;
  font-size: 13.5px;
  overflow-wrap: anywhere;
}

li p {
  grid-column: 1;
  margin: 0;
  color: var(--muted);
  font-size: 14.5px;
  line-height: 1.5;
}
</style>

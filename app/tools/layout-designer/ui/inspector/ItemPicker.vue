<script setup lang="ts">
import { computed, onMounted, ref, useId, watch } from 'vue'
import ItemIcon from '../../../rust-files/ItemIcon.vue'
import { itemById, itemsState, loadItems, visibleItems, type Item } from '../../state/items'

const props = defineProps<{ value: number; label?: string }>()
const emit = defineEmits<{ change: [value: number] }>()

const id = useId()
const input = ref<HTMLInputElement | null>(null)
const list = ref<HTMLElement | null>(null)
/** Null while the field shows what is picked. */
const query = ref<string | null>(null)
const active = ref(0)
const place = ref({})

const picked = computed(() => itemById(props.value))
const shown = computed(() => query.value ?? picked.value?.DisplayName ?? String(props.value || ''))

const results = computed(() => {
  const text = (query.value ?? '').trim().toLowerCase()
  return visibleItems.value.filter((x) => x.DisplayName.toLowerCase().includes(text) || x.ShortName.includes(text) || String(x.Id).startsWith(text)).slice(0, 40)
})

onMounted(loadItems)
watch(list, (element) => element?.showPopover(), { flush: 'post' })

function open() {
  query.value = ''
  active.value = 0
  const box = input.value!.getBoundingClientRect()
  const isUp = box.bottom + 260 > innerHeight
  const width = Math.max(box.width, 240)
  place.value = { left: `${Math.min(box.left, innerWidth - width - 8)}px`, width: `${width}px`, ...(isUp ? { bottom: `${innerHeight - box.top + 3}px` } : { top: `${box.bottom + 3}px` }) }
}

function pick(item: Item) {
  emit('change', item.Id)
  query.value = null
  input.value?.blur()
}

/** A number counts as typed, also when no item has it. */
function leave() {
  const text = query.value?.trim() ?? ''
  if (/^-?\d+$/.test(text)) emit('change', Number(text))
  query.value = null
}

function onKey(e: KeyboardEvent) {
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
  if (step) active.value = Math.min(results.value.length - 1, Math.max(0, active.value + step))
  else if (e.key === 'Enter' && results.value[active.value]) pick(results.value[active.value])
  else if (e.key === 'Escape' || e.key === 'Enter') input.value?.blur()
  else return
  e.preventDefault()
  document.getElementById(`${id}-${active.value}`)?.scrollIntoView({ block: 'nearest' })
}
</script>

<template>
  <div class="picker">
    <ItemIcon v-if="picked?.ShortName" class="icon" :short-name="picked.ShortName" />
    <input
      ref="input"
      type="text"
      role="combobox"
      :aria-label="label ?? 'Item'"
      aria-autocomplete="list"
      :aria-expanded="query !== null"
      :aria-controls="id"
      :aria-activedescendant="query !== null && results.length ? `${id}-${active}` : undefined"
      :value="shown"
      :placeholder="picked?.DisplayName ?? 'Name or number'"
      spellcheck="false"
      autocomplete="off"
      @focus="open"
      @input="((query = ($event.target as HTMLInputElement).value), (active = 0))"
      @blur="leave"
      @keydown="onKey"
    />
    <!-- A popover lies on top of everything. The Map Editor's panels would move and cut off anything else that is fixed. -->
    <div v-if="query !== null" :id="id" ref="list" popover="manual" class="results" role="listbox" :style="place">
      <p v-if="itemsState === 'loading'">Loading the items…</p>
      <p v-else-if="itemsState === 'failed'">The item list didn’t load. An item’s number still works.</p>
      <p v-else-if="!results.length">No item is called that.</p>
      <div v-for="(item, i) in results" :id="`${id}-${i}`" :key="item.Id" class="item" role="option" :aria-selected="i === active" @pointerdown.prevent="pick(item)" @pointermove="active = i">
        <ItemIcon class="icon" :short-name="item.ShortName" /><span>{{ item.DisplayName }}</span><small>{{ item.ShortName }}</small>
      </div>
    </div>
  </div>
</template>

<style scoped>
.picker {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.icon {
  flex: none;
  width: 26px;
  height: 26px;
}

/* The name is next to it. */
.icon.missing {
  display: none;
}

input {
  flex: 1;
  width: 100%;
  min-width: 0;
  height: 30px;
  padding: 0 8px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--bg-sunken);
}

input:focus {
  outline: none;
  border-color: var(--ember);
}

.results {
  position: fixed;
  inset: auto;
  max-height: 250px;
  margin: 0;
  padding: 4px;
  overflow-y: auto;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--surface);
  box-shadow: 0 12px 34px rgb(0 0 0 / 0.5);
  color: inherit;
  font-size: 13.5px;
}

p {
  padding: 8px;
  color: var(--muted);
}

.item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 3px 8px;
  border-radius: var(--radius);
  cursor: pointer;
}

.item[aria-selected='true'] {
  background: var(--raised);
}

.item span:not(.icon) {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

small {
  overflow: hidden;
  color: var(--faint);
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>

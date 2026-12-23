<script setup lang="ts">
import { Copy, Plus, Trash2, X } from '@lucide/vue'
import ItemPicker from '../../layout-designer/ui/inspector/ItemPicker.vue'
import type { Shop, ShopOrder } from '../model/logic'
import { useProfiles } from './use-profiles'

/** Rust's own vending machines have no more places than this. */
const MOST = 7
const SCRAP = -932201673
const { all, open, key, add, change, rename, remove, wearers, show } = useProfiles<Shop>('shop', () => ({ fixedPrices: true, orders: [order()] }), 'Shop')

function order(): ShopOrder {
  return { item: 0, amount: 1, blueprint: false, currency: SCRAP, price: 10, stock: 10, refillMinutes: 10 }
}
function set(index: number, by: Partial<ShopOrder>) {
  change('Change shop', { orders: open.value!.orders.map((x, i) => (i === index ? { ...x, ...by } : x)) })
}
const typed = (event: Event) => Math.max(1, Math.round(Number((event.target as HTMLInputElement).value) || 0))
</script>

<template>
  <div class="fields">
    <div class="row">
      <button type="button" class="button small primary" @click="add()"><Plus :size="15" /> New shop</button>
      <button v-if="open" type="button" class="button small" @click="add(open)"><Copy :size="15" /> Copy</button>
      <button v-if="open" type="button" class="button small danger" @click="remove"><Trash2 :size="15" /> Delete</button>
    </div>
    <label v-if="all.length > 1" class="named">Shop
      <select class="field" :value="open?.key" @change="key = Number(($event.target as HTMLSelectElement).value)"><option v-for="x in all" :key="x.key" :value="x.key">{{ x.name }}</option></select>
    </label>
    <section v-if="open">
      <label class="named">Name <input class="field" :value="open.name" maxlength="40" @change="rename(($event.target as HTMLInputElement).value)" /></label>
      <p class="note">{{ wearers.length ? `${wearers.length} on the map ${wearers.length === 1 ? 'has' : 'have'} it.` : 'Select vending machines and pick it under Properties.' }} <button v-if="wearers.length" type="button" class="link" @click="show">Select them</button></p>
      <label class="check"><input type="checkbox" :checked="open.fixedPrices" @change="change('Change shop', { fixedPrices: ($event.target as HTMLInputElement).checked })" /> Prices stay the same, however much is sold</label>
    </section>
    <section v-if="open">
      <h3>For sale</h3>
      <div class="entries">
        <div v-for="(x, i) in open.orders" :key="i" class="entry">
          <div class="line">
            <input class="field" type="number" min="1" aria-label="Amount" :value="x.amount" @change="set(i, { amount: typed($event) })" />
            <ItemPicker :value="x.item" label="Item for sale" @change="(item) => set(i, { item })" />
            <button type="button" class="icon" aria-label="Take it out" @click="change('Change shop', { orders: open.orders.filter((_, at) => at !== i) })"><X :size="14" /></button>
          </div>
          <div class="line">
            for <input class="field" type="number" min="1" aria-label="Price" :value="x.price" @change="set(i, { price: typed($event) })" />
            <ItemPicker :value="x.currency" label="Paid with" @change="(currency) => set(i, { currency })" />
          </div>
          <div class="line">
            <input class="field" type="number" min="1" aria-label="Sales until it is sold out" :value="x.stock" @change="set(i, { stock: typed($event) })" /> in stock, full again after
            <input class="field" type="number" min="1" aria-label="Minutes until it is full again" :value="x.refillMinutes" @change="set(i, { refillMinutes: typed($event) })" /> min
          </div>
          <label class="check"><input type="checkbox" :checked="x.blueprint" @change="set(i, { blueprint: ($event.target as HTMLInputElement).checked })" /> Its blueprint</label>
        </div>
      </div>
      <button v-if="open.orders.length < MOST" type="button" class="button small" @click="change('Add an item', { orders: [...open.orders, order()] })"><Plus :size="15" /> Add an item</button>
      <p v-else class="note">Vending machines have room for {{ MOST }}.</p>
    </section>
  </div>
</template>

<style scoped>
.link {
  text-decoration: underline;
}

.entries {
  display: grid;
  gap: 6px;
}

.entry {
  position: relative;
  display: grid;
  gap: 4px;
  padding: 5px 0 7px;
  border-bottom: 1px solid var(--line);
}

.line {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--muted);
}

.line .field {
  flex: 1 1 34px;
  width: 34px;
  min-width: 0;
  padding: 2px 5px;
  appearance: textfield;
}

.line .field::-webkit-inner-spin-button {
  display: none;
}

.line :deep(.picker input) {
  height: 25px;
  border-color: var(--line-strong);
  border-radius: 3px;
  background: var(--well);
}

.icon {
  flex: none;
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  color: var(--faint);
}

.icon:hover {
  color: var(--text);
}

.line > .field:first-child,
.line > .field:first-of-type {
  flex: 0 0 42px;
}
</style>

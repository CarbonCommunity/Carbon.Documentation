<script setup lang="ts">
import { Trash2 } from '@lucide/vue'
import { computed } from 'vue'
import type { WorldRules } from '../../rust-files/world-rules'
import { reachOf, takesCustoms } from '../generate/custom-monument'
import { type CustomMonument, keysOf, TIER_NAMES } from '../generate/plan'
import { customPrefabs } from '../model/custom-prefabs'
import { readableName } from '../model/prefabs'

/** How the generator uses one of somebody's own prefabs as a monument. */
const props = defineProps<{ custom: CustomMonument; rules: WorldRules }>()
const emit = defineEmits<{ remove: [] }>()

const SIDES = ['North', 'East', 'South', 'West']
const WAYS = [[-1, 'Nothing'], [0, 'Road'], [2, 'Trail'], [1, 'Power line'], [6, 'Train tracks']] as const
const prefab = computed(() => customPrefabs.value.find((x) => x.id === props.custom.prefab))
const places = computed(() => {
  const keys = keysOf(props.rules.rules)
  return props.rules.rules.flatMap((rule, i) => (takesCustoms(rule) ? [{ key: keys[i], name: rule.name, rule }] : []))
})
const rule = computed(() => places.value.find((x) => x.key === props.custom.rule)?.rule)
const others = computed(() => [...new Set(Object.values(rule.value?.folders ?? {}).flat())])
const isAtSea = computed(() => rule.value?.script === 'PlaceMonumentsOffshore')
const isAtRoad = computed(() => rule.value?.script === 'PlaceMonumentsRoadside')
const lands = computed(() => [
  ['saved', 'Its own', prefab.value?.land ? 'The land that was saved with it' : 'This prefab was saved without land. Save it again with “With the land around it”'],
  ['flat', 'Flat', 'A flat place that blends into the land'],
  ['none', 'As it is', 'Leaves the land alone'],
] as const)
</script>

<template>
  <div class="own">
    <header><h3>{{ prefab?.name ?? 'Deleted prefab' }}</h3><button type="button" class="link" @click="emit('remove')"><Trash2 :size="13" /> Take it out</button></header>
    <p v-if="!prefab" class="warn">The prefab this was made of is gone, so it is left out.</p>
    <p v-else class="about">{{ prefab.objects.length === 1 ? '1 object' : `${prefab.objects.length.toLocaleString('en-US')} objects` }}, {{ Math.round(reachOf(prefab) * 2) }} m wide{{ prefab.land ? ', with its land' : '' }}</p>
    <label class="line"><span>Placed like</span><select v-model="custom.rule" @change="custom.replaces = undefined"><option v-for="x in places" :key="x.key" :value="x.key">{{ x.name }}</option></select></label>
    <label class="line"><span>In place of</span><select v-model="custom.replaces"><option :value="undefined">Nothing, it’s added</option><option v-for="x in others" :key="x" :value="x">{{ readableName(x) }}</option></select></label>
    <label class="line"><span>How many</span><input v-model.number="custom.count" type="number" min="1" max="100" /></label>
    <label class="line"><span>Goes first</span><select v-model.number="custom.priority"><option v-for="(x, i) in ['Last', 'Late', 'Normal', 'Early', 'First of all']" :key="x" :value="i">{{ x }}</option></select></label>
    <div v-if="!isAtSea" class="line"><span>Tiers</span><div class="chips"><button v-for="(x, i) in TIER_NAMES" :key="x" type="button" :aria-pressed="(custom.tier & (1 << i)) !== 0" @click="custom.tier = custom.tier ^ (1 << i) || custom.tier">{{ x }}</button></div></div>
    <label class="line"><span>Only on maps from</span><input v-model.number="custom.minWorldSize" type="number" min="0" step="250" /><i>m</i></label>
    <div v-if="!isAtSea" class="line"><span>Land</span><div class="chips"><button v-for="[id, name, about] in lands" :key="id" type="button" :title="about" :disabled="id === 'saved' && !prefab?.land" :aria-pressed="custom.land === id || (id === 'flat' && custom.land === 'saved' && !prefab?.land)" @click="custom.land = id">{{ name }}</button></div></div>
    <label v-if="custom.land !== 'saved' || !prefab?.land" class="line"><span>Its size</span><input v-model.number="custom.radius" type="number" min="0" step="5" /><i>m from its middle, 0 goes by its objects</i></label>
    <label v-if="!isAtSea && !isAtRoad" class="line"><span>Land may differ by</span><input v-model.number="custom.slack" type="number" min="0.5" step="1" /><i>m, more finds a place more easily</i></label>
    <div v-if="!isAtSea" class="line"><span>Comes in from</span><div class="ways"><label v-for="(x, i) in SIDES" :key="x">{{ x }}<select v-model.number="custom.ways[i]"><option v-for="[id, name] in WAYS" :key="id" :value="id">{{ name }}</option></select></label></div></div>
    <label v-if="!isAtSea" class="line"><span>Nobody can build there</span><input v-model="custom.keepsBuildersOut" type="checkbox" :disabled="custom.land === 'none'" /></label>
    <p v-if="isAtRoad" class="about">A road always goes through it, from north to south unless you pick east and west.</p>
  </div>
</template>

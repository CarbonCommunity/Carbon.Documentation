<script setup lang="ts">
import { inject } from 'vue'
import { editorKey } from '../editor'
import RangeField from './RangeField.vue'

const { snap } = inject(editorKey)!
</script>

<template>
  <div class="panel-body">
    <label class="check" title="What you move sideways goes up and down with the land"><input v-model="snap.followsGround" type="checkbox" /> Follow the ground</label>
    <label class="check" title="It leans with the slope it is moved to"><input v-model="snap.leans" type="checkbox" /> Lean with slope</label>
    <label class="check" title="The arrows point the way the object is turned, and not along the map"><input v-model="snap.isLocal" type="checkbox" /> Along the object</label>
    <label class="check" title="With several selected, each turns and grows where it stands, and not around the middle of all"><input v-model="snap.isEach" type="checkbox" /> Around their own middles</label>
    <label class="check" title="Sides meet the sides of what is next to them, so walls and foundations fit together"><input v-model="snap.toObjects" type="checkbox" /> Snap to objects (J)</label>
    <label class="check"><input v-model="snap.isOn" type="checkbox" /> Snap to steps (N)</label>
    <template v-if="snap.isOn">
      <RangeField v-model="snap.move" label="Move by" :min="0.25" :max="20" :step="0.25" unit="m" />
      <RangeField v-model="snap.turn" label="Turn by" :min="1" :max="90" unit="°" />
    </template>
  </div>
</template>

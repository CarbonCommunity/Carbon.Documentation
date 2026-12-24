<script setup lang="ts">
import { inject } from 'vue'
import { editorKey } from '../editor'

const { snap } = inject(editorKey)!
</script>

<template>
  <div class="panel-body select-panel">
    <h3>While moving</h3>
    <label class="check" title="What you move sideways goes up and down with the land"><input v-model="snap.followsGround" type="checkbox" /> Follow the ground</label>
    <label class="check" title="It leans with the slope it is moved to"><input v-model="snap.leans" type="checkbox" /> Lean with slope</label>
    <label class="check" title="The arrows point the way the object is turned, and not along the map"><input v-model="snap.isLocal" type="checkbox" /> Along the object</label>
    <label class="check" title="With several selected, each turns and grows where it stands, and not around the middle of all"><input v-model="snap.isEach" type="checkbox" /> Around their own middles</label>
    <label class="check" title="Sides meet the sides of what is next to them, so walls and foundations fit together (J)"><input v-model="snap.toObjects" type="checkbox" /> Snap to objects <kbd>J</kbd></label>
  </div>
</template>

<script setup lang="ts">
import { RotateCcw } from '@lucide/vue'
import RangeField from './RangeField.vue'
import type { SettingGroup } from './settings-list'

/** The settings of one group, part by part. */
defineProps<{ group: SettingGroup }>()
</script>

<template>
  <section v-for="(section, i) in group.sections" :key="section.title ?? i">
    <h3 v-if="section.title">{{ section.title }}</h3>
    <template v-for="x in section.settings" :key="x.label">
      <template v-if="!x.isOff?.()">
        <RangeField v-if="x.kind === 'range'" :model-value="x.get()" :label="x.label" :title="x.title" :min="x.min" :max="x.max" :step="x.step" :scale="x.scale" :unit="x.unit" @update:model-value="x.set" />
        <label v-else-if="x.kind === 'switch'" class="check" :title="x.title"><input type="checkbox" :checked="x.get()" @change="x.set(($event.target as HTMLInputElement).checked)" /> {{ x.label }}</label>
        <label v-else-if="x.kind === 'list'" class="named" :title="x.title">{{ x.label }}
          <select class="field" :value="x.get()" @change="x.set(Number(($event.target as HTMLSelectElement).value))"><option v-for="y in x.options" :key="y.value" :value="y.value">{{ y.name }}</option></select>
        </label>
        <div v-else class="segments" role="group" :aria-label="x.label">
          <button v-for="y in x.options" :key="y.name" type="button" :title="y.title" :aria-pressed="y.isOn()" @click="y.run">{{ y.name }}</button>
        </div>
      </template>
    </template>
    <p v-if="section.note?.()" class="note">{{ section.note() }}</p>
  </section>
  <button v-if="group.reset" type="button" class="button small reset" :disabled="group.reset.isOff()" @click="group.reset.run"><RotateCcw :size="13" /> {{ group.reset.name }}</button>
</template>

<style scoped>
.reset {
  justify-self: start;
  margin-top: 8px;
}
</style>

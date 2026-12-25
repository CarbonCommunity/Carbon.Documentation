<script setup lang="ts">
import { ref, watch } from 'vue'
import { BLUR_MATERIAL } from '../../model/types'
import FieldRow from './FieldRow.vue'
import SelectInput from './SelectInput.vue'
import TextInput from './TextInput.vue'

const props = defineProps<{ value?: string }>()
const emit = defineEmits<{ change: [value: string | undefined] }>()

type Kind = '' | 'blur' | 'other'
const kindOf = (value?: string): Kind => (!value ? '' : value === BLUR_MATERIAL ? 'blur' : 'other')

/** A field of its own, because “another” has no path yet when it is picked. */
const kind = ref<Kind>(kindOf(props.value))
watch(
  () => props.value,
  (value) => value && (kind.value = kindOf(value))
)

function setKind(value: Kind) {
  kind.value = value
  emit('change', value === 'blur' ? BLUR_MATERIAL : undefined)
}
</script>

<template>
  <FieldRow label="Material">
    <SelectInput
      :value="kind"
      :options="[
        { value: '', label: 'None' },
        { value: 'blur', label: 'Blurs what is behind' },
        { value: 'other', label: 'Another one from the game' },
      ]"
      @change="setKind"
    />
  </FieldRow>
  <FieldRow v-if="kind === 'other'" label="Path" hint="The canvas can’t show it."><TextInput mono :value="value ?? ''" placeholder="assets/content/ui/….mat" @change="$emit('change', $event.trim() || undefined)" /></FieldRow>
</template>

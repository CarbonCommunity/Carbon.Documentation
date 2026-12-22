<script setup lang="ts">
import { computed } from 'vue'
import type { ImageFill, PanelElement } from '../../model/types'
import { update } from '../../state/edit'
import { repeatSourceOf, setItemBinding } from '../../state/sources'
import CheckInput from './CheckInput.vue'
import ColorField from './ColorField.vue'
import FieldRow from './FieldRow.vue'
import InspectorGroup from './InspectorGroup.vue'
import ItemPicker from './ItemPicker.vue'
import NumberInput from './NumberInput.vue'
import SelectInput from './SelectInput.vue'
import TextInput from './TextInput.vue'

const props = defineProps<{ element: PanelElement }>()

type Kind = ImageFill['kind']
const START: { [K in Kind]: Extract<ImageFill, { kind: K }> } = {
  url: { kind: 'url', url: '' },
  itemicon: { kind: 'itemicon', itemId: 0, skinId: 0 },
  steamavatar: { kind: 'steamavatar', steamId: '' },
  sprite: { kind: 'sprite', sprite: '' },
  imagedb: { kind: 'imagedb', dbName: '', url: '' },
  png: { kind: 'png', png: '' },
}
const KINDS: { value: Kind | ''; label: string }[] = [
  { value: '', label: 'One color' },
  { value: 'url', label: 'Image from a link' },
  { value: 'itemicon', label: 'Item icon' },
  { value: 'steamavatar', label: 'Steam avatar' },
  { value: 'sprite', label: 'Picture from the game' },
  { value: 'imagedb', label: 'Image the plugin loads' },
  { value: 'png', label: 'Image stored on the server' },
]

const image = computed(() => props.element.props.image ?? null)
const set = (patch: Partial<PanelElement['props']>) => update(props.element.id, { props: patch })
const setImage = (patch: Partial<ImageFill>) => set({ image: { ...image.value, ...patch } as ImageFill })

/** White shows an image as it is, so the first image starts with that. */
function setKind(kind: Kind | '') {
  if (!kind) set({ image: null })
  else set({ image: { ...START[kind] }, ...(image.value ? {} : { color: { r: 1, g: 1, b: 1, a: 1 } }) })
}

// Inside a repeated row, a link or an item can come from a column of the list.
const boundPath = computed(() => (image.value?.kind === 'url' ? 'image.url' : image.value?.kind === 'itemicon' ? 'image.itemId' : null))
const columns = computed(() => repeatSourceOf(props.element.id)?.columns.filter((x) => x.kind === (image.value?.kind === 'url' ? 'url' : 'itemid')) ?? [])
const column = computed(() => (boundPath.value && props.element.itemBindings?.[boundPath.value]) || '')

const border = computed(() => props.element.props.border ?? null)
</script>

<template>
  <InspectorGroup title="Fill">
    <FieldRow label="Shows"><SelectInput :value="image?.kind ?? ''" :options="KINDS" @change="setKind" /></FieldRow>
    <FieldRow v-if="boundPath && columns.length" label="Comes from"><SelectInput :value="column" :options="[{ value: '', label: 'What I pick here' }, ...columns.map((x) => ({ value: x.key, label: `${x.key} of each row` }))]" @change="setItemBinding(element.id, boundPath, $event || null)" /></FieldRow>

    <FieldRow v-if="image?.kind === 'url' && !column" label="Link" hint="Every player’s game downloads it from there."><TextInput :value="image.url" placeholder="https://" @change="setImage({ url: $event.trim() })" /></FieldRow>
    <template v-else-if="image?.kind === 'itemicon'">
      <FieldRow v-if="!column" label="Item" plain><ItemPicker :value="image.itemId" @change="setImage({ itemId: $event })" /></FieldRow>
      <FieldRow label="Skin" hint="The number of a skin, or 0. The canvas always shows the plain item."><NumberInput :value="image.skinId" :min="0" @change="setImage({ skinId: Math.round($event) })" /></FieldRow>
    </template>
    <FieldRow v-else-if="image?.kind === 'steamavatar'" label="Steam ID" hint="17 digits. The canvas can’t show the avatar."><TextInput mono :value="image.steamId" placeholder="76561198000000000" @change="setImage({ steamId: $event.trim() })" /></FieldRow>
    <FieldRow v-else-if="image?.kind === 'sprite'" label="Path" hint="Must exist in the game. A wrong path can throw the player out of the server."><TextInput mono :value="image.sprite" placeholder="assets/content/ui/ui.background.tile.psd" @change="setImage({ sprite: $event.trim() })" /></FieldRow>
    <template v-else-if="image?.kind === 'imagedb'">
      <FieldRow label="Name" hint="What the plugin calls it."><TextInput mono :value="image.dbName" placeholder="my_logo" @change="setImage({ dbName: $event.trim() })" /></FieldRow>
      <FieldRow label="Link" hint="The server downloads it once, when the plugin loads."><TextInput :value="image.url" placeholder="https://" @change="setImage({ url: $event.trim() })" /></FieldRow>
    </template>
    <FieldRow v-else-if="image?.kind === 'png'" label="Number" hint="What the server’s file storage gave back when the image was stored."><TextInput mono :value="image.png" @change="setImage({ png: $event.trim() })" /></FieldRow>

    <ColorField :label="image ? 'Tint' : 'Color'" :value="element.props.color" @change="set({ color: $event })" />

    <CheckInput :value="!!border" label="Border" @change="set({ border: $event ? { width: 2, color: { r: 0, g: 0, b: 0, a: 1 } } : null })" />
    <template v-if="border">
      <FieldRow label="Width"><NumberInput :value="border.width" :min="0" @change="set({ border: { ...border, width: Math.round($event) } })" /></FieldRow>
      <ColorField label="Border" :value="border.color" @change="set({ border: { ...border, color: $event } })" />
    </template>
  </InspectorGroup>
</template>

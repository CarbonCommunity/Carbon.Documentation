<script setup lang="ts">
import { Check, Copy, ExternalLink, Link, X } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { type Catalog, isSkinPath, type PrefabFacts } from '../rust-files/catalog'
import type { AssetClient } from '../rust-files/client'
import { type GameSkin, withSkin } from '../rust-files/skin'
import { prefabId } from '../server/protocol'
import { linkTo } from './address'
import FontStage from './FontStage.vue'
import { folderOf, nameOf, type Section, titleOf } from './kinds'
import { codeTab, look, skinView } from './look'
import ModelStage from './ModelStage.vue'
import PictureStage from './PictureStage.vue'
import { fontNameOf, fontSnippets, materialSnippets, prefabSnippets, type Snippet, spriteSnippets, textureSnippets } from './snippets'
import SoundStage from './SoundStage.vue'
import type { Thumbnails } from './thumbnails'
import { useCopy } from './use-copy'

const props = defineProps<{ path: string; section: Section; catalog: Catalog; client: AssetClient; thumbnails: Thumbnails }>()
const emit = defineEmits<{ close: [] }>()

const { isCopied: isPathCopied, copy: copyPath } = useCopy()
const { isCopied: isIdCopied, copy: copyId } = useCopy()
const { isCopied: isCodeCopied, copy: copyCode } = useCopy()
const { isCopied: isLinkCopied, copy: copyLink } = useCopy()

/** Facts that only show up once the asset is read, by their name. */
const facts = ref<[name: string, value: string][]>([])
const prefab = shallowRef<PrefabFacts | null>(null)
/** A skin with what it is for. Null when there is no model of that. */
const gameSkin = shallowRef<GameSkin | null>(null)
/** Only a sprite with edges can be sliced, whatever the setting says. */
const isSliceable = ref(false)

/** The number the game knows a prefab by. */
const id = computed(() => (props.section === 'prefab' ? String(prefabId(props.path)) : ''))
const isPicture = computed(() => ['cui', 'sprite', 'texture', 'skin'].includes(props.section))
const isModel = computed(() => ['prefab', 'model', 'material', 'animation'].includes(props.section))
const isSprite = computed(() => isPicture.value && (props.section !== 'texture' || props.catalog.paths.sprite.includes(props.path)))
const isWorn = computed(() => !!gameSkin.value && skinView.value === 'model')
const isKnown = computed(() => {
  const { paths } = props.catalog
  return props.section === 'cui' ? paths.sprite.includes(props.path) || paths.skin.includes(props.path) : paths[props.section].includes(props.path)
})

const snippets = computed<Snippet[]>(() => {
  if (isSprite.value) return spriteSnippets(props.path, { color: look.color, isSliced: look.isSliced && isSliceable.value })
  if (props.section === 'texture') return textureSnippets(props.path)
  if (props.section === 'material') return materialSnippets(props.path)
  if (props.section === 'font') return fontSnippets(props.path)
  return prefab.value ? prefabSnippets(props.path, prefab.value) : []
})
const snippet = computed(() => snippets.value.find((x) => x.name === codeTab.value) ?? snippets.value[0])

const kindName = computed(() => {
  if (prefab.value?.entity) return 'Entity'
  if (prefab.value?.isEffect) return 'Effect'
  return { cui: 'Sprite', prefab: 'Prefab', model: 'Model', texture: isSprite.value ? 'Texture and sprite' : 'Texture', sprite: 'Sprite', material: 'Material', sound: 'Sound', animation: 'Animation', font: 'Font', skin: 'Skin', other: 'File' }[props.section]
})

/** What someone should know before they use the path. */
const note = computed(() => {
  if (isSprite.value) {
    return props.catalog.hasSpriteMarks
      ? 'The path has to be in the game of every player. A wrong one can throw them out of the server.'
      : 'Ferrite makes a sprite of any picture. The normal client doesn’t, and a path it can’t show can throw a player out of the server.'
  }
  if (props.section === 'font') {
    if (!fontNameOf(props.path)) return 'Interfaces can’t use this one: they only take the font files in assets/content/ui/fonts.'
    return 'An interface takes the name of the font file, without the folders before it. That is what the code has.'
  }
  if (props.section === 'texture') return 'This one isn’t a sprite: it works in a raw image, not in a normal one.'
  if (prefab.value && !prefab.value.entity && !prefab.value.isEffect) return 'This is neither an entity nor an effect, so a server can’t spawn it for players by itself.'
  return ''
})

if (props.section === 'prefab' && isKnown.value) {
  void props.client.prefabFacts(props.path).then(
    (x) => (prefab.value = x),
    () => {}
  )
}

if (isSkinPath(props.path) && isKnown.value) {
  void props.client.gameSkin(titleOf(props.path)).then(
    (x) => (gameSkin.value = x),
    () => {}
  )
}

const root = useTemplateRef('root')
/** On narrow screens it lies over the list. */
const isOver = ref(false)
let media: MediaQueryList | undefined
const follow = () => (isOver.value = !!media?.matches)
const onKey = (event: KeyboardEvent) => {
  if (event.key === 'Escape' && !(event.target instanceof HTMLInputElement)) emit('close')
}
onMounted(() => {
  media = matchMedia('(max-width: 1240px)')
  media.addEventListener('change', follow)
  follow()
  addEventListener('keydown', onKey)
})
watch(isOver, (x) => x && root.value?.focus(), { flush: 'post' })
onBeforeUnmount(() => {
  media?.removeEventListener('change', follow)
  removeEventListener('keydown', onKey)
})
</script>

<template>
  <aside ref="root" class="detail" tabindex="-1" :aria-label="titleOf(path)">
    <button type="button" class="close" aria-label="Close" title="Close" @click="$emit('close')"><X :size="18" /></button>

    <template v-if="isKnown">
      <div v-if="gameSkin" class="segments views" role="group" aria-label="View">
        <button type="button" :aria-pressed="!isWorn" @click="skinView = 'icon'">Icon</button>
        <button type="button" :aria-pressed="isWorn" @click="skinView = 'model'">3D</button>
      </div>
      <ModelStage v-if="gameSkin && isWorn" :path="withSkin(gameSkin.prefab, titleOf(path))" section="skin" :catalog="catalog" :client="client" :thumbnails="thumbnails" :is-effect="false" @facts="facts = $event" />
      <PictureStage v-else-if="isPicture" :path="path" :client="client" :is-sprite="isSprite" @facts="facts = $event" @sliceable="isSliceable = true" />
      <ModelStage v-else-if="isModel" :path="path" :section="section" :catalog="catalog" :client="client" :thumbnails="thumbnails" :is-effect="!!prefab?.isEffect" @facts="facts = $event" />
      <FontStage v-else-if="section === 'font'" :path="path" :client="client" @facts="facts = $event" />
      <SoundStage v-else-if="section === 'sound'" :path="path" @facts="facts = $event" />
    </template>

    <div class="body" :class="{ bare: section === 'other' || !isKnown }">
      <p class="kind">{{ kindName }}</p>
      <h3>{{ titleOf(path) }}</h3>
      <p v-if="!isKnown" class="note">The open folder doesn’t have this asset.</p>

      <div class="path" :class="{ numbered: id }">
        <code class="full"><span>{{ folderOf(path) }}</span>{{ nameOf(path) }}</code>
        <p v-if="id" class="id"><span>Prefab ID</span> <code>{{ id }}</code></p>
        <button type="button" class="button primary" @click="copyPath(path)"><Check v-if="isPathCopied" :size="16" /><Copy v-else :size="16" /> {{ isPathCopied ? 'Copied' : 'Copy path' }}</button>
        <button v-if="id" type="button" class="button" @click="copyId(id)"><Check v-if="isIdCopied" :size="16" /><Copy v-else :size="16" /> {{ isIdCopied ? 'Copied' : 'Copy ID' }}</button>
      </div>

      <dl v-if="facts.length || prefab?.entity || gameSkin">
        <div v-if="gameSkin"><dt>Skin for</dt><dd>{{ gameSkin.skin.itemType }}</dd></div>
        <div v-if="prefab?.entity"><dt>Class</dt><dd>{{ prefab.entity }}</dd></div>
        <div v-for="[name, value] in facts" :key="name"><dt>{{ name }}</dt><dd>{{ value }}</dd></div>
      </dl>

      <section v-if="isKnown && snippet" class="code" aria-label="Code">
        <div class="bar">
          <div v-if="snippets.length > 1" class="segments" role="group" aria-label="Kind of code">
            <button v-for="x in snippets" :key="x.name" type="button" :aria-pressed="x === snippet" @click="codeTab = x.name">{{ x.name }}</button>
          </div>
          <span v-else>{{ snippet.name }}</span>
          <button type="button" class="copy" :class="{ done: isCodeCopied }" aria-label="Copy the code" :title="isCodeCopied ? 'Copied' : 'Copy'" @click="copyCode(snippet.code)"><Check v-if="isCodeCopied" :size="15" /><Copy v-else :size="15" /></button>
        </div>
        <pre tabindex="0"><code>{{ snippet.code }}</code></pre>
      </section>
      <p v-if="isKnown && note" class="note">{{ note }}</p>

      <details v-if="prefab?.scripts.length">
        <summary>{{ prefab.scripts.length }} {{ prefab.scripts.length === 1 ? 'script' : 'scripts' }} on it</summary>
        <ul><li v-for="(x, i) in prefab.scripts" :key="i">{{ x }}</li></ul>
      </details>

      <p class="links">
        <button type="button" @click="copyLink(linkTo(section, path))"><Check v-if="isLinkCopied" :size="14" /><Link v-else :size="14" /> {{ isLinkCopied ? 'Copied' : 'Copy link to this' }}</button>
        <a v-if="section === 'skin'" :href="`https://steamcommunity.com/sharedfiles/filedetails/?id=${titleOf(path)}`" target="_blank" rel="noopener"><ExternalLink :size="14" /> On the workshop</a>
      </p>
    </div>
  </aside>
</template>

<style scoped>
.detail {
  position: relative;
  min-height: 0;
  border-left: 1px solid var(--line);
  background: var(--bg);
  overflow-y: auto;
  scrollbar-width: thin;
}

.detail:focus {
  outline: none;
}

.close {
  position: absolute;
  top: 10px;
  right: 10px;
  z-index: 2;
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: var(--radius);
  background: rgb(15 14 14 / 0.6);
}

.views {
  position: absolute;
  top: 10px;
  left: 10px;
  z-index: 2;
  background: rgb(15 14 14 / 0.6);
}

.close:hover {
  background: var(--bg-sunken);
}

.body {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
  padding: 18px 20px 28px;
}

.body.bare {
  padding-top: 20px;
}

.kind {
  color: var(--ember);
  font-size: 13px;
  font-weight: 600;
}

h3 {
  margin-top: -14px;
  padding-right: 30px;
  font-size: 21px;
  overflow-wrap: anywhere;
}

.path {
  display: grid;
  gap: 10px;
}

.path.numbered {
  grid-template-columns: 1fr 1fr;
}

.full,
.id {
  grid-column: 1 / -1;
}

.id {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 7px 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--bg-sunken);
  color: var(--faint);
  font-size: 13px;
}

.id code {
  color: var(--text);
  font-size: 13.5px;
  user-select: all;
}

.full {
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--bg-sunken);
  font-size: 12.5px;
  line-height: 1.6;
  overflow-wrap: anywhere;
  user-select: all;
}

.full span {
  color: var(--faint);
}

dl {
  display: grid;
}

dl div {
  display: flex;
  gap: 16px;
  justify-content: space-between;
  padding: 7px 0;
  border-top: 1px solid var(--line);
  font-size: 13.5px;
}

dt {
  color: var(--faint);
}

dd {
  margin: 0;
  font-variant-numeric: tabular-nums;
  text-align: right;
  overflow-wrap: anywhere;
}

.code {
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--bg-sunken);
}

.bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 42px;
  padding: 0 6px;
  border-bottom: 1px solid var(--line);
  color: var(--muted);
  font-size: 13px;
}

.bar > span {
  padding-left: 7px;
}

.bar .segments {
  border: 0;
  background: none;
}

.bar .segments > button {
  padding: 4px 9px;
  font-size: 13px;
}

.copy {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  color: var(--faint);
}

.copy:hover {
  color: var(--text);
}

.copy.done {
  color: var(--good);
}

pre {
  padding: 12px 14px;
  overflow-x: auto;
  font-size: 12.5px;
  line-height: 1.65;
  tab-size: 3;
  scrollbar-width: thin;
}

.note {
  color: var(--muted);
  font-size: 13.5px;
  line-height: 1.55;
}

details {
  font-size: 13.5px;
}

summary {
  color: var(--muted);
  cursor: pointer;
}

details ul {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 10px;
  padding: 0;
  list-style: none;
}

details li {
  padding: 1px 8px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  color: var(--muted);
  font-size: 12.5px;
  overflow-wrap: anywhere;
}

.links {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 18px;
  font-size: 13.5px;
}

.links > * {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  min-height: 28px;
  color: var(--muted);
}

.links > :hover {
  color: var(--text);
}

@media (max-width: 1240px) {
  .detail {
    position: fixed;
    inset: var(--bar) 0 0 auto;
    z-index: 20;
    width: min(420px, 100vw);
    box-shadow: -20px 0 50px rgb(0 0 0 / 0.5);
  }
}

@media (max-width: 560px) {
  .detail {
    width: 100vw;
    border-left: 0;
  }
}
</style>

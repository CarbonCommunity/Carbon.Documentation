<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import CopyButton from '../../../content/CopyButton.vue'
import { clearContent, clearPlayerContent, type Content } from '../../server/calls'
import { ask } from '../ask'
import { plural } from '../format'
import { usePanel } from '../panel'
import { messageOf, toast } from '../toasts'
import ContentPicture from '../ui/ContentPicture.vue'
import SidePanel from '../ui/SidePanel.vue'
import { isSilent, KIND_NAMES, type ContentFiles } from '../use-content'

const props = defineProps<{ content: Content; urlOf: ContentFiles }>()
const emit = defineEmits<{ close: []; removed: [isGone: (content: Content) => boolean]; find: [text: string] }>()
const { session, can, open } = usePanel()

/** Brings three.js along. */
const SculptureModel = defineAsyncComponent(() => import('../sculpture3d/SculptureModel.vue'))

const isBusy = ref(false)
/** The address of a recording or a sculpture. */
const file = ref('')
const problem = ref('')
const pictures = computed(() => (props.content.kind === 'sign' || props.content.kind === 'photo' ? props.content.files.map((_, i) => i) : [0]))
/** Photos are kept away from the map, at its middle. */
const place = computed(() => {
  const { x, y, z } = props.content.position
  return x || y || z ? [x, y, z].map((value) => Math.round(value)).join(' ') : ''
})
const authors = computed(() => props.content.authors.filter((x, i, all) => all.findIndex((other) => other.steamId === x.steamId) === i))
const known = (steamId: string) => [...(session.data.players?.online ?? []), ...(session.data.players?.sleeping ?? [])].find((x) => x.steamId === steamId)
/** Shown when nobody is known to have worked on it. */
const owner = computed(() => (authors.value.length === 0 && props.content.owner !== '0' ? props.content.owner : ''))

watch(
  () => props.content,
  async (content) => {
    if (content.kind !== 'recording' && content.kind !== 'sculpture') return
    try {
      file.value = (await props.urlOf(content, content.files[0])) ?? ''
      if (!file.value) problem.value = 'It’s gone from the server.'
      // A browser that can't read it here may still play it.
      else if (content.kind === 'recording' && (await isSilent(file.value).catch(() => false))) problem.value = 'There is no sound on this recording. The game records what it plays itself, so its sound was probably off.'
    } catch (error) {
      problem.value = messageOf(error)
    }
  },
  { immediate: true }
)

async function remove() {
  const name = KIND_NAMES[props.content.kind][0].toLowerCase()
  const text = props.content.kind === 'shop' ? 'The machine is called “A Shop” again.' : `It’s wiped for good${pictures.value.length > 1 ? `, with all ${pictures.value.length} pictures` : ''}. What it was on stays where it is, empty.`
  if ((await ask({ title: `Remove this ${name}?`, text, confirm: 'Remove', isDangerous: true })) === null) return
  isBusy.value = true
  try {
    const wasThere = await clearContent(session.link, props.content.netId)
    toast('good', wasThere ? 'It’s removed' : 'It was gone already')
    emit('removed', (x) => x.netId === props.content.netId)
  } catch (error) {
    toast('bad', `It wasn’t removed. ${messageOf(error)}`)
  }
  isBusy.value = false
}

async function removeAll(author: Content['authors'][number]) {
  const name = author.name || author.steamId
  if ((await ask({ title: `Remove everything by ${name}?`, text: 'Every sign, photo, recording, sculpture, firework pattern and shop name they worked on is wiped for good, also where others worked on it too.', confirm: 'Remove everything', isDangerous: true })) === null) return
  isBusy.value = true
  try {
    toast('good', `Removed ${plural(await clearPlayerContent(session.link, author.steamId), 'thing')} by ${name}`)
    emit('removed', (x) => x.authors.some((other) => other.steamId === author.steamId))
  } catch (error) {
    toast('bad', `Nothing was removed. ${messageOf(error)}`)
  }
  isBusy.value = false
}
</script>

<template>
  <SidePanel :title="KIND_NAMES[content.kind][0]" @close="emit('close')">
    <div class="pictures">
      <template v-for="index in pictures" :key="index">
        <ContentPicture v-if="content.kind !== 'recording' && content.kind !== 'sculpture'" class="picture" :content="content" :url-of="urlOf" :index="index" />
      </template>
      <audio v-if="file && content.kind === 'recording'" :src="file" controls />
      <SculptureModel v-if="file && content.kind === 'sculpture'" :url="file" :short-name="content.shortName" />
    </div>
    <p v-if="problem" class="small-text note">{{ problem }}</p>

    <div class="actions">
      <button v-if="can('content_edit')" type="button" class="button small danger" :disabled="isBusy" @click="remove">Remove</button>
      <button v-if="can('entities_view')" type="button" class="button small" @click="open('entities', content.netId)">Entity</button>
    </div>

    <dl class="facts numbers">
      <template v-if="place">
        <dt>Place</dt>
        <dd class="with-copy">{{ place }}<CopyButton :text="place" label="Copy the place" /></dd>
      </template>
      <dt>Prefab</dt>
      <dd>{{ content.shortName }}</dd>
      <dt>Net ID</dt>
      <dd class="with-copy">{{ content.netId }}<CopyButton :text="content.netId" label="Copy the net ID" /></dd>
    </dl>

    <section>
      <h3>{{ authors.length > 1 ? 'Who worked on it' : 'Made by' }}</h3>
      <p v-if="owner" class="small-text">
        The server doesn’t know. It was placed by <a class="link" :href="`https://steamcommunity.com/profiles/${owner}`" target="_blank" rel="noopener">{{ known(owner)?.name ?? owner }}</a
        >.
      </p>
      <p v-else-if="authors.length === 0" class="small-text">The server doesn’t know.</p>
      <ul>
        <li v-for="author in authors" :key="author.steamId">
          <b>{{ author.name || author.steamId }}</b>
          <span class="links">
            <button v-if="can('players_view') && known(author.steamId)" type="button" class="link" @click="open('players', author.steamId)">Player</button>
            <a class="link" :href="`https://steamcommunity.com/profiles/${author.steamId}`" target="_blank" rel="noopener">Steam profile</a>
            <button type="button" class="link" @click="emit('find', author.steamId)">Show all</button>
            <button v-if="can('content_edit')" type="button" class="link bad" :disabled="isBusy" @click="removeAll(author)">Remove all</button>
          </span>
        </li>
      </ul>
    </section>
  </SidePanel>
</template>

<style scoped>
.pictures {
  display: grid;
  gap: 8px;
  margin-top: 16px;
}

.picture {
  min-height: 180px;
  max-height: 420px;
  border-radius: var(--radius);
}

audio {
  width: 100%;
}

.note {
  margin-top: 10px;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 14px 0 18px;
}

.with-copy {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 22px;
}

section {
  margin-top: 24px;
}

h3 {
  font-size: 15px;
}

ul {
  display: grid;
  gap: 12px;
  margin: 8px 0 0;
  padding: 0;
  list-style: none;
}

b {
  display: block;
  font-weight: 560;
  overflow-wrap: anywhere;
}

.links {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 14px;
  font-size: 14px;
}

.bad {
  color: var(--bad);
}
</style>

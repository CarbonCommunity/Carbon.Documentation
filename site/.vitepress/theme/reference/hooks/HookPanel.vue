<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import CopyButton from '../../content/CopyButton.vue'
import CodeBlock from '../lists/CodeBlock.vue'
import { exampleOf, isUnknown, articleFor, type HookBrief, type HookCall } from './hook'
import { gameCode } from './gameCode'

const props = defineProps<{ hook: HookBrief }>()

const calls = shallowRef<HookCall[]>([])
const hasFailed = ref(false)

async function load() {
  hasFailed.value = false
  try {
    const details = (await import('./details.data')) as unknown as { data: Record<string, HookCall[]> }
    calls.value = details.data[props.hook.name]
  } catch {
    hasFailed.value = true
  }
}
load()

const places = computed(() => calls.value.flatMap((call) => call.places))

const code = shallowRef<{ method: string; source: string }[]>()
const codeState = ref<'idle' | 'loading' | 'failed'>('idle')

async function loadCode() {
  codeState.value = 'loading'
  try {
    const sources = await gameCode()
    const methods = new Map(places.value.map((place) => [place.method, sources.get(place.key)]))
    code.value = [...methods].flatMap(([method, source]) => (source ? [{ method, source }] : []))
    codeState.value = 'idle'
  } catch {
    codeState.value = 'failed'
  }
}
</script>

<template>
  <article>
    <header>
      <h2>{{ hook.name }}</h2>
      <CopyButton :text="hook.name" />
    </header>
    <p class="summary">{{ hook.summary || 'Nobody has described this hook yet. Its name and where it is called from are the best hints.' }}</p>
    <p v-if="hook.carbonOnly" class="carbon-only">This is Carbon’s own hook. Oxide has no hook with this name, so on an Oxide server your method is never called.</p>

    <p v-if="hasFailed" class="failed">The details didn’t load. <button type="button" class="button small" @click="load">Try again</button></p>

    <section v-for="(call, index) in calls" :key="index" class="call">
      <h3 v-if="calls.length > 1">{{ index + 1 }} of {{ calls.length }} ways it’s called</h3>
      <p v-if="call.places.length" class="places">
        Called from <template v-for="(place, at) in call.places" :key="place.key">{{ at ? ', ' : '' }}<code>{{ place.method }}</code></template>
      </p>

      <template v-if="isUnknown(call)">
        <p>Carbon’s data doesn’t list what this one passes to your plugin or what a returned value does, so there is no method to paste. Look for the hook’s name in the game code below, or in a plugin that uses it.</p>
      </template>
      <template v-else>
        <CodeBlock :code="exampleOf(hook.name, call)" />

        <h4>What returning does</h4>
        <p v-if="call.behavior === 'Discarded'">Nothing. The result is ignored, so the method can be <code>void</code>.</p>
        <p v-else-if="call.behavior === 'Cancel'">Return anything except <code>null</code> and the game skips what it was about to do. Both <code>true</code> and <code>false</code> count. Return <code>null</code> to let it go ahead.</p>
        <p v-else-if="call.behavior === 'Override'">Return {{ articleFor(call.returns) }} <code>{{ call.returns }}</code> and the game takes it as the result and skips its own code. Return <code>null</code> to let the game decide.</p>
        <p v-else-if="call.behavior === 'Modify'">Return {{ articleFor(call.returns) }} <code>{{ call.returns }}</code> to replace the value the game is working with. The game then carries on with yours. Return <code>null</code> to leave it as it is.</p>
        <p v-else>Carbon’s data doesn’t say. Return nothing until you have read the game code or tested it.</p>

        <template v-if="call.parameters.length">
          <h4>What you get</h4>
          <dl>
            <div v-for="parameter in call.parameters" :key="parameter.name">
              <dt>
                <code>{{ parameter.name }}</code>
              </dt>
              <dd>
                <code>{{ parameter.type }}</code>
                <template v-if="parameter.optional"> can be left out</template>
              </dd>
            </div>
          </dl>
        </template>
      </template>
    </section>

    <section v-if="places.length" class="game">
      <h3>Game code around it</h3>
      <template v-if="code">
        <template v-for="x in code" :key="x.method">
          <p>
            <code>{{ x.method }}</code>
          </p>
          <CodeBlock :code="x.source" />
        </template>
        <p v-if="!code.length">There is no saved code for this hook.</p>
      </template>
      <template v-else>
        <p>The method the hook is called from, decompiled. It downloads 1.8 MB once, for all hooks.</p>
        <button type="button" class="button small" :disabled="codeState === 'loading'" @click="loadCode">{{ codeState === 'loading' ? 'Loading' : 'Load the code' }}</button>
        <p v-if="codeState === 'failed'" class="failed" role="alert">api.carbonmod.gg didn’t answer. Try again in a moment.</p>
      </template>
    </section>

    <p class="honest">
      Descriptions were written by a machine and some are wrong. Parameters and return values are read from Carbon.
      <a href="https://github.com/CarbonCommunity/Carbon/issues" target="_blank" rel="noopener">Report a mistake</a>
    </p>
  </article>
</template>

<style scoped>
header {
  display: flex;
  align-items: center;
  gap: 8px;
}

h2 {
  margin: 0;
  overflow-wrap: anywhere;
  font-size: 24px;
}

h3 {
  margin-top: 0;
  font-size: 17px;
}

h4 {
  margin-top: 22px;
  font-size: 15.5px;
}

h4 + p {
  margin-top: 4px;
}

p {
  font-size: 15.5px;
  line-height: 1.6;
}

.summary {
  margin-top: 8px;
}

.carbon-only {
  margin-top: 12px;
  padding-left: 14px;
  border-left: 2px solid var(--ember);
  color: var(--muted);
}

.call {
  margin-top: 20px;
}

.call + .call,
.game {
  margin-top: 32px;
  padding-top: 24px;
  border-top: 1px solid var(--line);
}

.places {
  margin-top: 8px;
  color: var(--muted);
}

dl {
  margin-top: 6px;
}

dl > div {
  display: grid;
  grid-template-columns: minmax(110px, 0.4fr) 1fr;
  gap: 16px;
  padding: 7px 0;
  border-bottom: 1px solid var(--line);
}

dd {
  margin: 0;
  color: var(--muted);
  font-size: 14px;
}

dl code {
  padding: 0;
  background: none;
  font-size: 13.5px;
}

.game .button {
  margin-top: 12px;
}

.failed {
  color: var(--warn);
}

.honest {
  margin-top: 32px;
  color: var(--faint);
  font-size: 13.5px;
}
</style>

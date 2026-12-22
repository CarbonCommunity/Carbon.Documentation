<script setup lang="ts">
import { computed, ref } from 'vue'
import Rotor from '../shell/Rotor.vue'
import DemoConsole, { type Line } from './DemoConsole.vue'

let id = 0
const message = ref('Hey, welcome in!')
const hasSemicolon = ref(true)
/** What the loaded plugin answers. Nothing while its file doesn't compile. */
const running = ref<string | null>(message.value)
const lines = ref<Line[]>([{ id: id++, text: 'Loaded plugin Hello v1.0.0 by You [198ms]' }])
const turns = ref(0)
const saved = ref(message.value + hasSemicolon.value)
const isDirty = computed(() => saved.value !== message.value + hasSemicolon.value)

const print = (text: string, kind?: Line['kind']) => lines.value.push({ id: id++, text, kind })

function save() {
  saved.value = message.value + hasSemicolon.value
  if (running.value !== null) print('Unloaded plugin Hello v1.0.0 by You')
  if (!hasSemicolon.value) {
    print("Failed compiling 'Hello.cs':\n  1. ; expected [CS1002]", 'error')
    print('The plugin is off until the file compiles again.', 'note')
    running.value = null
    return
  }
  turns.value++
  running.value = message.value
  print(`Loaded plugin Hello v1.0.0 by You [${180 + ((id * 37) % 60)}ms]`)
}
</script>

<template>
  <form class="window" @submit.prevent="save">
    <header>
      <Rotor :turns="turns" /> Hello.cs<span v-if="isDirty" class="dirty">edited</span>
      <button class="button small" :class="{ primary: isDirty }">Save</button>
    </header>
    <pre
      class="code"
    ><span><i>[</i>Info<i>(</i><b>"Hello"</b><i>,</i> <b>"You"</b><i>,</i> <b>"1.0.0"</b><i>)]</i></span>
<span><em>public class</em> Hello <i>:</i> CarbonPlugin</span>
<span><i>{</i></span>
<span>    <i>[</i>ChatCommand<i>(</i><b>"hello"</b><i>)]</i></span>
<span>    <em>private void</em> <u>SayHello</u><i>(</i>BasePlayer player<i>)</i></span>
<span>    <i>{</i></span>
<span class="edit">        player<i>.</i><u>ChatMessage</u><i>(</i><b>"<input v-model="message" aria-label="The message the plugin sends" maxlength="26" spellcheck="false" autocomplete="off" :style="{ width: `${Math.max(message.length, 1)}ch` }" />"</b><i>)</i><button
      type="button"
      class="semicolon"
      :class="{ gone: !hasSemicolon }"
      :aria-label="hasSemicolon ? 'Remove the semicolon' : 'Put the semicolon back'"
      :title="hasSemicolon ? 'Remove it and save' : 'Put it back'"
      @click="hasSemicolon = !hasSemicolon"
    >;</button></span>
<span>    <i>}</i></span>
<span><i>}</i></span></pre>
    <div class="chat" aria-label="In-game chat">
      <p><strong>You</strong> /hello</p>
      <p>{{ running ?? 'No answer' }}</p>
    </div>
    <DemoConsole :lines="lines" />
  </form>
</template>

<style scoped>
@import './demo.css';

header .button {
  margin-left: auto;
}

.dirty {
  color: var(--warn);
}

.code {
  padding: 16px;
  overflow-x: auto;
  color: var(--text);
  font-size: 13px;
  line-height: 1.75;
}

i {
  color: var(--faint);
  font-style: normal;
}

b {
  color: #9fd6c1;
  font-weight: 400;
}

em {
  color: var(--faint);
  font-style: normal;
}

u {
  color: #ffbf85;
  text-decoration: none;
}

.edit {
  display: inline-block;
  min-width: calc(100% + 32px);
  margin: 0 -16px;
  padding: 0 16px;
  background: var(--ember-tint);
}

input {
  min-width: 1ch;
  padding: 0;
  border: 0;
  border-bottom: 1px dashed var(--ember);
  background: none;
  color: #c9f2e2;
  outline: none;
}

input:focus {
  border-bottom-style: solid;
  background: var(--ember-tint);
}

.semicolon {
  min-width: 1ch;
  color: var(--faint);
}

.semicolon:hover {
  background: var(--ember-deep);
  color: #fff;
}

.semicolon.gone {
  outline: 1px dashed var(--bad);
  color: transparent;
}

.chat {
  padding: 12px 16px;
  border-top: 1px solid var(--line);
  background: var(--surface);
  font-size: 14px;
  line-height: 1.6;
}

.chat strong {
  color: #8fc1e8;
  font-weight: 600;
}
</style>

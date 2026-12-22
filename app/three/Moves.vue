<script setup lang="ts">
import { ref } from 'vue'

const cases = [
  {
    who: 'I run Oxide plugins',
    answer: 'Nothing special',
    steps: [
      'On wipe day, update Rust and start the server. Carbon installs the version made for it, and stays on the edition you have.',
      'Permissions move over by themselves. Carbon reads your old files once and leaves them where they are.',
      'Look at c.plugins afterwards, as after every Rust update.',
    ],
    link: { text: 'How updates work', href: '/owners/updates' },
  },
  {
    who: 'I write Oxide or Carbon plugins',
    answer: 'Nothing, for most plugins',
    steps: [
      'Plugins from source compile as before. CarbonPlugin still has everything RustPlugin has.',
      'If you borrowed timers or permissions from Carbon’s core plugin, as in Community.Runtime.Core.timer, use the ones of your own plugin.',
      'Types that were in API.Events, API.Commands or API.Hooks are now in Carbon.Events, Carbon.Commands and Carbon.Hooks.',
    ],
    link: { text: 'Move 2.x code to 3.0', href: '/devs/internals/extension-points#move-2-x-code-to-3-0' },
  },
  {
    who: 'I use DLLs made for Carbon',
    answer: 'Get new versions',
    steps: [
      'Extensions, modules and compiled plugins that use Carbon’s own types have to be built again for 3.0, because those types moved.',
      'Ask the author for a 3.0 version before the wipe. If you are the author, reference the new DLLs and rebuild.',
    ],
    link: { text: 'Extensions', href: '/devs/extensions' },
  },
  {
    who: 'I want Carbon Vanilla',
    answer: 'Install the other archive',
    steps: [
      'Check that every plugin you need is written for Vanilla. Oxide plugins won’t load.',
      'Take an archive with Vanilla in its name and unpack it over the server. Updates stay on Vanilla from then on.',
      'If Oxide was ever on this server, verify Rust’s files first. Vanilla doesn’t clean up after it.',
    ],
    link: { text: 'Pick an edition', href: '/owners/editions' },
  },
]
const picked = ref(0)
</script>

<template>
  <div class="moves">
    <div class="who" role="group" aria-label="What describes you?">
      <button v-for="(item, index) in cases" :key="item.who" type="button" :aria-pressed="picked === index" @click="picked = index">{{ item.who }}</button>
    </div>
    <!-- All answers share one cell, so the page keeps its height. -->
    <div class="answers">
      <div v-for="(item, index) in cases" :key="item.who" class="answer" :class="{ shown: picked === index }">
        <h3>{{ item.answer }}</h3>
        <ul>
          <li v-for="step in item.steps" :key="step">{{ step }}</li>
        </ul>
        <a class="button" :href="item.link.href">{{ item.link.text }}</a>
      </div>
    </div>
  </div>
</template>

<style scoped>
.moves {
  display: grid;
  grid-template-columns: minmax(0, 0.7fr) minmax(0, 1fr);
  gap: 72px;
  margin-top: 40px;
}

.who {
  align-self: start;
  border-top: 1px solid var(--line-strong);
}

.who button {
  display: block;
  width: 100%;
  padding: 18px 0;
  border-bottom: 1px solid var(--line-strong);
  color: var(--muted);
  font-size: 19px;
  font-stretch: 108%;
  font-weight: 600;
  text-align: left;
  transition:
    color 0.15s,
    padding 0.2s var(--ease);
}

.who button:hover {
  color: var(--text);
}

.who button[aria-pressed='true'] {
  padding-left: 18px;
  box-shadow: inset 3px 0 var(--ember);
  color: var(--text);
}

.answers {
  display: grid;
}

.answer {
  grid-area: 1 / 1;
  visibility: hidden;
  opacity: 0;
}

.answer.shown {
  visibility: visible;
  opacity: 1;
  transition: opacity 0.25s;
}

h3 {
  font-size: clamp(27px, 3vw, 38px);
  font-stretch: 114%;
  font-weight: 680;
  letter-spacing: -0.025em;
}

ul {
  display: grid;
  gap: 14px;
  max-width: 40rem;
  margin: 20px 0 28px;
  padding: 0;
  color: var(--muted);
  list-style: none;
}

@media (max-width: 900px) {
  .moves {
    grid-template-columns: minmax(0, 1fr);
    gap: 36px;
  }
}
</style>

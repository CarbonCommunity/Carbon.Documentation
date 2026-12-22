<script setup lang="ts">
import { useRoute, useRouter } from 'vitepress'
import { audienceOf, prefs, type Audience } from '../lib/prefs'
import { counterpart } from '../nav'

const route = useRoute()
const router = useRouter()

function pick(audience: Audience) {
  if (audience === prefs.audience) return
  prefs.audience = audience

  // Shared pages adapt where they are. Guides written for one side lead to their other half.
  const current = audienceOf(route.path)
  if (current && current !== audience) {
    router.go(counterpart(route.path.replace(/\.html$/, ''), audience))
  }
}
</script>

<template>
  <div class="switch" role="group" aria-label="Show the site for">
    <button type="button" class="owner" :aria-pressed="prefs.audience === 'owner'" @click="pick('owner')">Server owner</button>
    <button type="button" class="developer" :aria-pressed="prefs.audience === 'developer'" @click="pick('developer')">Developer</button>
  </div>
</template>

<style scoped>
.switch {
  position: relative;
  display: grid;
  grid-template-columns: 1fr 1fr;
  padding: 3px;
  border: 1px solid var(--line-strong);
  border-radius: 6px;
  background: var(--bg-sunken);
}

/* Follows the attribute on <html>, which is right before the app has loaded. */
.switch::before {
  position: absolute;
  inset: 3px 50% 3px 3px;
  border-radius: 3px;
  background: var(--ember-deep);
  content: '';
  transition: transform 0.28s var(--ease);
}

html[data-audience='developer'] .switch::before {
  transform: translateX(100%);
}

button {
  position: relative;
  padding: 5px 14px;
  color: var(--muted);
  font-size: 13.5px;
  font-weight: 580;
  line-height: 1.45;
  white-space: nowrap;
  transition: color 0.2s;
}

button:hover {
  color: var(--text);
}

html[data-audience='owner'] .owner,
html[data-audience='developer'] .developer {
  color: #fff;
}
</style>

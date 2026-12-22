<script setup lang="ts">
import { ref } from 'vue'

/** Carbon 2.0 as one block, and the parts 3.0 splits it into. */
const isThree = ref(true)
</script>

<template>
  <div class="inside" :class="{ three: isThree }">
    <div class="segments" role="group" aria-label="Version to look inside">
      <button type="button" :aria-pressed="!isThree" @click="isThree = false">Carbon 2.0</button>
      <button type="button" :aria-pressed="isThree" @click="isThree = true">Carbon 3.0</button>
    </div>
    <div class="blocks">
      <div class="part oxide">
        <strong>Oxide support</strong>
        <span>{{ isThree ? 'A package of its own. Leave it out and you have Vanilla' : 'Mixed into Carbon’s own code' }}</span>
      </div>
      <div class="part own" :aria-hidden="!isThree">
        <strong>Your package</strong>
        <span>Plugs in the same way</span>
      </div>
      <div class="part core">
        <strong>Carbon</strong>
        <span>{{ isThree ? 'Plugins, hooks, commands, interfaces, modules' : 'Everything in one piece' }}</span>
      </div>
      <div class="part unity">
        <strong>Rust on Unity</strong>
        <span>The server you run today</span>
      </div>
      <div class="part ferrite" :aria-hidden="!isThree">
        <strong>Rust on Ferrite</strong>
        <span>The new engine</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.blocks {
  display: flex;
  flex-wrap: wrap;
  margin-top: 20px;
}

.part {
  flex: 1 1 0;
  min-width: 0;
  overflow: hidden;
  padding: 18px 20px;
  border: 1px solid transparent;
  border-radius: 0;
  transition:
    flex 0.5s var(--ease),
    margin 0.5s var(--ease),
    padding 0.5s var(--ease),
    border-radius 0.5s var(--ease),
    background 0.4s,
    color 0.4s,
    opacity 0.3s;
}

strong,
span {
  display: block;
}

strong {
  font-size: 18px;
  font-stretch: 110%;
  font-weight: 660;
  line-height: 1.4;
}

span {
  min-height: 3em;
  font-size: 14.5px;
  line-height: 1.5;
  opacity: 0.8;
}

.oxide,
.core {
  background: var(--ember);
  color: #1a100c;
}

.oxide {
  flex-grow: 1.6;
  border-radius: var(--radius-large) var(--radius-large) 0 0;
}

.core {
  flex-basis: 100%;
  border-radius: 0 0 var(--radius-large) var(--radius-large);
}

.own,
.ferrite {
  flex: 0 1 0;
  border-width: 0;
  padding-inline: 0;
  opacity: 0;
  white-space: nowrap;
}

.unity,
.ferrite {
  margin-top: 10px;
  border-color: var(--line-strong);
  border-radius: var(--radius-large);
  background: var(--bg-sunken);
}

.three .part {
  border-radius: var(--radius-large);
}

.three .oxide {
  margin: 0 5px 10px 0;
  background: var(--surface);
  border-color: var(--ember);
  color: var(--text);
}

.three .own {
  flex: 1 1 0;
  margin: 0 0 10px 5px;
  padding-inline: 20px;
  border: 1px dashed var(--line-strong);
  opacity: 1;
  white-space: normal;
}

.three .core {
  padding-block: 28px;
}

.three .unity {
  margin-right: 5px;
}

.three .ferrite {
  flex: 1 1 0;
  border-width: 1px;
  margin-left: 5px;
  padding-inline: 20px;
  background: var(--text);
  color: #1a1917;
  opacity: 1;
  white-space: normal;
}
</style>

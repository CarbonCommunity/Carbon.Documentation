<script setup lang="ts">
const MAP = [
  [['Drag'], 'Move the map'],
  [['Right drag'], 'Look around'],
  [['Alt', 'Drag'], 'Go around the middle'],
  [['Wheel'], 'Zoom to the pointer'],
  [['W', 'A', 'S', 'D'], 'Fly'],
  [['E', 'Q'], 'Up and down'],
  [['Shift'], 'Faster'],
  [['Right drag', 'Wheel'], 'Set how fast that is'],
  [['G'], 'Walk on foot'],
  [['Home'], 'Whole map from above'],
  [['F'], 'Fill the screen'],
] as const

const WALK = [
  [['Mouse'], 'Look around'],
  [['W', 'A', 'S', 'D'], 'Walk'],
  [['Shift'], 'Run straight ahead'],
  [['Space'], 'Jump, or swim up'],
  [['Left Ctrl', 'C'], 'Crouch'],
  [['E'], 'Open and close doors'],
  [['L'], 'Flashlight'],
  [['Tab'], 'Change clothes'],
  [['O'], 'Fly through anything (noclip)'],
  [['Esc'], 'Let go of the mouse'],
  [['G'], 'Back to the map. Your body stays there, to compare heights with'],
] as const

const TOUCH = [
  [['One finger'], 'Move the map'],
  [['Pinch'], 'Zoom'],
  [['Twist'], 'Turn'],
] as const
</script>

<template>
  <section class="keys" aria-label="Controls">
    <template v-for="[title, keys, kind] in [['Map', MAP, 'mouse'], ['On foot', WALK, 'mouse'], ['Map', TOUCH, 'touch']] as const" :key="title + kind">
      <div :class="kind">
        <h3>{{ title }}</h3>
        <dl>
          <div v-for="[names, does] in keys" :key="does">
            <dt>
              <kbd v-for="name in names" :key="name">{{ name }}</kbd>
            </dt>
            <dd>{{ does }}</dd>
          </div>
        </dl>
      </div>
    </template>
    <p class="mouse">The keys work after a click on the map. Ctrl and W together close a browser tab, so crouch with C to walk, or fill the screen first.</p>
  </section>
</template>

<style scoped>
.keys {
  overflow-y: auto;
  font-size: 14px;
  scrollbar-width: thin;
}

.keys > * {
  padding: 16px;
}

.keys > * + * {
  border-top: 1px solid var(--line);
}

h3 {
  margin-bottom: 10px;
  font-size: 14.5px;
}

dl {
  display: grid;
  gap: 8px;
}

dl > div {
  display: grid;
  grid-template-columns: 112px 1fr;
  gap: 10px;
  align-items: baseline;
}

dt {
  display: flex;
  gap: 4px;
}

dd {
  margin: 0;
  color: var(--muted);
}

p {
  color: var(--faint);
  font-size: 13px;
}

@media (pointer: coarse) {
  .mouse {
    display: none;
  }
}

@media not (pointer: coarse) {
  .touch {
    display: none;
  }
}
</style>

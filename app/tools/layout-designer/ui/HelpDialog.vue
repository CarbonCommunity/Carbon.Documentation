<script setup lang="ts">
import { bindingFor, comboLabel } from '../state/keybinds'
import DialogBox from './DialogBox.vue'

defineEmits<{ close: [] }>()

const MOVES: [what: string, how: string][] = [
  ['Move it', 'Drag it, or drag its name tag when something covers it'],
  ['Change its size', 'Drag a handle. With Alt, both sides move'],
  ['Select more than one', 'Shift and click, or drag a box around them'],
  ['Reach what is underneath', 'Alt and click, once for every layer'],
  ['Change a text', 'Double click it'],
  ['Open a tab’s page', 'Double click its button'],
  ['Everything else', 'Right click'],
  ['Move by one grid step', 'Arrow keys. With Shift, five steps'],
  ['Zoom', 'Mouse wheel'],
  ['Move the view', 'Hold Space and drag, or drag with the middle button'],
]
</script>

<template>
  <DialogBox title="How to use it" wide @close="$emit('close')">
    <div class="help">
      <section>
        <h3>On the canvas</h3>
        <dl>
          <template v-for="[what, how] in MOVES" :key="what"
            ><dt>{{ what }}</dt>
            <dd>{{ how }}</dd></template
          >
          <dt>Undo</dt>
          <dd>{{ comboLabel(bindingFor('undo')) }}</dd>
          <dt>Duplicate</dt>
          <dd>{{ comboLabel(bindingFor('duplicate')) }}</dd>
        </dl>
      </section>
      <section>
        <h3>Get it into the game</h3>
        <ol>
          <li>Under Code, pick “Plugin” and what your server runs.</li>
          <li>Save the file into <code>carbon/plugins</code>. Carbon loads it by itself.</li>
          <li>Type <code>/show</code> in the chat to see it and <code>/hide</code> to remove it.</li>
          <li>Buttons run console commands. The plugin has an empty method for each one, and that is where your code goes.</li>
        </ol>
        <p><a href="/devs/cui">How interfaces work in a plugin</a></p>
      </section>
      <section>
        <h3>Make it fit every screen</h3>
        <p>Players have all kinds of screens. Under “Position and size” you decide which edge something holds on to, or if it stretches. Then pick other screens above the canvas and see what happens.</p>
      </section>
      <section>
        <h3>Fill a list from data</h3>
        <p>Open Data from the View menu and add a list. Then pick it under “Repeat for” in a container. The first thing inside the container is drawn once for every row, and its texts and icons can come from the columns.</p>
      </section>
      <section>
        <h3>Where your work is</h3>
        <p>In this browser, on this computer. Nothing is uploaded. Clearing the site’s data deletes it, so save a file of what you want to keep: File, “Save all as a file”.</p>
      </section>
    </div>
  </DialogBox>
</template>

<style scoped>
.help {
  display: grid;
  gap: 24px;
  font-size: 14.5px;
}

h3 {
  margin-bottom: 8px;
  font-size: 15.5px;
}

p,
ol,
dd {
  color: var(--muted);
}

dl {
  display: grid;
  grid-template-columns: minmax(130px, 1fr) 2fr;
}

dt,
dd {
  margin: 0;
  padding: 5px 0;
  border-top: 1px solid var(--line);
}

ol {
  display: grid;
  gap: 4px;
  padding-left: 20px;
}

code {
  color: var(--text);
  font-size: 0.9em;
}

a {
  color: var(--text);
  text-decoration: underline;
  text-decoration-color: var(--ember);
  text-underline-offset: 3px;
}

ol + p {
  margin-top: 8px;
}
</style>

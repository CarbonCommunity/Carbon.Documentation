<script setup lang="ts">
import { useData } from '../../lib/page'
import { computed } from 'vue'
import ConfigEditor from '../../content/ConfigEditor.vue'
import CodeSample from '../api/CodeSample.vue'
import InlineText from '../api/InlineText.vue'
import MemberItem from '../api/MemberItem.vue'
import CommandLine from './CommandLine.vue'
import ModulePermissions from './ModulePermissions.vue'
import type { ModuleDetails } from './types'

const { params } = useData()
const module = computed(() => params.value as unknown as ModuleDetails)

const className = computed(() => module.value.type.split('.').at(-1)!)
const variable = computed(() => module.value.name[0].toLowerCase() + module.value.name.slice(1))
const getIt = computed(() => `using Carbon.Base;\nusing Carbon.Modules;\n\nvar ${variable.value} = BaseModule.GetModule<${className.value}>();`)

/** Modules that are always there exist for plugins, so nothing on their page hides from server owners. */
const forDeveloper = computed(() => (module.value.state === 'always' ? undefined : 'for-developer'))

/** Carbon Minimal ships without the assembly these are in. */
const isSeparate = computed(() => module.value.source.includes('/Carbon.Modules/src/'))

const FOLD_FROM = 12

const hasGaps = computed(() => !module.value.inMinimal || module.value.permissions.length > 0 || module.value.oxideHooks.length > 0)

const AUTH = ['anyone', 'moderators and owners', 'owners', 'developers']
type Command = ModuleDetails['commands'][number]
const whereOf = ({ kind, name }: Command) => (kind === 'chat' ? `/${name}` : kind === 'both' ? `/${name} or ${name}` : name)
const whoOf = ({ kind, auth, permission }: Command) => (auth !== undefined ? AUTH[auth] : permission ? permission : kind === 'console' ? undefined : 'whoever has the permission')
</script>

<template>
  <div class="module">
    <h1>{{ module.title }}</h1>
    <p v-if="module.summary"><InlineText :text="module.summary" /></p>
    <p v-if="module.remarks"><InlineText :text="module.remarks" /></p>

    <dl class="facts">
      <div>
        <dt>After install</dt>
        <dd>{{ module.state === 'always' ? 'Always on' : module.state === 'on' ? 'On' : 'Off' }}</dd>
      </div>
      <div>
        <dt>Comes with</dt>
        <dd>{{ module.inMinimal ? 'Every edition' : 'Carbon and Carbon Vanilla' }}</dd>
      </div>
      <div v-if="module.marksModded">
        <dt>Server browser</dt>
        <dd>Lists your server as modded while this is on</dd>
      </div>
    </dl>

    <p v-if="!module.inMinimal" class="for-minimal edition-note">Your edition, Carbon Minimal, doesn’t come with this module.</p>
    <p v-if="!module.worksOnVanilla" class="for-vanilla edition-note">This module does nothing in your edition, Carbon Vanilla. The game never calls it there.</p>

    <section v-if="module.state === 'off'">
      <h2 id="turn-it-on">Turn it on</h2>
      <CommandLine :text="`c.setmodule ${module.name} 1`" />
      <p>Run it in the server console. Carbon answers <code>{{ module.name }} marked enabled.</code></p>
      <p>Then restart the server. A module turned on while the server runs can miss the parts Carbon only sets up at startup. After that first restart you can turn it off and on with <code>0</code> and <code>1</code>.</p>
      <p v-if="module.marksModded">To see everything that keeps your server off the Community list, run <code>c.whymodded</code>.</p>
    </section>
    <section v-else-if="module.state === 'on'">
      <h2 id="turn-it-off">Turn it off</h2>
      <p>It works right after install. If you don’t want it:</p>
      <CommandLine :text="`c.setmodule ${module.name} 0`" />
    </section>

    <slot />

    <section v-if="module.file">
      <h2 id="settings">Settings</h2>
      <p>Change what you need and copy the finished file.</p>
      <ConfigEditor :file="module.file" />
      <p v-if="module.dataPath">What the module remembers between restarts is in <code>{{ module.dataPath }}</code>. You don’t need to touch it.</p>
    </section>

    <section v-if="module.permissions.length">
      <h2 id="permissions">Permissions</h2>
      <p class="for-vanilla edition-note">Carbon Vanilla has no permissions to grant.<template v-if="module.worksOnVanilla"> Server owners can use everything here, other players can’t.</template></p>
      <div class="for-carbon for-minimal">
        <p>Pick who gets it, then copy the command.</p>
        <ModulePermissions :permissions="module.permissions" />
        <p v-if="module.state === 'off'">The permissions exist once the module is on. Before that, Carbon answers <code>Couldn't grant permission - permission does not exist.</code></p>
      </div>
    </section>

    <section v-if="module.commands.length">
      <h2 id="commands">Commands</h2>
      <p>Commands with a slash go in the chat, the others in the console.</p>
      <ul class="rows">
        <li v-for="command in module.commands" :key="command.kind + command.name">
          <code>{{ whereOf(command) }}</code>
          <small v-if="whoOf(command)">{{ whoOf(command) }}</small>
          <p v-if="command.help"><InlineText :text="command.help" /></p>
        </li>
      </ul>
    </section>

    <section v-if="hasGaps">
      <h2 id="editions">In the other editions</h2>
      <ul>
        <li v-if="!module.inMinimal"><strong>Carbon Minimal</strong> doesn’t come with this module.</li>
        <li v-if="!module.worksOnVanilla"><strong>Carbon Vanilla</strong> comes with this module, but it does nothing there. The hooks it needs come with Oxide.</li>
        <li v-if="module.worksOnVanilla && module.permissions.length"><strong>Carbon Vanilla</strong> has no permissions to grant. Server owners have access, nobody else can get it.</li>
        <li v-if="module.worksOnVanilla && module.oxideHooks.length">
          <strong>Carbon Vanilla</strong> has no Oxide hooks. The module listens to
          <template v-for="(hook, index) in module.oxideHooks" :key="hook"
            ><template v-if="index">{{ index === module.oxideHooks.length - 1 ? ' and ' : ', ' }}</template
            ><code>{{ hook }}</code></template
          >, so the parts that need {{ module.oxideHooks.length === 1 ? 'it' : 'them' }} don’t work there.
        </li>
      </ul>
    </section>

    <section :class="forDeveloper">
      <h2 id="in-a-plugin">Use it in your plugin</h2>
      <CodeSample :code="getIt" />
      <p v-if="isSeparate">A plugin that names <code>{{ className }}</code> doesn’t compile on Carbon Minimal. To only check whether the module is on, use <code>BaseModule.FindModule("{{ module.name }}")?.IsEnabled() == true</code>.</p>
      <details v-if="module.api.length" class="members" :open="module.api.length < FOLD_FROM">
        <summary>{{ module.api.length }} public members</summary>
        <MemberItem v-for="(member, index) in module.api" :key="index" :member="member" :links="module.links" :repository="module.repository" :file="module.source.split('#')[0]" />
      </details>
      <p>
        <template v-if="module.typeSlug"
          >Everything on the class: <a :href="`/api/${module.typeSlug}`">{{ className }}</a
          >. </template
        >Its code: <a :href="module.repository + module.source" target="_blank" rel="noopener">source on GitHub</a>.
      </p>
    </section>

    <section v-if="module.calls.length" :class="forDeveloper">
      <h2 id="hooks-it-calls">Hooks your plugin gets from it</h2>
      <ul class="rows">
        <li v-for="hook in module.calls" :key="hook.name">
          <a :href="`/references/hooks/?hook=${hook.name}`" class="plain"
            ><code>{{ hook.name }}</code></a
          >
          <p>{{ hook.summary }}</p>
        </li>
      </ul>
    </section>

    <section v-if="module.hooks.length" :class="forDeveloper">
      <h2 id="hooks-it-uses">Hooks it listens to</h2>
      <p>Your plugin gets the same hooks. If both return something, look here first.</p>
      <ul class="rows">
        <li v-for="hook in module.hooks" :key="hook.name">
          <a :href="`/references/hooks/?hook=${hook.name}`" class="plain"
            ><code>{{ hook.name }}</code></a
          >
          <p>{{ hook.summary }}</p>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.facts {
  display: flex;
  flex-wrap: wrap;
  gap: 14px 40px;
  margin-top: 28px;
  padding: 16px 0;
  border-block: 1px solid var(--line);
}

dt {
  color: var(--faint);
  font-size: 13.5px;
  line-height: 1.5;
}

dd {
  margin: 0;
  font-weight: 560;
}

.edition-note {
  color: var(--warn);
}

.members {
  margin-top: 24px;
}

.members summary {
  margin-bottom: 12px;
  font-weight: 600;
  cursor: pointer;
}

.rows {
  padding: 0;
  list-style: none;
}

.rows li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 2px 20px;
  align-items: baseline;
  margin: 0;
  padding: 10px 0;
  border-top: 1px solid var(--line);
}

.rows code {
  padding: 0;
  background: none;
  font-size: 14px;
  overflow-wrap: anywhere;
}

.rows a:hover {
  color: var(--ember);
}

.rows small {
  color: var(--faint);
  font-size: 13px;
  overflow-wrap: anywhere;
}

.rows p {
  grid-column: 1 / -1;
  margin: 0;
  color: var(--muted);
  font-size: 15px;
  line-height: 1.55;
}
</style>

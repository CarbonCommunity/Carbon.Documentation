<script setup lang="ts">
import { computed } from 'vue'
import { usesPassword, usesRelay, warningsFor, type Target } from './address'
import CopyButton from '../../content/CopyButton.vue'

/** What to look at when a server can't be reached. The browser doesn't say why, so this lists what it can be. */
const props = defineProps<{ saved: Target; reason: string }>()

const port = computed(() => /:(\d+)$/.exec(props.saved.Address)?.[1])
const warnings = computed(() => warningsFor(props.saved))
</script>

<template>
  <section aria-labelledby="help-title">
    <h2 id="help-title">Couldn’t connect {{ usesRelay(saved) ? 'through the relay' : `to ${saved.Address}` }}</h2>
    <p role="alert">{{ reason }}</p>

    <p v-for="warning in warnings" :key="warning" class="warning">{{ warning }}</p>

    <h3>Check these on the server</h3>
    <ol v-if="usesRelay(saved)">
      <li>
        The panel is on, and the relay is too. This prints the server’s ID and whether it is connected:
        <span class="command"><code>c.webpanel.setrelay</code><CopyButton text="c.webpanel.setrelay" /></span>
      </li>
      <li>The ID is the same as the one you typed.</li>
      <li v-if="usesPassword(saved)">The password is the one in <code>carbon/config.webpanel.json</code>. Upper and lower case count. If the owner moved your account to Steam, turn the password off and sign in with that.</li>
      <li v-else>Carbon is up to date. Older ones only take a password, which you can enter below the address.</li>
      <li>The server can open connections to <code>panel.carbon-relay.workers.dev</code> on port 443.</li>
      <li>Carbon is new enough to have the relay. If it doesn’t know the command above, update it.</li>
    </ol>
    <ol v-else-if="saved.Bridge">
      <li>
        The panel is running. This prints <code>True</code> in the server console:
        <span class="command"><code>c.webpanel.connected</code><CopyButton text="c.webpanel.connected" /></span>
      </li>
      <li>
        Port {{ port ?? '28507' }} is the Bridge port, not the WebRCON or the game port. If it isn’t:
        <span class="command"><code>c.webpanel.setport {{ port ?? '28507' }}</code><CopyButton :text="`c.webpanel.setport ${port ?? '28507'}`" /></span>
      </li>
      <li>The port is open for TCP in the firewall and at your host.</li>
      <li v-if="usesPassword(saved)">The password is the one in <code>carbon/config.webpanel.json</code>. Upper and lower case count. If the owner moved your account to Steam, turn the password off and sign in with that.</li>
      <li v-else>Carbon is up to date. Older ones only take a password, which you can enter below the address.</li>
    </ol>
    <ol v-else>
      <li>The server starts with <code>+rcon.web 1</code> and a <code>+rcon.password</code>.</li>
      <li>Port {{ port ?? '28016' }} is the one in <code>+rcon.port</code>, not the game port.</li>
      <li>The port is open for TCP in the firewall and at your host.</li>
      <li>The password is right. Rust blocks an address for a while after several wrong ones.</li>
    </ol>
    <div v-if="$slots.default" class="actions"><slot /></div>
  </section>
</template>

<style scoped>
section {
  max-width: 620px;
  margin: 0 auto;
  padding: 40px 20px;
}

h2 {
  font-size: 21px;
  overflow-wrap: anywhere;
}

h3 {
  margin-top: 24px;
  font-size: 15px;
}

p {
  margin-top: 8px;
  color: var(--muted);
}

.warning {
  padding-left: 14px;
  border-left: 2px solid var(--warn);
  color: var(--text);
}

ol {
  display: grid;
  gap: 10px;
  margin-top: 10px;
  padding-left: 20px;
  color: var(--muted);
}

li::marker {
  color: var(--faint);
}

code {
  color: var(--text);
  font-size: 13.5px;
}

.command {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 6px;
  padding: 2px 4px 2px 12px;
  border-radius: var(--radius);
  background: var(--bg-sunken);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 24px;
}
</style>

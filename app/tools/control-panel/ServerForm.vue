<script setup lang="ts">
import { Eye, EyeOff } from '@lucide/vue'
import { computed, ref } from 'vue'
import { usesRelay, warningsFor, type Target } from './address'

/** Address of a server, and a password for accounts that still have one. */
const model = defineModel<Target & { AutoConnect: boolean }>({ required: true })
/** Set where the page already asks if it goes through the relay. */
defineProps<{ isReachPicked?: boolean }>()
const isVisible = ref(false)
/** Only accounts from before signing in with Steam have one on Bridge, so it's out of the way there. */
const hasPassword = ref(model.value.Bridge && model.value.Password !== '')

function togglePassword() {
  hasPassword.value = !hasPassword.value
  if (!hasPassword.value) model.value.Password = ''
}
const warnings = computed(() => warningsFor(model.value))
</script>

<template>
  <div class="fields">
    <div v-if="model.Bridge && !isReachPicked" class="segments" role="group" aria-label="How to reach it">
      <button type="button" :aria-pressed="model.Relay" @click="model.Relay = true">Through the relay</button>
      <button type="button" :aria-pressed="!model.Relay" @click="model.Relay = false">Directly</button>
    </div>
    <label v-if="usesRelay(model)" class="labeled">
      Server ID
      <input v-model.trim="model.Address" class="field" required placeholder="32 letters and digits" autocomplete="off" autocapitalize="off" spellcheck="false" />
    </label>
    <label v-else class="labeled">
      IP and port
      <input v-model.trim="model.Address" class="field" required :placeholder="model.Bridge ? '1.2.3.4:28507' : '1.2.3.4:28016'" autocomplete="off" autocapitalize="off" spellcheck="false" />
    </label>
    <label v-if="model.Bridge" class="check"
      ><input type="checkbox" :checked="hasPassword" @change="togglePassword" />
      <span>Use a password instead of Steam<small>For accounts that still have one, and for servers with an older Carbon.</small></span></label
    >
    <div v-if="!model.Bridge || hasPassword" class="labeled">
      <label for="server-password">{{ model.Bridge ? 'Password' : 'WebRCON password' }}</label>
      <span class="secret">
        <input id="server-password" v-model="model.Password" class="field" required :type="isVisible ? 'text' : 'password'" autocomplete="off" />
        <button type="button" class="button small" :aria-pressed="isVisible" @click="isVisible = !isVisible"><EyeOff v-if="isVisible" :size="15" /><Eye v-else :size="15" /> {{ isVisible ? 'Hide' : 'Show' }}</button>
      </span>
    </div>
    <label class="check"><input v-model="model.AutoConnect" type="checkbox" /> <span>Connect when this page opens</span></label>
    <label v-if="!usesRelay(model)" class="check"
      ><input v-model="model.Secure" type="checkbox" />
      <span>Connect with wss<small>Only works when the server is behind a proxy with a certificate. Carbon itself doesn’t have one.</small></span></label
    >
    <p v-for="warning in warnings" :key="warning" class="warning" role="status">{{ warning }}</p>
  </div>
</template>

<style scoped>
.fields {
  display: grid;
  gap: 14px;
}

.secret {
  display: flex;
  gap: 8px;
}

.secret .button {
  flex: none;
  min-height: 34px;
}

small {
  display: block;
  color: var(--muted);
  font-size: 13.5px;
}

.warning {
  padding-left: 14px;
  border-left: 2px solid var(--warn);
  font-size: 14.5px;
}
</style>

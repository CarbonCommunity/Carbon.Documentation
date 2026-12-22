<script setup lang="ts">
import { Eye, EyeOff } from '@lucide/vue'
import { computed, ref } from 'vue'
import { warningsFor, type Target } from './address'

/** Address and password of a server. */
const model = defineModel<Target & { AutoConnect: boolean }>({ required: true })
const isVisible = ref(false)
const warnings = computed(() => warningsFor(model.value))
</script>

<template>
  <div class="fields">
    <label class="labeled">
      Address and port
      <input v-model.trim="model.Address" class="field" required :placeholder="model.Bridge ? '1.2.3.4:28507' : '1.2.3.4:28016'" autocomplete="off" autocapitalize="off" spellcheck="false" />
    </label>
    <div class="labeled">
      <label for="server-password">{{ model.Bridge ? 'Password of your panel account' : 'WebRCON password' }}</label>
      <span class="secret">
        <input id="server-password" v-model="model.Password" class="field" required :type="isVisible ? 'text' : 'password'" autocomplete="off" />
        <button type="button" class="button small" :aria-pressed="isVisible" @click="isVisible = !isVisible"><EyeOff v-if="isVisible" :size="15" /><Eye v-else :size="15" /> {{ isVisible ? 'Hide' : 'Show' }}</button>
      </span>
    </div>
    <label class="check"><input v-model="model.AutoConnect" type="checkbox" /> <span>Connect when this page opens</span></label>
    <label class="check"
      ><input v-model="model.Secure" type="checkbox" />
      <span>Use an encrypted connection (wss)<small>Only works when the server is behind a proxy with TLS. Carbon itself doesn’t have it.</small></span></label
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

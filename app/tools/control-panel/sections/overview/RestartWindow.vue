<script setup lang="ts">
import { ref } from 'vue'
import { plural, quote } from '../../format'
import { usePanel } from '../../panel'
import { messageOf, toast } from '../../toasts'
import Modal from '../../ui/Modal.vue'

/** Asks when to restart and why. */
const emit = defineEmits<{ close: [] }>()
const { session } = usePanel()

const MINUTES = [1, 5, 10, 15, 30, 60]
const minutes = ref(5)
const reason = ref('')

function start() {
  try {
    session.run(`restart ${minutes.value * 60}${reason.value.trim() ? ` ${quote(reason.value)}` : ''}`)
    toast('info', minutes.value ? `Asked the server to restart in ${plural(minutes.value, 'minute')}` : 'Asked the server to restart now')
    emit('close')
  } catch (error) {
    toast('bad', `The command wasn’t sent. ${messageOf(error)}`)
  }
}
</script>

<template>
  <Modal title="Restart the server" @close="emit('close')">
    <form @submit.prevent="start">
      <div class="labeled">
        <span id="when">Minutes until then</span>
        <div class="segments" role="group" aria-labelledby="when">
          <button type="button" :aria-pressed="minutes === 0" @click="minutes = 0">Now</button>
          <button v-for="x in MINUTES" :key="x" type="button" :aria-pressed="minutes === x" @click="minutes = x">{{ x }}</button>
        </div>
      </div>
      <label class="labeled">Reason, shown to the players<input v-model="reason" class="field" maxlength="120" placeholder="Update" autocomplete="off" /></label>
      <p class="muted">
        <template v-if="minutes">Players see a countdown, which you can stop. </template>At the end everyone is kicked, the world is saved and the server shuts down. It only comes back if your host or start script starts it again.
      </p>
      <div class="actions">
        <button type="button" class="button quiet" @click="emit('close')">Cancel</button>
        <button type="submit" class="button danger">{{ minutes ? 'Start the countdown' : 'Restart now' }}</button>
      </div>
    </form>
  </Modal>
</template>

<style scoped>
form {
  display: grid;
  gap: 12px;
}

.segments {
  justify-self: start;
}

.actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}
</style>

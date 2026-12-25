<script setup lang="ts">
import { Power, Save, Sun } from '@lucide/vue'
import { ref } from 'vue'
import { usePanel } from '../../panel'
import { change, messageOf, toast } from '../../toasts'
import RestartWindow from './RestartWindow.vue'

/** What an owner does often, as buttons. All of them are console commands. */
defineProps<{ isRestarting: boolean }>()
const { session, can } = usePanel()

const MORNING = 9
const isSaving = ref(false)
const isAsking = ref(false)

async function save() {
  const write = () => session.run('server.save')
  if (!can('console_view')) return tell(write, 'Asked the server to save')
  const last = session.logs.value.at(-1)?.id ?? -1
  isSaving.value = true
  await change({
    write,
    check: async () => session.logs.value.some((x) => x.id > last && x.message.includes('Saving complete')),
    done: 'The world is saved',
    failed: 'The server didn’t say that it saved. Look in the console.',
  })
  isSaving.value = false
}

function tell(write: () => void, done: string) {
  try {
    write()
    toast('info', done)
  } catch (error) {
    toast('bad', `The command wasn’t sent. ${messageOf(error)}`)
  }
}

function makeDay() {
  tell(() => session.run(`env.time ${MORNING}`), `Set the time in the game to ${MORNING}:00`)
  void session.refreshInfo().catch(() => {})
}
</script>

<template>
  <div class="actions" role="group" aria-label="Actions">
    <button type="button" class="button small" :disabled="isSaving" title="server.save" @click="save"><Save :size="14" />{{ isSaving ? 'Saving' : 'Save the world' }}</button>
    <button type="button" class="button small" :title="`env.time ${MORNING}`" @click="makeDay"><Sun :size="14" />Make it day</button>
    <button v-if="!isRestarting" type="button" class="button small" title="restart" @click="isAsking = true"><Power :size="14" />Restart</button>
    <RestartWindow v-if="isAsking" @close="isAsking = false" />
  </div>
</template>

<style scoped>
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
</style>

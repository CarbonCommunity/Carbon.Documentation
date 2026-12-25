<script setup lang="ts">
import { computed, ref } from 'vue'
import { useServers } from '../server/servers'
import { plural } from './format'
import { messageOf, toast } from './toasts'
import Modal from './ui/Modal.vue'

/** Moves the server list between browsers as text. The format is the one the panel saves in. */
const props = defineProps<{ isImport: boolean }>()
const emit = defineEmits<{ close: [] }>()
const { list, importText, exportText } = useServers()

const text = ref('')
const problem = ref('')
const hasPasswords = ref(false)
const count = computed(() => list.filter((x) => !x.isDemo).length)

async function readFile(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (file) text.value = await file.text()
}

async function submit() {
  problem.value = ''
  try {
    if (props.isImport) {
      const added = importText(text.value)
      toast(added ? 'good' : 'info', added ? `Added ${plural(added, 'server')}` : 'All of these are in your list already')
    } else {
      await navigator.clipboard.writeText(exportText(hasPasswords.value))
      toast('good', `Copied ${plural(count.value, 'server')}`)
    }
    emit('close')
  } catch (error) {
    problem.value = props.isImport ? 'That isn’t a server list. Paste the text that Export gave you.' : `The browser didn’t allow copying. ${messageOf(error)}`
  }
}
</script>

<template>
  <Modal :title="isImport ? 'Import servers' : 'Export servers'" @close="emit('close')">
    <form @submit.prevent="submit">
      <template v-if="isImport">
        <p class="muted">Paste what Export copied. Servers you already have are skipped.</p>
        <label class="labeled">
          Server list
          <textarea v-model="text" class="field mono" rows="6" required spellcheck="false" />
        </label>
        <label class="labeled">Or open a file<input type="file" accept=".json,.txt" @change="readFile" /></label>
      </template>
      <template v-else>
        <p class="muted">Copies {{ plural(count, 'server') }} as text, to import in another browser. You sign in with Steam again there.</p>
        <label class="check"
          ><input v-model="hasPasswords" type="checkbox" />
          <span>Include WebRCON passwords<small class="small-text">They’re copied as plain text. Anyone who gets it controls your servers.</small></span></label
        >
      </template>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <button type="submit" class="button primary">{{ isImport ? 'Import' : 'Copy' }}</button>
    </form>
  </Modal>
</template>

<style scoped>
form {
  display: grid;
  gap: 12px;
}

small {
  display: block;
}

.button {
  justify-self: end;
}

.problem {
  color: var(--bad);
}
</style>

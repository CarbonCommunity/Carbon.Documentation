<script setup lang="ts">
/** Turns a hook name into the number Carbon calls it by: the first four bytes of the name's MD5, read as a little-endian uint. */
import { computed, ref } from 'vue'
import CopyButton from './CopyButton.vue'

const name = ref('OnChairComfort')

const SHIFTS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21]

function md5Start(text: string) {
  const bytes = [...new TextEncoder().encode(text)]
  const bits = bytes.length * 8
  bytes.push(0x80)
  while (bytes.length % 64 !== 56) bytes.push(0)
  for (let i = 0; i < 8; i++) bytes.push(i < 4 ? (bits >>> (8 * i)) & 255 : 0)

  const state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476]
  for (let block = 0; block < bytes.length; block += 64) {
    const word = (i: number) => bytes[block + i * 4] | (bytes[block + i * 4 + 1] << 8) | (bytes[block + i * 4 + 2] << 16) | (bytes[block + i * 4 + 3] << 24)
    let [a, b, c, d] = state
    for (let i = 0; i < 64; i++) {
      const round = i >> 4
      const mix = [(b & c) | (~b & d), (d & b) | (~d & c), b ^ c ^ d, c ^ (b | ~d)][round]
      const index = [i, 5 * i + 1, 3 * i + 5, 7 * i][round] % 16
      const sum = (a + mix + word(index) + Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32)) | 0
      const shift = SHIFTS[round * 4 + (i % 4)]
      ;[a, d, c, b] = [d, c, b, (b + ((sum << shift) | (sum >>> (32 - shift)))) | 0]
    }
    ;[a, b, c, d].forEach((x, i) => (state[i] = (state[i] + x) | 0))
  }
  return state[0] >>> 0
}

const id = computed(() => (name.value.trim() ? md5Start(name.value.trim()) : 0))
const line = computed(() => `HookCaller.CallStaticHook(${id.value}, __instance)`)
</script>

<template>
  <div class="hook-id">
    <label>
      Hook name
      <input v-model="name" class="field" spellcheck="false" autocomplete="off" />
    </label>
    <output>
      <span class="sr-only">Its number is </span><strong>{{ id }}</strong>
      <code>{{ line }}</code>
      <CopyButton :text="line" />
    </output>
  </div>
</template>

<style scoped>
.hook-id {
  display: grid;
  gap: 14px;
  margin: 24px 0;
  padding: 20px;
  border: 1px solid var(--line);
  border-radius: var(--radius-large);
  background: var(--panel);
  box-shadow: var(--lift);
}

label {
  display: grid;
  gap: 6px;
  color: var(--muted);
  font-size: 14px;
}

.field {
  max-width: 340px;
  font-family: var(--mono);
}

output {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 18px;
}

strong {
  min-width: 11ch;
  color: var(--ember);
  font-size: 22px;
  font-variant-numeric: tabular-nums;
}

code {
  overflow-wrap: anywhere;
}
</style>

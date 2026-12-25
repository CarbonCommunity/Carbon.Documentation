<script setup lang="ts">
import { useTemplateRef } from 'vue'
import { compareValues } from '../lib/sort'

/** A table from Markdown. Its headings are buttons: up, down, and back to how it was written. */
const table = useTemplateRef('table')
let written: HTMLTableRowElement[] | undefined

function press(event: MouseEvent) {
  const head = (event.target as Element).closest('.sort')?.closest('th')
  const body = table.value?.tBodies[0]
  if (!head || !body) return
  written ??= [...body.rows]
  const before = head.getAttribute('aria-sort')
  const next = before === 'ascending' ? 'descending' : before === 'descending' ? 'none' : 'ascending'
  for (const x of head.parentElement!.children) x.removeAttribute('aria-sort')
  if (next === 'none') return body.append(...written)
  head.setAttribute('aria-sort', next)
  const textOf = (row: HTMLTableRowElement) => row.cells[head.cellIndex]?.textContent.trim()
  body.append(...[...written].sort((a, b) => compareValues(textOf(a), textOf(b), next === 'descending')))
}
</script>

<template>
  <table ref="table" @click="press"><slot /></table>
</template>

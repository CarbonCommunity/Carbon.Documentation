import { computed, ref, shallowRef, watch } from 'vue'
import type { Editor } from '../editor'
import { checkMap, type Finding } from './checks'

/** For so long the check may hold up the page, before it lets it draw (ms). */
const SLICE = 5

const LEVELS = { bad: 0, warn: 1, info: 2 }
const STOPPED = Symbol('stopped')

/** Runs the check of the map in small slices beside everything else, and keeps what it found. */
export class MapCheck {
  readonly findings = shallowRef<Finding[] | null>(null)
  readonly progress = shallowRef<{ text: string; part: number } | null>(null)
  /** The map changed since. */
  readonly isOld = ref(false)
  readonly problem = ref('')
  readonly bad = computed(() => this.findings.value?.filter((x) => x.level === 'bad').length ?? 0)
  readonly warnings = computed(() => this.findings.value?.filter((x) => x.level === 'warn').length ?? 0)
  private run = 0
  private stopListening = () => {}

  constructor(private readonly editor: Editor) {
    watch(editor.document, (document) => {
      this.run++
      this.findings.value = this.progress.value = null
      this.isOld.value = false
      this.stopListening()
      const note = () => (this.isOld.value = true)
      this.stopListening = document?.listen({ onItems: note, onGrid: note }) ?? (() => {})
    }, { immediate: true })
  }

  async start() {
    const { editor } = this
    const document = editor.document.value
    if (!document) return
    const run = ++this.run
    const found: Finding[] = []
    this.isOld.value = false
    this.problem.value = ''
    this.progress.value = { text: 'Looking at the map', part: 0 }
    let until = performance.now() + SLICE
    const breathe = () => {
      if (run !== this.run) throw STOPPED
      if (performance.now() < until) return
      return new Promise<void>((resolve) => setTimeout(() => {
        until = performance.now() + SLICE
        resolve()
      }))
    }
    try {
      await checkMap({ document, prefabs: editor.prefabs, client: editor.client.value, breathe, onFinding: (x) => found.push(x), onPart: (text, part) => (this.progress.value = { text, part }) })
    } catch (ex) {
      if (ex === STOPPED || run !== this.run) return
      this.problem.value = `The check stopped early. ${(ex as Error).message}`
    }
    if (run !== this.run) return
    this.progress.value = null
    this.findings.value = found.sort((a, b) => Number(!!b.isFirst) - Number(!!a.isFirst) || LEVELS[a.level] - LEVELS[b.level])
  }

  /** Does what a finding offers, then looks again whether that was all. */
  async fix({ fix }: Finding) {
    this.problem.value = ''
    try {
      await fix?.run()
    } catch (ex) {
      this.problem.value = (ex as Error).message
      return
    }
    await this.start()
  }

  /** For when a map is saved. What was found last still counts as long as nothing changed. */
  glance() {
    if (!this.progress.value && (!this.findings.value || this.isOld.value)) void this.start()
  }

  dispose() {
    this.run++
    this.stopListening()
  }
}

import { ref, shallowRef, watch } from 'vue'
import { emptyPlan, readPlan, type WorldPlan } from '../generate/plan'
import { keep, kept } from './storage'

/** The rules for the next new map, and those somebody kept under a name. */
export interface NamedPlan {
  name: string
  plan: WorldPlan
}

const CURRENT = 'world-plan'
const NAMED = 'world-plans'
export const plan = ref<WorldPlan>(emptyPlan())
export const plans = shallowRef<NamedPlan[]>([])
let reading: Promise<void> | null = null

const plain = (x: WorldPlan): WorldPlan => JSON.parse(JSON.stringify(x))

export const readPlans = () => (reading ??= (async () => {
  const [now, named] = await Promise.all([kept(CURRENT).catch(() => null), kept<NamedPlan[]>(NAMED).catch(() => null)])
  if (now) plan.value = readPlan(now)
  plans.value = (named ?? []).map((x) => ({ name: x.name, plan: readPlan(x.plan) }))
  watch(plan, (next, _old, stop) => {
    const timer = setTimeout(() => void keep(CURRENT, plain(next)).catch(() => {}), 200)
    stop(() => clearTimeout(timer))
  }, { deep: true })
})())

const set = (list: NamedPlan[]) => {
  plans.value = list.sort((a, b) => a.name.localeCompare(b.name))
  void keep(NAMED, list).catch(() => {})
}
export const usePlan = (next: WorldPlan) => (plan.value = plain(next))
export const keepPlan = (name: string) => set([...plans.value.filter((x) => x.name !== name), { name, plan: plain(plan.value) }])
export const dropPlan = (name: string) => set(plans.value.filter((x) => x.name !== name))

export const planToFile = () => JSON.stringify({ type: 'carbon-map-rules', version: 1, ...plan.value }, null, 1)
export function planFromFile(text: string) {
  let file: { type?: string } | null
  try {
    file = JSON.parse(text)
  } catch {
    file = null
  }
  if (file?.type !== 'carbon-map-rules') throw new Error('That file has no rules from this editor in it.')
  usePlan(readPlan(file))
}

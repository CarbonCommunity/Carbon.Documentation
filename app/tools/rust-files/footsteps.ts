import type { AssetFile, AssetObject, AssetSource } from './asset-source'
import { type EffectSound, readDefinition, readEffect } from './effect'

/** What people walk on, by the names the game has for it. */
export const GROUNDS = ['dirt', 'snow', 'sand', 'rock', 'grass', 'forest', 'stones', 'gravel', 'concrete', 'metal', 'wood', 'cloth', 'water'] as const
export type Ground = (typeof GROUNDS)[number]
export const SHOES = ['barefoot', 'boots', 'rubberboots', 'burlap', 'hide'] as const
export type Shoes = (typeof SHOES)[number]

/** A step while crouching, walking and running, and coming down after a jump. */
export type Step = 'light' | 'medium' | 'hard' | 'land'
export type Footsteps = Partial<Record<Ground, Record<Step, EffectSound[]>>>

const FOLDER = 'assets/bundled/prefabs/fx/impacts/'
/** These don't go by the name of the ground. */
const STEPS: Partial<Record<Ground, string>> = { snow: 'human_footstep_snow', water: 'boot_footstep_water' }

/** What steps sound like in these shoes. */
export async function readFootsteps(db: AssetSource, prefabRoot: (path: string) => Promise<{ file: AssetFile; root: AssetObject } | null>, shoes: string): Promise<Footsteps> {
  const out: Footsteps = {}
  await Promise.all(
    GROUNDS.map(async (ground) => {
      const step = await prefabRoot(`${FOLDER}footstep/${shoes}/${ground}/${STEPS[ground] ?? `footstep-${ground}`}.prefab`).catch(() => null)
      const land = await landingOn(ground).catch(() => null)
      const sounds = step ? await soundsOf(step) : null
      if (sounds) out[ground] = { ...sounds, land: land?.sounds ?? sounds.hard }
    })
  )
  return out

  async function landingOn(ground: Ground) {
    const folder = `${FOLDER}jump-land/${shoes}/${ground}/`
    // Boots land on gravel and stones the way they do on concrete.
    for (const name of ground === 'water' ? ['jump_land_water'] : [`jump-land-${ground}`, 'jump-land-concrete']) {
      const found = await prefabRoot(`${folder}${name}.prefab`).catch(() => null)
      if (found) return readEffect(db, found.file, found.root)
    }
    return null
  }

  async function soundsOf({ file, root }: { file: AssetFile; root: AssetObject }) {
    const transform = await file.read(root)
    const owner = await db.resolve(file, transform.m_GameObject)
    for (const { component } of owner ? (await owner.file.read(owner.info)).m_Component : []) {
      const script = await db.resolve(owner!.file, component)
      if (!script || (await db.scriptName(script.file, script.info).catch(() => '')) !== 'FootstepSound') continue
      const data = await script.file.read(script.info)
      const read = async (pointer: any) => {
        const definition = pointer && (await db.resolve(script.file, pointer))
        const sound = definition && (await readDefinition(db, definition))
        return sound ? [sound] : []
      }
      return { light: await read(data.lightSound), medium: await read(data.medSound), hard: await read(data.hardSound) }
    }
    return null
  }
}

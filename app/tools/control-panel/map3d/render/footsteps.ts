import * as THREE from 'three'
import type { AssetClient } from '../../../rust-files/client'
import { type Footsteps as Sounds, type Ground, GROUNDS, type Shoes, type Step } from '../../../rust-files/footsteps'
import type { Movement } from './player-motion'
import { SpatialSounds } from './spatial-sounds'

/** Feet are this far apart (m). */
const APART = 0.24
/** Water deeper than this is heard (m). */
const WET = 0.06
/** In the order of the layers of the ground. */
const LAYERS: Ground[] = ['dirt', 'snow', 'sand', 'rock', 'grass', 'forest', 'stones', 'gravel']
/** What of all that people wear is on their feet. */
const WORN: [name: RegExp, shoes: Shoes][] = [[/^boots\.frog/, 'rubberboots'], [/^burlap\.shoes/, 'burlap'], [/hide\.boots/, 'hide'], [/shoes|boots|suit/, 'boots']]
/** The game's names for what things are made of, as far as they aren't those of the sounds. */
const MADE_OF: [name: RegExp, ground: Ground][] = [[/ore|rock|stone wall/, 'rock'], [/carpet|cloth|fabric/, 'cloth'], [/wood|log|tree/, 'wood'], [/metal|steel|grate/, 'metal']]

export const shoesOf = (clothing: readonly string[]) => WORN.find(([name]) => clothing.some((x) => name.test(x)))?.[1] ?? 'barefoot'

/** What the feet are on: the layer of the land that is there the most, or what a thing is made of. */
export function groundOf(material: string | null, splatAt: (layer: number) => number): Ground {
  if (material !== null) {
    const name = material.toLowerCase()
    return GROUNDS.find((x) => name === x) ?? MADE_OF.find(([word]) => word.test(name))?.[1] ?? GROUNDS.find((x) => name.includes(x)) ?? 'concrete'
  }
  let best = 0
  for (let i = 1; i < LAYERS.length; i++) if (splatAt(1 << i) > splatAt(1 << best)) best = i
  return LAYERS[best]
}

/** The steps of who walks, as the game has them for their shoes and the ground. */
export class Footsteps {
  private readonly sounds: SpatialSounds
  private readonly known = new Map<Shoes, Promise<Sounds>>()
  private readonly at = new THREE.Vector3()

  constructor(
    private readonly client: AssetClient,
    private readonly shoes: () => Shoes,
    private readonly ground: (move: Movement) => { ground: Ground; depth: number }
  ) {
    this.sounds = new SpatialSounds(client)
    this.sounds.wake()
    void this.load()
  }

  private load() {
    const shoes = this.shoes()
    let pending = this.known.get(shoes)
    if (!pending) {
      pending = this.client.footsteps(shoes).catch(() => ({}))
      this.known.set(shoes, pending)
    }
    return pending
  }

  listen(camera: THREE.Camera) {
    this.sounds.listen(camera)
  }

  step(isLeft: boolean, move: Movement) {
    const side = isLeft ? -APART / 2 : APART / 2
    this.at.set(move.x + Math.cos(move.yaw) * side, move.y, move.z - Math.sin(move.yaw) * side)
    this.play(move.isDucking ? 'light' : Math.hypot(move.vx, move.vz) > 3.5 ? 'hard' : 'medium', move)
  }

  land(move: Movement) {
    this.at.set(move.x, move.y, move.z)
    this.play('land', move)
  }

  private play(step: Step, move: Movement) {
    const { ground, depth } = this.ground(move)
    const at = this.at.clone()
    void this.load().then((sounds) => {
      const found = sounds[depth > WET ? 'water' : ground] ?? sounds.concrete
      if (found) this.sounds.play(found[step], at)
    })
  }

  dispose() {
    this.sounds.dispose()
  }
}

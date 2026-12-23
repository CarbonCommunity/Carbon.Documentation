import * as THREE from 'three'
import { fitClip, pathsOfRig } from '../animations'
import type { ClipData, ClipTrack } from '../unity/clip'
import type { RigNode } from '../unity/scene-extract'

const from = new THREE.Quaternion()
const to = new THREE.Quaternion()

/** The objects of a prefab, for clips to move. */
export class Rig {
  readonly bones: THREE.Bone[]
  private readonly paths: Map<number, number>[]
  private clip: ClipData | null = null
  private tracks: { bone: THREE.Bone; track: ClipTrack }[] = []

  constructor(
    private readonly nodes: RigNode[],
    parent: THREE.Object3D
  ) {
    this.paths = pathsOfRig(nodes)
    this.bones = nodes.map(() => new THREE.Bone())
    nodes.forEach((x, i) => (x.parent < 0 ? parent : this.bones[x.parent]).add(this.bones[i]))
    this.rest()
  }

  /** Back to how the prefab has them. */
  private rest() {
    this.nodes.forEach(({ position, rotation, scale }, i) => {
      const bone = this.bones[i]
      bone.position.fromArray(position)
      bone.quaternion.fromArray(rotation)
      bone.scale.fromArray(scale)
    })
  }

  /** Null puts everything back. `below` is what the animator is on. False when the clip is about other bones. */
  use(clip: ClipData | null, below = ''): boolean {
    this.rest()
    this.clip = clip
    this.tracks = []
    if (!clip) {
      return true
    }
    const { root } = fitClip(this.paths, clip, Math.max(0, this.nodes.findIndex((x) => x.path === below)))
    for (const track of clip.tracks) {
      const node = this.paths[root]?.get(track.path)
      // The object itself stays where it is, or some things would walk out of the picture.
      if (node !== undefined && !(node === root && track.kind === 'position')) {
        this.tracks.push({ bone: this.bones[node], track })
      }
    }
    return this.tracks.length > 0
  }

  pose(time: number) {
    if (!this.clip) {
      return
    }
    const { duration, samples } = this.clip
    const at = duration > 0 ? Math.min(Math.max(time / duration, 0), 1) * (samples - 1) : 0
    const first = Math.min(Math.floor(at), samples - 2)
    const part = at - first
    for (const { bone, track } of this.tracks) {
      const { kind, values } = track
      if (kind === 'rotation') {
        from.fromArray(values, first * 4)
        to.fromArray(values, first * 4 + 4)
        bone.quaternion.copy(from).slerp(to, part).normalize()
      } else {
        const i = first * 3
        bone[kind].set(values[i] + (values[i + 3] - values[i]) * part, values[i + 1] + (values[i + 4] - values[i + 1]) * part, values[i + 2] + (values[i + 5] - values[i + 2]) * part)
      }
    }
  }
}

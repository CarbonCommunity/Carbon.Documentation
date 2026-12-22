/** UnityEngine.Random, for things the game derives from a seed. Gives the same numbers as the engine. */
export class UnityRandom {
  private readonly state: Uint32Array

  constructor(seed: number) {
    const state = new Uint32Array(4)
    state[0] = seed
    for (let i = 1; i < 4; i++) {
      state[i] = Math.imul(state[i - 1], 1812433253) + 1
    }
    this.state = state
  }

  /** Random.Range(0f, 1f), which counts down from the end. */
  next() {
    const s = this.state
    const t = s[0] ^ (s[0] << 11)
    s[0] = s[1]
    s[1] = s[2]
    s[2] = s[3]
    s[3] = s[3] ^ (s[3] >>> 19) ^ t ^ (t >>> 8)
    return Math.fround(1 - (s[3] & 0x7fffff) / 0x7fffff)
  }
}

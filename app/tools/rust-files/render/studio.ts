import * as THREE from 'three'

/** What metal reflects: a dim room with a big soft light above and one on each side. */
export function studio(renderer: THREE.WebGLRenderer) {
  const room = new THREE.Scene()
  const box = new THREE.BoxGeometry()
  const add = (color: THREE.ColorRepresentation, strength: number, position: [number, number, number], size: [number, number, number], side: THREE.Side = THREE.FrontSide) => {
    const mesh = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), side }))
    mesh.position.set(...position)
    mesh.scale.set(...size)
    room.add(mesh)
  }
  add(0x8f8b86, 0.8, [0, 0, 0], [12, 12, 12], THREE.BackSide)
  add(0x3a342e, 0.6, [0, -5.5, 0], [11, 0.5, 11])
  add(0xffffff, 7, [0, 5.6, 1], [6, 0.2, 4])
  add(0xffe9d0, 5, [-5.6, 1.5, 2], [0.2, 4, 2.5])
  add(0xcfe0ff, 5, [5.6, 1.5, -1], [0.2, 4, 2.5])
  const generator = new THREE.PMREMGenerator(renderer)
  const target = generator.fromScene(room, 0.03)
  generator.dispose()
  room.traverse((x) => x instanceof THREE.Mesh && x.material.dispose())
  box.dispose()
  return target
}

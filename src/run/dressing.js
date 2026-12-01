// Grime: the train decays as you go forward. dress(grime, rnd) scatters decals for
// a grime level (0 clean .. 3 the worst, TRAIN.moods[].grime): wet stains and
// dropped newspapers on the runner, handprints dragged down the window glass
// (bloody at the end), claw gouges on the end walls, cracked glass, and long
// dark smears on the floor. Each kind is ONE merged mesh rebuilt per wagon, so
// the whole dressing costs at most 7 draw calls.
import { DoubleSide, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { WAGON } from '../config.js'
import { paintCrack, paintHand, paintLitter, paintScratches, paintSmear, paintStain, tex } from './paint.js'

// How many of each kind per grime level.
const AMOUNTS = [
  {},
  { stain: 3, litter: 4 },
  { stain: 5, litter: 6, scratches: 2, hand: 3, crack: 1 },
  { stain: 5, litter: 6, scratches: 4, hand: 2, blood: 3, crack: 2, smear: 3 },
]

export function createDressing(wagon) {
  const L = wagon.length
  const W2 = WAGON.width / 2
  const decal = (map, extra = {}) =>
    new MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...extra })
  const glassDecal = (map, glow) => decal(map, { emissive: glow, emissiveMap: map, roughness: 0.2 })
  const KINDS = {
    stain: { mat: decal(tex(paintStain()), { roughness: 0.25 }), w: 0.9, h: 0.9, where: 'floor' },
    litter: { mat: decal(tex(paintLitter()), { side: DoubleSide }), w: 0.42, h: 0.31, where: 'floor' },
    smear: { mat: decal(tex(paintSmear()), { roughness: 0.3 }), w: 1.8, h: 0.6, where: 'floor' },
    scratches: { mat: decal(tex(paintScratches())), w: 0.32, h: 0.48, where: 'wall' },
    // Prints on glass glow faintly from their own texture so they read against the tunnel.
    hand: { mat: glassDecal(tex(paintHand(false)), '#5a5650'), w: 0.22, h: 0.22, where: 'glass' },
    blood: { mat: glassDecal(tex(paintHand(true)), '#6a1410'), w: 0.23, h: 0.23, where: 'glass' },
    crack: { mat: new MeshBasicMaterial({ map: tex(paintCrack()), transparent: true, depthWrite: false, opacity: 0.85 }), w: 0.42, h: 0.42, where: 'glass' },
  }
  const bays = wagon.windows.filter((w) => !w.door) // the big windows (door leaves slide)
  const meshes = {}
  for (const [k, def] of Object.entries(KINDS)) {
    const m = new Mesh(new PlaneGeometry(0.01, 0.01), def.mat)
    m.visible = false
    m.renderOrder = 3
    m.receiveShadow = k === 'stain' || k === 'litter' || k === 'smear'
    wagon.root.add(m)
    meshes[k] = m
  }

  const mtx = new Matrix4()
  const tmp = new Matrix4()
  let layer = 0
  // A plane placed on a surface. floor: flat on the runner; wall: on an end wall;
  // glass: on the inside of a window.
  function place(def, rnd) {
    const g = new PlaneGeometry(def.w * (0.8 + rnd() * 0.4), def.h * (0.8 + rnd() * 0.4))
    mtx.identity()
    if (def.where === 'floor') {
      layer++
      const x = (rnd() - 0.5) * 1.5
      const z = -L / 2 + 1.2 + rnd() * (L - 3.6) // never right where you board
      mtx.makeTranslation(x, 0.012 + (layer % 12) * 0.0012, z)
      mtx.multiply(tmp.makeRotationY(rnd() * Math.PI * 2)).multiply(tmp.makeRotationX(-Math.PI / 2))
    } else if (def.where === 'wall') {
      const front = rnd() < 0.6
      const x = (rnd() < 0.5 ? -1 : 1) * (0.62 + rnd() * 0.4)
      const y = 0.45 + rnd() * 0.6
      mtx.makeTranslation(x, y, front ? -L / 2 + 0.012 : L / 2 - 0.012)
      mtx.multiply(tmp.makeRotationY(front ? 0 : Math.PI)).multiply(tmp.makeRotationZ((rnd() - 0.5) * 0.5))
    } else {
      const w = bays[Math.floor(rnd() * bays.length)]
      const y = 1.22 + rnd() * 0.45
      mtx.makeTranslation(w.side * (W2 + 0.03), y, w.z + (rnd() - 0.5) * 0.9)
      mtx.multiply(tmp.makeRotationY(-w.side * Math.PI / 2)).multiply(tmp.makeRotationZ((rnd() - 0.5) * 0.6))
    }
    g.applyMatrix4(mtx)
    spots.push({ kind: def.where, x: mtx.elements[12], y: mtx.elements[13], z: mtx.elements[14] })
    return g
  }
  const spots = [] // where the decals went (dev: for looking at them)

  return {
    spots,
    // grime 0..3; rnd: seeded random.
    dress(grime, rnd) {
      layer = 0
      spots.length = 0
      const want = AMOUNTS[Math.max(0, Math.min(3, grime))]
      for (const [k, m] of Object.entries(meshes)) {
        const n = want[k] || 0
        m.geometry.dispose()
        if (!n) {
          m.geometry = new PlaneGeometry(0.01, 0.01)
          m.visible = false
          continue
        }
        const list = []
        for (let i = 0; i < n; i++) list.push(place(KINDS[k], rnd))
        m.geometry = mergeGeometries(list)
        for (const g of list) g.dispose()
        m.visible = true
      }
    },
  }
}

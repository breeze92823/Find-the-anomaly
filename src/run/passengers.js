// Passengers: blocky, faceless riders (after the reference) sitting on the
// benches, plus one standing by a door holding the pole. Each figure is a few
// merged meshes on ONE shared vertex-coloured material (body+legs+lap props,
// head, left arm, right arm, and a held prop), so a full car costs ~60 draw
// calls. Idle life: breathing, swaying with the car, glancing around, phone
// scrolling, page turns, nodding off; it reports small sounds (cough, page,
// tap, sniff) through onSound(kind, worldPos).
// populate(seed, spec) re-dresses the car for each wagon: new seats, poses
// and clothes; some seated riders are monsters (monster.js, each with its
// anomalies), some innocents are decoys with harmless quirks that look a bit
// like tells (glancing at you, twitching, cracking their neck, jiggling a leg,
// nodding to music, coughing). An innocent that is shot flinches and slumps.
// Seats are tracked so a monster can change seats in the dark (moveTo).
import { BoxGeometry, Color, CylinderGeometry, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Vector3 } from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { WAGON } from '../config.js'
import { mulberry32, paintSoftDot } from '../textures.js'
import { RAPIER, addFixed, world as physicsWorld } from '../physics.js'
import { createMonster } from './monster.js'
import { neon } from '../propkit.js'
import { paintNewspaper, paintPages, paintPhone, tex } from './paint.js'

const JACKETS = ['#1a1a1c', '#222224', '#2b2824', '#1d2230', '#2f2b27', '#151515', '#33302c', '#262a26']
const PANTS = ['#141416', '#1c1c1e', '#22201d', '#181b22']
const SHIRTS = ['#d8d6cf', '#c9c4b5', '#a9b2bd', '#d6d0c0']
const TIES = [null, '#5b1b1b', '#1b2a4a', null, '#2a2a2a']

let mats = null
function materials() {
  if (mats) return mats
  mats = {
    body: new MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0 }),
    screen: neon('#cfe4ff', 2.2, { map: tex(paintPhone()) }),
    pages: new MeshStandardMaterial({ map: tex(paintPages()), roughness: 0.85, side: 2 }),
    paper: new MeshStandardMaterial({ map: tex(paintNewspaper()), roughness: 0.9, side: 2 }),
    glow: new MeshBasicMaterial({ color: '#7fb4ff', map: tex(paintSoftDot(64)), transparent: true, opacity: 0.35, depthWrite: false, blending: 2 }),
  }
  return mats
}

// --- Vertex-coloured part builder --------------------------------------------------
const tmpColor = new Color()
function colored(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo
  tmpColor.set(hex).convertSRGBToLinear()
  const n = g.attributes.position.count
  const c = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    c[i * 3] = tmpColor.r
    c[i * 3 + 1] = tmpColor.g
    c[i * 3 + 2] = tmpColor.b
  }
  g.setAttribute('color', new Float32BufferAttribute(c, 3))
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k)
  return g
}
function part(list, geo, hex, x, y, z, rx = 0, ry = 0, rz = 0) {
  const g = colored(geo, hex)
  if (rx) g.rotateX(rx)
  if (ry) g.rotateY(ry)
  if (rz) g.rotateZ(rz)
  g.translate(x, y, z)
  list.push(g)
  return g
}
const merged = (list) => {
  const g = mergeGeometries(list)
  for (const p of list) p.dispose()
  return g
}

// Arm with a baked elbow bend: shoulder at origin, hanging down -Y; the forearm
// is rotated forward by `elbow` (radians) about the elbow.
function armGeometry(jacket, skin, elbow) {
  const list = []
  part(list, new BoxGeometry(0.3, 0.36, 0.3), jacket, 0, -0.16, 0)
  const fore = []
  part(fore, new BoxGeometry(0.29, 0.3, 0.29), jacket, 0, -0.14, 0)
  part(fore, new BoxGeometry(0.27, 0.13, 0.27), skin, 0, -0.34, 0)
  for (const g of fore) {
    g.rotateX(elbow)
    g.translate(0, -0.32, 0)
    list.push(g)
  }
  return merged(list)
}

// Arm poses: shoulder rotation (x forward raise, y inward swing, z), elbow bend.
const POSES = {
  lap: { sx: -0.28, sy: 0.12, sz: 0, elbow: -1.15 },
  phone: { sx: -0.42, sy: 0.38, sz: 0.06, elbow: -1.85 },
  book: { sx: -0.5, sy: 0.28, sz: 0.04, elbow: -1.55 },
  paper: { sx: -0.72, sy: 0.22, sz: 0.1, elbow: -1.2 },
  crossed: { sx: -0.32, sy: 0.65, sz: 0.1, elbow: -1.7 },
  sleep: { sx: -0.2, sy: 0.1, sz: 0, elbow: -1.05 },
}

function buildFigure(rnd, pose, standing = false, opts = {}) {
  const m = materials()
  const jacket = JACKETS[Math.floor(rnd() * JACKETS.length)]
  const pants = rnd() < 0.6 ? jacket : PANTS[Math.floor(rnd() * PANTS.length)]
  const shirt = SHIRTS[Math.floor(rnd() * SHIRTS.length)]
  const tie = TIES[Math.floor(rnd() * TIES.length)]
  const skin = WAGON.colors.skin
  const shoe = '#0e0d0c'

  const root = new Group() // turned to face the aisle
  const sway = new Group() // leans with the car (pivot at seat level)
  root.add(sway)
  const hipY = standing ? 0.95 : 0.66
  const torsoY = standing ? 1.29 : 0.84
  const neckY = torsoY + 0.34

  // --- Body: torso + shirt + legs + shoes (+ lap/floor props), one mesh.
  const body = []
  part(body, new BoxGeometry(0.68, 0.68, 0.34), jacket, 0, torsoY, 0)
  part(body, new BoxGeometry(0.16, 0.28, 0.01), shirt, 0, torsoY + 0.2, 0.172)
  if (tie) part(body, new BoxGeometry(0.05, 0.24, 0.012), tie, 0, torsoY + 0.17, 0.176)
  part(body, new BoxGeometry(0.03, 0.34, 0.012), '#000000', 0.1, torsoY - 0.1, 0.173) // jacket edge
  part(body, new BoxGeometry(0.7, 0.05, 0.36), '#0d0c0b', 0, torsoY - 0.3, 0) // belt line
  if (standing) {
    for (const x of [-0.17, 0.17]) {
      part(body, new BoxGeometry(0.32, 0.8, 0.32), pants, x, 0.55, 0)
      part(body, new BoxGeometry(0.31, 0.13, 0.42), shoe, x, 0.065, 0.05)
    }
  } else {
    for (const x of [-0.17, 0.17]) {
      const spread = x * 0.12
      part(body, new BoxGeometry(0.32, 0.32, 0.44), pants, x + spread, hipY, 0.2)
      if (opts.folded && x > 0) {
        // The Folded Man: from the knee the shin goes UP beside the body, the
        // foot up by the shoulder with its sole to you.
        part(body, new BoxGeometry(0.28, 0.62, 0.28), pants, 0.36, 0.98, 0.4, -0.08, 0, -0.32)
        part(body, new BoxGeometry(0.27, 0.07, 0.27), skin, 0.47, 1.31, 0.38, -0.08, 0, -0.32) // bare ankle
        part(body, new BoxGeometry(0.3, 0.42, 0.13), shoe, 0.55, 1.5, 0.36, -0.08, 0, -0.32)
        part(body, new BoxGeometry(0.27, 0.38, 0.02), '#4a443c', 0.57, 1.5, 0.435, -0.08, 0, -0.32) // the sole
        continue
      }
      part(body, new BoxGeometry(0.3, 0.52, 0.3), pants, x + spread * 1.6, 0.4, 0.4)
      part(body, new BoxGeometry(0.31, 0.13, 0.42), shoe, x + spread * 1.6, 0.065, 0.47)
    }
  }
  if (!standing && pose === 'book') part(body, new BoxGeometry(0.34, 0.03, 0.26), '#3b1f17', 0, 0.86, 0.36, -0.9) // book cover, held up
  if (!standing && pose === 'lap' && rnd() < 0.7) part(body, new BoxGeometry(0.46, 0.3, 0.14), '#2a1c12', 0, 0.98, 0.3) // bag on the lap
  if (!standing && rnd() < 0.3) {
    part(body, new BoxGeometry(0.42, 0.32, 0.12), '#1c1612', 0.5, 0.16, 0.42, 0, 0.2) // briefcase by the feet
    part(body, new BoxGeometry(0.14, 0.04, 0.03), '#5a4a3a', 0.5, 0.34, 0.42, 0, 0.2)
  }
  const bodyMesh = new Mesh(merged(body), m.body)
  sway.add(bodyMesh)

  // --- Head (+ hat / headphones sometimes): pivots at the neck.
  const headList = []
  part(headList, new RoundedBoxGeometry(0.42, 0.4, 0.42, 3, 0.11), skin, 0, 0.21, 0)
  part(headList, new CylinderGeometry(0.1, 0.11, 0.08, 10), skin, 0, -0.02, 0)
  const hat = rnd()
  if (hat < 0.18) {
    part(headList, new CylinderGeometry(0.34, 0.34, 0.025, 18), '#161514', 0, 0.39, 0)
    part(headList, new CylinderGeometry(0.21, 0.23, 0.18, 16), '#1d1b19', 0, 0.48, 0)
    part(headList, new CylinderGeometry(0.232, 0.232, 0.04, 16), '#3a1414', 0, 0.42, 0)
  } else if (hat < 0.3) {
    part(headList, new BoxGeometry(0.05, 0.16, 0.16), '#0e0e0e', 0.23, 0.2, 0)
    part(headList, new BoxGeometry(0.05, 0.16, 0.16), '#0e0e0e', -0.23, 0.2, 0)
    part(headList, new BoxGeometry(0.5, 0.04, 0.06), '#0e0e0e', 0, 0.43, 0)
  }
  const head = new Mesh(merged(headList), m.body)
  head.position.set(0, neckY, 0)
  sway.add(head)

  // --- Arms.
  const p = POSES[standing ? 'lap' : pose]
  const arms = []
  for (const side of [-1, 1]) {
    const standUp = standing && side > 0
    const foldArm = opts.folded && side > 0 && !standing
    const elbow = standUp ? -0.2 : standing ? -0.15 : foldArm ? 0.75 : p.elbow // folded: the elbow bends the wrong way
    const geo = armGeometry(jacket, skin, elbow)
    const arm = new Mesh(geo, m.body)
    arm.userData.elbow = elbow
    arm.position.set(side * 0.49, neckY - 0.06, 0)
    if (standUp) arm.rotation.set(Math.PI - 0.1, 0, side * -0.12) // reaching up to the rail
    else if (standing) arm.rotation.set(-0.08, 0, side * 0.06)
    else if (foldArm) {
      arm.rotation.set(0.1, 0, 0.42) // dangles off the far side of the seat, too long
      arm.scale.set(1, 1.35, 1)
    }
    else arm.rotation.set(p.sx, -side * p.sy, -side * p.sz)
    arm.userData.base = arm.rotation.clone()
    sway.add(arm)
    arms.push(arm)
  }
  // Arms that never move are folded into the body mesh (2 draw calls saved per
  // rider); only the phone thumb's arm stays live.
  const live = []
  const folded = [bodyMesh.geometry]
  arms.forEach((arm, i) => {
    if (opts.monster || (pose === 'phone' && i === 1 && !standing)) return live.push(arm)
    arm.updateMatrix()
    folded.push(arm.geometry.applyMatrix4(arm.matrix))
    sway.remove(arm)
  })
  if (folded.length > 1) bodyMesh.geometry = merged(folded)

  // --- Held prop.
  let prop = null
  let flipPage = null
  if (!standing && pose === 'phone') {
    prop = new Group()
    const phone = new Mesh(colored(new BoxGeometry(0.13, 0.24, 0.02), '#0c0c0e'), m.body)
    const screen = new Mesh(new PlaneGeometry(0.11, 0.21), m.screen)
    screen.position.z = 0.0105
    const glow = new Mesh(new PlaneGeometry(0.42, 0.42), m.glow)
    glow.position.z = 0.04
    prop.add(phone, screen, glow)
    prop.position.set(0, 0.98, 0.42)
    prop.rotation.x = -0.75
    sway.add(prop)
  } else if (!standing && pose === 'book') {
    prop = new Mesh(new PlaneGeometry(0.34, 0.24), m.pages)
    prop.position.set(0, 0.9, 0.38)
    prop.rotation.x = -0.9
    sway.add(prop)
    flipPage = new Mesh(new PlaneGeometry(0.17, 0.24).translate(0.085, 0, 0), m.pages)
    flipPage.position.set(0, 0.905, 0.38)
    flipPage.rotation.set(-0.9, 0, 0, 'XYZ')
    flipPage.visible = false
    sway.add(flipPage)
  } else if (!standing && pose === 'paper') {
    const a = new PlaneGeometry(0.42, 0.56).translate(-0.21, 0, 0).rotateY(0.35)
    const b = new PlaneGeometry(0.42, 0.56).translate(0.21, 0, 0).rotateY(-0.35)
    prop = new Mesh(mergeGeometries([a, b]), m.paper)
    prop.position.set(0, 1.02, 0.56) // held low enough that the face shows above it
    prop.rotation.x = -0.32
    sway.add(prop)
  }

  for (const o of [bodyMesh, head, ...live]) {
    o.castShadow = true
    o.receiveShadow = true
  }
  if (prop) prop.traverse((o) => (o.castShadow = o.isMesh && o.material === m.paper))
  return { root, sway, head, arms: live, prop, flipPage, body: bodyMesh, neckY, life: null }
}

// --- Population ---------------------------------------------------------------------
// onSound(kind, worldPos) for the riders' small noises; onMonster(event, worldPos) for the monster's.
export function createPassengers(wagonRoot, wagon, onSound, onMonster) {
  const O = WAGON.origin
  const list = []
  const colliders = []
  const monsters = []
  const occupied = new Set() // seats in use
  let rnd = mulberry32(2417)
  const POSE_POOL = ['phone', 'phone', 'book', 'paper', 'sleep', 'phone', 'crossed', 'lap', 'sleep', 'phone', 'lap', 'crossed', 'paper', 'book']
  const DECOYS = ['glance', 'twitchy', 'cracker', 'jitter', 'nodder', 'cougher']

  function clear() {
    for (const p of list) {
      p.f.root.removeFromParent()
      p.f.root.traverse((o) => o.isMesh && o.geometry.dispose())
    }
    list.length = 0
    for (const m of monsters) m.dispose()
    monsters.length = 0
    occupied.clear()
    for (const c of colliders) physicsWorld?.removeCollider(c, false)
    colliders.length = 0
  }

  const kneeCollider = (seat) => addFixed(RAPIER.ColliderDesc.cuboid(0.16, 0.35, 0.36), { x: O.x + seat.side * 1.32, y: 0.35, z: O.z + seat.z })
  const seatFree = (s) => !occupied.has(s) && ![...occupied].some((c) => c.side === s.side && Math.abs(c.z - s.z) < 1.3)

  // spec: { riders, monsters: [[anomaly ids], ...], decoys }. Seats `riders`
  // people (no two neighbours unless the car is crowded) plus one standing by a door; the first
  // monsters.length of them (on seats away from the boarding door) are monsters.
  // Deterministic for a seed. Returns the monsters.
  function populate(seed, spec) {
    clear()
    rnd = mulberry32(seed)
    const pool = wagon.seats.slice()
    const chosen = []
    const skipped = []
    while (chosen.length < spec.riders && pool.length) {
      const s = pool.splice(Math.floor(rnd() * pool.length), 1)[0]
      if (chosen.some((c) => c.side === s.side && Math.abs(c.z - s.z) < 1.3)) skipped.push(s)
      else chosen.push(s)
    }
    // A big party's crowded car: neighbours sit side by side once the spaced seats run out.
    while (chosen.length < spec.riders && skipped.length) chosen.push(skipped.splice(Math.floor(rnd() * skipped.length), 1)[0])
    // Monsters sit away from the boarding door (else you find them by bumping into them).
    const far = chosen.map((s, i) => i).filter((i) => chosen[i].z < wagon.length / 2 - 3)
    const monsterSeats = new Map()
    for (const ids of spec.monsters ?? []) {
      const cand = far.filter((i) => !monsterSeats.has(i))
      if (!cand.length) break
      monsterSeats.set(cand[Math.floor(rnd() * cand.length)], ids)
    }
    const innocents = chosen.map((s, i) => i).filter((i) => !monsterSeats.has(i))
    const decoyAt = new Set()
    for (let n = 0; n < (spec.decoys ?? 0) && innocents.length; n++) decoyAt.add(innocents.splice(Math.floor(rnd() * innocents.length), 1)[0])
    chosen.forEach((seat, i) => {
      const pose = POSE_POOL[Math.floor(rnd() * POSE_POOL.length)]
      const ids = monsterSeats.get(i)
      const f = buildFigure(rnd, pose, false, { monster: !!ids })
      f.root.position.set(seat.x, 0, seat.z)
      f.root.rotation.y = seat.side < 0 ? Math.PI / 2 : -Math.PI / 2
      wagonRoot.add(f.root)
      // Knees and feet poke into the aisle: keep the player out of them.
      const life = makeLife(f, pose, rnd, seat.side)
      life.seat = seat
      life.collider = kneeCollider(seat)
      colliders.push(life.collider)
      occupied.add(seat)
      f.life = life
      if (ids) {
        life.monster = createMonster(f, rnd, onMonster, ids)
        monsters.push(life.monster)
      } else if (decoyAt.has(i)) life.decoy = DECOYS[Math.floor(rnd() * DECOYS.length)]
      list.push(life)
    })
    // One rider standing by a side door, holding the pole.
    const doors = wagon.sideDoors.filter((d) => d.z > -wagon.length / 2 + 2)
    const door = doors[Math.floor(rnd() * doors.length)] ?? wagon.sideDoors[0]
    const st = buildFigure(rnd, 'lap', true)
    const sx = door.side * 1.05
    const sz = door.z + (rnd() < 0.5 ? 0.95 : -0.95)
    st.root.position.set(sx, 0, sz)
    st.root.rotation.y = door.side > 0 ? -Math.PI / 2 - 0.5 : Math.PI / 2 + 0.5
    wagonRoot.add(st.root)
    colliders.push(addFixed(RAPIER.ColliderDesc.cylinder(0.85, 0.32), { x: O.x + sx, y: 0.85, z: O.z + sz }))
    const life = makeLife(st, 'stand', rnd, door.side)
    st.life = life
    list.push(life)
    return monsters
  }

  // Moves a seated rider to another free seat 1-6 m closer to `towardZ` (wagon-local z),
  // never nearer than `minGap`. Returns the new seat or null.
  function moveCloser(life, towardZ, minGap = 2.4) {
    const now = life.seat
    const dNow = Math.abs(now.z - towardZ)
    occupied.delete(now)
    const cand = wagon.seats.filter((s) => {
      if (!seatFree(s)) return false
      const d = Math.abs(s.z - towardZ)
      return d >= Math.max(minGap, dNow - 6) && d <= dNow - 1
    })
    const best = cand.length ? cand[Math.floor(rnd() * cand.length)] : null
    if (!best) {
      occupied.add(now)
      return null
    }
    occupied.add(best)
    physicsWorld?.removeCollider(life.collider, false)
    colliders.splice(colliders.indexOf(life.collider), 1)
    life.collider = kneeCollider(best)
    colliders.push(life.collider)
    if (life.monster) life.monster.seat(best)
    else {
      life.f.root.position.set(best.x, 0, best.z)
      life.f.root.rotation.y = best.side < 0 ? Math.PI / 2 : -Math.PI / 2
      life.seat = best
      life.side = best.side
    }
    return best
  }

  const world = new Vector3()
  let time = 0
  return {
    list,
    monsters,
    get monster() {
      return monsters[0] ?? null
    },
    populate,
    clear,
    moveCloser,
    // The lights just came back: decoys do their harmless thing within the reveal window too, so
    // "whoever moved" is never the whole answer.
    stir(within = 0.6) {
      for (const p of list) if (p.decoy && p.quirk <= 0) p.quirkT = Math.random() * within
    },
    // The rider whose figure contains this object (or null).
    owner(o) {
      for (const p of list) for (let q = o; q; q = q.parent) if (q === p.f.root) return p
      return null
    },
    // sway: the car's lateral lean (-1..1); jolt: a short vertical kick from rail joints;
    // ctx: { t, camPos, camFwd, parent, dark, aiming } (decoys glance at camPos; monsters use all).
    update(dt, sway, jolt, ctx) {
      time += dt
      for (const p of list) p.update(dt, time, sway, jolt, ctx)
      if (ctx) for (const m of monsters) m.update(dt, ctx)
    },
  }

  // Per-figure idle behaviour.
  function makeLife(f, pose, r, side) {
    const phase = r() * 10
    const self = {
      f,
      pose,
      side,
      decoy: null, // innocent with a quirk: glance | twitchy | cracker | jitter | nodder | cougher
      quirkT: 4 + r() * 6,
      quirk: 0, // s left of the current quirk move
      still: false, // set by a monster's anomalies: no idle life at all
      fidget: false, // ... restless
      late: false, // ... sways a beat late
      jerk: 0,
      lag: 0,
      lookYaw: 0,
      lookTarget: 0,
      nextLook: 2 + r() * 6,
      nextSound: 6 + r() * 20,
      nextFlip: 6 + r() * 8,
      flip: -1,
      nod: 0,
      frozen: false, // the monster drives the figure (reveal / lunge)
      hurtT: -1, // s since an innocent was shot (-1 = unhurt)
      monster: null,
      seat: null,
      hurt() {
        if (self.hurtT >= 0) return false
        self.hurtT = 0
        return true
      },
      update(dt, t, sway, jolt, ctx) {
        if (self.frozen) return
        const side = self.side
        if (self.hurtT >= 0) {
          // Shot: a hard flinch back, then slumps forward and stays down.
          self.hurtT += dt
          const h = self.hurtT
          const flinch = Math.exp(-h * 9) * Math.sin(Math.min(h * 18, Math.PI))
          const slump = Math.min(1, Math.max(0, (h - 0.25) / 1.4))
          const s2 = slump * slump * (3 - 2 * slump)
          f.sway.rotation.set(-flinch * 0.35 + s2 * 0.3, 0, sway * 0.02 * side + s2 * 0.12 * side)
          f.head.rotation.set(-flinch * 0.6 + s2 * 0.85, self.lookYaw * (1 - s2), s2 * 0.35)
          f.sway.position.y = -s2 * 0.06
          for (const a of f.arms) a.rotation.x = a.userData.base.x + s2 * 0.5
          if (f.prop) f.prop.rotation.x += (0.6 - f.prop.rotation.x) * Math.min(1, dt * 3) * s2
          return
        }
        // Breathing and the car's motion (none at all for a still monster; a beat late for an echo).
        self.lag += (sway - self.lag) * Math.min(1, dt * 0.8) // the Echo: a clear beat behind
        if (self.still) {
          f.body.scale.y = 1
          f.sway.rotation.z = 0
          f.sway.position.y = 0
          f.head.rotation.set(pose === 'phone' || pose === 'book' ? 0.42 : 0.1, self.lookYaw, 0)
          return
        }
        const breath = Math.sin(t * 1.6 + phase)
        f.body.scale.y = 1 + breath * 0.006
        f.sway.rotation.z = (self.late ? self.lag * 1.6 : sway) * 0.04 * side
        f.sway.position.y = -jolt * 0.012
        if (self.fidget) {
          f.sway.position.y += Math.sin(t * 10.5) * 0.009
          if (self.nextLook > 0.8) self.nextLook = 0.3 + r() * 0.5
        }
        // Glances: most riders look down at what they hold; now and then they look up or across.
        self.nextLook -= dt
        if (self.nextLook <= 0) {
          self.nextLook = 2.5 + r() * 7
          self.lookTarget = pose === 'sleep' ? 0 : r() < 0.55 ? 0 : (r() - 0.5) * (self.fidget ? 0.8 : 1.4)
        }
        self.lookYaw += (self.lookTarget - self.lookYaw) * Math.min(1, dt * 2.2)
        let pitch = pose === 'phone' || pose === 'book' ? 0.42 : pose === 'paper' ? 0.3 : 0.1
        let roll = 0
        if (pose === 'sleep') {
          // Nod off slowly, jerk back up.
          self.nod += dt * (0.08 + 0.05 * Math.sin(phase))
          if (self.nod > 1) self.nod = 0
          pitch = 0.2 + Math.min(1, self.nod * 1.3) * 0.45
          roll = 0.18 + sway * 0.12
        }
        // Decoy quirks (innocent, but they look a bit like tells).
        let qYaw = 0
        if (self.decoy) {
          self.quirkT -= dt
          if (self.quirkT <= 0 && self.quirk <= 0) {
            const d = self.decoy
            self.quirk = d === 'glance' ? 1.6 + r() : d === 'twitchy' ? 0.3 : d === 'cracker' ? 0.9 : 0
            self.quirkT = d === 'cougher' ? 6 + r() * 5 : 6 + r() * 7
            if (d === 'cracker') self.sound('crack')
            if (d === 'cougher') {
              self.sound('cough')
              self.quirk = 0.5
            }
          }
          if (self.quirk > 0) {
            self.quirk -= dt
            const d = self.decoy
            if (d === 'glance' && ctx) {
              // A normal look at you: turns the head (within reason) and back.
              world.copy(ctx.camPos)
              f.root.worldToLocal(world)
              qYaw = Math.max(-1.2, Math.min(1.2, Math.atan2(world.x, world.z))) * Math.min(1, self.quirk * 2, 1.6 - self.quirk + 0.4)
              pitch *= 0.3
            } else if (d === 'twitchy') {
              qYaw = Math.sin(t * 70) * 0.18
              roll += Math.sin(t * 53) * 0.12
            } else if (d === 'cracker') {
              // Rolls the neck back and to the side, the way people do.
              const k = Math.sin(Math.min(1, 1 - self.quirk / 0.9) * Math.PI)
              pitch -= k * 0.45
              roll += k * 0.35
            } else if (d === 'cougher') pitch += Math.sin((0.5 - self.quirk) * 20) * 0.12
          }
          if (self.decoy === 'jitter') f.sway.position.y += Math.abs(Math.sin(t * 11 + phase)) * 0.012
          if (self.decoy === 'nodder') pitch += Math.sin(t * 7.2 + phase) * 0.07
        }
        f.head.rotation.set(pitch, self.lookYaw + qYaw, roll)
        // Hands.
        if (pose === 'phone') {
          const tap = Math.max(0, Math.sin(t * 7 + phase)) ** 12
          const thumb = f.arms[f.arms.length - 1]
          thumb.rotation.x = thumb.userData.base.x - tap * 0.05
        }
        if (f.flipPage) {
          self.nextFlip -= dt
          if (self.nextFlip <= 0 && self.flip < 0) {
            self.flip = 0
            f.flipPage.visible = true
            self.nextFlip = 7 + r() * 10
            self.sound('page')
          }
          if (self.flip >= 0) {
            self.flip += dt / 0.7
            f.flipPage.rotation.y = -Math.PI * Math.min(1, self.flip)
            if (self.flip >= 1) {
              self.flip = -1
              f.flipPage.visible = false
            }
          }
        }
        // Small human noises.
        self.nextSound -= dt
        if (self.nextSound <= 0) {
          self.nextSound = 12 + r() * 30
          const k = r()
          self.sound(pose === 'sleep' ? (k < 0.6 ? 'snore' : 'sniff') : pose === 'phone' && k < 0.4 ? 'tap' : k < 0.55 ? 'cough' : k < 0.8 ? 'sniff' : 'shift')
        }
      },
      sound(kind) {
        f.head.getWorldPosition(world)
        onSound?.(kind, world)
      },
    }
    return self
  }
}

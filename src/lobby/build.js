// The station lobby: a dark timber hall with slanted beams and yellow neon,
// five platform bays with trains on the north wall, the shop kiosk and the
// Conductor on the west, leaderboards, daily quests and the free chest on the
// east, turnstiles across the south, a planter with benches and lamps in the middle.
//
// Z-fighting rules followed throughout: no two surfaces are coplanar. Decals
// sit >= 1.5 cm above the floor with polygonOffset; signs and frames stand
// >= 3 cm proud of the wall they hang on; boxes that touch are inset by a few mm.
import {
  BoxGeometry,
  CanvasTexture,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  PointLight,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector2,
  AdditiveBlending,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { Matrix4 } from 'three'
import { LOBBY } from '../config.js'
import { neon, put, solidBox, std } from '../propkit.js'
import { buildDefaultCharacter } from '../avatar/character.js'
import { bake } from '../bake.js'
import {
  paintBanner,
  paintCat,
  paintConductorBoard,
  paintCounter,
  paintFloor,
  paintFrond,
  paintGlow,
  paintHazard,
  paintLeaderboard,
  paintMarker,
  paintMenuBoard,
  paintPlatformSign,
  paintDepart,
  paintQuestsSign,
  paintRise,
  paintShopSign,
  paintSpawnPad,
  paintWall,
  tex,
} from './paint.js'

const C = LOBBY.colors
const H = LOBBY.height
const decal = (map, extra = {}) =>
  new MeshStandardMaterial({ map, transparent: true, alphaTest: 0.05, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, roughness: 0.8, ...extra })
const unlit = (map, extra = {}) => new MeshBasicMaterial({ map, toneMapped: true, ...extra })
const additive = (map, color, opacity = 1) =>
  new MeshBasicMaterial({ map, color, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, fog: false })

// Shared materials.
const M = {}
function materials() {
  M.beam = std(C.beam, { roughness: 0.55, metalness: 0.2 })
  M.metal = std('#1b1b1d', { roughness: 0.4, metalness: 0.7 })
  M.steel = std('#8c9096', { roughness: 0.3, metalness: 0.85 })
  M.chrome = std('#c9ccd0', { roughness: 0.18, metalness: 1 })
  M.black = std('#0d0c0c', { roughness: 0.7 })
  M.wood = std('#5a2e1c', { roughness: 0.65 })
  M.woodDark = std('#3a1c10', { roughness: 0.7 })
  M.counterWood = std('#8a5a32', { roughness: 0.6 })
  M.cream = std('#efe3c8', { roughness: 0.8 })
  M.neon = neon(C.neon, 3.2)
  M.neonWarm = neon(C.neonWarm, 3.6)
  M.tube = neon('#fff3e0', 1.7)
  M.green = neon('#38ff6a', 3)
  M.red = neon('#ff3326', 3)
  M.gold = std('#e0a31c', { roughness: 0.35, metalness: 0.85 })
  M.plaster = std('#d9d2c4', { roughness: 0.95 })
  M.glass = new MeshStandardMaterial({ color: '#9fb6c8', roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.18, depthWrite: false })
  M.trainBody = std('#b9bec4', { roughness: 0.35, metalness: 0.75 })
  M.trainStripe = std('#e89b18', { roughness: 0.45, metalness: 0.3 })
  M.trainWindow = new MeshStandardMaterial({ color: '#2a2016', emissive: '#ffc77a', emissiveIntensity: 1.1, roughness: 0.2 })
  M.pot = std('#e8dcc4', { roughness: 0.85 })
  M.soil = std('#2a1a10', { roughness: 1 })
}

// --- Shell: floor, walls, ceiling -------------------------------------------------
function shell(root) {
  const { x0, x1, z0, z1 } = LOBBY
  const W = x1 - x0
  const D = z1 - z0
  const cx = (x0 + x1) / 2
  const cz = (z0 + z1) / 2

  const f = paintFloor(C)
  const rep = [W / (LOBBY.tile * 2), D / (LOBBY.tile * 2)]
  const floor = new Mesh(
    new PlaneGeometry(W + 12, D + 12),
    new MeshStandardMaterial({
      map: tex(f.color, { repeat: [rep[0] * ((W + 12) / W), rep[1] * ((D + 12) / D)], aniso: 16 }),
      normalMap: tex(f.normal, { srgb: false, repeat: [rep[0] * ((W + 12) / W), rep[1] * ((D + 12) / D)] }),
      roughnessMap: tex(f.rough, { srgb: false, repeat: [rep[0] * ((W + 12) / W), rep[1] * ((D + 12) / D)] }),
      normalScale: new Vector2(0.8, 0.8),
      roughness: 1,
      metalness: 0.05,
    }),
  )
  floor.rotation.x = -Math.PI / 2
  floor.position.set(cx, 0, cz)
  floor.receiveShadow = true
  root.add(floor)
  solidBox(W / 2 + 6, 0.5, D / 2 + 6, cx, -0.5, cz)

  // Walls: textured panels, a dark skirting and a cap rail.
  const wallTex = paintWall(C)
  const wallMat = (len) => new MeshStandardMaterial({ map: tex(wallTex, { repeat: [len / 4, H / 8] }), roughness: 0.85, metalness: 0 })
  const walls = [
    // [x, z, length, rotationY, skip ranges along the wall]
    [cx, z1, W, Math.PI],
    [x0, cz, D, Math.PI / 2],
    [x1, cz, D, -Math.PI / 2],
  ]
  for (const [x, z, len, ry] of walls) {
    const m = new Mesh(new PlaneGeometry(len, H), wallMat(len))
    m.position.set(x, H / 2, z)
    m.rotation.y = ry
    m.receiveShadow = true
    root.add(m)
    const skirt = new Mesh(new BoxGeometry(len - 0.02, 0.5, 0.12), M.black)
    skirt.position.set(x, 0.25, z)
    skirt.rotation.y = ry
    skirt.translateZ(0.06)
    root.add(skirt)
  }
  solidBox(0.5, H / 2, D / 2, x0 - 0.5, H / 2, cz)
  solidBox(0.5, H / 2, D / 2, x1 + 0.5, H / 2, cz)
  solidBox(W / 2, H / 2, 0.5, cx, H / 2, z1 + 0.5)

  // Ceiling: dark, with recessed coffers.
  const ceil = new Mesh(new PlaneGeometry(W, D), std(C.ceiling, { roughness: 0.95 }))
  ceil.rotation.x = Math.PI / 2
  ceil.position.set(cx, H, cz)
  root.add(ceil)
  solidBox(W / 2, 0.5, D / 2, cx, H + 0.5, cz)

  // Fluorescent tube fittings in rows across the ceiling.
  const tubeGeo = new BoxGeometry(3.2, 0.12, 0.22)
  const housingGeo = new BoxGeometry(3.5, 0.16, 0.5)
  for (let z = z0 + 8; z < z1 - 3; z += 9) {
    for (let x = x0 + 16; x < x1 - 2; x += 12) {
      const tilt = ((x + z) % 3) * 0.06 - 0.06
      const g = new Group()
      g.position.set(x, H - 0.14, z)
      g.rotation.y = 0.12 + tilt
      put(g, housingGeo, M.metal, 0, 0.02, 0, false)
      put(g, tubeGeo, M.tube, 0, -0.1, 0, false)
      root.add(g)
    }
  }
}

// --- Slanted beams + neon trim along each wall -----------------------------------
function beams(root) {
  const { x0, x1, z0, z1 } = LOBBY
  const beamGeo = new BoxGeometry(1.1, 1, 1.1)
  // A beam leaning from the floor at the wall up and inward to the ceiling.
  const lean = (x, z, nx, nz) => {
    const inward = 3.2
    const len = Math.hypot(H, inward)
    const m = new Mesh(beamGeo, M.beam)
    m.scale.set(1, len, 1)
    m.position.set(x + (nx * inward) / 2, H / 2, z + (nz * inward) / 2)
    // Tilt toward the room interior.
    const tilt = Math.atan2(inward, H)
    if (nx) m.rotation.z = -nx * tilt
    else m.rotation.x = nz * tilt
    m.castShadow = true
    m.receiveShadow = true
    root.add(m)
    solidBox(0.6, 1.2, 0.6, x + nx * 0.35, 1.2, z + nz * 0.35)
  }
  // Spaced so the boards and kiosks against the walls sit between them.
  for (const z of [-25, -5, 15]) {
    lean(x0 + 0.56, z, 1, 0)
    lean(x1 - 0.56, z, -1, 0)
  }
  for (const x of [-26, -14, 14, 26]) lean(x, z1 - 0.56, 0, -1)

  // Neon strips: one long line round the hall at y=9.4 and short vertical dashes at y~4.5.
  const strip = (len, x, y, z, ry) => {
    const m = new Mesh(new BoxGeometry(len, 0.12, 0.06), M.neon)
    m.position.set(x, y, z)
    m.rotation.y = ry
    root.add(m)
  }
  const W = x1 - x0
  const D = z1 - z0
  strip(W - 0.2, 0, 9.4, z1 - 0.05, 0)
  strip(D - 0.2, x0 + 0.05, 9.4, (z0 + z1) / 2, Math.PI / 2)
  strip(D - 0.2, x1 - 0.05, 9.4, (z0 + z1) / 2, Math.PI / 2)
  strip(W - 0.2, 0, H - 0.6, z0 + 0.6, 0)
  const dashGeo = new BoxGeometry(0.1, 1.1, 0.06)
  for (let z = z0 + 11; z <= z1 - 4; z += 10) {
    for (const x of [x0 + 0.05, x1 - 0.05]) {
      const d = new Mesh(dashGeo, M.neon)
      d.position.set(x, 4.6, z)
      d.rotation.z = 0.25 * Math.sign(x)
      root.add(d)
    }
  }
  for (let x = x0 + 4; x <= x1 - 4; x += 12) {
    const d = new Mesh(dashGeo, M.neon)
    d.position.set(x, 4.6, z1 - 0.05)
    d.rotation.z = 0.25
    root.add(d)
  }
  // Ceiling rafters with neon edges, running north-south.
  const rafter = new BoxGeometry(0.7, 0.7, z1 - z0)
  const edge = new BoxGeometry(0.06, 0.08, z1 - z0 - 0.4)
  for (let x = x0 + 10; x <= x1 - 8; x += 12) {
    put(root, rafter, M.beam, x, H - 0.36, (z0 + z1) / 2, false)
    const e = put(root, edge, M.neon, x - 0.38, H - 0.66, (z0 + z1) / 2, false)
    e.rotation.z = 0
  }
}

// --- North wall: the platform bays with trains behind glass ----------------------
function platforms(root, counters, bays) {
  const { z0, x0, x1 } = LOBBY
  const n = LOBBY.platforms
  const sp = LOBBY.platformSpacing
  const bayW = 8
  const doorH = 5.2
  const wallZ = z0
  const W = x1 - x0

  // Wall above and between the bays (boxes, so the openings are real holes).
  const wallTex = paintWall(C)
  const wallM = new MeshStandardMaterial({ map: tex(wallTex, { repeat: [2, 1.5] }), roughness: 0.85 })
  const piece = (cx, w, y0, y1) => {
    const m = new Mesh(new BoxGeometry(w, y1 - y0, 0.6), wallM)
    m.position.set(cx, (y0 + y1) / 2, wallZ - 0.3)
    m.receiveShadow = true
    root.add(m)
  }
  piece(0, W, doorH, H)
  const xs = Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * sp)
  let prev = x0
  for (const x of xs) {
    const left = x - bayW / 2
    piece((prev + left) / 2, left - prev, 0, doorH)
    prev = x + bayW / 2
  }
  piece((prev + x1) / 2, x1 - prev, 0, doorH)
  solidBox(W / 2, H / 2, 0.3, 0, H / 2, wallZ - 0.3)

  // The trackside beyond: platform edge, track bed, tunnel back wall, one long train.
  const back = wallZ - 9
  put(root, new BoxGeometry(W, 0.04, 3), M.black, 0, 0.03, wallZ - 1.5, false).receiveShadow = true
  const edgeStrip = new Mesh(new PlaneGeometry(W, 0.5), decal(tex(paintHazard(512, 64), { repeat: [W / 3, 1] })))
  edgeStrip.rotation.x = -Math.PI / 2
  edgeStrip.position.set(0, 0.065, wallZ - 2.75)
  root.add(edgeStrip)
  put(root, new BoxGeometry(W, 1.2, 6), M.black, 0, -0.62, back + 3, false)
  for (const [ex, ry] of [[x0, Math.PI / 2], [x1, -Math.PI / 2]]) {
    const end = new Mesh(new PlaneGeometry(9.2, H), std('#0b0807', { roughness: 1 }))
    end.position.set(ex, H / 2, wallZ - 4.6)
    end.rotation.y = ry
    root.add(end)
  }
  const tunnel = new Mesh(new PlaneGeometry(W, H), std('#0b0807', { roughness: 1 }))
  tunnel.position.set(0, H / 2, back)
  root.add(tunnel)
  const tunnelLights = new BoxGeometry(0.6, 0.18, 0.1)
  for (let x = x0 + 3; x < x1; x += 6) put(root, tunnelLights, M.neonWarm, x, 5.6, back + 0.08, false)

  // The train: a long brushed-steel body with lit windows and an orange stripe.
  const train = new Group()
  train.position.set(0, 0, wallZ - 6)
  root.add(train)
  const carLen = 22
  for (let c = -2; c <= 2; c++) {
    const car = new Group()
    car.position.x = c * (carLen + 0.6)
    train.add(car)
    put(car, new BoxGeometry(carLen, 3.6, 3.2), M.trainBody, 0, 2.4, 0)
    put(car, new BoxGeometry(carLen - 0.4, 0.5, 3.0), M.black, 0, 0.45, 0, false)
    put(car, new CylinderGeometry(1.6, 1.6, carLen, 20, 1, false, 0, Math.PI), M.trainBody, 0, 4.2, 0).rotation.set(0, 0, Math.PI / 2)
    put(car, new BoxGeometry(carLen + 0.02, 0.28, 3.24), M.trainStripe, 0, 1.25, 0, false)
    for (let w = -4; w <= 4; w++) {
      if (w % 3 === 0) {
        // Doors: darker panels with a lit window strip.
        put(car, new BoxGeometry(1.8, 2.9, 0.06), M.steel, w * 2.3, 2.4, 1.62, false)
        put(car, new BoxGeometry(0.6, 1.4, 0.04), M.trainWindow, w * 2.3 - 0.45, 3.0, 1.66, false)
        put(car, new BoxGeometry(0.6, 1.4, 0.04), M.trainWindow, w * 2.3 + 0.45, 3.0, 1.66, false)
      } else put(car, new BoxGeometry(1.7, 1.2, 0.04), M.trainWindow, w * 2.3, 3.1, 1.63, false)
    }
  }

  // One mesh per material for the whole train (it only ever moves as a unit).
  const baked = bake(train, true)
  train.clear()
  train.add(baked)
  baked.traverse((o) => (o.receiveShadow = true))

  // Each bay: yellow frame, glass doors, sign, counter, glowing floor zone.
  const glowTex = tex(paintGlow())
  const riseTex = tex(paintRise())
  xs.forEach((x, i) => {
    const frameT = 0.22
    for (const s of [-1, 1]) put(root, new BoxGeometry(frameT, doorH, 0.7), M.trainStripe, x + s * (bayW / 2 - frameT / 2), doorH / 2, wallZ - 0.3, false)
    put(root, new BoxGeometry(bayW, frameT, 0.7), M.trainStripe, x, doorH - frameT / 2, wallZ - 0.3, false)
    // Glass screen doors (sliding panels) + a thin neon threshold.
    const doors = []
    for (const s of [-1, 1]) {
      const d = new Group()
      d.position.set(x + s * (bayW / 4 - 0.06), 0, wallZ - 0.62)
      put(d, new BoxGeometry(bayW / 2 - 0.4, doorH - 0.6, 0.04), M.glass, 0, (doorH - 0.6) / 2 + 0.04, 0, false)
      put(d, new BoxGeometry(bayW / 2 - 0.36, 0.1, 0.08), M.metal, 0, doorH - 0.5, 0, false)
      put(d, new BoxGeometry(0.08, doorH - 0.6, 0.08), M.metal, s * -(bayW / 4 - 0.22), (doorH - 0.6) / 2 + 0.04, 0, false)
      root.add(d)
      doors.push({ g: d, home: d.position.x, side: s })
    }
    put(root, new BoxGeometry(bayW - 0.5, 0.05, 0.12), M.neon, x, 0.03, wallZ - 0.02, false)

    // Sign above the bay and the player counter above it.
    // Both live canvases: lobby/index.js repaints them from the party state (setSign / setDepart).
    const signCanvas = paintPlatformSign(i + 1)
    const signTex = new CanvasTexture(signCanvas)
    signTex.colorSpace = SRGBColorSpace
    signTex.anisotropy = 4
    const sign = new Mesh(new PlaneGeometry(4.4, 1.65), unlit(signTex))
    sign.userData.live = true
    sign.position.set(x, doorH + 1.2, wallZ + 0.04)
    root.add(sign)
    const departCanvas = paintDepart(document.createElement('canvas'), '')
    const departTex = new CanvasTexture(departCanvas)
    departTex.colorSpace = SRGBColorSpace
    const depart = new Mesh(new PlaneGeometry(2.6, 0.65), unlit(departTex, { transparent: true }))
    depart.userData.live = true
    depart.position.set(x, doorH + 2.08, wallZ + 0.09)
    depart.renderOrder = 4
    depart.visible = false
    root.add(depart)
    const countCanvas = paintCounter(document.createElement('canvas'), `0/${LOBBY.partySize}`)
    const countTex = new CanvasTexture(countCanvas)
    countTex.colorSpace = SRGBColorSpace
    const counter = new Mesh(new PlaneGeometry(2, 1), unlit(countTex, { transparent: true }))
    counter.userData.live = true
    counter.position.set(x, doorH + 2.65, wallZ + 0.04)
    root.add(counter)
    counters.push({ canvas: countCanvas, tex: countTex, last: '' })

    // Floor zone: amber glow pad with a bright rim, light shafts rising off it.
    const zoneZ = wallZ + 2.8
    const pad = new Mesh(new PlaneGeometry(bayW - 0.6, 4.6), additive(glowTex, '#ff9a2a', 0.9))
    pad.material.color.multiplyScalar(1.8) // HDR: blooms on High/Ultra
    pad.rotation.x = -Math.PI / 2
    pad.position.set(x, 0.02, zoneZ)
    pad.renderOrder = 2
    root.add(pad)
    const rim = new Mesh(new BoxGeometry(bayW - 0.4, 0.04, 0.1), M.neonWarm)
    rim.position.set(x, 0.02, zoneZ + 2.35)
    root.add(rim)
    const shafts = []
    for (const s of [-1, 0, 1]) {
      const sh = new Mesh(new PlaneGeometry(bayW * 0.34, 3.4), additive(riseTex, '#ff8a1a', 0.35))
      sh.material.color.multiplyScalar(1.6)
      sh.position.set(x + s * bayW * 0.3, 1.7, zoneZ - 0.6 + Math.abs(s) * 0.3)
      sh.renderOrder = 3
      root.add(sh)
      shafts.push(sh)
    }
    const light = new PointLight(LOBBY.light.platformGlow, LOBBY.light.platformIntensity, LOBBY.light.platformDistance, 2)
    light.position.set(x, 1.6, zoneZ)
    root.add(light)
    bays.push({
      x, z: zoneZ, halfW: bayW / 2 - 0.3, halfD: 2.3, pad, shafts, light, doors, n: i + 1,
      sign: { canvas: signCanvas, tex: signTex, last: '' },
      depart: { mesh: depart, canvas: departCanvas, tex: departTex, last: '' },
    })
  })

  // "/// PLATFORM ///" banner across the middle of the wall.
  const banner = new Mesh(new PlaneGeometry(9, 1.4), unlit(tex(paintBanner('PLATFORM')), { transparent: true }))
  banner.position.set(0, H - 2.1, wallZ + 0.05)
  root.add(banner)
  return train
}

// --- Spawn pad + turnstiles + exit across the south ------------------------------
function south(root) {
  const { z1, x0, x1 } = LOBBY
  const pad = new Mesh(new PlaneGeometry(6.4, 4.6), decal(tex(paintSpawnPad())))
  pad.rotation.x = -Math.PI / 2
  pad.position.set(0, 0.015, 9)
  pad.receiveShadow = true
  root.add(pad)

  // Turnstile line at z=17: gate cabinets with green arrows and a black rail between them.
  const rowZ = 20
  const cab = new BoxGeometry(0.7, 1.15, 1.6)
  const cap = new BoxGeometry(0.76, 0.08, 1.66)
  const arm = new CylinderGeometry(0.045, 0.045, 0.8, 8)
  const lamp = new BoxGeometry(0.28, 0.06, 0.4)
  const rail = new CylinderGeometry(0.05, 0.05, 1, 8)
  const xs = []
  for (let x = x0 + 4; x <= x1 - 4; x += 3.2) if (Math.abs(x) > 3) xs.push(x)
  for (const x of xs) {
    const g = new Group()
    g.position.set(x, 0, rowZ)
    put(g, cab, std('#8f8e8a', { roughness: 0.4, metalness: 0.6 }), 0, 0.58, 0)
    put(g, cap, M.metal, 0, 1.19, 0)
    put(g, lamp, M.green, 0, 1.25, -0.4, false)
    put(g, new BoxGeometry(0.5, 0.04, 0.3), M.neon, 0, 1.235, 0.2, false)
    for (const a of [0, 2.1, 4.2]) {
      const m = put(g, arm, M.chrome, 0.62, 0.9, 0, false)
      m.rotation.set(Math.PI / 2, 0, a)
      m.position.set(0.62 + Math.cos(a) * 0.22, 0.9 + Math.sin(a) * 0.22, 0)
    }
    root.add(g)
  }
  // Rail line (posts + top bar), with a gap at the centre for the exit.
  for (const [a, b] of [[x0 + 1, -3], [3, x1 - 1]]) {
    const len = b - a
    const bar = put(root, rail, M.black, (a + b) / 2, 1.05, rowZ, false)
    bar.scale.y = len
    bar.rotation.z = Math.PI / 2
    solidBox(len / 2, 1.2, 0.9, (a + b) / 2, 1.2, rowZ)
  }
  // Behind the gates: a lower fence and the dark exit tunnel in the south wall.
  for (let x = x0 + 1; x <= x1 - 1; x += 0.5) {
    if (Math.abs(x) < 4) continue
    put(root, new BoxGeometry(0.05, 1.2, 0.05), M.black, x, 0.6, z1 - 3.5, false)
  }
  put(root, new BoxGeometry(x1 - x0 - 2, 0.06, 0.08), M.black, 0, 1.2, z1 - 3.5, false)
  const exit = new Group()
  exit.position.set(0, 0, z1 - 0.06)
  put(exit, new BoxGeometry(8.4, 0.3, 0.2), M.beam, 0, 6.15, 0, false)
  for (const s of [-1, 1]) put(exit, new BoxGeometry(0.3, 6.2, 0.2), M.beam, s * 4.1, 3.1, 0, false)
  const dark = new Mesh(new PlaneGeometry(7.9, 6), new MeshBasicMaterial({ color: '#030202' }))
  dark.position.set(0, 3, -0.02)
  exit.add(dark)
  put(exit, new BoxGeometry(4.6, 0.1, 0.06), M.neon, 0, 5.4, 0.08, false)
  root.add(exit)
  solidBox(4, 3, 3, 0, 3, z1 - 1.5) // the exit stays closed
}

// --- Benches, lamps, planters ----------------------------------------------------
function bench(root, x, z, ry) {
  const g = new Group()
  g.position.set(x, 0, z)
  g.rotation.y = ry
  const slat = new BoxGeometry(2.6, 0.07, 0.16)
  for (let i = 0; i < 3; i++) put(g, slat, M.wood, 0, 0.6, -0.2 + i * 0.2)
  for (let i = 0; i < 2; i++) {
    const s = put(g, slat, M.wood, 0, 0.92 + i * 0.2, -0.36)
    s.rotation.x = -0.18
  }
  for (const s of [-1, 1]) {
    put(g, new BoxGeometry(0.08, 0.6, 0.6), M.black, s * 1.1, 0.3, -0.05)
    put(g, new BoxGeometry(0.08, 0.7, 0.08), M.black, s * 1.1, 0.95, -0.42)
  }
  root.add(g)
  solidBox(1.35, 0.45, 0.4, x, 0.45, z, ry)
}

function lampPost(root, x, z, lamps) {
  const g = new Group()
  g.position.set(x, 0, z)
  put(g, new CylinderGeometry(0.22, 0.3, 0.3, 12), M.black, 0, 0.15, 0)
  put(g, new CylinderGeometry(0.07, 0.09, 3.4, 10), M.black, 0, 1.85, 0)
  put(g, new BoxGeometry(0.62, 0.08, 0.62), M.black, 0, 3.6, 0)
  const bulbMat = neon('#ffe2a8', 1.5)
  put(g, new BoxGeometry(0.5, 0.62, 0.5), bulbMat, 0, 3.95, 0, false)
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put(g, new BoxGeometry(0.05, 0.7, 0.05), M.black, sx * 0.27, 3.95, sz * 0.27, false)
  put(g, new CylinderGeometry(0.02, 0.36, 0.22, 4), M.black, 0, 4.38, 0).rotation.y = Math.PI / 4
  root.add(g)
  const light = new PointLight(LOBBY.light.lamp, LOBBY.light.lampIntensity, LOBBY.light.lampDistance, 2)
  light.position.set(x, 3.6, z)
  root.add(light)
  lamps.push({ light, base: LOBBY.light.lampIntensity, phase: Math.random() * 10 })
  solidBox(0.2, 2, 0.2, x, 2, z)
}

function planter(root, x, z, w, d, fronds) {
  const g = new Group()
  g.position.set(x, 0, z)
  put(g, new BoxGeometry(w, 0.8, d), std('#b9a183', { roughness: 0.9 }), 0, 0.4, 0)
  put(g, new BoxGeometry(w + 0.2, 0.12, d + 0.2), M.cream, 0, 0.86, 0)
  put(g, new BoxGeometry(w - 0.3, 0.05, d - 0.3), M.soil, 0, 0.9, 0, false)
  const mat = frondMaterial()
  const geo = new PlaneGeometry(0.9, 1.8)
  geo.translate(0, 0.9, 0)
  const count = Math.round(w * d * 2.2)
  for (let i = 0; i < count; i++) {
    const m = new Mesh(geo, mat)
    m.position.set((Math.random() - 0.5) * (w - 0.6), 0.9, (Math.random() - 0.5) * (d - 0.6))
    m.rotation.set(-0.5 - Math.random() * 0.5, Math.random() * Math.PI * 2, 0, 'YXZ')
    m.scale.setScalar(0.7 + Math.random() * 0.6)
    m.castShadow = true
    g.add(m)
  }
  root.add(g)
  solidBox(w / 2, 0.5, d / 2, x, 0.5, z)
}

// Fern material: the sway in the ventilation draught is done in the vertex
// shader (tips move, bases stay), so every frond can be merged into one mesh.
export const sway = { value: 0 }
let frondMat = null
function frondMaterial() {
  if (frondMat) return frondMat
  frondMat = new MeshStandardMaterial({ map: tex(paintFrond()), alphaTest: 0.4, side: DoubleSide, roughness: 0.8 })
  frondMat.onBeforeCompile = (shader) => {
    shader.uniforms.uSway = sway
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uSway;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float tip = uv.y * uv.y;
        transformed.x += sin(uSway * 0.9 + position.z * 0.7 + position.y) * 0.06 * tip;
        transformed.z += cos(uSway * 0.75 + position.x * 0.6) * 0.05 * tip;`,
      )
  }
  return frondMat
}

function pot(root, x, z) {
  put(root, new CylinderGeometry(0.55, 0.42, 0.8, 16), M.pot, x, 0.4, z)
  solidBox(0.5, 0.4, 0.5, x, 0.4, z)
  const bush = new Mesh(new SphereGeometry(0.6, 14, 10), std('#2b6a2a', { roughness: 0.9 }))
  bush.position.set(x, 1.05, z)
  bush.scale.set(1, 0.8, 1)
  bush.castShadow = true
  root.add(bush)
}

function centre(root, lamps, fronds) {
  planter(root, 0, -12, 9, 4, fronds)
  bench(root, 0, -9.2, 0)
  bench(root, -6.2, -12, Math.PI / 2)
  bench(root, 6.2, -12, -Math.PI / 2)
  bench(root, 0, -14.8, Math.PI)
  for (const [x, z] of [[-5.5, -8.8], [5.5, -8.8], [-5.5, -15.2], [5.5, -15.2]]) lampPost(root, x, z, lamps)
  for (const [x, z] of [[-14, 5], [14, 5], [-30, -26], [30, -26], [-30, 22], [30, 22]]) lampPost(root, x, z, lamps)
  for (const [x, z] of [[-32, -27.5], [32, -27.5], [-32, 13], [32, 13]]) pot(root, x, z)
}

// --- West: shop kiosk and the Conductor's bundle stand --------------------------
function npc(root, x, z, ry, colors) {
  const c = buildDefaultCharacter()
  c.position.set(x, 0, z)
  c.rotation.y = ry
  if (colors) {
    c.traverse((o) => {
      if (o.isMesh && o.material?.color) {
        o.material = o.material.clone()
        const hex = o.material.color.getHexString()
        if (colors[hex]) o.material.color.set(colors[hex])
      }
    })
  }
  root.add(c)
  solidBox(0.5, 0.9, 0.5, x, 0.9, z)
  return c
}

function shop(root, zones) {
  const g = new Group()
  const x = -28.5
  const z = 0
  g.position.set(x, 0, z)
  g.rotation.y = Math.PI / 2 // faces east, into the hall
  root.add(g)
  const w = 9
  // Counter, back shelves, posts and roof.
  put(g, new BoxGeometry(w, 1.1, 1), M.counterWood, 0, 0.55, 1.6)
  put(g, new BoxGeometry(w + 0.2, 0.1, 1.2), M.woodDark, 0, 1.15, 1.6)
  put(g, new BoxGeometry(w, 0.3, 0.06), M.neon, 0, 0.95, 2.13, false)
  put(g, new BoxGeometry(w, 3.2, 0.6), M.woodDark, 0, 1.6, -1.6)
  for (let i = 0; i < 3; i++) put(g, new BoxGeometry(w - 0.4, 0.08, 0.7), M.wood, 0, 0.9 + i * 0.85, -1.2)
  const goods = [std('#c43d2a'), std('#3d7ac4'), std('#e0b23a'), std('#4a9c48'), M.cream]
  for (let s = 0; s < 3; s++) {
    for (let i = 0; i < 9; i++) {
      const h = 0.25 + ((i * 7 + s * 3) % 5) * 0.06
      put(g, new BoxGeometry(0.32, h, 0.3), goods[(i + s) % goods.length], -w / 2 + 0.6 + i * 0.97, 0.94 + s * 0.85 + h / 2 + 0.005, -1.15, false)
    }
  }
  for (const s of [-1, 1]) {
    put(g, new BoxGeometry(0.25, 4.2, 0.25), M.woodDark, s * (w / 2 - 0.1), 2.1, 2)
    put(g, new BoxGeometry(0.25, 4.2, 0.25), M.woodDark, s * (w / 2 - 0.1), 2.1, -1.9)
  }
  put(g, new BoxGeometry(w + 0.6, 0.3, 4.6), M.woodDark, 0, 4.3, 0)
  put(g, new BoxGeometry(w + 0.8, 0.12, 0.12), M.neon, 0, 4.12, 2.36, false)
  // Awning sign + menu boards.
  const sign = new Mesh(new PlaneGeometry(3.2, 0.8), unlit(tex(paintShopSign()), { transparent: true }))
  sign.position.set(0, 4.75, 2.32)
  g.add(sign)
  put(g, new BoxGeometry(3.4, 0.9, 0.1), M.woodDark, 0, 4.75, 2.24, false)
  const menu = new Mesh(new PlaneGeometry(1.4, 1.05), unlit(tex(paintMenuBoard())))
  menu.position.set(-2.4, 3.35, 2.1)
  g.add(menu)
  const menu2 = menu.clone()
  menu2.position.x = 2.4
  g.add(menu2)
  // Register, a lantern and string lights.
  put(g, new BoxGeometry(0.6, 0.35, 0.45), M.metal, 2.8, 1.38, 1.6)
  put(g, new BoxGeometry(0.4, 0.04, 0.3), M.green, 2.8, 1.57, 1.6, false)
  for (let i = 0; i < 12; i++) {
    const t = i / 11
    const sag = Math.sin(t * Math.PI) * 0.35
    put(g, new SphereGeometry(0.07, 8, 6), i % 2 ? M.neon : M.tube, -w / 2 + t * w, 3.95 - sag, 2.34, false)
  }
  solidBox(2.4, 1, w / 2, x + 1.2, 1, z)
  solidBox(0.6, 2, w / 2, x - 1.6, 2, z)
  npc(root, x - 0.4, z + 0.6, Math.PI / 2, { '2f6fd0': '#1a1a1c', '4a2f1c': '#d8d8d8' })

  // Yellow floor square in front (the interaction zone).
  const zx = x + 6.2
  outline(root, zx, z, 6, 7, '#ffbf1a')
  zones.push({ id: 'shop', x: zx, z, r: 3.4 })
  return { marker: [x + 2.2, 6.2, z] }
}

// A floor outline (4 thin strips raised above the floor, no z-fighting).
function outline(root, x, z, w, d, color, t = 0.22) {
  const m = std(color, { roughness: 0.6, emissive: color, emissiveIntensity: 0.25 })
  put(root, new BoxGeometry(w, 0.025, t), m, x, 0.0125, z - d / 2 + t / 2, false).receiveShadow = true
  put(root, new BoxGeometry(w, 0.025, t), m, x, 0.0125, z + d / 2 - t / 2, false).receiveShadow = true
  put(root, new BoxGeometry(t, 0.025, d - t * 2 - 0.01), m, x - w / 2 + t / 2, 0.0125, z, false).receiveShadow = true
  put(root, new BoxGeometry(t, 0.025, d - t * 2 - 0.01), m, x + w / 2 - t / 2, 0.0125, z, false).receiveShadow = true
}

function conductor(root, zones) {
  const x = -25.5
  const z = -14.5
  // Red round stage with a gold rim.
  put(root, new CylinderGeometry(3.4, 3.5, 0.3, 48), std('#b51a1a', { roughness: 0.5 }), x, 0.15, z)
  const rim = put(root, new TorusGeometry(3.42, 0.09, 8, 64), M.gold, x, 0.3, z, false)
  rim.rotation.x = Math.PI / 2
  put(root, new CylinderGeometry(3.0, 3.0, 0.02, 48), std('#d72a22', { roughness: 0.45 }), x, 0.31, z, false)
  // The bundle poster on a gold frame standing behind the stage.
  const board = new Group()
  board.position.set(x - 1.2, 0, z - 3.6)
  board.rotation.y = 0.5
  put(board, new BoxGeometry(4.6, 5.8, 0.3), M.gold, 0, 3.4, 0)
  const poster = new Mesh(new PlaneGeometry(4.2, 5.25), unlit(tex(paintConductorBoard())))
  poster.position.set(0, 3.4, 0.16)
  board.add(poster)
  for (const s of [-1, 1]) put(board, new BoxGeometry(0.2, 0.6, 0.6), M.black, s * 1.8, 0.3, 0)
  root.add(board)
  solidBox(2.4, 3, 0.4, x - 1.2, 3, z - 3.6, 0.5)
  // The Conductor: dark coat, red hat.
  const c = npc(root, x + 0.4, z, Math.PI / 2 + 0.3, { '2f6fd0': '#141018', '4a2f1c': '#141018' })
  c.position.y = 0.32
  const hat = new Group()
  hat.position.set(x + 0.4, 2.18, z)
  put(hat, new CylinderGeometry(0.42, 0.42, 0.22, 20), std('#a11010'), 0, 0, 0)
  put(hat, new CylinderGeometry(0.5, 0.5, 0.04, 20), M.black, 0, -0.1, 0)
  put(hat, new BoxGeometry(0.2, 0.08, 0.02), M.gold, 0.42, 0, 0, false).rotation.y = Math.PI / 2
  root.add(hat)
  solidBox(3.2, 0.15, 3.2, x, 0.15, z)
  zones.push({ id: 'conductor', x: x + 3.8, z, r: 3 })
  return { marker: [x + 0.4, 3.4, z] }
}

// --- East: leaderboard, daily quests kiosk, the free chest ------------------------
function leaderboard(root) {
  const x = 33.8
  const z = -15
  const g = new Group()
  g.position.set(x, 0, z)
  g.rotation.y = -Math.PI / 2
  put(g, new BoxGeometry(13.2, 7.4, 0.3), std('#3b3532', { roughness: 0.6, metalness: 0.4 }), 0, 4.9, 0.15)
  // The rows come from the server (net.js `leaderboard`); until then the screen shows empty slots.
  const t = tex(paintLeaderboard(boardsFrom(null)))
  const screen = new Mesh(new PlaneGeometry(12.6, 7.38), unlit(t))
  screen.position.set(0, 4.9, 0.32)
  g.add(screen)
  root.add(g)
  solidBox(0.3, 4, 6.6, x, 4, z)
  // Repaints the screen from the server's { boards: { coins|wins|wagon|found: [{ name, value }] } }.
  return {
    setBoards(data) {
      t.image = paintLeaderboard(boardsFrom(data))
      t.needsUpdate = true
    },
  }
}

// The four boards the wall screen shows (backend LEADERBOARD_STATS), five rows each.
const BOARDS = [
  { stat: 'coins', title: 'COINS EARNED', icon: '◎' },
  { stat: 'wins', title: 'WINS', icon: '♛' },
  { stat: 'wagon', title: 'BEST WAGON', icon: '🚆' },
  { stat: 'found', title: 'ANOMALIES', icon: '👁' },
]
function boardsFrom(data) {
  return BOARDS.map(({ stat, title, icon }) => {
    const rows = (data?.boards?.[stat] ?? []).slice(0, 5).map((r) => [String(r.name), Number(r.value).toLocaleString('en-US')])
    while (rows.length < 5) rows.push(['---', '-'])
    return { title, icon, rows }
  })
}

function quests(root, zones) {
  const x = 30.5
  const z = 1
  const g = new Group()
  g.position.set(x, 0, z)
  g.rotation.y = -Math.PI / 2 - 0.15
  put(g, new BoxGeometry(3.4, 7, 2.2), std('#17110d', { roughness: 0.7 }), 0, 3.5, 0)
  put(g, new BoxGeometry(3.6, 0.2, 2.4), M.black, 0, 7.05, 0)
  const sign = new Mesh(new PlaneGeometry(2.6, 4.06), unlit(tex(paintQuestsSign())))
  sign.position.set(0, 3.9, 1.12)
  sign.rotation.x = -0.04
  g.add(sign)
  put(g, new BoxGeometry(2.8, 0.08, 0.06), M.neon, 0, 1.6, 1.13, false)
  root.add(g)
  solidBox(1.7, 3.5, 1.7, x, 3.5, z)
  zones.push({ id: 'quests', x: x - 3, z: z + 0.4, r: 2.8 })
  return { marker: [x - 0.5, 8.3, z] }
}

function chest(root, zones) {
  const x = 27.5
  const z = 9
  const g = new Group()
  g.position.set(x, 0, z)
  g.rotation.y = -Math.PI / 2 - 0.35
  const hazard = tex(paintHazard(256, 64, '#ffb81a', '#141210'), { repeat: [2, 1] })
  const body = std('#e5a21b', { roughness: 0.4, metalness: 0.55 })
  const stripe = new MeshStandardMaterial({ map: hazard, roughness: 0.5, metalness: 0.4 })
  put(g, new BoxGeometry(3.2, 1.3, 1.9), body, 0, 0.65, 0)
  for (const s of [-1, 0, 1]) put(g, new BoxGeometry(0.34, 1.32, 1.92), stripe, s * 1.05, 0.66, 0)
  const lid = new Group()
  lid.position.set(0, 1.3, -0.95)
  const top = new Mesh(new CylinderGeometry(0.95, 0.95, 3.2, 20, 1, false, 0, Math.PI), body)
  top.rotation.set(0, 0, Math.PI / 2)
  top.position.set(0, 0, 0.95)
  top.castShadow = true
  lid.add(top)
  for (const s of [-1, 0, 1]) {
    const b = new Mesh(new CylinderGeometry(0.97, 0.97, 0.34, 20, 1, false, 0, Math.PI), stripe)
    b.rotation.set(0, 0, Math.PI / 2)
    b.position.set(s * 1.05, 0, 0.95)
    lid.add(b)
  }
  g.add(lid)
  put(g, new BoxGeometry(0.4, 0.5, 0.08), M.black, 0, 1.15, 0.97, false)
  // Gold coins heaped inside (seen when the lid opens) and a few spilt on the floor.
  const coinGeo = new CylinderGeometry(0.16, 0.16, 0.04, 14)
  const coinMat = std('#ffcc3a', { metalness: 0.9, roughness: 0.25, emissive: '#5a3a00', emissiveIntensity: 0.4 })
  for (let i = 0; i < 26; i++) {
    const c = put(g, coinGeo, coinMat, (Math.random() - 0.5) * 2.6, 1.2 + Math.random() * 0.22, (Math.random() - 0.5) * 1.4, false)
    c.rotation.set(Math.random() * 0.6, 0, Math.random() * 0.6)
  }
  for (let i = 0; i < 6; i++) {
    const c = put(g, coinGeo, coinMat, (Math.random() - 0.5) * 3.6, 0.021 + i * 0.0005, 1.3 + Math.random() * 0.8, false)
    c.rotation.y = Math.random() * 3
  }
  root.add(g)
  solidBox(1.6, 0.9, 1.6, x, 0.9, z)
  // Yellow L marking on the floor.
  const ymat = std('#ffbf1a', { roughness: 0.6, emissive: '#ffbf1a', emissiveIntensity: 0.25 })
  put(root, new BoxGeometry(0.35, 0.025, 9), ymat, x - 4.2, 0.0125, z + 1, false)
  put(root, new BoxGeometry(5.5, 0.025, 0.35), ymat, x - 1.6, 0.0125, z + 5.3, false)
  zones.push({ id: 'chest', x: x - 3, z: z + 0.5, r: 2.6 })
  return { lid, marker: [x, 4.3, z] }
}

// --- Wall art -----------------------------------------------------------------
function catFrame(root, x, y, z, ry, seed, w = 2.4) {
  const g = new Group()
  g.position.set(x, y, z)
  g.rotation.y = ry
  g.rotation.z = (seed % 3) * 0.03 - 0.03
  put(g, new BoxGeometry(w + 0.3, w * 0.875 + 0.3, 0.1), std('#d6cfc0', { roughness: 0.7 }), 0, 0, 0.05, false)
  put(g, new BoxGeometry(w + 0.1, w * 0.875 + 0.1, 0.12), std('#2a1a12', { roughness: 0.5 }), 0, 0, 0.07, false)
  const pic = new Mesh(new PlaneGeometry(w, w * 0.875), new MeshStandardMaterial({ map: tex(paintCat(seed)), roughness: 0.4 }))
  pic.position.z = 0.135
  g.add(pic)
  root.add(g)
}

// --- Floating markers (shop bag, gift) --------------------------------------------
function marker(root, kind, caption, [x, y, z], markers) {
  const sprite = new Mesh(new PlaneGeometry(1.4, caption ? 1.75 : 1.4), new MeshBasicMaterial({ map: tex(paintMarker(kind, caption)), transparent: true, depthWrite: false, fog: false }))
  sprite.position.set(x, y, z)
  sprite.renderOrder = 5
  root.add(sprite)
  markers.push({ m: sprite, y, phase: Math.random() * 6 })
}

export function buildLobby(scene) {
  materials()
  const root = new Group()
  root.name = 'lobby'
  scene.add(root)
  const zones = []
  const counters = []
  const bays = []
  const lamps = []
  const fronds = []
  const markers = []

  shell(root)
  beams(root)
  const train = platforms(root, counters, bays)
  south(root)
  centre(root, lamps, fronds)
  const s = shop(root, zones)
  const c = conductor(root, zones)
  const board = leaderboard(root)
  const q = quests(root, zones)
  const ch = chest(root, zones)
  catFrame(root, LOBBY.x0 + 0.05, 6.4, 9, Math.PI / 2, 3)
  catFrame(root, LOBBY.x1 - 0.05, 6.6, 21, -Math.PI / 2, 7, 2.6)
  catFrame(root, -20, 6.6, LOBBY.z1 - 0.05, Math.PI, 11, 2.2)
  catFrame(root, 20, 6.4, LOBBY.z1 - 0.05, Math.PI, 2, 2.6)
  marker(root, 'bag', '', s.marker, markers)
  marker(root, 'gift', 'FREE', ch.marker, markers)

  // Everything that never moves is merged into one mesh per material (a few
  // dozen draw calls instead of ~900); the animated parts stay separate.
  const moving = new Set([...markers.map((m) => m.m), ...bays.flatMap((b) => [...b.doors.map((d) => d.g), ...b.shafts, b.pad]), ch.lid, train])
  bakeStatic(root, moving)
  root.traverse((o) => {
    if (moving.has(o)) return
    o.matrixAutoUpdate = false
    o.updateMatrix()
  })

  return { root, zones, counters, bays, lamps, fronds, markers, train, chestLid: ch.lid, setBoards: board.setBoards }
}

// Merges every static mesh under root (not under a `moving` object, not part of a
// skinned/boned character, not a counter with a live canvas) by material + shadow flag.
const rel = new Matrix4()
function bakeStatic(root, moving) {
  root.updateMatrixWorld(true)
  const groups = new Map()
  const victims = []
  const walk = (o) => {
    if (moving.has(o) || o.name === 'character') return
    if (o.isMesh && !o.userData.live && !Array.isArray(o.material) && o.renderOrder === 0) {
      const key = `${o.material.uuid}|${o.castShadow}|${o.receiveShadow}`
      let e = groups.get(key)
      if (!e) groups.set(key, (e = { mat: o.material, cast: o.castShadow, receive: o.receiveShadow, geos: [] }))
      rel.copy(o.matrixWorld)
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()
      for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(n)) g.deleteAttribute(n)
      g.clearGroups()
      e.geos.push(g.applyMatrix4(rel))
      victims.push(o)
    }
    for (const c of o.children) walk(c)
  }
  walk(root)
  for (const o of victims) o.parent.remove(o)
  for (const { mat, cast, receive, geos } of groups.values()) {
    const merged = mergeGeometries(geos)
    for (const g of geos) g.dispose()
    if (!merged) continue
    const m = new Mesh(merged, mat)
    m.castShadow = cast
    m.receiveShadow = receive
    root.add(m)
  }
}

// Repaints a bay's sign: { title, sub, edge, subColor } (paintPlatformSign), only when it changed.
export function setSign(bay, look) {
  const key = `${look.title}|${look.sub}|${look.edge}|${look.subColor}`
  if (bay.sign.last === key) return
  bay.sign.last = key
  paintPlatformSign(bay.n, bay.sign.canvas, look)
  bay.sign.tex.needsUpdate = true
}
// The "DEPARTS IN n" badge ('' hides it).
export function setDepart(bay, text) {
  bay.depart.mesh.visible = !!text
  if (!text || bay.depart.last === text) return
  bay.depart.last = text
  paintDepart(bay.depart.canvas, text)
  bay.depart.tex.needsUpdate = true
}

export function setCounter(counter, text) {
  if (counter.last === text) return
  counter.last = text
  paintCounter(counter.canvas, text)
  counter.tex.needsUpdate = true
}

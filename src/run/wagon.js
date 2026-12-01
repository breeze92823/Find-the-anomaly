// The metro wagon, built from the reference screenshots: olive-beige painted
// steel walls with rounded windows in scratched frames, a dark barrel roof with
// a line of square light panels, longitudinal rust-orange benches between
// laminate partitions, chrome poles and grab rails, black luggage shelves,
// sliding side doors, arched end doors, a ribbed black runner, and outside the
// glass a tunnel wall that scrolls past with its cables and lamps.
//
// Local axes: x across the car, y up, z along it (-Z = front). The group sits
// at WAGON.origin; colliders are registered in world space.
import {
  BoxGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  BufferGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Path,
  PlaneGeometry,
  QuadraticBezierCurve3,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { WAGON } from '../config.js'
import { RAPIER, addFixed } from '../physics.js'
import { neon } from '../propkit.js'
import {
  paintAd, paintBrushed, paintCarpet, paintCeiling, paintDoorSticker, paintFabric, paintGrille, paintLaminate,
  paintCab, paintMetal, paintNextCar, paintPlate, paintRouteMap, paintSilhouette, paintTunnel, paintWall, tex,
} from './paint.js'

const W2 = WAGON.width / 2
const H = WAGON.wallHeight
const ROOF = WAGON.roofHeight
// Barrel roof: a circle through the wall tops and the roof apex.
const ARC_CY = (ROOF * ROOF - H * H - W2 * W2) / (2 * (ROOF - H))
const ARC_R = ROOF - ARC_CY
const ARC_A0 = Math.atan2(H - ARC_CY, W2)
export const roofY = (x) => ARC_CY + Math.sqrt(Math.max(0, ARC_R * ARC_R - x * x))

const WIN_Y0 = 1.02
const WIN_Y1 = 1.86
const DOOR_H = 2.0

// --- Geometry helpers -----------------------------------------------------------
// Box whose UVs are in metres (so a repeating texture keeps one scale on every face).
function box(w, h, d) {
  const g = new BoxGeometry(w, h, d)
  const uv = g.attributes.uv
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i
      uv.setXY(k, uv.getX(k) * dims[f][0], uv.getY(k) * dims[f][1])
    }
  }
  return g
}

function plane(w, h) {
  const g = new PlaneGeometry(w, h)
  const uv = g.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w, uv.getY(i) * h)
  return g
}

function roundRectPath(p, x, y, w, h, r) {
  p.moveTo(x + r, y)
  p.lineTo(x + w - r, y)
  p.quadraticCurveTo(x + w, y, x + w, y + r)
  p.lineTo(x + w, y + h - r)
  p.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  p.lineTo(x + r, y + h)
  p.quadraticCurveTo(x, y + h, x, y + h - r)
  p.lineTo(x, y + r)
  p.quadraticCurveTo(x, y, x + r, y)
  return p
}

// Inward-facing strip of the barrel roof from angle a0 to a1, z0..z1. UV in metres (u along the car).
function arcGeometry(a0, a1, z0, z1, seg = 28) {
  const pos = []
  const nor = []
  const uv = []
  const idx = []
  for (let i = 0; i <= seg; i++) {
    const a = a0 + ((a1 - a0) * i) / seg
    const x = ARC_R * Math.cos(a)
    const y = ARC_CY + ARC_R * Math.sin(a)
    const s = ARC_R * (a - a0)
    for (const z of [z0, z1]) {
      pos.push(x, y, z)
      nor.push(-Math.cos(a), -Math.sin(a), 0)
      uv.push(z, s)
    }
  }
  for (let i = 0; i < seg; i++) {
    const a = i * 2
    idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3))
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  return g
}

// Turns a shape drawn in (z, y) wall space into geometry on the side `s` wall:
// the shape's x is the car's z, extrusion goes outward (through the wall).
function onWall(shapeGeo, s) {
  shapeGeo.rotateY(s < 0 ? -Math.PI / 2 : Math.PI / 2)
  return shapeGeo
}
// Wall-space u for a car z on side s (the right wall's extrusion mirrors z).
const U = (s, z) => (s < 0 ? z : -z)
function wallRect(s, z0, z1, y0, y1) {
  const a = U(s, z0)
  const b = U(s, z1)
  return [Math.min(a, b), y0, Math.abs(b - a), y1 - y0]
}

// --- Materials -------------------------------------------------------------------
let M = null
function materials() {
  if (M) return M
  const C = WAGON.colors
  const carpet = paintCarpet(C.carpet)
  const fabric = paintFabric(C.fabric)
  const std = (o) => new MeshStandardMaterial({ roughness: 0.6, metalness: 0, ...o })
  M = {
    wall: std({ color: '#ffffff', map: tex(paintWall(C.wall), { repeat: [0.45, 0.45] }), roughness: 0.58, metalness: 0.05 }),
    ceiling: std({ color: '#ffffff', map: tex(paintCeiling(C.ceiling), { repeat: [0.5, 0.4] }), roughness: 0.8 }),
    carpet: std({ color: '#ffffff', map: tex(carpet.color, { repeat: [1.1, 1.1] }), normalMap: tex(carpet.normal, { srgb: false, repeat: [1.1, 1.1] }), roughness: 0.95 }),
    fabric: std({ color: '#ffffff', map: tex(fabric.color, { repeat: [2.2, 2.2] }), normalMap: tex(fabric.normal, { srgb: false, repeat: [2.2, 2.2] }), roughness: 0.92 }),
    partition: std({ color: '#ffffff', map: tex(paintLaminate(C.partition), { repeat: [1.2, 1.2] }), roughness: 0.42, metalness: 0.05 }),
    frame: std({ color: '#9a9a94', map: tex(paintMetal('#7a7a75', 256, 121, 220), { repeat: [2, 2] }), roughness: 0.4, metalness: 0.75 }),
    dark: std({ color: '#ffffff', map: tex(paintMetal(C.darkMetal, 256, 131, 120), { repeat: [1.5, 1.5] }), roughness: 0.5, metalness: 0.55 }),
    door: std({ color: '#ffffff', map: tex(paintMetal(C.door, 256, 141, 200), { repeat: [1.2, 1.2] }), roughness: 0.46, metalness: 0.5 }),
    pole: std({ color: '#c9c9c4', map: tex(paintBrushed('#8f8f8a')), roughness: 0.28, metalness: 0.92 }),
    plinth: std({ color: C.plinth, roughness: 0.7 }),
    grille: std({ color: '#ffffff', map: tex(paintGrille(), { repeat: [1.6, 1] }), roughness: 0.6, metalness: 0.4 }),
    strip: std({ color: C.strip, roughness: 0.35, metalness: 0.85 }),
    rubber: std({ color: '#0c0c0c', roughness: 0.9 }),
    glass: new MeshStandardMaterial({ color: '#0d1110', metalness: 1, roughness: 0.06, transparent: true, opacity: 0.32, envMapIntensity: 1.4, depthWrite: false }),
    housing: std({ color: '#2a2721', roughness: 0.55, metalness: 0.5 }),
    lamp: neon(C.lightPanel, WAGON.light.lampHdr),
    nextCar: neon('#ffffff', 1.6, { map: tex(paintNextCar()) }),
    cab: tex(paintCab()), // swapped into nextCar's map for the engine car
    silhouette: new MeshBasicMaterial({ map: tex(paintSilhouette()), transparent: true, depthWrite: false, fog: false }),
    tunnel: std({ color: '#ffffff', map: tex(paintTunnel(), { repeat: [70 / 16, 1] }), roughness: 0.9 }),
    tunnelDark: std({ color: '#060504', roughness: 1 }),
    tunnelLamp: neon('#ffd49a', 5),
    red: std({ color: '#a3161b', roughness: 0.35, metalness: 0.2 }),
    black: std({ color: '#111111', roughness: 0.5 }),
    void: new MeshBasicMaterial({ color: '#030302' }),
    route: std({ map: tex(paintRouteMap()), roughness: 0.5 }),
    sticker: std({ map: tex(paintDoorSticker()), roughness: 0.5, transparent: true, polygonOffset: true, polygonOffsetFactor: -2 }),
    plate: std({ map: tex(paintPlate('Nº 0417')), roughness: 0.4, metalness: 0.3 }),
    exit: neon('#ff3a2a', 2.2, { map: tex(paintPlate('EMERGENCY STOP', 256, 64, '#2a0806', '#ffd8c8')) }),
    ads: [0, 1, 2, 3].map((i) => std({ map: tex(paintAd(i + 3)), roughness: 0.35 })),
  }
  M.tunnel.map.anisotropy = 4
  return M
}

// --- Build ---------------------------------------------------------------------------
export function buildWagon(scene, preset) {
  const m = materials()
  const O = WAGON.origin
  const root = new Group()
  root.name = 'wagon'
  root.position.set(O.x, O.y, O.z)
  scene.add(root)
  const shell = new Group() // never casts shadows (would block the overhead light)
  const props = new Group() // benches, partitions, poles: cast + receive
  const glassG = new Group() // every pane, merged into one transparent mesh
  root.add(shell, props, glassG)

  const solid = (hx, hy, hz, x, y, z) => addFixed(RAPIER.ColliderDesc.cuboid(hx, hy, hz), { x: O.x + x, y: O.y + y, z: O.z + z })
  const pole = (r, h, x, y, z) => addFixed(RAPIER.ColliderDesc.cylinder(h / 2, r), { x: O.x + x, y: O.y + y + h / 2, z: O.z + z })
  const put = (parent, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const mesh = new Mesh(geo, mat)
    mesh.position.set(x, y, z)
    mesh.rotation.set(rx, ry, rz)
    mesh.castShadow = parent === props
    mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }

  // Bay layout along z.
  const L = WAGON.bays.reduce((a, b) => a + b[1], 0)
  const bays = []
  let z = -L / 2
  for (const [kind, len] of WAGON.bays) {
    bays.push({ kind, z0: z, z1: z + len, len, mid: z + len / 2 })
    z += len
  }

  const seats = [] // passenger slots: { x, z, side }
  const sideDoors = [] // { leaves: [mesh], side, z }
  const windows = [] // { side, z } (sparks / rattle positions)

  // --- Floor ---------------------------------------------------------------------------
  const floor = put(shell, plane(WAGON.width, L), m.carpet, 0, 0, 0, -Math.PI / 2)
  floor.receiveShadow = true
  solid(W2 + 0.3, 0.1, L / 2 + 0.3, 0, -0.1, 0)
  solid(W2 + 0.3, 0.1, L / 2 + 0.3, 0, ROOF + 0.1, 0) // ceiling

  // --- Barrel roof + cornice -------------------------------------------------------------
  put(shell, arcGeometry(ARC_A0, Math.PI - ARC_A0, -L / 2, L / 2), m.ceiling, 0, 0, 0)
  for (const s of [-1, 1]) {
    put(shell, box(0.06, 0.07, L), m.dark, s * (W2 - 0.03), H + 0.0, 0) // seam strip where wall meets roof
    solid(0.1, 1.8, L / 2, s * (W2 + 0.1), 1.8, 0)
  }

  // --- Side walls, bay by bay ----------------------------------------------------------
  for (const s of [-1, 1]) {
    for (const b of bays) {
      if (b.kind === 'd') {
        sideDoorBay(s, b)
        continue
      }
      const shape = new Shape()
      const [u, , w] = wallRect(s, b.z0, b.z1, 0, H)
      shape.moveTo(u, 0).lineTo(u + w, 0).lineTo(u + w, H).lineTo(u, H).closePath()
      const wins = []
      if (b.kind === 'b') {
        const ww = (b.len - 0.75) / 2
        wins.push([b.z0 + 0.25, b.z0 + 0.25 + ww], [b.z1 - 0.25 - ww, b.z1 - 0.25])
      } else if (b.kind === 'e') wins.push([b.mid - 0.62, b.mid + 0.62])
      for (const [a, c] of wins) {
        const [wu, wy, ww, wh] = wallRect(s, a, c, WIN_Y0, WIN_Y1)
        shape.holes.push(roundRectPath(new Path(), wu, wy, ww, wh, 0.14))
        windowAt(s, a, c)
      }
      const geo = onWall(new ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: false, curveSegments: 6 }), s)
      put(shell, geo, m.wall, s * W2, 0, 0)
      if (b.kind === 'b' || b.kind === 'e') bench(s, b)
      if (b.kind === 'v') vestibulePanel(s, b)
    }
  }

  function windowAt(s, z0, z1) {
    windows.push({ side: s, z: (z0 + z1) / 2 })
    // Frame ring: outer rounded rect minus the opening, standing proud of the wall.
    const [u, y, w, h] = wallRect(s, z0, z1, WIN_Y0, WIN_Y1)
    const ring = roundRectPath(new Shape(), u - 0.065, y - 0.065, w + 0.13, h + 0.13, 0.19)
    ring.holes.push(roundRectPath(new Path(), u, y, w, h, 0.14))
    put(shell, onWall(new ExtrudeGeometry(ring, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2, curveSegments: 6 }), s), m.frame, s * (W2 - 0.05), 0, 0)
    // Transom: the sliding upper pane's frame.
    const len = Math.abs(z1 - z0) - 0.06
    put(shell, box(0.05, 0.045, len), m.frame, s * (W2 + 0.01), 1.63, (z0 + z1) / 2)
    put(shell, box(0.03, 0.03, len), m.dark, s * (W2 + 0.035), 1.6, (z0 + z1) / 2)
    // Glass (reflective, see-through).
    put(glassG, new PlaneGeometry(len + 0.04, WIN_Y1 - WIN_Y0 + 0.02), m.glass, s * (W2 + 0.045), (WIN_Y0 + WIN_Y1) / 2, (z0 + z1) / 2, 0, -s * Math.PI / 2)
  }

  function bench(s, b) {
    const C = WAGON
    const z0 = b.z0 + 0.05
    const z1 = b.z1 - 0.05
    const len = z1 - z0
    const depth = W2 - C.seatFront
    const xc = s * (C.seatFront + depth / 2)
    // Plinth with the heater grille and a steel kick strip.
    put(props, box(depth - 0.06, C.seatTop - 0.12, len), m.plinth, xc + s * 0.03, (C.seatTop - 0.12) / 2, b.mid)
    put(props, box(0.012, 0.16, len - 0.1), m.grille, s * (C.seatFront + 0.035), 0.2, b.mid)
    put(props, box(0.02, 0.05, len), m.strip, s * (C.seatFront + 0.03), 0.025, b.mid)
    // Seat cushions, about 1 m each with a seam between.
    const n = Math.max(1, Math.round(len / 1.0))
    const cl = len / n
    for (let i = 0; i < n; i++) {
      const cz = z0 + cl * (i + 0.5)
      put(props, new RoundedBoxGeometry(depth + 0.02, 0.14, cl - 0.025, 3, 0.045), m.fabric, xc - s * 0.01, C.seatTop - 0.07, cz)
      // Backrest leaning back against the wall.
      put(props, new RoundedBoxGeometry(0.12, 0.5, cl - 0.025, 3, 0.04), m.fabric, s * (W2 - 0.1), C.seatTop + 0.3, cz, 0, 0, s * 0.12)
    }
    solid(depth / 2, C.seatTop / 2, len / 2, xc, C.seatTop / 2, b.mid)
    // Partitions at both ends, with a pole at their front edge.
    for (const pz of [b.z0, b.z1]) {
      partition(s, pz + (pz === b.z0 ? 0.03 : -0.03))
    }
    // Slots for passengers.
    const seatsHere = Math.max(1, Math.floor(len / 0.82))
    for (let i = 0; i < seatsHere; i++) seats.push({ x: s * 1.8, z: z0 + (len * (i + 0.5)) / seatsHere, side: s, bay: b })
    // Luggage shelf above the windows: black rods on brackets.
    const sy = 1.99
    for (const [dx, sz] of [[0.3, 0.04], [0.2, 0.022], [0.11, 0.022]]) put(props, box(sz, sz, len - 0.1), m.dark, s * (W2 - dx), sy, b.mid)
    for (let bz = z0 + 0.15; bz <= z1 - 0.1; bz += Math.max(0.6, (len - 0.3) / Math.round((len - 0.3) / 1.3))) {
      put(props, box(0.32, 0.03, 0.025), m.dark, s * (W2 - 0.16), sy - 0.01, bz)
      put(props, box(0.025, 0.2, 0.025), m.dark, s * (W2 - 0.02), sy - 0.1, bz)
      put(props, box(0.025, 0.025, 0.36), m.dark, s * (W2 - 0.12), sy - 0.1, bz, 0.7, Math.PI / 2, 0)
    }
  }

  // Laminate end panel (rounded top front corner) + its pole.
  function partition(s, pz) {
    const depth = W2 - WAGON.seatFront + 0.02
    const h = 1.3
    const shape = new Shape()
    shape.moveTo(0, 0).lineTo(depth, 0).lineTo(depth, h - 0.24).quadraticCurveTo(depth, h, depth - 0.24, h).lineTo(0, h).closePath()
    const geo = new ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2, curveSegments: 8 })
    geo.translate(0, 0, -0.02)
    if (s > 0) geo.rotateY(Math.PI)
    put(props, geo, m.partition, s * W2, 0, pz)
    put(props, box(0.02, 0.06, 0.05), m.strip, s * (WAGON.seatFront - 0.01), 0.03, pz) // foot cap
    solid(depth / 2, h / 2, 0.035, s * (W2 - depth / 2), h / 2, pz)
    // Vertical pole up to the rail, then bending in to the roof.
    const px = s * (WAGON.railX + 0.0)
    put(props, new CylinderGeometry(0.019, 0.019, WAGON.railY, 12), m.pole, px, WAGON.railY / 2, pz)
    put(props, new CylinderGeometry(0.03, 0.034, 0.03, 12), m.strip, px, 0.015, pz)
    const top = new Vector3(s * 0.98, roofY(0.98) - 0.02, pz)
    const curve = new QuadraticBezierCurve3(new Vector3(px, WAGON.railY - 0.01, pz), new Vector3(px, (WAGON.railY + top.y) / 2 + 0.25, pz), top)
    put(props, new TubeGeometry(curve, 12, 0.019, 10, false), m.pole, 0, 0, 0)
    put(props, new CylinderGeometry(0.04, 0.05, 0.025, 12), m.strip, top.x, top.y + 0.005, pz, 0, 0, -s * 0.38)
    pole(0.03, WAGON.railY, px, 0, pz)
  }

  // Sliding double doors in a dark frame; a route map on the header above.
  function sideDoorBay(s, b) {
    // Header above the opening (wall material) and the jambs.
    put(shell, box(0.08, H - DOOR_H, b.len), m.wall, s * (W2 + 0.04), (H + DOOR_H) / 2, b.mid)
    for (const jz of [b.z0 + 0.04, b.z1 - 0.04]) put(shell, box(0.12, DOOR_H, 0.08), m.dark, s * (W2 + 0.0), DOOR_H / 2, jz)
    put(shell, box(0.12, 0.08, b.len), m.dark, s * W2, DOOR_H + 0.02, b.mid)
    const leafW = (b.len - 0.08) / 2
    const leaves = []
    for (const k of [-1, 1]) {
      const zc = b.mid + k * (leafW / 2)
      const lz0 = zc - leafW / 2
      const lz1 = zc + leafW / 2
      const shape = new Shape()
      const [u, , w] = wallRect(s, lz0, lz1, 0, DOOR_H)
      shape.moveTo(u, 0).lineTo(u + w, 0).lineTo(u + w, DOOR_H - 0.02).lineTo(u, DOOR_H - 0.02).closePath()
      const [wu, wy, ww, wh] = wallRect(s, lz0 + 0.11, lz1 - 0.11, 0.98, 1.86)
      shape.holes.push(roundRectPath(new Path(), wu, wy, ww, wh, 0.11))
      // Side doors never open: their parts are baked with the shell.
      const leaf = shell
      const mesh = new Mesh(onWall(new ExtrudeGeometry(shape, { depth: 0.045, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1, curveSegments: 6 }), s), m.door)
      mesh.position.x = s * (W2 + 0.012)
      mesh.receiveShadow = true
      leaf.add(mesh)
      put(glassG, new PlaneGeometry(leafW - 0.2, 0.9), m.glass, s * (W2 + 0.035), 1.42, zc, 0, -s * Math.PI / 2)
      const sticker = new Mesh(new PlaneGeometry(0.16, 0.16), m.sticker)
      sticker.position.set(s * (W2 + 0.006), 0.82, zc)
      sticker.rotation.y = -s * Math.PI / 2
      leaf.add(sticker)
      windows.push({ side: s, z: zc, door: true })
    }
    put(shell, box(0.05, DOOR_H - 0.04, 0.03), m.rubber, s * (W2 - 0.005), DOOR_H / 2, b.mid) // centre seal
    // Floor threshold (ribbed aluminium) in the door well.
    put(shell, box(0.5, 0.012, b.len - 0.1), m.strip, s * (W2 - 0.25), 0.006, b.mid)
    // Route map on the header, intercom box beside the door.
    put(shell, new PlaneGeometry(0.95, 0.18), m.route, s * (W2 - 0.005), (H + DOOR_H) / 2 + 0.02, b.mid, 0, -s * Math.PI / 2)
    put(props, box(0.06, 0.2, 0.13), m.frame, s * (W2 - 0.03), 1.4, b.z0 - 0.12)
    put(props, new CylinderGeometry(0.022, 0.022, 0.02, 12), m.red, s * (W2 - 0.065), 1.43, b.z0 - 0.12, 0, 0, Math.PI / 2)
    sideDoors.push({ leaves, side: s, z: b.mid })
  }

  // Electrical cabinet in the vestibule corners.
  function vestibulePanel(s, b) {
    put(props, box(0.12, 1.7, b.len - 0.06), m.dark, s * (W2 - 0.06), 0.85, b.mid)
    for (let y = 0.3; y < 1.6; y += 0.09) put(props, box(0.01, 0.018, b.len - 0.18), m.black, s * (W2 - 0.125), y, b.mid)
    solid(0.08, 0.85, b.len / 2, s * (W2 - 0.06), 0.85, b.mid)
  }

  // --- Grab rails + roof brackets ----------------------------------------------------
  const railLen = L - 1.2
  for (const s of [-1, 1]) {
    const rx = s * WAGON.railX
    put(props, new CylinderGeometry(0.019, 0.019, railLen, 12), m.pole, rx, WAGON.railY, 0, Math.PI / 2)
    for (let bz = -railLen / 2 + 0.4; bz <= railLen / 2; bz += 2.25) {
      const yTop = roofY(WAGON.railX)
      put(props, new CylinderGeometry(0.012, 0.012, yTop - WAGON.railY, 8), m.pole, rx, (yTop + WAGON.railY) / 2, bz)
      put(props, new CylinderGeometry(0.03, 0.03, 0.02, 10), m.strip, rx, yTop - 0.01, bz)
    }
  }

  // --- Light panels on the centre line ----------------------------------------------
  const lamps = []
  const nLamps = 7
  for (let i = 0; i < nLamps; i++) {
    const lz = -L / 2 + (L * (i + 0.5)) / nLamps
    const y = ROOF - 0.035
    put(shell, box(0.66, 0.06, 0.54), m.housing, 0, y, lz)
    // Each panel has its own material so they can die one by one (a rolling
    // blackout); the colour is driven every frame by run/index.js.
    const mat = m.lamp.clone()
    mat.userData = { ...m.lamp.userData }
    const panel = put(shell, plane(0.56, 0.44), mat, 0, y - 0.032, lz, Math.PI / 2)
    panel.castShadow = panel.receiveShadow = false
    lamps.push({ z: lz, panel, mat, flicker: i === 4 })
  }

  // --- End walls with arched doors ---------------------------------------------------
  const endDoors = []
  let frontDoor = null
  // Beyond the door ahead: the gangway (bellows, a tread plate) and the next car's
  // door with its lit window, where something sometimes stands.
  function buildGangway() {
    const z0 = -L / 2 - 0.1
    const g = new Group()
    const tread = new Mesh(box(0.98, 0.04, 0.56), m.frame)
    tread.position.set(0, 0.0, z0 - 0.26)
    tread.receiveShadow = true
    g.add(tread)
    const ribs = []
    for (let i = 0; i < 6; i++) {
      const z = z0 - 0.04 - i * 0.09
      const k = i % 2 ? 0.04 : 0
      ribs.push(box(0.07, 2.36, 0.05).translate(-0.6 - k, 1.18, z), box(0.07, 2.36, 0.05).translate(0.6 + k, 1.18, z), box(1.34 + k * 2, 0.07, 0.05).translate(0, 2.33 + k, z))
    }
    // Folds between the ribs (side walls and roof of the bellows).
    ribs.push(box(0.02, 2.36, 0.54).translate(-0.66, 1.18, z0 - 0.27), box(0.02, 2.36, 0.54).translate(0.66, 1.18, z0 - 0.27), box(1.34, 0.02, 0.54).translate(0, 2.4, z0 - 0.27))
    const bellows = new Mesh(mergeGeometries(ribs), m.rubber)
    bellows.receiveShadow = true
    g.add(bellows)
    // The next car's end: a door with a lit window.
    const nz = z0 - 0.55
    const door = new Mesh(box(1.3, 2.4, 0.04), m.door)
    door.position.set(0, 1.2, nz)
    const winFrame = new Mesh(box(0.62, 0.82, 0.02), m.dark)
    winFrame.position.set(0, 1.44, nz + 0.025)
    const win = new Mesh(new PlaneGeometry(0.54, 0.74), m.nextCar)
    win.position.set(0, 1.44, nz + 0.037)
    const shadow = new Mesh(new PlaneGeometry(0.42, 0.66), m.silhouette)
    shadow.position.set(0.04, 1.4, nz + 0.04)
    shadow.visible = false
    shadow.renderOrder = 3
    g.add(door, winFrame, win, shadow)
    root.add(g)
    frontDoor.nextWindow = win
    frontDoor.silhouette = shadow
    frontDoor.gangwayZ = z0 - 0.3
  }
  for (const end of [-1, 1]) {
    const dw = 0.88
    const dh = 2.02
    const r = 0.28
    const shape = new Shape()
    shape.moveTo(-W2, 0).lineTo(-dw / 2, 0).lineTo(-dw / 2, dh - r).quadraticCurveTo(-dw / 2, dh, -dw / 2 + r, dh).lineTo(dw / 2 - r, dh).quadraticCurveTo(dw / 2, dh, dw / 2, dh - r).lineTo(dw / 2, 0).lineTo(W2, 0).lineTo(W2, H)
    const seg = 20
    for (let i = 1; i <= seg; i++) {
      const a = ARC_A0 + ((Math.PI - 2 * ARC_A0) * i) / seg
      shape.lineTo(ARC_R * Math.cos(a), ARC_CY + ARC_R * Math.sin(a))
    }
    shape.closePath()
    const geo = new ExtrudeGeometry(shape, { depth: 0.1, bevelEnabled: false, curveSegments: 8 })
    if (end > 0) geo.rotateY(Math.PI)
    put(shell, geo, m.wall, 0, 0, end * L / 2 + end * 0.1)
    // Door frame + leaf + window + the void beyond.
    const frame = new Shape()
    roundRectArch(frame, -dw / 2 - 0.07, dw + 0.14, dh + 0.07, r + 0.07)
    const hole = new Path()
    roundRectArch(hole, -dw / 2, dw, dh, r)
    frame.holes.push(hole)
    const fg = new ExtrudeGeometry(frame, { depth: 0.05, bevelEnabled: false, curveSegments: 8 })
    if (end > 0) fg.rotateY(Math.PI)
    put(shell, fg, m.dark, 0, 0, end * L / 2)
    const leafShape = new Shape()
    roundRectArch(leafShape, -dw / 2, dw, dh, r)
    leafShape.holes.push(roundRectPath(new Path(), -0.26, 1.08, 0.52, 0.72, 0.1))
    const lg = new ExtrudeGeometry(leafShape, { depth: 0.04, bevelEnabled: false, curveSegments: 8 })
    if (end > 0) lg.rotateY(Math.PI)
    if (end < 0) {
      // The door ahead swings open into the car on a hinge at its left jamb, so its
      // leaf, glass and handle live in one group (not baked).
      const hinge = new Group()
      hinge.position.set(-dw / 2, 0, -L / 2 - 0.04)
      root.add(hinge)
      lg.translate(dw / 2, 0, 0)
      const leaf = new Mesh(lg, m.door)
      leaf.position.z = -0.02
      leaf.castShadow = leaf.receiveShadow = true
      const glass = new Mesh(new PlaneGeometry(0.54, 0.74), m.glass)
      glass.position.set(dw / 2, 1.44, -0.04)
      glass.renderOrder = 2
      const handle = new Mesh(box(0.03, 0.03, 0.06), m.strip)
      handle.position.set(dw / 2 + 0.3, 1.0, 0.045)
      const plateIn = new Mesh(box(0.08, 0.16, 0.012), m.dark)
      plateIn.position.set(dw / 2 + 0.3, 1.0, 0.026)
      hinge.add(leaf, glass, handle, plateIn)
      endDoors.push(leaf)
      frontDoor = { hinge, leaf, width: dw, z: -L / 2 }
      buildGangway()
    } else {
      const leaf = put(root, lg, m.door, 0, 0, end * L / 2 + end * 0.06)
      put(glassG, new PlaneGeometry(0.54, 0.74), m.glass, 0, 1.44, end * L / 2 + end * 0.08, 0, Math.PI)
      put(shell, new PlaneGeometry(1.2, 2.4), m.void, 0, 1.2, end * L / 2 + end * 0.6, 0, Math.PI)
      put(props, box(0.03, 0.03, 0.06), m.strip, 0.3, 1.0, end * (L / 2 - 0.005))
      endDoors.push(leaf)
    }
    solid(W2, ROOF / 2, 0.1, 0, ROOF / 2, end * (L / 2 + 0.1))
    // Number plate above the door, ads either side, an extinguisher, the emergency stop sign.
    const face = end > 0 ? Math.PI : 0
    const fz = end * L / 2 - end * 0.012
    put(shell, new PlaneGeometry(0.5, 0.19), m.plate, 0, dh + 0.2, fz, 0, face)
    for (const [k, side] of [[0, -1], [1, 1]]) {
      const ax = side * 1.35
      put(shell, box(0.74, 0.5, 0.02), m.frame, ax, 1.55, fz - end * 0.01)
      put(shell, new PlaneGeometry(0.68, 0.44), m.ads[(end > 0 ? 2 : 0) + k], ax, 1.55, fz - end * 0.022, 0, face)
    }
    put(shell, new PlaneGeometry(0.5, 0.12), m.exit, -1.35, 2.0, fz - end * 0.005, 0, face)
    if (end < 0) {
      put(props, new CylinderGeometry(0.075, 0.075, 0.45, 16), m.red, 0.72, 0.48, fz - end * 0.09)
      put(props, new SphereGeometry(0.075, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), m.red, 0.72, 0.705, fz - end * 0.09)
      put(props, box(0.04, 0.08, 0.04), m.black, 0.72, 0.78, fz - end * 0.09)
      put(props, new TorusGeometry(0.05, 0.008, 6, 12, Math.PI), m.black, 0.72, 0.8, fz - end * 0.09)
      put(props, box(0.2, 0.04, 0.03), m.dark, 0.72, 0.62, fz - end * 0.02)
    }
  }

  function roundRectArch(p, x, w, h, r) {
    p.moveTo(x, 0)
    p.lineTo(x + w, 0)
    p.lineTo(x + w, h - r)
    p.quadraticCurveTo(x + w, h, x + w - r, h)
    p.lineTo(x + r, h)
    p.quadraticCurveTo(x, h, x, h - r)
    p.closePath()
  }

  // --- Tunnel outside ---------------------------------------------------------------
  const TL = 70
  const tunnelWalls = []
  for (const s of [-1, 1]) {
    const wall = new Mesh(plane(TL, 4.6), m.tunnel)
    wall.position.set(s * (W2 + 0.95), 1.4, 0)
    wall.rotation.y = -s * Math.PI / 2
    wall.receiveShadow = false
    root.add(wall)
    tunnelWalls.push(wall)
  }
  // Re-map the tunnel UVs to 0..1 (the texture repeats via .repeat).
  // (The left wall's u is flipped so both walls scroll the same way along the car.)
  for (const w of tunnelWalls) {
    const uv = w.geometry.attributes.uv
    const flip = w.position.x < 0
    for (let i = 0; i < uv.count; i++) uv.setXY(i, flip ? 1 - uv.getX(i) / TL : uv.getX(i) / TL, uv.getY(i) / 4.6)
  }
  const tFloor = new Mesh(new PlaneGeometry(W2 * 2 + 2, TL), m.tunnelDark)
  tFloor.rotation.x = -Math.PI / 2
  tFloor.position.y = -0.7
  root.add(tFloor)
  // Lamps on the tunnel walls (they move; see run/index.js).
  const tunnelLamps = []
  const lampGeo = box(0.12, 0.08, 0.3)
  const cageGeo = box(0.16, 0.12, 0.36)
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const g = new Group()
      const bulb = new Mesh(lampGeo, m.tunnelLamp)
      const cage = new Mesh(cageGeo, m.dark)
      cage.position.x = s * 0.05
      g.add(cage, bulb)
      bulb.position.x = -s * 0.03
      g.position.set(s * (W2 + 0.9), 2.35, 0)
      root.add(g)
      tunnelLamps.push({ g, side: s, offset: i * WAGON.ride.lampSpacing + (s > 0 ? WAGON.ride.lampSpacing / 2 : 0) })
    }
  }

  // --- Bake static meshes (one mesh per material and shadow flag) ---------------------
  bakeGroup(shell)
  bakeGroup(glassG)
  for (const g of glassG.children) {
    g.renderOrder = 2
    g.castShadow = g.receiveShadow = false
  }
  bakeGroup(props)

  return { root, length: L, lamps, sideDoors, endDoors, frontDoor, seats, windows, tunnelWalls, tunnelLamps, shell, props, mats: m }
}

const rel = new Matrix4()
function bakeGroup(group) {
  group.updateMatrixWorld(true)
  const inv = group.matrixWorld.clone().invert()
  const groups = new Map()
  const victims = []
  for (const o of group.children) {
    if (!o.isMesh || o.renderOrder !== 0) continue
    const key = `${o.material.uuid}|${o.castShadow}`
    let e = groups.get(key)
    if (!e) groups.set(key, (e = { mat: o.material, cast: o.castShadow, geos: [] }))
    rel.multiplyMatrices(inv, o.matrixWorld)
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()
    for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(n)) g.deleteAttribute(n)
    g.clearGroups()
    e.geos.push(g.applyMatrix4(rel))
    victims.push(o)
  }
  for (const o of victims) {
    group.remove(o)
    o.geometry.dispose()
  }
  for (const { mat, cast, geos } of groups.values()) {
    const merged = mergeGeometries(geos)
    for (const g of geos) g.dispose()
    if (!merged) continue
    const mesh = new Mesh(merged, mat)
    mesh.castShadow = cast
    mesh.receiveShadow = true
    group.add(mesh)
  }
}


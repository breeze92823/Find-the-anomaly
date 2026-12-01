// The monster hiding among the riders. createMonster(figure) dresses one rider
// (built by passengers.js with both arms live) with what it really is, all
// hidden until needed:
//   - its own flesh material: corruption (dark veins that pulse red), charring
//     and a burning dissolve (noise cut with an ember edge that blooms);
//   - a vertebral neck that stretches far past human, the true face on the
//     faceless head (bruised cracked skin, black sockets with ember pupils and
//     a glow, a jaw that dislocates open on a maw of teeth) and claws.
//   - extra arms under the coat (the 'hands' anomaly).
// Its anomalies (run/anomalies.js) run every frame and write pose targets
// (neck, head, face, eyes, mouth, extra arms, lift, stillness) that are eased
// and applied here; it knows whether the player is looking at it (seen),
// aiming dead at it (aimed), or has it behind them. Plus the death when shot
// (shriek, convulse, burn to ash) and the lunge at the camera (the jumpscare).
// Events go out through onEvent(name, worldPos, monster): 'crack',
// 'crack-soft', 'snap', 'murmur', 'move', 'shriek', 'burn', 'ash', 'gone', 'lunge'.
import {
  AdditiveBlending, BoxGeometry, Color, ConeGeometry, CylinderGeometry, Float32BufferAttribute, Group, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, SphereGeometry, Sprite, SpriteMaterial, TorusGeometry, Vector3,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { WAGON } from '../config.js'
import { paintSoftDot } from '../textures.js'
import { neon } from '../propkit.js'
import { paintMaw, paintMonsterSkin, tex } from './paint.js'
import { BY_ID } from './anomalies.js'

// --- Materials ------------------------------------------------------------------------
let shared = null
function sharedMats() {
  if (shared) return shared
  shared = {
    socket: new MeshBasicMaterial({ color: '#030101' }),
    maw: new MeshBasicMaterial({ map: tex(paintMaw()) }),
    gums: new MeshStandardMaterial({ color: '#5a0f12', roughness: 0.3 }),
    teeth: new MeshStandardMaterial({ color: '#d6cbb0', roughness: 0.32 }),
    claw: new MeshStandardMaterial({ color: '#1a1414', roughness: 0.28, metalness: 0.35 }),
    eye: neon('#ff2a10', 9),
    dot: tex(paintSoftDot(64)),
    skin: tex(paintMonsterSkin()),
  }
  return shared
}

const NOISE = /* glsl */ `
  varying vec3 vDPos;
  uniform float uDissolve, uCorrupt, uPulse;
  uniform vec3 uEdge;
  float dHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float dNoise(vec3 x) {
    vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(dHash(i), dHash(i + vec3(1, 0, 0)), f.x), mix(dHash(i + vec3(0, 1, 0)), dHash(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(dHash(i + vec3(0, 0, 1)), dHash(i + vec3(1, 0, 1)), f.x), mix(dHash(i + vec3(0, 1, 1)), dHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }`

// Vertex-coloured flesh (same look as the riders until corrupted) that can rot and burn.
function fleshMaterial() {
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0 })
  const u = { uDissolve: { value: 0 }, uCorrupt: { value: 0 }, uPulse: { value: 0 }, uEdge: { value: new Color('#ff5a14') } }
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u)
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDPos = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${NOISE}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float dN = dNoise(vDPos * 7.0) * 0.65 + dNoise(vDPos * 21.0) * 0.35;
        float vv = dNoise(vDPos * 11.0 + 3.1);
        float vein = (1.0 - smoothstep(0.0, 0.035, abs(vv - 0.5))) * uCorrupt;
        diffuseColor.rgb *= 1.0 - uCorrupt * 0.4;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.26, 0.012, 0.018), vein);
        diffuseColor.rgb *= 1.0 - smoothstep(0.0, 0.3, uDissolve) * 0.9;
        float dCut = dN - uDissolve * 1.12 + 0.06;
        if (uDissolve > 0.001 && dCut < 0.0) discard;
        float dEdge = uDissolve > 0.001 ? 1.0 - smoothstep(0.0, 0.09, dCut) : 0.0;`,
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uEdge * dEdge * 6.0 + vec3(0.9, 0.05, 0.02) * vein * uPulse;')
  }
  m.customProgramCacheKey = () => 'monster-flesh'
  m.userData.u = u
  return m
}

// Vertex colour helper (one flat colour per part).
const tmpC = new Color()
function tint(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo
  tmpC.set(hex).convertSRGBToLinear()
  const n = g.attributes.position.count
  const c = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) c.set([tmpC.r, tmpC.g, tmpC.b], i * 3)
  g.setAttribute('color', new Float32BufferAttribute(c, 3))
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k)
  return g
}
const mergeAll = (list) => {
  const g = mergeGeometries(list)
  for (const p of list) p.dispose()
  return g
}

const ease = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k))
const clamp01 = (k) => (k < 0 ? 0 : k > 1 ? 1 : k)

// --- Builder ----------------------------------------------------------------------------
// f: a figure from passengers.js buildFigure(..., { monster: true }); ids: its anomalies
// (run/anomalies.js). It looks human until game.js opens a reveal window (show(len)).
export function createMonster(f, rnd, onEvent, ids = []) {
  const S = sharedMats()
  const skin = WAGON.colors.skin
  const flesh = fleshMaterial()
  const U = flesh.userData.u
  for (const mesh of [f.body, f.head, ...f.arms]) mesh.material = flesh
  const torsoY = f.neckY - 0.34

  // Neck: a column of vertebrae (unit height, scaled to the stretch).
  const neckParts = [tint(new CylinderGeometry(0.062, 0.08, 1, 10, 1, true).translate(0, 0.5, 0), skin)]
  for (let i = 0; i < 7; i++) {
    const y = (i + 0.5) / 7
    neckParts.push(tint(new TorusGeometry(0.068, 0.014, 5, 12).rotateX(Math.PI / 2).translate(0, y, 0), '#c9c4b6'))
    neckParts.push(tint(new BoxGeometry(0.035, 0.07, 0.035).translate(0, y, -0.075), '#b8b2a2'))
  }
  const neck = new Mesh(mergeAll(neckParts), flesh)
  neck.position.set(0, f.neckY - 0.02, 0)
  neck.visible = false
  neck.castShadow = true
  f.sway.add(neck)

  // Face: everything on the head that the faceless rider never shows, in three
  // parts that anomalies show separately: skin (cracks/veins), eyes, mouth.
  const skinMat = new MeshStandardMaterial({ map: S.skin, transparent: true, opacity: 0, roughness: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 })
  const decal = new Mesh(new PlaneGeometry(0.27, 0.31), skinMat)
  decal.position.set(0, 0.215, 0.2125)
  decal.visible = false
  f.head.add(decal)
  const eyes = new Group()
  eyes.visible = false
  f.head.add(eyes)
  const pupils = []
  const glowMat = new SpriteMaterial({ map: S.dot, color: '#ff2a12', transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, fog: false })
  for (const x of [-0.085, 0.085]) {
    const so = new Mesh(new SphereGeometry(0.052, 14, 10), S.socket)
    so.scale.set(1, 0.82, 0.32)
    so.position.set(x, 0.265, 0.205)
    const pu = new Mesh(new SphereGeometry(0.013, 10, 8), S.eye)
    pu.position.set(x * 1.04, 0.262, 0.222)
    const gl = new Sprite(glowMat)
    gl.position.set(x, 0.262, 0.24)
    gl.scale.setScalar(0.16)
    eyes.add(so, pu, gl)
    pupils.push(pu)
  }
  const mouth = new Group()
  mouth.visible = false
  mouth.position.z = 0.025 // just proud of the face, so it splits it open
  f.head.add(mouth)
  // The maw (fixed to the head) grows downward as the jaw drops.
  const maw = new Mesh(new BoxGeometry(0.19, 1, 0.05), S.maw)
  maw.position.set(0, 0.1, 0.165)
  mouth.add(maw)
  const teethTop = []
  for (let i = 0; i < 9; i++) {
    const x = -0.088 + i * 0.022
    const len = 0.035 + rnd() * 0.035 + (i === 1 || i === 7 ? 0.03 : 0)
    teethTop.push(new ConeGeometry(0.01, len, 5).rotateX(Math.PI).translate(x, 0.142 - len / 2, 0.198 + rnd() * 0.006))
  }
  teethTop.push(new BoxGeometry(0.22, 0.02, 0.03).translate(0, 0.148, 0.19))
  const upper = new Mesh(mergeGeometries(teethTop.map((g) => (g.index ? g.toNonIndexed() : g))), S.teeth)
  const gumTop = new Mesh(new BoxGeometry(0.22, 0.022, 0.035), S.gums)
  gumTop.position.set(0, 0.155, 0.19)
  mouth.add(upper, gumTop)
  // Lower jaw on a hinge inside the head.
  const jaw = new Group()
  jaw.position.set(0, 0.04, 0)
  mouth.add(jaw)
  const chin = new Mesh(tint(new BoxGeometry(0.33, 0.085, 0.25).translate(0, -0.03, 0.095), skin), flesh)
  const teethLow = []
  for (let i = 0; i < 8; i++) {
    const x = -0.077 + i * 0.022
    const len = 0.03 + rnd() * 0.03
    teethLow.push(new ConeGeometry(0.009, len, 5).translate(x, 0.015 + len / 2, 0.205 + rnd() * 0.006).toNonIndexed())
  }
  const lower = new Mesh(mergeGeometries(teethLow), S.teeth)
  const gumLow = new Mesh(new BoxGeometry(0.2, 0.02, 0.03), S.gums)
  gumLow.position.set(0, 0.012, 0.2)
  jaw.add(chin, lower, gumLow)
  const toothMeshes = [upper, gumTop, lower, gumLow]

  // Claws on both hands (grown out from the fingertips).
  const clawGeo = (elbow, scale = 1) => {
    const dir = new Vector3(0, -1, 0).applyAxisAngle(new Vector3(1, 0, 0), elbow)
    const hand = new Vector3(0, -0.34, 0).applyAxisAngle(new Vector3(1, 0, 0), elbow).add(new Vector3(0, -0.32, 0))
    const parts = []
    for (const [dx, len] of [[-0.09, 0.15], [-0.03, 0.19], [0.03, 0.2], [0.09, 0.16]]) {
      const c = new ConeGeometry(0.013, len * scale, 5).translate(0, (len * scale) / 2, 0)
      c.rotateX(Math.PI + elbow)
      c.translate(hand.x + dx * scale, hand.y, hand.z).translate(dir.x * 0.08, dir.y * 0.08, dir.z * 0.08)
      parts.push(c.toNonIndexed())
    }
    return { geo: mergeGeometries(parts), hand }
  }
  const claws = f.arms.map((arm) => {
    const { geo, hand } = clawGeo(arm.userData.elbow ?? -1.1)
    const mesh = new Mesh(geo, S.claw)
    mesh.visible = false
    mesh.userData.hand = hand
    arm.add(mesh)
    return mesh
  })

  // Extra arms (the 'hands' anomaly): long, thin, grey, from under the coat at the
  // ribs. Built for every monster (cheap) but only shown when an anomaly asks.
  const extras = []
  // Their own pale flesh with a faint ember glow, so they show in the dark.
  const extraMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.55, emissive: '#5a120c', emissiveIntensity: 0 })
  for (const side of [-1, 1]) {
    const pivot = new Group()
    pivot.position.set(side * 0.3, torsoY - 0.12, 0.08)
    const parts = [tint(new BoxGeometry(0.1, 0.62, 0.1).translate(0, -0.31, 0), '#d8d2c4')]
    const fore = tint(new BoxGeometry(0.085, 0.62, 0.085).translate(0, -0.31, 0), '#c4bdae')
    fore.rotateX(-1.2)
    fore.translate(0, -0.62, 0)
    parts.push(fore)
    const arm = new Mesh(mergeAll(parts), extraMat)
    arm.castShadow = true
    const c = clawGeo(-0.9, 0.9)
    const cl = new Mesh(c.geo, S.claw)
    cl.position.set(0, 0.07, 0.05)
    arm.add(cl)
    pivot.add(arm)
    pivot.visible = false
    f.sway.add(pivot)
    extras.push({ pivot, side })
  }

  // --- State ----------------------------------------------------------------------
  const st = {
    mode: 'idle', // idle | reveal | dead | lunge
    t: 0,
    k: { stretch: 0, turn: 0, tilt: 0, nod: 0, jaw: 0, face: 0, eyes: 0, mouth: 0, extra: 0, lift: 0, stareK: 0, claws: 0, grow: 0 },
    win: 0, // s of the reveal window left
    wk: 0, // 0..1 the window snapping in / out
    burnAt: 0,
    from: new Vector3(),
  }
  const out = { stretch: 0, turn: 0, tilt: 0, nod: 0, jaw: 0, face: 0, eyes: 0, mouth: 0, extra: 0, lift: 0, still: 0, late: 0, stareK: 0, armJerk: 0, armsUp: 0, grow: 0 }
  const headW = new Vector3()
  const tmp = new Vector3()
  const tmp2 = new Vector3()

  // Anomaly instances.
  const list = ids.map((id) => ({ def: BY_ID[id] })).filter((a) => a.def)

  const emit = (name) => {
    f.head.getWorldPosition(headW)
    headW.y += 0.2
    if (name === 'burn' || name === 'ash') {
      // Somewhere along the body, not just the head.
      f.root.getWorldPosition(tmp2)
      headW.lerp(tmp2.setY(tmp2.y + 0.45), Math.random() * 0.85)
    }
    onEvent?.(name, headW, api)
  }

  // Applies eased pose values to the figure.
  function apply(k, dt, ctx) {
    const head = f.head
    neck.visible = k.stretch > 0.01 && f.root.visible
    neck.scale.set(1, Math.max(0.01, k.stretch + 0.04), 1)
    head.position.y = f.neckY + k.stretch
    decal.visible = k.face > 0.01
    skinMat.opacity = k.face
    eyes.visible = k.eyes > 0.01
    glowMat.opacity = k.eyes * 0.9
    for (const p of pupils) p.scale.setScalar(0.4 + k.eyes * 0.6)
    mouth.visible = k.mouth > 0.01
    jaw.rotation.x = k.jaw * 0.78
    jaw.position.y = 0.04 - k.jaw * 0.15
    const h = 0.05 + k.jaw * 0.3
    maw.scale.y = h
    maw.position.y = 0.142 - h / 2
    U.uCorrupt.value = Math.max(k.face, k.eyes * 0.3)
    for (const c of claws) {
      c.visible = k.claws > 0.01
      c.scale.setScalar(Math.max(0.01, k.claws))
      c.position.copy(c.userData.hand).multiplyScalar(1 - k.claws)
    }
    // Extra arms unfold, writhing slowly.
    extraMat.emissiveIntensity = k.extra * (0.8 + Math.sin(ctx.t * 5) * 0.2)
    for (const e of extras) {
      e.pivot.visible = k.extra > 0.02 && f.root.visible
      if (!e.pivot.visible) continue
      const t = ctx.t
      // Unfold out to the sides like a spider's legs, fingers reaching for the aisle.
      e.pivot.scale.setScalar(0.35 + k.extra * 0.75)
      e.pivot.rotation.set(-0.35 - k.extra * 0.55 + Math.sin(t * 1.7 + e.side) * 0.1, e.side * 0.35, e.side * (0.4 + k.extra * 0.95 + Math.sin(t * 2.3 + e.side * 2) * 0.08))
    }
    f.root.position.y = k.lift
    // Too Tall: a little too long everywhere while it shows.
    f.sway.scale.set(1 - k.grow * 0.04, 1 + k.grow * 0.12, 1 - k.grow * 0.04)
  }

  const api = {
    f,
    ids,
    seen: false, // the player is looking right at it
    aimed: false, // ... dead centre (for aiming)
    behind: false, // it is behind the player
    dist: 99,
    dot: 0, // cos of the angle between the view and its head
    // Flashlight (game.js torchStep): s held in the beam, shown to it already this wagon.
    beamT: 0,
    beamed: false,
    episodes: 0, // reveal windows it has had this wagon
    boost: 1, // pose exaggeration (game.js sets it from TRAIN.wagons[].boost: the easy first cars)
    get mode() {
      return st.mode
    },
    get alive() {
      return st.mode === 'idle'
    },
    // In a reveal window now.
    get showing() {
      return st.win > 0
    },
    emit,
    headWorld(out) {
      f.head.getWorldPosition(out)
      out.y += 0.2
      return out
    },
    // A reveal window: its anomalies snap in for `len` s, then snap out (game.js flickers the
    // lights as they go). A window already open is only extended.
    show(len) {
      if (st.mode !== 'idle') return false
      if (st.win <= 0) {
        api.episodes++
        for (const a of list) a.def.start?.(a, api, rnd)
      }
      st.win = Math.max(st.win, len)
      return true
    },
    // Ends a window at once (a kill, the attack).
    hide() {
      st.win = 0
    },
    // Shot: shriek, convulse, burn to ash.
    reveal() {
      if (st.mode !== 'idle') return
      st.mode = 'reveal'
      st.t = 0
      st.burnAt = 0
      f.body.castShadow = f.head.castShadow = false
      emit('shriek')
    },
    // The attack: leaps from its seat into the camera.
    lunge() {
      st.mode = 'lunge'
      st.t = 0
      f.root.getWorldPosition(st.from)
      emit('lunge')
    },
    // ctx: { t, camPos, camFwd, parent, dark (0..1 lights out), aiming }
    update(dt, ctx) {
      st.t += dt
      const life = f.life
      const k = st.k
      // Where the player is looking.
      api.headWorld(headW)
      tmp.copy(headW).sub(ctx.camPos)
      api.dist = tmp.length()
      const dot = tmp.dot(ctx.camFwd) / api.dist
      api.dot = dot
      api.seen = f.root.visible && api.dist < 17 && dot > 0.955
      api.aimed = api.dist < 17 && dot > 0.992
      api.behind = dot < -0.2

      if (st.mode === 'idle') {
        for (const key in out) out[key] = 0
        // The reveal window snaps in (~0.07 s) and out (~0.09 s, under the lights' flicker).
        st.win = Math.max(0, st.win - dt)
        st.wk = st.win > 0 ? Math.min(1, st.wk + dt / 0.07) : Math.max(0, st.wk - dt / 0.09)
        const wk = ease(st.wk)
        for (const a of list) {
          a.def.inDark?.(a, api, dt, ctx)
          if (wk > 0) a.def.show(a, api, dt, ctx, out, wk)
        }
        if (life) {
          life.still = out.still > 0.5
          life.fidget = false
          life.late = out.late > 0.5
          life.jerk = out.armJerk
        }
        // The window is already shaped (snaps in and out), so the pose follows it directly.
        // The easy first cars push the bends further (api.boost), within what still reads.
        const B = api.boost
        k.stretch = out.stretch * B
        k.turn = Math.max(-Math.PI, Math.min(Math.PI, out.turn * B))
        k.tilt = Math.max(-1.5, Math.min(1.5, out.tilt * B))
        k.nod = out.nod * B
        k.jaw = out.jaw
        k.face = out.face
        k.eyes = out.eyes
        k.mouth = out.mouth
        k.extra = out.extra
        k.lift = out.lift * B
        k.grow = out.grow
        k.stareK = out.stareK
        k.claws = out.extra
        U.uPulse.value = k.eyes * (0.5 + Math.sin(ctx.t * 6) * 0.3)
        apply(k, dt, ctx)
        // Head: extra rotation on top of the rider's own look; the stare turns it to the camera.
        const head = f.head
        let stareYaw = 0
        if (k.stareK > 0.01) {
          tmp.copy(ctx.camPos)
          f.root.worldToLocal(tmp)
          stareYaw = Math.atan2(tmp.x, tmp.z) * k.stareK
        }
        head.rotation.y += k.turn + stareYaw
        head.rotation.z += k.tilt
        head.rotation.x += k.nod
        if (k.stareK > 0.01) head.rotation.x *= 1 - k.stareK * 0.8
        if (out.armJerk > 0) for (const [i, a] of f.arms.entries()) a.rotation.x = a.userData.base.x + Math.sin(ctx.t * 61 + i * 2) * 0.4 * out.armJerk
        // Hands Up: both arms straight up over the head, a little spread.
        if (out.armsUp > 0) {
          for (const [i, a] of f.arms.entries()) {
            const b = a.userData.base
            a.rotation.x = b.x + (-2.9 - b.x) * out.armsUp
            a.rotation.z = b.z + (i ? 1 : -1) * 0.25 * out.armsUp
          }
        }
        return
      }

      if (st.mode === 'reveal') {
        if (life) life.frozen = true
        const t = st.t
        // Shriek: neck shoots up, face splits, jaw drops, claws out.
        k.stretch = 0.78 * ease(t / 0.2) - Math.max(0, t - 1.5) * 0.35
        k.face = k.eyes = k.mouth = ease(t / 0.25)
        k.jaw = clamp01(t / 0.22) * (0.85 + Math.sin(t * 31) * 0.15)
        k.claws = ease(t / 0.3)
        k.extra = Math.max(0, k.extra - dt * 2)
        k.lift = Math.max(0, k.lift - dt * 0.2)
        U.uPulse.value = 0.6 + Math.sin(t * 22) * 0.4
        // Convulsions fading as it burns.
        const shake = Math.max(0, 1 - t / 2.2)
        f.sway.rotation.z = (Math.sin(t * 47) * 0.12 + Math.sin(t * 29) * 0.08) * shake
        f.sway.rotation.x = Math.sin(t * 37) * 0.1 * shake - ease((t - 1.4) / 1.2) * 0.35
        for (const [i, a] of f.arms.entries()) {
          const b = a.userData.base
          a.rotation.set(b.x - 1.1 * shake + Math.sin(t * (26 + i * 7)) * 0.5 * shake, b.y, b.z + (i ? 1 : -1) * 0.5 * shake)
        }
        // Burning away.
        const burn = clamp01((t - 1.15) / 1.9)
        U.uDissolve.value = burn * burn * (3 - 2 * burn)
        if (burn > 0 && t >= st.burnAt) {
          st.burnAt = t + 0.16
          emit(burn < 0.85 ? 'burn' : 'ash')
        }
        for (const m of toothMeshes) m.visible = burn < 0.55
        eyes.visible = burn < 0.6
        if (f.prop) f.prop.visible = burn < 0.4
        if (f.flipPage && burn > 0.4) f.flipPage.visible = false
        apply(k, dt, ctx)
        glowMat.opacity = 0.9 * (1 - burn)
        f.head.rotation.set(Math.sin(t * 23) * 0.3 * shake + ease((t - 1.5) / 1) * 0.6, Math.sin(t * 19) * 0.6 * shake, Math.sin(t * 13 + 1) * 0.7 * shake + ease((t - 1.3) / 1) * 0.6)
        if (t > 3.1) {
          st.mode = 'dead'
          f.root.visible = false
          neck.visible = false
          emit('gone')
        }
        return
      }

      if (st.mode === 'lunge') {
        if (life) life.frozen = true
        const t = st.t
        k.stretch = 0.62 * ease(t / 0.22)
        k.face = k.eyes = k.mouth = ease(t / 0.18)
        k.jaw = Math.min(1, t / 0.2) * (0.75 + Math.abs(Math.sin(t * 11)) * 0.25)
        k.claws = ease(t / 0.25)
        k.extra = Math.max(k.extra, ease(t / 0.4) * (ids.includes('hands') ? 1 : 0))
        k.lift = 0
        U.uPulse.value = 0.8 + Math.sin(t * 30) * 0.2
        // Ends at arm's length, a little low (the open maw in the middle of the
        // screen), creeping closer while it holds you. Flies there from its seat.
        const fly = ease(clamp01((t - 0.12) / 0.32))
        const dist = 0.95 - Math.min(0.2, Math.max(0, t - 0.5) * 0.12)
        tmp.copy(ctx.camFwd).multiplyScalar(dist).add(ctx.camPos)
        tmp.y -= 0.06
        tmp.y -= (f.neckY + k.stretch + 0.21) * f.sway.scale.y
        tmp.sub(ctx.parent.position)
        tmp2.copy(st.from).sub(ctx.parent.position)
        f.root.position.lerpVectors(tmp2, tmp, fly)
        f.root.rotation.set(0, Math.atan2(-ctx.camFwd.x, -ctx.camFwd.z), 0)
        const shake = fly > 0.9 ? 1 : 0.3
        f.sway.rotation.z = Math.sin(t * 53) * 0.06 * shake
        f.sway.rotation.x = -0.15 + Math.sin(t * 41) * 0.05 * shake
        for (const [i, a] of f.arms.entries()) {
          const b = a.userData.base
          a.rotation.set(-2.2 + Math.sin(t * (19 + i * 5)) * 0.25, b.y * 0.3, (i ? 1 : -1) * (0.35 + Math.sin(t * 23 + i) * 0.15))
        }
        const flightY = f.root.position.y
        apply(k, dt, ctx)
        f.root.position.y = flightY // apply() sets the seat lift; keep the flight height
        f.head.rotation.set(-0.12 + Math.sin(t * 33) * 0.05, Math.sin(t * 27) * 0.06 * shake, 0.16 + Math.sin(t * 17) * 0.1 * shake)
      }
    },
    // Back on a seat (it changed seats in the dark, or the wagon is calm again).
    seat(seat) {
      f.root.position.set(seat.x, st.k.lift, seat.z)
      f.root.rotation.set(0, seat.side < 0 ? Math.PI / 2 : -Math.PI / 2, 0)
      if (f.life) {
        f.life.seat = seat
        f.life.side = seat.side
      }
    },
    dispose() {
      extraMat.dispose()
      flesh.dispose()
      skinMat.dispose()
      glowMat.dispose()
    },
  }
  return api
}

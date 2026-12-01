// First-person revolver (after the reference): a blued six-shot with a fluted
// cylinder, underlug barrel, wooden grip and a blocky sleeve + hand holding it.
// Parented to the camera. Idle breathing, walk bob, look lag, aim-down-sights
// (RMB), recoil with a cylinder advance, and the reload every shot needs:
// roll the gun, swing the cylinder out, punch the empties, load, snap shut, cock.
// Static parts are merged per material: the whole gun is ~7 draw calls.
import {
  AdditiveBlending, BoxGeometry, CircleGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, PointLight,
  Sprite, SpriteMaterial, TorusGeometry, Vector3,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { WAGON } from '../config.js'
import { paintFlash, paintLaminate, paintMetal, tex } from './paint.js'

const HIP = new Vector3(0.16, -0.125, -0.44)
const ADS = new Vector3(0.0, -0.062, -0.36) // sights on the centre dot
const MUZZLE = new Vector3(0, 0.024, -0.222)

function g(list, geo, x, y, z, rx = 0, ry = 0, rz = 0) {
  if (rx) geo.rotateX(rx)
  if (ry) geo.rotateY(ry)
  if (rz) geo.rotateZ(rz)
  geo.translate(x, y, z)
  for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k)
  list.push(geo.index ? geo.toNonIndexed() : geo)
}
const merge = (list) => mergeGeometries(list)

export function createViewmodel(camera) {
  const steelMat = new MeshStandardMaterial({ color: '#3a3c40', map: tex(paintMetal('#5a5c60', 256, 211, 260)), metalness: 0.88, roughness: 0.3, envMapIntensity: 1.2 })
  const darkMat = new MeshStandardMaterial({ color: '#0b0b0c', metalness: 0.5, roughness: 0.6 })
  const woodMat = new MeshStandardMaterial({ color: '#ffffff', map: tex(paintLaminate('#3a2016'), { repeat: [3, 3] }), roughness: 0.48, metalness: 0.05 })
  const brassMat = new MeshStandardMaterial({ color: '#b89040', metalness: 0.9, roughness: 0.28 })
  const sleeveMat = new MeshStandardMaterial({ color: '#9c8f58', roughness: 0.8 })
  const cuffMat = new MeshStandardMaterial({ color: '#1a1917', roughness: 0.85 })
  const skinMat = new MeshStandardMaterial({ color: '#b3ad9c', roughness: 0.75 })

  const root = new Group()
  root.position.copy(HIP)
  camera.add(root)
  const gun = new Group()
  gun.scale.setScalar(1.35) // the reference's revolver reads big on screen
  root.add(gun)

  // --- Frame, barrel, sights, guard (steel) ---------------------------------------
  const steel = []
  g(steel, new BoxGeometry(0.034, 0.056, 0.1), 0, -0.002, 0.004)
  g(steel, new BoxGeometry(0.028, 0.014, 0.08), 0, 0.034, -0.012) // top strap
  g(steel, new CylinderGeometry(0.0118, 0.0118, 0.17, 16), 0, 0.024, -0.135, Math.PI / 2)
  g(steel, new BoxGeometry(0.02, 0.022, 0.15), 0, 0.006, -0.135) // full underlug
  g(steel, new BoxGeometry(0.008, 0.012, 0.16), 0, 0.036, -0.13) // vent rib
  g(steel, new BoxGeometry(0.004, 0.014, 0.012), 0, 0.045, -0.208) // front sight
  g(steel, new BoxGeometry(0.014, 0.008, 0.01), 0, 0.044, 0.035) // rear sight
  g(steel, new TorusGeometry(0.019, 0.0035, 6, 14, Math.PI), 0, -0.032, -0.004, 0, Math.PI / 2, Math.PI)
  g(steel, new BoxGeometry(0.03, 0.02, 0.03), 0, -0.04, 0.045) // grip frame
  g(steel, new BoxGeometry(0.03, 0.012, 0.05), 0, -0.13, 0.072, 0.32) // butt cap
  g(steel, new CylinderGeometry(0.0034, 0.0034, 0.12, 8), 0, -0.006, -0.1, Math.PI / 2) // ejector rod
  const steelMesh = new Mesh(merge(steel), steelMat)
  const dark = []
  g(dark, new CircleGeometry(0.0072, 12), 0, 0.024, -0.2205, Math.PI) // bore
  g(dark, new BoxGeometry(0.0045, 0.022, 0.006), 0, -0.03, -0.006, 0.25) // trigger
  g(dark, new BoxGeometry(0.036, 0.014, 0.024), 0, 0.006, 0.03) // recoil shield shadow
  const darkMesh = new Mesh(merge(dark), darkMat)
  const wood = []
  g(wood, new BoxGeometry(0.031, 0.1, 0.044), 0, -0.085, 0.062, 0.32)
  const woodMesh = new Mesh(merge(wood), woodMat)
  gun.add(steelMesh, darkMesh, woodMesh)

  // --- Hammer (cocks) -------------------------------------------------------------------
  const hammer = new Mesh(merge([(() => { const b = new BoxGeometry(0.01, 0.032, 0.014); b.translate(0, 0.016, 0); return b })(), (() => { const b = new BoxGeometry(0.012, 0.008, 0.02); b.translate(0, 0.032, 0.01); return b })()]), steelMat)
  hammer.position.set(0, 0.028, 0.05)
  hammer.rotation.x = 0.6 // cocked
  gun.add(hammer)

  // --- Cylinder (turns on each shot, swings out to reload) ------------------------------
  const crane = new Group() // swings left on reload
  crane.position.set(0, 0.008, -0.02)
  gun.add(crane)
  const cyl = new Group()
  crane.add(cyl)
  cyl.position.set(0, 0.012, 0)
  const cylList = []
  g(cylList, new CylinderGeometry(0.03, 0.03, 0.056, 18), 0, 0, 0, Math.PI / 2)
  const cylMesh = new Mesh(merge(cylList), steelMat)
  const flutes = []
  const holes = []
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6
    g(flutes, new BoxGeometry(0.008, 0.004, 0.036), Math.cos(a) * 0.029, Math.sin(a) * 0.029, 0, 0, 0, a + Math.PI / 2)
    g(holes, new CircleGeometry(0.0062, 10), Math.cos(a + Math.PI / 6) * 0.018, Math.sin(a + Math.PI / 6) * 0.018, -0.0285, Math.PI)
  }
  const fluteMesh = new Mesh(merge(flutes), darkMat)
  const holeMesh = new Mesh(merge(holes), darkMat)
  // Rounds (brass heads at the back of the chambers).
  const roundsList = []
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 3
    g(roundsList, new CylinderGeometry(0.0064, 0.0064, 0.06, 10), Math.cos(a) * 0.018, Math.sin(a) * 0.018, 0.003, Math.PI / 2)
  }
  const rounds = new Mesh(merge(roundsList), brassMat)
  cyl.add(cylMesh, fluteMesh, holeMesh, rounds)

  // --- Hand and sleeve (blocky, like the riders) --------------------------------------
  const hand = new Mesh(new BoxGeometry(0.052, 0.08, 0.075), skinMat)
  hand.position.set(0.004, -0.075, 0.07)
  hand.rotation.x = 0.32
  const thumb = new Mesh(new BoxGeometry(0.02, 0.02, 0.05), skinMat)
  thumb.position.set(-0.024, -0.035, 0.035)
  gun.add(hand, thumb)
  // The blocky arm runs from the hand back to the bottom-right corner, always in
  // view like the reference: beige sleeve with a dark inset panel on its top face.
  const arm = new Group()
  arm.position.set(0.015, -0.11, 0.1)
  arm.lookAt(0.3, -0.33, 0.48)
  const cuff = new Mesh(new BoxGeometry(0.09, 0.09, 0.05), cuffMat)
  cuff.position.z = 0.03
  const sleeve = new Mesh(new BoxGeometry(0.15, 0.15, 0.55), sleeveMat)
  sleeve.position.z = 0.32
  const inset = new Mesh(new BoxGeometry(0.12, 0.01, 0.5), cuffMat)
  inset.position.set(0, 0.073, 0.34)
  arm.add(cuff, sleeve, inset)
  const armHolder = new Group()
  armHolder.scale.copy(gun.scale)
  armHolder.add(arm)
  root.add(armHolder)

  // --- Muzzle flash: sprite + light (the light always exists so shaders never recompile).
  const flash = new Sprite(new SpriteMaterial({ map: tex(paintFlash()), blending: AdditiveBlending, depthWrite: false, transparent: true, fog: false }))
  flash.material.color.setScalar(3)
  flash.position.copy(MUZZLE).add(new Vector3(0, 0, -0.04))
  flash.visible = false
  gun.add(flash)
  const light = new PointLight('#ffb35a', 0, 7, 2)
  light.position.copy(MUZZLE).add(new Vector3(0, 0.02, -0.05))
  gun.add(light)

  for (const o of [steelMesh, woodMesh, hammer, cylMesh, hand, sleeve]) o.castShadow = false

  // --- State -------------------------------------------------------------------------
  const st = {
    loaded: true,
    reload: -1, // 0..1 while reloading
    aim: 0, // eased 0..1
    recoil: 0,
    recoilV: 0,
    cylTurn: 0,
    cylTarget: 0,
    bob: 0,
    lagX: 0,
    lagY: 0,
    flashT: 0,
    events: null,
  }
  const lastLook = { yaw: 0, pitch: 0, init: false }
  const tmp = new Vector3()

  const smooth = (a, b, t) => {
    const k = Math.min(1, Math.max(0, (t - a) / (b - a)))
    return k * k * (3 - 2 * k)
  }

  return {
    root,
    get loaded() {
      return st.loaded && st.reload < 0
    },
    get reloading() {
      return st.reload >= 0
    },
    // World position of the muzzle (for smoke).
    muzzle(out) {
      return gun.localToWorld(out.copy(MUZZLE))
    },
    // Returns true if a shot went off. onReloadStep(name) fires at each reload beat.
    fire() {
      if (!st.loaded || st.reload >= 0) return false
      st.loaded = false
      st.recoilV += 26
      st.cylTarget += Math.PI / 3
      st.flashT = 0.06
      flash.visible = true
      flash.material.rotation = Math.random() * Math.PI
      flash.scale.setScalar(0.12 + Math.random() * 0.06)
      light.intensity = 3.5
      hammer.rotation.x = 0
      return true
    },
    startReload() {
      if (st.reload >= 0 || st.loaded) return false
      st.reload = 0
      st.events = ['latch', 'swing', 'eject', 'insert', 'spin', 'close', 'cock']
      return true
    },
    reset() {
      st.loaded = true
      st.reload = -1
      st.recoil = st.recoilV = 0
      rounds.visible = true
      crane.position.x = 0
      hammer.rotation.x = 0.6
      lastLook.init = false
    },
    // aiming: RMB held; speed: m/s on the ground; yaw/pitch: camera angles; onBeat(name) for sounds.
    update(dt, { aiming, speed, yaw, pitch, crouch }, onBeat) {
      // Look lag (the gun trails the view a little).
      if (!lastLook.init) {
        lastLook.yaw = yaw
        lastLook.pitch = pitch
        lastLook.init = true
      }
      let dy = yaw - lastLook.yaw
      dy = Math.max(-0.12, Math.min(0.12, Math.atan2(Math.sin(dy), Math.cos(dy))))
      const dp = Math.max(-0.12, Math.min(0.12, pitch - lastLook.pitch))
      lastLook.yaw = yaw
      lastLook.pitch = pitch
      st.lagX += (dy * 0.9 - st.lagX) * Math.min(1, dt * 10)
      st.lagY += (dp * 0.9 - st.lagY) * Math.min(1, dt * 10)
      st.lagX *= Math.exp(-dt * 8)
      st.lagY *= Math.exp(-dt * 8)

      st.aim += ((aiming && st.reload < 0 ? 1 : 0) - st.aim) * Math.min(1, dt * 12)
      const k = 1 - st.aim * 0.85
      st.bob += dt * speed * 1.75
      const move = Math.min(1, speed / 5)

      // Recoil spring.
      st.recoilV += (-st.recoil * 220 - st.recoilV * 22) * dt
      st.recoil += st.recoilV * dt

      // Reload timeline.
      let rl = 0
      let swing = 0
      if (st.reload >= 0) {
        st.reload += dt / WAGON.reload
        const t = st.reload
        rl = smooth(0, 0.16, t) * (1 - smooth(0.84, 1, t))
        swing = smooth(0.1, 0.2, t) * (1 - smooth(0.74, 0.82, t))
        const beats = { latch: 0.05, swing: 0.12, eject: 0.3, insert: 0.5, spin: 0.68, close: 0.78, cock: 0.9 }
        while (st.events.length && t >= beats[st.events[0]]) {
          const b = st.events.shift()
          if (b === 'eject') rounds.visible = false
          if (b === 'insert') rounds.visible = true
          if (b === 'spin') st.cylTarget += Math.PI * 2
          if (b === 'cock') hammer.rotation.x = 0.6
          onBeat?.(b)
        }
        if (t >= 1) {
          st.reload = -1
          st.loaded = true
        }
      }
      crane.position.x = -0.042 * swing
      crane.rotation.z = 0.25 * swing
      st.cylTurn += (st.cylTarget - st.cylTurn) * Math.min(1, dt * (st.reload >= 0 ? 6 : 28))
      cyl.rotation.z = st.cylTurn

      // Pose.
      const base = tmp.lerpVectors(HIP, ADS, st.aim)
      const bx = Math.sin(st.bob) * 0.009 * move * k
      const by = -Math.abs(Math.cos(st.bob)) * 0.011 * move * k
      const breath = Math.sin(performance.now() * 0.0016) * 0.0025 * k
      root.position.set(base.x + bx - st.lagX * 0.05 - rl * 0.02, base.y + by + breath + st.lagY * 0.04 - rl * 0.02 - (crouch ? 0.01 : 0), base.z + st.recoil * 0.022)
      root.rotation.set(st.recoil * 0.2 + st.lagY * 0.4, -0.05 * (1 - st.aim) + st.lagX * 0.6, st.lagX * 0.3)
      // Reload: the wrist rolls the gun over and tips the muzzle up; the arm stays put.
      gun.position.set(-rl * 0.035, rl * 0.02, rl * 0.02)
      gun.rotation.set(rl * 0.5, rl * 0.1, rl * 0.85)

      // Flash.
      if (st.flashT > 0) {
        st.flashT -= dt
        light.intensity *= 0.6
        if (st.flashT <= 0) {
          flash.visible = false
          light.intensity = 0
        }
      }
    },
  }
}

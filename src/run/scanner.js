// The handheld anomaly scanner (after the reference): a boxy dark device with an antenna, a
// knob, a red button and a small CRT screen, held in the left hand on the camera. Q takes it
// out / puts it away; holding LMB or RMB on a passenger fills the screen's bar over
// WAGON.scanTime, then the screen reads HUMAN (green) or ANOMALY DETECTED / NOT HUMAN (red)
// and the passenger glows grey or red for WAGON.scanShow s (mark()).
// Free in the tutorial; on a real ride every reading costs Coins (WAGON.scanner, run/index.js).
import {
  BoxGeometry, CanvasTexture, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace,
} from 'three'
import { WAGON } from '../config.js'
import { paintScanScreen } from './paint.js'

const SHOWN = { x: -0.15, y: -0.105, z: -0.34 }
const HIDDEN_DROP = 0.22

export function createScanner(camera) {
  const root = new Group()
  root.position.set(SHOWN.x, SHOWN.y - HIDDEN_DROP, SHOWN.z)
  root.rotation.set(0.12, 0.38, 0.05)
  root.visible = false
  camera.add(root)

  const body = new MeshStandardMaterial({ color: '#1b1b1d', roughness: 0.55, metalness: 0.35 })
  const trim = new MeshStandardMaterial({ color: '#4a4a4e', roughness: 0.4, metalness: 0.8 })
  const redMat = new MeshStandardMaterial({ color: '#c42a22', roughness: 0.4, emissive: '#5a0a06' })
  const sleeve = new MeshStandardMaterial({ color: '#9c8f58', roughness: 0.8 })
  const skin = new MeshStandardMaterial({ color: '#b3ad9c', roughness: 0.75 })
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new Mesh(geo, mat)
    m.position.set(x, y, z)
    m.rotation.set(rx, ry, rz)
    root.add(m)
    return m
  }
  add(new BoxGeometry(0.13, 0.1, 0.035), body, 0, 0, 0)
  add(new BoxGeometry(0.136, 0.012, 0.04), trim, 0, 0.052, 0) // top rail
  add(new BoxGeometry(0.02, 0.06, 0.03), trim, -0.072, 0.0, 0) // side clamp
  add(new BoxGeometry(0.02, 0.06, 0.03), trim, 0.072, 0.0, 0)
  add(new CylinderGeometry(0.0035, 0.0035, 0.11, 6), body, 0.045, 0.11, -0.004) // antenna
  add(new BoxGeometry(0.022, 0.012, 0.012), redMat, -0.03, 0.062, 0.004) // top lamp
  add(new CylinderGeometry(0.011, 0.011, 0.01, 14), trim, 0.012, -0.036, 0.019, Math.PI / 2) // knob
  add(new BoxGeometry(0.014, 0.014, 0.008), redMat, 0.04, -0.036, 0.019) // button
  // The screen: a canvas repainted only when its state changes.
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 160
  const screenTex = new CanvasTexture(canvas)
  screenTex.colorSpace = SRGBColorSpace
  const screen = add(new PlaneGeometry(0.1, 0.0625), new MeshBasicMaterial({ map: screenTex, toneMapped: false }), 0, 0.01, 0.0181)
  screen.renderOrder = 2
  // The hand under it and the sleeve going off screen.
  add(new BoxGeometry(0.05, 0.04, 0.06), skin, 0, -0.068, 0.0)
  add(new BoxGeometry(0.065, 0.065, 0.2), sleeve, 0.01, -0.09, 0.12, -0.25)
  root.traverse((o) => o.isMesh && (o.frustumCulled = false))

  let shownK = 0
  let want = false
  let last = ''
  function screenState(state, k = 0) {
    const key = state === 'scan' ? `scan${Math.round(k * 20)}` : state
    if (key === last) return
    last = key
    paintScanScreen(canvas, state, k)
    screenTex.needsUpdate = true
  }
  screenState('idle')

  // --- Marking a read passenger: a tinted copy of every visible mesh of their figure. --------
  const marks = [] // { meshes: [], until }
  const greyMat = new MeshBasicMaterial({ color: '#c9c9c9', transparent: true, opacity: 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  const redOver = new MeshBasicMaterial({ color: '#ff2a1a', transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  function mark(life, monster, now) {
    const meshes = []
    const list = []
    life.f.root.traverse((o) => o.isMesh && o.visible && !o.userData.scanMark && list.push(o))
    for (const o of list) {
      const m = new Mesh(o.geometry, monster ? redOver : greyMat)
      m.userData.scanMark = true
      m.renderOrder = 3
      o.add(m)
      meshes.push(m)
    }
    marks.push({ meshes, until: now + WAGON.scanShow })
  }
  function clearMarks() {
    for (const k of marks) for (const m of k.meshes) m.removeFromParent()
    marks.length = 0
  }

  return {
    root,
    get out() {
      return want
    },
    // Takes it out / puts it away (slides in from below).
    show(on) {
      want = on
      if (on) root.visible = true
      if (!on) screenState('idle')
    },
    screen: screenState,
    mark,
    clearMarks,
    update(dt, now) {
      shownK += ((want ? 1 : 0) - shownK) * Math.min(1, dt * 10)
      root.position.y = SHOWN.y - HIDDEN_DROP * (1 - shownK) + Math.sin(now * 1.6) * 0.0025
      if (!want && shownK < 0.02) root.visible = false
      for (let i = marks.length - 1; i >= 0; i--) {
        const k = marks[i]
        const left = k.until - now
        if (left <= 0) {
          for (const m of k.meshes) m.removeFromParent()
          marks.splice(i, 1)
        }
      }
    },
    reset() {
      want = false
      shownK = 0
      root.visible = false
      clearMarks()
      screenState('idle')
    },
  }
}

// A run: the player boards from a lobby bay and lands in the metro wagon (its own
// scene, far from the lobby's colliders). This file owns the wagon's lighting,
// the ride itself (speed drifting, rail joints, sway, tunnel scrolling past with
// lamps that sweep light through the windows, third-rail sparks, the tired light
// panel), first-person controls (shoot + reload, aim zoom, crouch, ping, scanner),
// and the HUD. The rules of the hunt (wagons, the monster, hearts, the door
// ahead) live in game.js, which writes light and camera targets that this file
// renders: main power (relays snap it, otherwise it eases), heavy stutter,
// strobing, the red emergency lamp (it moves to the monster's face in an
// attack) and the warm spill from the next car through the open door.
import { Color, DirectionalLight, Fog, HemisphereLight, PMREMGenerator, PointLight, Raycaster, Scene, Vector2, Vector3 } from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { AUDIO, TRAIN, WAGON } from '../config.js'
import * as audio from '../audio.js'
import { neonColor } from '../propkit.js'
import { createGame } from './game.js'
import { camFx, getPitch, getYaw } from '../camera.js'
import { getMode, lockMode, setMode } from '../modes.js'
import { isLocked, setTouchSprint } from '../input.js'
import { buildWagon } from './wagon.js'
import { createPassengers } from './passengers.js'
import { createRunFx } from './fx.js'
import { createViewmodel } from './viewmodel.js'
import { createRunHud } from './hud.js'
import { createDressing } from './dressing.js'

// team: { onWagon(i), onKill(wagon, index) } -> the party's network layer (party.js); null = solo.
export function createRun({ renderer, camera, preset, player, teleport, hud, postfx, setSpeeds, onExit, team = null }) {
  const O = WAGON.origin
  const Lt = WAGON.light
  const scene = new Scene()
  scene.background = new Color('#030302')
  scene.fog = new Fog(WAGON.fog.color, WAGON.fog.near, WAGON.fog.far)
  const pmrem = new PMREMGenerator(renderer)
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environmentIntensity = Lt.env
  pmrem.dispose()

  const wagon = buildWagon(scene, preset)
  const L = wagon.length

  // --- Lights -----------------------------------------------------------------------
  const hemi = new HemisphereLight(Lt.hemiSky, Lt.hemiGround, Lt.hemi)
  scene.add(hemi)
  // Overhead shadow caster: soft shadows under benches, riders and poles.
  const top = new DirectionalLight(Lt.top, Lt.topIntensity)
  top.position.set(O.x + 0.35, O.y + 8, O.z + 0.6)
  top.target.position.set(O.x, O.y, O.z)
  top.castShadow = preset.shadows
  top.shadow.camera.up.set(0, 0, -1)
  Object.assign(top.shadow.camera, { left: -(WAGON.width / 2 + 0.3), right: WAGON.width / 2 + 0.3, top: L / 2 + 0.3, bottom: -(L / 2 + 0.3), near: 3, far: 10 })
  top.shadow.mapSize.set(preset.shadowMap, preset.shadowMap)
  top.shadow.bias = -0.0004
  top.shadow.normalBias = 0.02
  top.shadow.radius = 4
  scene.add(top, top.target)
  // Point lights under some of the panels (count by preset; the flickering panel always has one).
  const nLights = preset.particles >= 0.9 ? 4 : preset.particles >= 0.5 ? 3 : 2
  const flickLamp = wagon.lamps.find((l) => l.flicker)
  const steadyLamp = wagon.lamps.find((l) => !l.flicker)
  const picks = new Set([wagon.lamps.indexOf(flickLamp)])
  for (let i = 0; picks.size < nLights; i++) picks.add(Math.round((i * (wagon.lamps.length - 1)) / Math.max(1, nLights - 1)) % wagon.lamps.length)
  const lampLights = [...picks].map((i) => {
    const l = new PointLight(Lt.lamp, Lt.lampIntensity, Lt.lampDistance, 1.6)
    l.position.set(O.x, O.y + WAGON.roofHeight - 0.35, O.z + wagon.lamps[i].z)
    scene.add(l)
    return { l, lamp: wagon.lamps[i] }
  })
  // Tunnel lamps sweeping past (one light per side), and the arc flash.
  const tunnelLights = [-1, 1].map((s) => {
    const l = new PointLight(Lt.tunnelLamp, 0, 9, 1.4)
    scene.add(l)
    return { l, side: s, lastZ: 0 }
  })
  const arc = new PointLight('#a9c8ff', 0, 10, 1.5)
  scene.add(arc)
  // The red emergency lamp over the door ahead (blackouts; the monster's face in an attack)
  // and the warm spill from the next car once the door is open. Always in the scene
  // (intensity 0 when off) so the light count, and so the shaders, never change.
  const redHome = new Vector3(O.x, O.y + WAGON.roofHeight - 0.4, O.z - L / 2 + 0.7)
  const red = new PointLight(TRAIN.emergency, 0, 12, 1.3)
  red.position.copy(redHome)
  const spill = new PointLight(TRAIN.spill, 0, 8, 1.4)
  spill.position.set(O.x, O.y + 1.7, O.z - L / 2 - 0.3)
  scene.add(red, spill)

  // --- Riders, effects, revolver, HUD ------------------------------------------------
  let game = null
  const riderSound = (kind, p) => (kind === 'crack' ? audio.boneCrack(p, 0.3) : audio.rider(kind, p)) // a decoy cracking its neck sounds like the real thing
  const passengers = createPassengers(wagon.root, wagon, riderSound, (name, p, m) => game?.monsterEvent(name, p, m))
  const fx = createRunFx(wagon.root, L, preset.particles)
  const dressing = createDressing(wagon)

  // The train's mood for the current stage (TRAIN.moods, chosen by game.js):
  // panel brightness and tint, dead panels, how often things stutter and arc,
  // fog, exposure; grime via dressing.js; the cab view through the last door.
  const mood = { lamp: 1, dead: new Set(), tint: new Color('#ffffff'), flickerEvery: [7, 19], sparks: [12, 32] }
  const nextCarMap = wagon.mats.nextCar.map
  function setMood(m, rnd, boss) {
    scene.fog.near = m.fog[0]
    scene.fog.far = m.fog[1]
    scene.fog.color.set(m.fogColor)
    renderer.toneMappingExposure = Lt.exposure * m.exposure
    mood.lamp = m.lamp
    mood.tint.set(m.tint)
    mood.flickerEvery = m.flickerEvery
    mood.sparks = m.sparks
    mood.dead.clear()
    const candidates = wagon.lamps.map((l, i) => i).filter((i) => !wagon.lamps[i].flicker)
    while (mood.dead.size < m.dead && candidates.length) mood.dead.add(candidates.splice(Math.floor(rnd() * candidates.length), 1)[0])
    dressing.dress(m.grime, rnd)
    wagon.mats.nextCar.map = boss ? wagon.mats.cab : nextCarMap
    wagon.mats.nextCar.needsUpdate = true
    state.next.flicker = Math.min(state.next.flicker, m.flickerEvery[1])
    state.next.sparks = Math.min(state.next.sparks, m.sparks[1])
  }
  const vm = createViewmodel(camera)
  vm.root.visible = false

  const state = {
    active: false,
    power: 1, // rendered main power (eases to game.light.power)
    clock: 0,
    speed: (WAGON.ride.min + WAGON.ride.max) / 2,
    travel: 0,
    joint: 0,
    jolts: [], // run-clock times of axle hits (camera jolt)
    aimMouse: false,
    aimTouch: false,
    crouch: false,
    crouchK: 0,
    prevMode: 'character',
    stride: 0,
    lastX: 0,
    lastZ: 0,
    reloadAt: -1,
    next: { rattle: 3, creak: 8, squeal: 40, sparks: 12, flicker: 6 },
    curve: 0, // 0..1 while rounding a curve
    curveT: 0,
    flickerT: 0,
    arcT: 0,
  }

  const runHud = createRunHud({
    fire: () => shoot(),
    aim: (on) => (state.aimTouch = on),
    crouch: (on) => (state.crouch = on),
    ping: () => ping(),
    scan: () => scan(),
    sprint: (on) => setTouchSprint(on),
  })

  // Mouse: LMB shoots (once the cursor is captured), RMB holds aim.
  window.addEventListener('pointerdown', (e) => {
    if (!state.active || e.pointerType !== 'mouse') return
    if (e.button === 0 && isLocked() && e.target === renderer.domElement) shoot()
    if (e.button === 2) state.aimMouse = true
  })
  window.addEventListener('pointerup', (e) => {
    if (e.button === 2) state.aimMouse = false
  })

  // --- Actions ------------------------------------------------------------------------
  const ray = new Raycaster()
  const centre = new Vector2(0, 0)
  const tmp = new Vector3()
  const nrm = new Vector3()
  const targets = []
  function aimHit(max = 40) {
    ray.setFromCamera(centre, camera)
    ray.far = max
    // Riders change every wagon: rebuild the list per shot (a dozen entries).
    targets.length = 0
    targets.push(wagon.shell, wagon.props, wagon.frontDoor.hinge)
    for (const p of passengers.list) if (p.f.root.visible) targets.push(p.f.root)
    const hits = ray.intersectObjects(targets, true)
    // Skip invisible bits (hidden face parts, the silhouette) and sprites.
    for (const h of hits) if (h.object.visible && !h.object.isSprite && isShown(h.object)) return h
    return null
  }
  const isShown = (o) => {
    for (let q = o; q; q = q.parent) if (!q.visible) return false
    return true
  }

  function shoot() {
    if (!state.active || !game.canShoot()) return
    if (!vm.fire()) return
    audio.gunshot()
    fx.smoke(vm.muzzle(tmp))
    const hit = aimHit()
    if (hit) {
      const result = game.shot(hit)
      nrm.copy(hit.face?.normal ?? tmp.set(0, 1, 0)).transformDirection(hit.object.matrixWorld)
      fx.impact(hit.point, nrm, !result)
      audio.impact(hit.point, !!result)
    }
    state.reloadAt = state.clock + 0.32
    runHud.reloading(true)
  }

  function ping() {
    if (!state.active) return
    const hit = aimHit(60)
    if (!hit) return
    fx.ping(tmp.copy(hit.point).addScaledVector(ray.ray.direction, -0.05))
    audio.ping()
  }

  function scan() {
    if (!state.active) return
    fx.scan(player.position.z - O.z)
    audio.scan()
    hud.toast(`Scanner sweep · anomaly readout arrives next phase`)
  }

  // --- Enter / exit -------------------------------------------------------------------
  function startPos() {
    teleport(O.x, O.y + 0.05, O.z + L / 2 - 1.4, Math.PI)
    state.lastX = player.position.x
    state.lastZ = player.position.z
  }

  // startAt: 1-based wagon to start the run at (TRAIN.checkpoint once unlocked); the rest are the
  // party's run options for game.start (difficulty, endless, seed, size, friends).
  function enter({ startAt = 1, ...opts } = {}) {
    state.active = true
    state.power = 1
    state.crouch = false
    state.aimTouch = state.aimMouse = false
    state.prevMode = getMode()
    lockMode('player')
    startPos()
    state.lastX = player.position.x
    state.lastZ = player.position.z
    scene.add(camera)
    vm.reset()
    vm.root.visible = true
    renderer.toneMappingExposure = Lt.exposure
    setSpeeds(WAGON.walkSpeed, WAGON.sprintSpeed)
    audio.enterRide()
    runHud.show(true)
    runHud.reloading(false)
    game.start(Math.max(0, startAt - 1), opts)
  }

  function exit() {
    state.active = false
    game.stop()
    vm.root.visible = false
    scene.remove(camera)
    camFx.fovMul = 1
    camFx.roll = camFx.dx = camFx.dy = camFx.yaw = camFx.pitch = 0
    lockMode(null)
    setMode(state.prevMode)
    setSpeeds(null)
    setTouchSprint(false)
    audio.exitRide()
    runHud.show(false)
    onExit?.()
  }

  game = createGame({
    wagon,
    passengers,
    fx,
    hud: runHud,
    camera,
    player,
    postfx,
    toStart: startPos,
    setMood,
    onWagon: (i) => team?.onWagon?.(i),
    onTeamKill: (w, i) => team?.onKill?.(w, i),
    onLeave: () => {
      hud.fade(true)
      setTimeout(() => {
        exit()
        hud.fade(false)
      }, 700)
    },
  })

  // --- Per frame ----------------------------------------------------------------------
  const rnd = Math.random
  const lampLit = new Color()
  const lampTint = new Color(Lt.lamp)
  const pos = new Vector3()
  const worldAt = (x, y, z) => pos.set(O.x + x, O.y + y, O.z + z)

  function update(dt) {
    if (!state.active) return
    const t = (state.clock += dt)
    const R = WAGON.ride

    // Speed drifts between min and max; a curve now and then slows it a little.
    state.curveT -= dt
    if (state.curveT <= 0 && state.curve <= 0.01 && rnd() < dt / 30) state.curveT = 5 + rnd() * 4
    state.curve += ((state.curveT > 0 ? 1 : 0) - state.curve) * Math.min(1, dt * 0.8)
    // The engine car's emergency brake takes the speed down to nothing.
    const brake = game.ride.brake
    const target = (R.min + (R.max - R.min) * (0.5 + 0.5 * Math.sin((t * Math.PI * 2) / R.period)) - state.curve * 2) * (1 - brake)
    state.speed += (target - state.speed) * Math.min(1, dt * (brake > 0 ? 0.9 : 0.5))
    const v = state.speed
    audio.setRideSpeed(v)
    state.travel += v * dt

    // Tunnel wall scrolls past (both walls share the texture).
    const map = wagon.tunnelWalls[0].material.map
    map.offset.x = (map.offset.x - (v * dt) / 16) % 1

    // Tunnel lamps; each side's light rides the lamp nearest the car centre.
    const span = R.lampSpacing * 3
    for (const tl of tunnelLights) tl.best = null
    for (const lamp of wagon.tunnelLamps) {
      const z = ((((lamp.offset + state.travel) % span) + span) % span) - span / 2
      lamp.g.position.z = z
      const tl = tunnelLights[lamp.side < 0 ? 0 : 1]
      if (!tl.best || Math.abs(z) < Math.abs(tl.best)) tl.best = z
    }
    for (const tl of tunnelLights) {
      const z = tl.best
      const k = Math.max(0, 1 - Math.abs(z) / (L / 2 + 6))
      tl.l.position.set(O.x + tl.side * (WAGON.width / 2 + 0.85), O.y + 2.2, O.z + z)
      tl.l.intensity = Lt.tunnelIntensity * k * k
      if (tl.lastZ < 0 && z >= 0) audio.whoosh(worldAt(tl.side * 2.6, 1.5, 0))
      tl.lastZ = z
    }

    // Rail joints: the front bogie meets one every railLength metres.
    const joint = Math.floor(state.travel / R.railLength)
    if (joint !== state.joint) {
      state.joint = joint
      const gap = L - 6
      const front = worldAt(0, -0.4, -L / 2 + 3).clone()
      const rear = worldAt(0, -0.4, L / 2 - 3).clone()
      audio.railJoint(front, rear, gap, v, 0.8 + state.curve * 0.3)
      const axle = 2.4 / v
      // Jolt strength by how close the player stands to each bogie.
      const pz = player.position.z - O.z
      const near = (bz) => 0.4 + 0.6 * Math.max(0, 1 - Math.abs(pz - bz) / L)
      state.jolts.push([t, near(-L / 2 + 3)], [t + axle, near(-L / 2 + 3)], [t + gap / v, near(L / 2 - 3)], [t + gap / v + axle, near(L / 2 - 3)])
    }
    let jolt = 0
    for (let i = state.jolts.length - 1; i >= 0; i--) {
      const [ht, k] = state.jolts[i]
      const age = t - ht
      if (age < 0) continue
      if (age > 0.3) {
        state.jolts.splice(i, 1)
        continue
      }
      jolt += k * Math.exp(-age * 28) * Math.sin(age * 60)
    }

    // The car's sway (bigger in curves) and the camera riding it.
    const sway = Math.sin(t * 0.83) * 0.55 + Math.sin(t * 2.1 + 1.3) * 0.22 + Math.sin(t * 5.3) * 0.05 + state.curve * 0.8 * Math.sin(t * 0.4)
    state.crouchK += ((state.crouch ? 1 : 0) - state.crouchK) * Math.min(1, dt * 10)
    const aiming = state.aimMouse || state.aimTouch
    camera.updateMatrixWorld()
    game.ctx.aiming = aiming && !vm.reloading
    game.update(dt)
    const gc = game.cam
    camFx.roll = sway * 0.0045 + gc.roll
    camFx.yaw = gc.yaw
    camFx.pitch = gc.pitch
    camFx.dx = sway * 0.012
    camFx.dy = -state.crouchK * WAGON.crouchDrop + jolt * 0.006
    camFx.fovMul += ((aiming && !vm.reloading ? WAGON.zoomFov : 1) * gc.fov - camFx.fovMul) * Math.min(1, dt * 12)
    setSpeeds(state.crouch ? WAGON.crouchSpeed : WAGON.walkSpeed, state.crouch ? WAGON.crouchSpeed : WAGON.sprintSpeed)

    passengers.update(dt, sway, jolt, game.ctx)

    // Footsteps on the runner.
    const dx = player.position.x - state.lastX
    const dz = player.position.z - state.lastZ
    state.lastX = player.position.x
    state.lastZ = player.position.z
    const d = Math.hypot(dx, dz)
    const hSpeed = Math.hypot(player.velocity.x, player.velocity.z)
    if (player.grounded && d < 2) {
      state.stride += d
      if (state.stride >= AUDIO.stepDistance * 0.75) {
        state.stride = 0
        audio.carpetStep(Math.min(1, hSpeed / 7), state.crouch)
      }
    }

    // Revolver.
    camera.updateMatrixWorld()
    vm.update(dt, { aiming, speed: player.grounded ? hSpeed : 0, yaw: getYaw(), pitch: getPitch(), crouch: state.crouch }, (beat) => {
      audio.reloadBeat(beat)
      if (beat === 'cock') runHud.reloading(false)
    })
    if (state.reloadAt > 0 && t >= state.reloadAt) {
      state.reloadAt = -1
      vm.startReload()
    }

    // Light panels: a slow breath; the tired one stutters now and then with a buzz.
    state.next.flicker -= dt
    if (state.next.flicker <= 0) {
      state.next.flicker = mood.flickerEvery[0] + rnd() * (mood.flickerEvery[1] - mood.flickerEvery[0])
      state.flickerT = 0.5 + rnd() * 0.9
    }
    let fk = 1
    if (state.flickerT > 0) {
      state.flickerT -= dt
      fk = Math.sin(t * 61) > 0.1 ? 1 : 0.08 + rnd() * 0.2
      if (fk < 1 && state.power > 0.5) audio.lampBuzz(worldAt(0, WAGON.roofHeight - 0.1, flickLamp.z))
    }
    // Main power from the game: relays snap it, otherwise it eases.
    const G = game.light
    if (G.snap) {
      state.power = G.power
      G.snap = false
    } else state.power += (G.power - state.power) * Math.min(1, dt * 5)
    // Heavy stutter (scares): every panel at once, in uneven bursts.
    let all = 1
    if (G.flicker > 0) {
      G.flicker -= dt
      all = Math.sin(t * 43) * Math.sin(t * 17.3 + 1) > -0.15 ? 1 : 0.04 + rnd() * 0.15
      if (all < 1) audio.lampBuzz(worldAt(0, WAGON.roofHeight - 0.1, (rnd() - 0.5) * L))
    }
    // Strobe (the attack): hard white flashes on an uneven beat.
    let strobe = 0
    if (G.strobe > 0) strobe = (Math.floor(t * 13) % 3 === 0 || Math.floor(t * 7.3) % 4 === 1) && rnd() < 0.85 ? G.strobe : 0
    // Rolling blackout: panels die one by one from `from` (wagon-local z) down the car.
    const roll = G.roll
    const lampOn = (lamp) => (roll && Math.abs(lamp.z - roll.from) / L < roll.k ? 0 : 1)
    let lit = 0
    // Dead panels (later stages) stay dark but for a rare dying blip.
    const deadOn = (i) => (mood.dead.has(i) ? (Math.sin(t * 3.1 + i * 7.3) * Math.sin(t * 0.7 + i) > 0.93 ? 0.3 : 0) : 1)
    neonColor(steadyLamp.mat, lampLit).multiply(mood.tint).multiplyScalar(mood.lamp)
    wagon.lamps.forEach((lamp, i) => {
      const on = lampOn(lamp) * deadOn(i)
      lit += on
      lamp.mat.color.copy(lampLit).multiplyScalar(Math.max(state.power * all * on, strobe) * (lamp.flicker ? fk : 1))
    })
    lit /= wagon.lamps.length
    const P = Math.max(state.power * all * lit * mood.lamp, strobe)
    for (const { l, lamp } of lampLights) {
      const i = wagon.lamps.indexOf(lamp)
      l.intensity = Lt.lampIntensity * mood.lamp * Math.max(state.power * all * lampOn(lamp) * deadOn(i), strobe) * (lamp.flicker ? fk : 1) * (1 + Math.sin(t * 0.6 + lamp.z) * 0.02)
      l.color.copy(mood.tint).multiply(lampTint)
    }
    hemi.intensity = Lt.hemi * (0.08 + 0.92 * P)
    top.intensity = Lt.topIntensity * P
    scene.environmentIntensity = Lt.env * (0.15 + 0.85 * P)
    // Emergency red (pulsing), riding to the monster's face when given a position.
    red.intensity = G.emergency * (G.redPos ? 1.6 : 7) * (0.85 + 0.15 * Math.sin(t * 9))
    if (G.redPos) {
      // Under-lighting: below the face, a little toward the camera.
      camera.getWorldPosition(tmp)
      red.position.copy(tmp).sub(G.redPos).setLength(0.32).add(G.redPos)
      red.position.y -= 0.38
    } else red.position.copy(redHome)
    spill.intensity = G.spill * (4.2 + Math.sin(t * 1.7) * 0.25)

    // Random sounds of an old car at speed.
    const n = state.next
    n.rattle -= dt
    n.creak -= dt
    n.squeal -= dt
    n.sparks -= dt
    if (n.rattle <= 0) {
      n.rattle = 1.5 + rnd() * 4
      const w = wagon.windows[Math.floor(rnd() * wagon.windows.length)]
      audio.rattle(worldAt(w.side * 2.05, 1.4, w.z))
    }
    if (n.creak <= 0) {
      n.creak = 6 + rnd() * 10
      audio.creak(worldAt((rnd() - 0.5) * 4, rnd() < 0.5 ? 0.2 : 2.8, (rnd() - 0.5) * L))
    }
    if (n.squeal <= 0 || (state.curve > 0.6 && n.squeal < 25)) {
      n.squeal = 30 + rnd() * 40
      audio.squeal(worldAt(0, -0.5, (rnd() < 0.5 ? -1 : 1) * (L / 2 - 3)), 2.5 + rnd() * 2.5)
    }
    if (n.sparks <= 0) {
      n.sparks = mood.sparks[0] + rnd() * (mood.sparks[1] - mood.sparks[0])
      const w = wagon.windows[Math.floor(rnd() * wagon.windows.length)]
      const p = worldAt(w.side * (WAGON.width / 2 + 0.45), 1.15, w.z)
      fx.sparks(p)
      audio.sparks(p)
      arc.position.copy(p)
      state.arcT = 0.45
    }
    if (state.arcT > 0) {
      state.arcT -= dt
      arc.intensity = state.arcT > 0 ? 14 * (0.3 + 0.7 * rnd()) * (state.arcT / 0.45) : 0
    }

    fx.update(dt)
    audio.setListener(camera)
  }

  return {
    scene,
    get active() {
      return state.active
    },
    enter,
    exit,
    update,
    teamKill: (wagonIndex, index, from) => state.active && game.teamKill(wagonIndex, index, from),
    get wagonIndex() {
      return game.state.wagon
    },
    respawn: startPos,
    shoot,
    ping,
    scan,
    toggleCrouch() {
      if (state.active) state.crouch = !state.crouch
    },
    resize(height, fov) {
      fx.resize(height, fov)
    },
    setQuality(next) {
      top.castShadow = next.shadows
      if (top.shadow.mapSize.x !== next.shadowMap) {
        top.shadow.mapSize.set(next.shadowMap, next.shadowMap)
        top.shadow.map?.dispose()
        top.shadow.map = null
      }
      fx.setQuality(next.particles)
    },
    // Dev: for screenshots/tuning.
    debug: { wagon, passengers, vm, state, lampLights, top, fx, red, spill, dressing, get game() {
      return game
    } },
  }
}

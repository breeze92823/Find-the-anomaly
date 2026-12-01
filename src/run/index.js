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
import { Color, DirectionalLight, Fog, HemisphereLight, PMREMGenerator, PointLight, Raycaster, Scene, SpotLight, Vector2, Vector3 } from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { AUDIO, GEAR, TRAIN, WAGON } from '../config.js'
import * as audio from '../audio.js'
import * as store from '../store.js'
import * as bloxity from '../bloxity.js'
import { neonColor } from '../propkit.js'
import { createGame } from './game.js'
import { camFx, getPitch, getYaw } from '../camera.js'
import { getMode, lockMode, setMode } from '../modes.js'
import { isLocked, setTouchSprint } from '../input.js'
import { buildWagon } from './wagon.js'
import { createPassengers } from './passengers.js'
import { createRunFx } from './fx.js'
import { createViewmodel } from './viewmodel.js'
import { createScanner } from './scanner.js'
import { createRunHud } from './hud.js'
import { createDressing } from './dressing.js'
import { createBoarding, createResults } from './screens.js'

// team -> the party's network layer (main.js; every call is safe offline):
//   onWagon(i), onKill(wagon, index), onStatus(status) (runStatus), onRideAgain(opts),
//   members() -> [{ sid, name, pfp, status, again, wagon, me }] of this party on the run, or null
//   offline / no party; view(sid) -> { pos, yaw } of a teammate drawn in the wagon (remotes.js).
//
// A run, start to end: enter(opts) puts the player in the car behind the boarding screen; the hunt
// starts once every teammate has loaded (TRAIN.boarding). Out (a wrong shot outside the tutorial)
// with a teammate still hunting = spectating: the camera rides behind them. The end shows the
// results screen: Ride Again (every teammate votes; solo restarts at once), Back to Station
// (countdown), Revive (solo, Coins).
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
  // The flashlight (gear): always in the scene (intensity 0 when off) for the same reason; it
  // follows the camera in torchStep. No shadows (cheap on mobile).
  const GF = GEAR.flashlight
  const torch = new SpotLight(GF.color, 0, GF.distance, GF.angle, 0.45, 1.6)
  scene.add(torch, torch.target)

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
  const scanner = createScanner(camera)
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
    opts: null, // this run's options (enter): ride again / revive reuse them
    boarding: -1, // s on the boarding screen (-1 = not boarding)
    sentReady: false,
    spectating: false,
    watch: '', // sid of the teammate being watched
    ended: false,
    leaveIn: 0, // results screen countdown (s)
    leaving: false,
    // Scanner: held = LMB/RMB (or FIRE on touch) down while it is out; scanT s on scanWho;
    // broke = no "not enough Coins" hint again until then; verdictUntil = the screen shows its
    // last reading until then; car = the car it is in; revivePrice = the results screen's Revive.
    scanHeld: false,
    scanT: 0,
    scanWho: null,
    broke: 0,
    photoFor: '', // the car (wagon:retry) the Polaroid photo was used in
    torch: false, // the flashlight beam is on
    battery: 0, // its seconds left in this car
    verdictUntil: 0,
    car: '',
    revivePrice: 0,
  }

  const runHud = createRunHud({
    fire: () => (scanner.out ? (state.scanHeld = true) : shoot()),
    fireUp: () => (state.scanHeld = false),
    aim: (on) => (state.aimTouch = on),
    crouch: (on) => (state.crouch = on),
    ping: () => ping(),
    scan: () => scan(),
    sprint: (on) => setTouchSprint(on),
    spectate: (dir) => cycleWatch(dir),
    cashOut: () => cashOut(),
    torch: () => toggleTorch(),
    lobby: () => askLeave(),
    leaveRun: () => leaveRun(),
  })
  const boarding = createBoarding()
  const results = createResults({
    rideAgain: () => rideAgain(),
    leave: () => leave(),
    revive: () => revive(),
  })

  // Mouse: LMB shoots (once the cursor is captured), RMB holds aim.
  // With the scanner out both buttons hold a scan instead.
  window.addEventListener('pointerdown', (e) => {
    if (!state.active || e.pointerType !== 'mouse') return
    if (scanner.out) {
      if ((e.button === 0 && isLocked() && e.target === renderer.domElement) || e.button === 2) state.scanHeld = true
      return
    }
    if (e.button === 0 && isLocked() && e.target === renderer.domElement) shoot()
    if (e.button === 2) state.aimMouse = true
  })
  window.addEventListener('pointerup', (e) => {
    if (e.button === 2) state.aimMouse = false
    if (e.pointerType === 'mouse' && (e.button === 0 || e.button === 2)) state.scanHeld = false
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
    if (!state.active || state.spectating || state.ended || !game.canShoot()) return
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

  // L / LIGHT: the flashlight (gear). GEAR.flashlight.battery s per wagon; while on, game.js lets
  // a monster held in the beam show itself (once per wagon).
  function toggleTorch() {
    if (!state.active || state.spectating || state.ended || state.boarding >= 0 || game.tutorial) return
    if (!store.owns('flashlight')) return void runHud.hint('You need a Flashlight (Shop at the station).', 2.5)
    if (!state.torch && state.battery <= 0) return void runHud.hint('The flashlight is flat until the next wagon.', 2.5)
    state.torch = !state.torch
    audio.click?.()
  }
  const torchPos = new Vector3()
  const torchDir = new Vector3()
  function torchStep(dt) {
    const G = GEAR.flashlight
    if (state.torch && (state.spectating || state.ended)) state.torch = false
    if (state.torch) {
      state.battery = Math.max(0, state.battery - dt)
      if (state.battery <= 0) {
        state.torch = false
        runHud.hint('The flashlight is flat until the next wagon.', 2.5)
      }
    }
    game.ctx.torch = state.torch
    runHud.torchOn(state.torch)
    // The beam: from just under the eye along the view; it sputters in its last second.
    const sputter = state.battery < 1 ? (Math.random() < 0.3 ? 0.2 : 1) : 1
    torch.intensity = state.torch ? G.intensity * sputter : 0
    if (!state.torch) return
    camera.getWorldPosition(torchPos)
    camera.getWorldDirection(torchDir)
    torch.position.copy(torchPos).addScaledVector(torchDir, 0.2)
    torch.position.y -= 0.12
    torch.target.position.copy(torchPos).addScaledVector(torchDir, 6)
  }

  // Q / SCAN: takes the scanner out or puts it away. Free in the tutorial; on a real ride every
  // reading is paid (Coins only, game.scanPrice(): about 4x what the wagon pays), so it is a last
  // resort. Taking it out is free and names the price.
  const carKey = () => `${game.state.wagon}:${game.state.retry}`
  // Polaroid (gear 'camera'): the first reading in every wagon is a free photo.
  const photoReady = () => !game.tutorial && store.owns('camera') && state.photoFor !== carKey()
  const readingPrice = () => (game.tutorial || photoReady() ? 0 : game.scanPrice())
  function scan() {
    if (!state.active || state.spectating || state.ended || state.boarding >= 0) return
    if (scanner.out) return void putScannerAway()
    if (photoReady()) runHud.hint('Polaroid: your first reading in this wagon is a free photo.', 3.5)
    else if (!game.tutorial) {
      const price = game.scanPrice()
      runHud.hint(store.save.coins >= price ? `Scanner: ${price} Coins per reading. Hold on a passenger to scan.` : `Each reading costs ${price} Coins. You have ${store.save.coins}.`, 3.5)
    }
    scanner.show(true)
    state.scanT = 0
    state.scanWho = null
    state.aimMouse = state.aimTouch = false
    fx.scan(player.position.z - O.z)
    audio.scan()
  }
  function putScannerAway() {
    scanner.show(false)
    state.scanHeld = false
    state.scanT = 0
    state.scanWho = null
    runHud.scanning(-1)
  }
  // Per frame while the scanner is out: hold on one passenger for WAGON.scanTime to read them.
  function scanStep(dt) {
    const reading = state.scanHeld && game.canShoot() && !state.spectating && !state.ended
    let who = null
    if (reading) {
      const hit = aimHit(14)
      who = hit ? passengers.owner(hit.object) : null
    }
    if (!who) {
      state.scanT = 0
      state.scanWho = null
      runHud.scanning(-1)
      if (state.clock > state.verdictUntil) scanner.screen('idle')
      return
    }
    // Off the tutorial a reading costs Coins: no reading starts without them.
    const price = readingPrice()
    if (price > store.save.coins) {
      state.scanT = 0
      state.scanWho = null
      runHud.scanning(-1)
      if (state.clock > state.broke) {
        state.broke = state.clock + 3
        audio.error?.()
        runHud.hint(`Not enough Coins to scan (${price}). You have ${store.save.coins}.`, 3)
      }
      return
    }
    if (who !== state.scanWho) {
      state.scanWho = who
      state.scanT = 0
    }
    state.scanT += dt
    const k = state.scanT / WAGON.scanTime
    runHud.scanning(k)
    scanner.screen('scan', k)
    if (k < 1) return
    if (price) {
      store.spend(price)
      audio.coins(2)
      runHud.hint(`-${price} Coins`, 1.5)
    } else if (photoReady()) {
      state.photoFor = carKey()
      runHud.flash?.()
      audio.click?.()
      runHud.hint('Polaroid: free photo used. The next reading costs Coins.', 2.5)
    }
    // Read: the passenger glows, the screen says what they are.
    const monster = !!who.monster
    scanner.mark(who, monster, state.clock)
    scanner.screen(monster ? 'monster' : 'human')
    state.verdictUntil = state.clock + 2.5
    state.scanHeld = false
    state.scanT = 0
    state.scanWho = null
    runHud.scanning(-1)
    if (monster) audio.stinger('swell')
    else audio.ping()
    game.scanned(monster)
  }

  // --- Enter / exit -------------------------------------------------------------------
  function startPos() {
    teleport(O.x, O.y + 0.05, O.z + L / 2 - 1.4, Math.PI)
    state.lastX = player.position.x
    state.lastZ = player.position.z
  }

  // opts: startAt (1-based wagon to start at: TRAIN.checkpoint once unlocked) and the party's run
  // options for game.start (difficulty, endless, seed, size, friends, bay, partyId). The hunt
  // itself starts from the boarding screen (begin) once the whole party has loaded.
  function enter(opts = {}) {
    const again = state.active // ride again: already in the car
    state.opts = { startAt: 1, ...opts }
    state.active = true
    state.power = 1
    state.crouch = false
    state.aimTouch = state.aimMouse = false
    state.spectating = state.ended = state.leaving = false
    state.watch = ''
    state.boarding = 0
    state.sentReady = false
    if (again) game.stop()
    else state.prevMode = getMode()
    lockMode('player')
    startPos()
    state.lastX = player.position.x
    state.lastZ = player.position.z
    scene.add(camera)
    vm.reset()
    vm.root.visible = true
    scanner.reset()
    state.car = ''
    state.photoFor = ''
    state.torch = false
    state.scanHeld = false
    state.broke = state.verdictUntil = 0
    renderer.toneMappingExposure = Lt.exposure
    setSpeeds(WAGON.walkSpeed, WAGON.sprintSpeed)
    if (!again) audio.enterRide()
    runHud.show(true)
    runHud.ended(false)
    runHud.spectating(null)
    runHud.reloading(false)
    results.hide()
    boarding.show({ bay: opts.bay, difficulty: opts.difficulty })
    runHud.boarding(true)
    boarding.update(boardingList())
  }

  // --- Boarding --------------------------------------------------------------------------
  // Who is on this ride and whether they have loaded: the party from the room, or just me.
  function boardingList() {
    const list = team?.members?.()
    if (list?.length) return list.map((m) => ({ name: m.name, pfp: m.pfp, me: m.me, ready: m.status !== 'loading' && m.status !== '' }))
    return [{ name: bloxity.displayName?.() || 'You', pfp: bloxity.getPfp?.() || '', me: true, ready: state.sentReady }]
  }
  function boardingStep(dt) {
    state.boarding += dt
    // A couple of frames in the car (shaders compiled, riders built): this player is ready.
    if (!state.sentReady && state.boarding > 0.4) {
      state.sentReady = true
      team?.onStatus?.('ready')
    }
    const list = boardingList()
    boarding.update(list)
    const B = TRAIN.boarding
    const allIn = state.sentReady && list.every((m) => m.ready)
    if ((allIn && state.boarding >= B.minShow) || state.boarding >= B.maxWait) begin()
  }
  function begin() {
    state.boarding = -1
    boarding.hide()
    runHud.boarding(false)
    const { startAt = 1, ...opts } = state.opts
    game.start(Math.max(0, startAt - 1), opts)
  }

  // --- Out: spectating a teammate ---------------------------------------------------------
  const hunting = (m) => !m.me && (m.status === 'ready' || m.status === 'loading')
  const teamAlive = () => (team?.members?.() ?? []).filter(hunting).length
  function cycleWatch(dir) {
    const list = (team?.members?.() ?? []).filter(hunting)
    if (!list.length) return
    const i = list.findIndex((m) => m.sid === state.watch)
    state.watch = list[(i + dir + list.length) % list.length].sid
  }
  const chase = new Vector3()
  const look = new Vector3()
  function spectateStep() {
    const list = (team?.members?.() ?? []).filter(hunting)
    if (!list.length) {
      // Nobody of the team is hunting any more: their ending is ours.
      const all = team?.members?.() ?? []
      runHud.spectating(null)
      state.spectating = false
      const others = all.filter((m) => !m.me)
      game.endSpectating(others.some((m) => m.status === 'won'), others.some((m) => m.status === 'cashed'))
      return
    }
    let target = list.find((m) => m.sid === state.watch)
    if (!target) {
      target = list[0]
      state.watch = target.sid
    }
    runHud.spectating(target.name, list.length > 1)
    game.spectateWagon(target.wagon)
    // Ride behind their shoulder, kept inside the car.
    const v = team?.view?.(target.sid)
    if (v) {
      const fx = Math.sin(v.yaw)
      const fz = Math.cos(v.yaw)
      // Over the right shoulder, high enough to see past the head.
      chase.set(v.pos.x - fx * 2.9 + fz * 0.55, v.pos.y + 2.45, v.pos.z - fz * 2.9 - fx * 0.55)
      chase.x = Math.max(O.x - 1.15, Math.min(O.x + 1.15, chase.x))
      chase.z = Math.max(O.z - L / 2 + 0.6, Math.min(O.z + L / 2 - 0.6, chase.z))
      look.set(v.pos.x + fx * 4, v.pos.y + 1.1, v.pos.z + fz * 4)
    } else {
      // Not drawn yet (their car is still being dressed): a view down the car from the back.
      chase.set(O.x, O.y + 2.1, O.z + L / 2 - 0.8)
      look.set(O.x, O.y + 1.2, O.z)
    }
    camera.position.copy(chase)
    camera.lookAt(look)
    camera.updateMatrixWorld()
  }

  // --- The end: results, ride again, revive, back to the station ----------------------------
  function showResults(summary) {
    state.ended = true
    state.spectating = false
    state.leaveIn = TRAIN.results.leaveIn
    state.revivePrice = summary.revivePrice ?? 0
    vm.root.visible = false
    putScannerAway()
    runHud.spectating(null)
    runHud.ended(true)
    // Let the last scare land before the card comes up.
    setTimeout(() => {
      if (!state.ended || !state.active || state.leaving) return
      results.show(summary)
      rideCount()
      results.setCountdown(state.leaveIn)
    }, summary.result === 'won' ? 400 : 900)
  }
  function rideCount() {
    const list = team?.members?.()
    if (list?.length > 1) results.setRide(list.filter((m) => m.again).length, list.length)
    else results.setRide(0, 1)
  }
  function rideAgain() {
    const o = state.opts
    const list = team?.members?.()
    if (list?.length > 1 && o.partyId) {
      // The server boards everyone again (new party id + seed) once all of them have voted.
      team.onRideAgain?.({ bay: o.bay ?? 0, difficulty: o.difficulty, endless: !!o.endless, friendsOnly: (o.friends | 0) > 0, startAt: o.startAt ?? 1 })
      return
    }
    // Solo (or offline): straight back on, a new train.
    if (o.partyId && team?.members?.()) team.onRideAgain?.({ bay: o.bay ?? 0, difficulty: o.difficulty, endless: !!o.endless, friendsOnly: false, startAt: o.startAt ?? 1 })
    else enter({ ...o, seed: 0 })
  }
  function revive() {
    const price = state.revivePrice
    if (!state.ended || !price || !store.spend(price)) return false
    if (!game.revive()) {
      store.addCoins(price) // could not revive after all: give the Coins back
      return false
    }
    audio.coins(4)
    state.ended = false
    vm.root.visible = true
    vm.reset()
    runHud.ended(false)
    return true
  }
  // Station stop: bank the streak pot and step off (game.js ends the run -> results).
  function cashOut() {
    if (!state.active || state.ended || state.spectating || state.boarding >= 0) return false
    return game.cashOut()
  }
  // Lobby button (run HUD): the confirm card shows what this player takes home. Coins earned
  // this ride are already banked; the streak pot is lost unless at a station stop (then leaving
  // cashes it out). Back in the lobby, exit() -> party.landed() sends leaveRun: the server lowers
  // the team's seats for a player who was still hunting (Team scaling).
  function askLeave() {
    if (!state.active || state.ended || state.leaving) return
    if (document.pointerLockElement) document.exitPointerLock?.()
    const S = game.state
    const hunting = !state.spectating && state.boarding < 0
    runHud.confirmLeave({
      earned: S.earned | 0,
      pot: hunting ? S.pot | 0 : 0,
      cash: hunting && S.stop,
      tutorial: game.tutorial,
      team: (team?.members?.()?.length ?? 0) > 1,
    })
  }
  function leaveRun() {
    if (!state.active || state.leaving) return
    // At a station stop the pot comes along (game.js ends the run as 'cashed').
    if (!state.ended && !state.spectating && game.state.stop) game.cashOut()
    leave()
  }
  function leave() {
    if (state.leaving) return
    state.leaving = true
    results.hide()
    hud.fade(true)
    setTimeout(() => {
      exit()
      hud.fade(false)
    }, 700)
  }

  function exit() {
    state.active = false
    state.boarding = -1
    state.ended = state.spectating = false
    boarding.hide()
    results.hide()
    game.stop()
    vm.root.visible = false
    scanner.reset()
    runHud.scanning(-1)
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
    teamAlive,
    onStatus: (st) => team?.onStatus?.(st),
    onOut: () => {
      state.spectating = true
      state.watch = ''
      vm.root.visible = false
      putScannerAway()
      state.aimTouch = state.aimMouse = state.crouch = false
      hud.toast('You are out. Watch your team.')
    },
    onEnd: (summary) => showResults(summary),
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
    if (state.boarding >= 0) boardingStep(dt)
    if (state.ended) {
      rideCount()
      state.leaveIn -= dt
      if (results.open) results.setCountdown(state.leaveIn)
      if (state.leaveIn <= 0) leave()
    }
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

    // Scanner: a new car (or a re-dressed one) drops the old readings; the flashlight gets a
    // fresh battery and switches off.
    const car = carKey()
    if (car !== state.car) {
      state.car = car
      scanner.clearMarks()
      state.torch = false
      state.battery = GEAR.flashlight.battery
    }
    if (scanner.out) scanStep(dt)
    scanner.update(dt, t)
    torchStep(dt)
    runHud.keys(scanner.out, readingPrice(), store.owns('flashlight') && !game.tutorial ? state.battery : null, photoReady())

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

    if (state.spectating) spectateStep()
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
    // The server boarded this party again (Ride Again): a new train, same car.
    reboard: (opts) => state.active && enter(opts),
    get spectating() {
      return state.spectating
    },
    teamKill: (wagonIndex, index, from) => state.active && game.teamKill(wagonIndex, index, from),
    teamLeft: (size, at, from) => state.active && game.teamLeft(size, at, from),
    get wagonIndex() {
      return game.state.wagon
    },
    respawn: startPos,
    shoot,
    ping,
    scan,
    cashOut: () => cashOut(),
    torch: () => toggleTorch(),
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
    debug: { hud: runHud, wagon, passengers, vm, state, lampLights, top, fx, red, spill, dressing, get game() {
      return game
    } },
  }
}

// The lobby at runtime: indoor lighting, the interaction zones (shop, Conductor,
// quests, chest) and platform bays (party countdown), the train that comes and
// goes behind the glass, and every small idle animation (markers, ferns, lamps,
// light shafts, bay doors). Also turns player motion into footsteps, jumps and
// landings for audio, particles and quests.
import { Color, DirectionalLight, Fog, HemisphereLight, PMREMGenerator } from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { AUDIO, LOBBY, SPAWN, SPAWN_FACING, TRAIN } from '../config.js'
import * as audio from '../audio.js'
import * as store from '../store.js'
import { buildLobby, setCounter, sway } from './build.js'
import { createFx } from './fx.js'

const ZONE_TEXT = { shop: 'Open Shop', conductor: 'Talk to The Conductor', quests: 'Daily Quests', chest: 'Open Free Chest' }

export function createLobby({ scene, renderer, preset, hud, player, teleport, onBoard }) {
  const L = LOBBY.light
  scene.background = new Color(LOBBY.fog.color)
  scene.fog = new Fog(LOBBY.fog.color, LOBBY.fog.near, LOBBY.fog.far)
  renderer.toneMappingExposure = L.exposure

  // Lights: warm hemisphere fill, one overhead shadow caster covering the
  // whole hall (fixed, so shadows never swim), room-environment reflections.
  scene.add(new HemisphereLight(L.hemiSky, L.hemiGround, L.hemi))
  const key = new DirectionalLight(L.key, L.keyIntensity)
  key.position.set(8, 40, 6)
  key.target.position.set(0, 0, -2)
  key.castShadow = preset.shadows
  key.shadow.mapSize.set(preset.shadowMap, preset.shadowMap)
  Object.assign(key.shadow.camera, { left: -38, right: 38, top: 34, bottom: -34, near: 5, far: 70 })
  key.shadow.bias = -0.0005
  key.shadow.normalBias = 0.04
  scene.add(key, key.target)
  const pmrem = new PMREMGenerator(renderer)
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environmentIntensity = L.env
  pmrem.dispose()

  const lobby = buildLobby(scene)
  const fx = createFx(scene, lobby, preset.particles)

  // --- Zones -----------------------------------------------------------------------
  let inZone = null
  function zoneAction(id) {
    return () => hud.open(id)
  }
  // --- Party (platform bays) -------------------------------------------------------
  let bay = null // the bay the player stands in
  let countdown = 0
  let lastSecond = -1
  let departing = 0 // > 0 while fading out to "board"
  // Where the run starts: wagon 1, or the checkpoint once the player has reached it.
  let startAt = 1
  const checkpointOpen = () => (store.save.stats.reached || 0) >= TRAIN.checkpoint
  function toggleStart() {
    if (!bay || departing > 0 || !checkpointOpen()) return
    startAt = startAt === 1 ? TRAIN.checkpoint : 1
    audio.click()
    lastSecond = -1 // redraw the banner
  }
  const startChoice = () =>
    checkpointOpen()
      ? { label: startAt === 1 ? 'Start: Wagon 1' : `Start: Wagon ${TRAIN.checkpoint} (checkpoint)`, hint: 'T / tap to change', onToggle: toggleStart }
      : null

  function leaveBay() {
    if (!bay) return
    setCounter(lobby.counters[bay.n - 1], `0/${LOBBY.partySize}`)
    bay = null
    hud.party(false)
  }

  function board(b) {
    countdown = Infinity // once per countdown
    departing = 1.6
    audio.doors(b.x / 40)
    hud.fade(true)
    setTimeout(() => {
      leaveBay()
      if (onBoard) return onBoard(b, checkpointOpen() ? startAt : 1)
      teleport(SPAWN.x, SPAWN.y, SPAWN.z, SPAWN_FACING)
      hud.toast('Runs are on their way: the train is still being built!')
      hud.fade(false)
    }, 1300)
  }

  // --- Train behind the platform glass ---------------------------------------------
  const train = { state: 'parked', t: 0, x: 0 }
  const PARK = 38
  const RUN = 9
  const GONE = 6
  const FAR = 150
  function updateTrain(dt) {
    train.t += dt
    if (train.state === 'parked' && train.t > PARK) {
      train.state = 'leave'
      train.t = 0
      audio.distantTrain()
    } else if (train.state === 'leave') {
      const k = Math.min(1, train.t / RUN)
      train.x = FAR * k * k // accelerate away
      if (k >= 1) {
        train.state = 'gone'
        train.t = 0
      }
    } else if (train.state === 'gone' && train.t > GONE) {
      train.state = 'arrive'
      train.t = 0
      audio.distantTrain()
    } else if (train.state === 'arrive') {
      const k = Math.min(1, train.t / RUN)
      train.x = -FAR * (1 - k) * (1 - k) // decelerate in
      if (k >= 1) {
        train.state = 'parked'
        train.t = 0
        train.x = 0
      }
    }
    lobby.train.position.x = train.x
  }

  // --- Chest lid -----------------------------------------------------------------------
  let lidOpen = 0
  let lidTarget = 0
  hud.onChestClaim = () => {
    lidTarget = 1
    const z = lobby.zones.find((q) => q.id === 'chest')
    setTimeout(() => fx.burstCoins(z.x + 3, 1.6, z.z - 0.5), 250)
    setTimeout(() => (lidTarget = 0), 2600)
  }

  // --- Footsteps / jumps / landings --------------------------------------------------
  const last = { x: player.position.x, z: player.position.z }
  let stride = 0
  let wasGrounded = true
  let airborneVy = 0

  function updateMotion() {
    const dx = player.position.x - last.x
    const dz = player.position.z - last.z
    last.x = player.position.x
    last.z = player.position.z
    const d = Math.hypot(dx, dz)
    if (d > 5) return // teleport
    if (player.grounded) {
      stride += d
      if (d > 0) store.track('walk', d)
      if (stride >= AUDIO.stepDistance) {
        stride = 0
        audio.footstep(Math.min(1, Math.hypot(player.velocity.x, player.velocity.z) / 14))
      }
    }
    if (wasGrounded && !player.grounded && player.velocity.y > 1) {
      audio.jump()
      store.track('jump')
    }
    if (!player.grounded) airborneVy = Math.min(airborneVy, player.velocity.y)
    if (!wasGrounded && player.grounded) {
      const impact = Math.min(1, -airborneVy / 14)
      if (impact > 0.15) {
        audio.land(impact)
        fx.puff(player.position.x, player.position.y, player.position.z)
      }
      stride = AUDIO.stepDistance * 0.5
      airborneVy = 0
    }
    wasGrounded = player.grounded
  }

  let time = 0
  return {
    fx,
    setBoards: lobby.setBoards,
    setShadows(next) {
      key.castShadow = next.shadows
      if (key.shadow.mapSize.x !== next.shadowMap) {
        key.shadow.mapSize.set(next.shadowMap, next.shadowMap)
        key.shadow.map?.dispose()
        key.shadow.map = null
      }
      fx.setQuality(next.particles)
    },
    update(dt, camera) {
      time += dt
      const p = player.position
      updateMotion()

      // Interaction zones: entering one shows its prompt (E / tap) and opens it once.
      let found = null
      for (const z of lobby.zones) if (Math.hypot(p.x - z.x, p.z - z.z) < z.r) found = z
      if (found !== inZone) {
        const prev = inZone
        inZone = found
        if (found) {
          audio.zone()
          hud.open(found.id)
          hud.setPrompt(ZONE_TEXT[found.id], zoneAction(found.id))
        } else {
          hud.setPrompt(null)
          if (hud.currentId() === prev?.id) hud.close()
        }
      }

      // Platform bays.
      let here = null
      for (const b of lobby.bays) if (Math.abs(p.x - b.x) < b.halfW && Math.abs(p.z - b.z) < b.halfD) here = b
      if (here !== bay && departing <= 0) {
        leaveBay()
        if (here) {
          bay = here
          countdown = LOBBY.partyCountdown
          lastSecond = -1
          audio.zone()
          store.visitPlatform(here.n)
          setCounter(lobby.counters[here.n - 1], `1/${LOBBY.partySize}`)
        }
      }
      if (bay && departing <= 0) {
        countdown -= dt
        const s = Math.ceil(countdown)
        if (s !== lastSecond) {
          lastSecond = s
          hud.party(true, `Platform ${bay.n} · departing in ${Math.max(0, s)}`, `Waiting for players (1/${LOBBY.partySize}) · step out to leave`, startChoice())
          if (s <= 5 && s > 0) audio.tick(s === 1)
        }
        if (countdown <= 0) board(bay)
      }
      if (departing > 0) departing -= dt

      // Bays: pads brighten and doors slide open for whoever stands in them.
      for (const b of lobby.bays) {
        const active = b === bay
        const target = active ? 1 : 0
        b.open = (b.open ?? 0) + (target - (b.open ?? 0)) * Math.min(1, dt * 3)
        for (const d of b.doors) d.g.position.x = d.home + d.side * b.open * 1.8
        const pulse = 0.5 + 0.5 * Math.sin(time * 1.6 + b.n)
        b.pad.material.opacity = 0.75 + pulse * 0.15 + b.open * 0.3
        for (const [i, s] of b.shafts.entries()) s.material.opacity = 0.22 + 0.1 * Math.sin(time * 0.9 + i * 2 + b.n) + b.open * 0.15
        b.light.intensity = L.platformIntensity * (0.9 + pulse * 0.12 + b.open * 0.4)
        // Shafts face the camera around Y (cheap billboards).
        for (const s of b.shafts) s.rotation.y = Math.atan2(camera.position.x - s.position.x, camera.position.z - s.position.z)
      }

      // Floating markers bob and face the camera.
      for (const m of lobby.markers) {
        m.m.position.y = m.y + Math.sin(time * 1.8 + m.phase) * 0.15
        m.m.rotation.y = Math.atan2(camera.position.x - m.m.position.x, camera.position.z - m.m.position.z)
      }
      sway.value = time // ferns sway in the ventilation draught (vertex shader)
      // Lamps: a slow, faint breathing; one of them occasionally stutters.
      lobby.lamps.forEach((l, i) => {
        let k = 1 + Math.sin(time * 0.7 + l.phase) * 0.03
        if (i === 7 && Math.sin(time * 0.37) > 0.985) k *= 0.55 + 0.45 * Math.abs(Math.sin(time * 47))
        l.light.intensity = l.base * k
      })

      lidOpen += (lidTarget - lidOpen) * Math.min(1, dt * 5)
      lobby.chestLid.rotation.x = -lidOpen * 1.15

      updateTrain(dt)
      fx.update(dt)
    },
    interact() {
      if (inZone) hud.open(inZone.id)
    },
    toggleStart,
  }
}

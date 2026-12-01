// The lobby at runtime: indoor lighting, the interaction zones (shop, Conductor,
// quests, chest) and platform bays (parties, run by party.js from the server's room state:
// signs, counters, pads and the departure countdown), the train that comes and
// goes behind the glass, and every small idle animation (markers, ferns, lamps,
// light shafts, bay doors). Also turns player motion into footsteps, jumps and
// landings for audio, particles and quests.
import { Color, DirectionalLight, Fog, HemisphereLight, PMREMGenerator } from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { AUDIO, DIFFICULTY, LOBBY } from '../config.js'
import * as audio from '../audio.js'
import * as store from '../store.js'
import { buildLobby, setCounter, setDepart, setSign, sway } from './build.js'
import { createFx } from './fx.js'

const ZONE_TEXT = { shop: 'Open Shop', conductor: 'Talk to The Conductor', quests: 'Daily Quests', chest: 'Open Free Chest' }

// party: the bays' controller (party.js); partyUi: the Leave button (partyui.js).
export function createLobby({ scene, renderer, preset, hud, player, party, partyUi }) {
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
  // The bays only report where the player stands (party.stand); what each bay shows comes from
  // party.bay(i): the server's state, so everyone in the room sees the same parties.
  const PAD = { empty: '#ff9a2a', deciding: '#e8e2d4', open: '#2fd06a', mine: '#3fc8ff', full: '#ff3b30' }
  const SIGN = {
    empty: { edge: '#ffbf2a', subColor: '#ffcf5a' },
    deciding: { edge: '#d8d2c4', subColor: '#bdb6aa' },
    open: { edge: '#3fd96b', subColor: '#f7f1e4' },
    mine: { edge: '#3fc8ff', subColor: '#f7f1e4' },
    full: { edge: '#ff4a3d', subColor: '#ff8a7a' },
  }
  const upper = (s) => String(s || 'PLAYER').toUpperCase()
  const partyName = (b) => `${upper(b.leaderName)}'S PARTY`
  const modeName = (b) => (b.endless ? 'ENDLESS' : upper(DIFFICULTY[b.difficulty]?.name ?? b.difficulty))
  let bannerKey = ''
  let lastTick = -1
  const departing = { t: 0 } // > 0 while fading out to "board"

  // What a bay looks like right now: 'empty' | 'deciding' | 'open' | 'mine' | 'full'.
  function lookOf(i, b) {
    if (b.phase === 'empty') return 'empty'
    if (b.phase === 'deciding') return 'deciding'
    if (party.isMine(i)) return 'mine'
    return b.count >= b.size || b.friendsOnly ? 'full' : 'open'
  }

  function updateBays() {
    const t = party.now()
    lobby.bays.forEach((bay, i) => {
      const b = party.bay(i)
      const look = lookOf(i, b)
      bay.look = look
      if (b.phase === 'empty') setSign(bay, { title: `PLATFORM ${bay.n}`, sub: 'STEP IN TO START A PARTY', ...SIGN.empty })
      else if (b.phase === 'deciding') setSign(bay, { title: partyName(b), sub: 'DECIDING...', ...SIGN.deciding })
      else {
        const state = b.count >= b.size ? 'FULL' : b.friendsOnly ? 'FRIENDS ONLY' : 'OPEN'
        setSign(bay, { title: partyName(b), sub: `${modeName(b)} · ${b.count}/${b.size} ${b.size === 1 ? 'PLAYER' : 'PLAYERS'} · ${state}`, ...SIGN[look] })
      }
      setCounter(lobby.counters[i], b.phase === 'empty' ? `0/${LOBBY.partySize}` : `${b.count}/${b.phase === 'deciding' ? LOBBY.partySize : b.size}`)
      const left = b.phase === 'open' ? Math.max(0, Math.ceil((b.departAt - t) / 1000)) : 0
      setDepart(bay, b.phase === 'open' ? `DEPARTS IN ${left}` : '')
      if (bay.padLook !== look) {
        bay.padLook = look
        bay.pad.material.color.set(PAD[look]).multiplyScalar(1.8)
        bay.light.color.set(PAD[look])
        for (const sh of bay.shafts) sh.material.color.set(PAD[look]).multiplyScalar(1.6)
      }
    })

    // The banner + Leave button for the player's own bay.
    const i = party.joined
    if (i < 0 || departing.t > 0) {
      if (bannerKey) {
        bannerKey = ''
        hud.party(false)
        partyUi.leaveButton(null)
      }
      return
    }
    const b = party.bay(i)
    let head = ''
    let sub = ''
    if (b.phase === 'deciding') {
      head = `Platform ${i + 1} · set up your party`
      sub = 'Pick a size and difficulty, then Create Party'
    } else if (b.phase === 'open') {
      const left = Math.max(0, Math.ceil((b.departAt - t) / 1000))
      head = `${b.leaderName || 'Your'}'s Party · ${b.endless ? 'Endless' : DIFFICULTY[b.difficulty]?.name ?? ''} · departs in ${left}`
      sub = b.count >= b.size ? `Party full (${b.count}/${b.size}) · get ready` : `Waiting for players (${b.count}/${b.size}) · step out or Leave`
      if (left <= 5 && left > 0 && left !== lastTick) audio.tick(left === 1)
      lastTick = left
    }
    const key = `${head}|${sub}`
    if (key === bannerKey) return
    bannerKey = key
    hud.party(!!head, head, sub, null)
    partyUi.leaveButton(() => party.leave())
  }

  // party.js says the bay left: doors, fade, then main.js switches to the run (onBoarded()).
  function depart(bayIndex, onBoarded) {
    const b = lobby.bays[bayIndex] ?? lobby.bays[0]
    departing.t = 1.6
    hud.party(false)
    partyUi.leaveButton(null)
    bannerKey = ''
    audio.doors(b.x / 40)
    hud.fade(true)
    setTimeout(onBoarded, 1300)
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

  let standing = -1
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
      let here = -1
      if (departing.t <= 0) for (const [i, b] of lobby.bays.entries()) if (Math.abs(p.x - b.x) < b.halfW && Math.abs(p.z - b.z) < b.halfD) here = i
      if (here !== standing && departing.t <= 0) {
        standing = here
        if (here >= 0) {
          audio.zone()
          store.visitPlatform(here + 1)
        }
      }
      party.stand(departing.t > 0 ? -1 : standing)
      party.update()
      updateBays()
      if (departing.t > 0) departing.t -= dt

      // Bays: pads brighten and doors slide open for whoever stands in them.
      for (const b of lobby.bays) {
        // Doors open on any bay with a party in it.
        const target = b.look && b.look !== 'empty' ? 1 : 0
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
    depart,
    // Back from a run: stand nowhere until the player walks into a bay again.
    landed() {
      standing = -1
      departing.t = 0
    },
    toggleStart() {}, // the checkpoint start is a setting in the Create Party window now
  }
}

import { ACESFilmicToneMapping, Clock, Group, PCFSoftShadowMap, PerspectiveCamera, Scene, SRGBColorSpace, WebGLRenderer } from 'three'
import { AD_REWARD, ADAPTIVE_RES, CAMERA, ECONOMY, graphicsPreset, PHYSICS, RENDER, SPAWN, SPAWN_FACING } from './config.js'
import * as bloxity from './bloxity.js'
import { install as installInput, onKey } from './input.js'
import { installTouch } from './touch.js'
import { createPlayerBody, interpolate as interpolatePlayer, player, resetPlayer, respawn } from './player.js'
import { setCameraSensitivity, setLook, syncYawToPlayer, update as updateCamera } from './camera.js'
import { getMode, onModeChanged, toggleMode } from './modes.js'
import { createRun } from './run/index.js'
import { bodyCount, initPhysics, stepPhysics } from './physics.js'
import { createLobby } from './lobby/index.js'
import { createHud } from './hud.js'
import * as audio from './audio.js'
import * as store from './store.js'
import { initNet, net, netSend, onRoom } from './net.js'
import { createParty } from './party.js'
import { createGuide } from './guide.js'
import { createPartyUi } from './partyui.js'
import { createRemotes } from './remotes.js'
import { createPostFx } from './postfx.js'
import { setNeonBloom } from './propkit.js'
import { buildDefaultCharacter, loadBaseCharacter } from './avatar/character.js'
import { applyProportions, attachEquippedAccessories } from './avatar/loader.js'
import { disposeAnimator, makeAnimator } from './avatar/animator.js'
import { EmotePlayer, loadEmotes } from './avatar/emotes.js'

// Boot order: Bloxity SDK -> renderer -> Rapier (async wasm) -> ground + sky + lighting,
// player body -> avatar (async, swaps in when ready) -> loop. The SDK is optional at every step.
let lobby = null
let run = null
let renderer = null
let postfx = null

// Settings come from the portal's settings menu (or their defaults offline).
function applySetting(key, value) {
  if (key === 'camera_sensitivity') setCameraSensitivity(value)
  else if (key === 'fullscreen') bloxity.requestFullscreen(value)
  else if (key === 'graphics_quality' && renderer) {
    const next = graphicsPreset(value)
    renderer.shadowMap.enabled = next.shadows
    maxDpr = Math.min(window.devicePixelRatio, next.dpr)
    adaptFloor = Math.min(ADAPTIVE_RES.minDpr, maxDpr)
    renderer.setPixelRatio(maxDpr)
    lobby?.setShadows(next)
    run?.setQuality(next)
    postfx?.configure(next)
    setNeonBloom(next.bloom)
    postfx?.setSize(window.innerWidth, window.innerHeight)
  }
}
bloxity.onSetting(applySetting)
bloxity.init()

// --- Renderer ---------------------------------------------------------------
const preset = graphicsPreset(bloxity.settings.graphics_quality)
renderer = new WebGLRenderer({ antialias: preset.antialias, powerPreference: 'high-performance' })
renderer.outputColorSpace = SRGBColorSpace
renderer.toneMapping = ACESFilmicToneMapping
renderer.toneMappingExposure = RENDER.exposure
renderer.shadowMap.enabled = preset.shadows
renderer.shadowMap.type = PCFSoftShadowMap
let maxDpr = Math.min(window.devicePixelRatio, preset.dpr) // the preset's; adaptive resolution stays under it
renderer.setPixelRatio(maxDpr)
document.body.appendChild(renderer.domElement)
installInput(() => bloxity.showMenu(), renderer.domElement) // Esc opens the portal menu

const scene = new Scene()
const camera = new PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far)
postfx = createPostFx(renderer, scene, camera)
postfx.configure(preset)

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight)
  postfx.setSize(window.innerWidth, window.innerHeight)
  camera.aspect = window.innerWidth / window.innerHeight
  camera.updateProjectionMatrix()
  lobby?.fx.resize(window.innerHeight * renderer.getPixelRatio(), camera.fov)
  run?.resize(window.innerHeight * renderer.getPixelRatio(), camera.fov)
}
// Phones: rotation and the browser bars sliding in/out resize the visual viewport, sometimes
// without a window resize; batch them into one resize per frame.
let resizeQueued = false
function queueResize() {
  if (resizeQueued) return
  resizeQueued = true
  requestAnimationFrame(() => {
    resizeQueued = false
    resize()
  })
}
window.addEventListener('resize', queueResize)
window.visualViewport?.addEventListener('resize', queueResize)
window.addEventListener('orientationchange', queueResize)
resize()

// Adaptive resolution (ADAPTIVE_RES, touch devices): trade pixels for frame rate only while the
// device struggles, then climb back to the preset's sharpness.
// A drop that does not make frames faster (a 30 fps cap: iOS Low Power Mode, a throttled tab) is
// undone and the floor raised, so quality is never traded for nothing.
let frameAvg = 1000 / 60
let adaptWait = ADAPTIVE_RES.every
let adaptFloor = Math.min(ADAPTIVE_RES.minDpr, maxDpr)
let dropFrom = null // { dpr, ms } before the last drop, until it has been judged
function setDpr(dpr) {
  renderer.setPixelRatio(dpr)
  resize()
  frameAvg = 1000 / 60 // judge the new size on its own frames
}
function adaptResolution(dt) {
  if (!ADAPTIVE_RES.enabled || dt <= 0) return
  frameAvg += (Math.min(dt, 0.1) * 1000 - frameAvg) * 0.05
  if ((adaptWait -= dt) > 0) return
  adaptWait = ADAPTIVE_RES.every
  const now = renderer.getPixelRatio()
  if (now > maxDpr + 0.01) return setDpr(maxDpr) // the preset went down
  if (dropFrom) {
    const helped = frameAvg < dropFrom.ms * 0.9
    if (!helped) {
      adaptFloor = dropFrom.dpr
      const back = dropFrom.dpr
      dropFrom = null
      return setDpr(back)
    }
    dropFrom = null
  }
  if (frameAvg > ADAPTIVE_RES.slowMs && now > adaptFloor + 0.01) {
    dropFrom = { dpr: now, ms: frameAvg }
    setDpr(Math.max(adaptFloor, now - ADAPTIVE_RES.step))
  } else if (frameAvg < ADAPTIVE_RES.fastMs && now < maxDpr - 0.01) {
    setDpr(Math.min(maxDpr, now + ADAPTIVE_RES.step))
  }
}

for (const key of Object.keys(bloxity.settings)) applySetting(key, bloxity.settings[key])

// --- Physics + ground + sky --------------------------------------------------
bloxity.loadingStep('Starting physics')
await initPhysics()

audio.install()
createPlayerBody()
syncYawToPlayer()
// Rewarded ad at the Free Chest: the ad plays, then the SERVER checks Boxity's reward token and
// answers adResult; the bonus is only granted on its yes (backend WorldRoom adReward).
async function showChestAd(kind) {
  const ad = await bloxity.showRewardedAd(AD_REWARD.placement)
  const room = net.room
  if (ad.status !== 'completed' || !ad.rewardToken || !room) return false
  const nonce = Math.random().toString(36).slice(2, 12)
  return new Promise((resolve) => {
    let off = () => {}
    const done = (ok) => {
      clearTimeout(timer)
      off()
      resolve(ok)
    }
    const timer = setTimeout(() => done(false), 10000)
    off = room.onMessage('adResult', (m) => m?.nonce === nonce && done(!!m.ok)) ?? off
    netSend('adReward', { placement: AD_REWARD.placement, kind, token: ad.rewardToken, nonce })
  })
}
const hud = createHud({
  ads: { available: () => bloxity.adsAvailable(), show: showChestAd },
  onOpenChange: (open) => {
    if (open && document.pointerLockElement) document.exitPointerLock()
    if (open) bloxity.adScreen('panel') // Boxity puts its banner at the panel's right edge
    else bloxity.hideAdScreen()
  },
})
const teleportTo = (x, y, z, facing = player.facing) => {
  resetPlayer({ x, y, z }, facing)
  syncYawToPlayer()
}
// Walk Speed upgrade: +5% per level on walk and sprint. A run sets its own
// (slower, indoor) speeds on top through setSpeeds; null hands back the lobby's.
const BASE_SPEED = { walk: PHYSICS.walkSpeed, sprint: PHYSICS.sprintSpeed }
const speedUpgrade = ECONOMY.upgrades.find((u) => u.id === 'speed')
let runSpeeds = null
function applySpeeds() {
  const k = 1 + 0.05 * store.upgradeLevel(speedUpgrade.id)
  PHYSICS.walkSpeed = (runSpeeds ? runSpeeds[0] : BASE_SPEED.walk) * k
  PHYSICS.sprintSpeed = (runSpeeds ? runSpeeds[1] : BASE_SPEED.sprint) * k
}
store.onChange(applySpeeds)
const setSpeeds = (walk, sprint) => {
  runSpeeds = walk == null ? null : [walk, sprint]
  applySpeeds()
}

// --- Scenes: the lobby, and the metro wagon a run takes place in ---------------
let activeScene = scene
let lobbyExposure = 1
function useScene(next) {
  activeScene = next
  postfx.setScene(next)
}
let remotes = null
let party = null
let myParty = '' // party id of the ride this player is on ('' in the lobby)
// This party's riders from the room roster (boarding screen, spectating, ride-again votes); null
// offline or outside a party.
function teamMembers() {
  const room = net.room
  if (!room?.state?.players || !myParty) return null
  const out = []
  room.state.players.forEach((p, sid) => {
    if (p.party !== myParty || p.scene !== 'run' || p.away) return
    out.push({ sid, name: p.username || 'Player', pfp: p.pfp || '', status: p.run || '', again: !!p.again, wagon: p.wagon | 0, me: sid === room.sessionId })
  })
  return out
}
run = createRun({
  renderer,
  camera,
  preset,
  player,
  teleport: teleportTo,
  hud,
  postfx,
  setSpeeds,
  // Team play: the server learns which wagon we are on (only teammates on it are drawn) and
  // relays our kills to the party (the same seed dresses the same monsters in their cars).
  team: {
    onWagon: (i) => netSend('runState', { wagon: i }),
    onKill: (wagonIndex, index) => netSend('team', { type: 'kill', wagon: wagonIndex, index }),
    onStatus: (status) => netSend('runStatus', { status }),
    onRideAgain: (opts) => netSend('rideAgain', opts),
    members: teamMembers,
    view: (sid) => remotes?.view(sid) ?? null,
  },
  onExit: () => {
    useScene(scene)
    renderer.toneMappingExposure = lobbyExposure
    teleportTo(SPAWN.x, SPAWN.y, SPAWN.z, SPAWN_FACING)
    myParty = ''
    remotes?.setParty('')
    party?.landed()
    lobby?.landed()
  },
})
onRoom((room) =>
  room?.onMessage('team', (m) => {
    if (m?.type === 'kill') run.teamKill(m.wagon, m.index, m.from)
    // A teammate still hunting left the run: wagons from `at` are dressed for `size` players.
    else if (m?.type === 'left') run.teamLeft(m.size, m.at, m.from)
  }),
)

// opts (party.js `board`): { bay, partyId, seed, difficulty, endless, startAt, size, friends, members }.
const runOpts = (opts) => ({ startAt: opts.startAt ?? 1, difficulty: opts.difficulty, endless: opts.endless, seed: opts.seed, size: opts.size, friends: opts.friends, bay: opts.bay ?? 0, partyId: opts.partyId ?? '' })
function boardTrain(opts = {}) {
  lobbyExposure = renderer.toneMappingExposure
  useScene(run.scene)
  myParty = opts.partyId ?? ''
  remotes?.setParty(myParty)
  run.enter(runOpts(opts))
  setTimeout(() => hud.fade(false), 250)
}
// Ride Again: the server boarded this party once more (new party id + seed), still in the car.
function reboardTrain(opts = {}) {
  if (!run.active) return
  myParty = opts.partyId ?? ''
  remotes?.setParty(myParty)
  run.reboard(runOpts(opts))
}
const partyUi = createPartyUi()
party = createParty({ hud, ui: partyUi, onBoard: (opts) => lobby.depart(opts.bay, () => boardTrain(opts)), onReboard: reboardTrain })
lobby = createLobby({ scene, renderer, preset, hud, player, party, partyUi })
const guide = createGuide({ party, hud })
remotes = createRemotes({ lobbyScene: scene, runScene: run.scene, player, run })
resize()
initNet({
  setLeaderboard: (data) => lobby.setBoards(data),
  replaced: () => hud.toast('Opened in another tab: reload to play here.', true),
}) // saves + the lobby's leaderboards (../Find-the-anomaly-backend)

// --- Player avatar ----------------------------------------------------------
// The Bloxity base rig (player.glb; procedural fallback if it fails), dressed
// with the signed-in player's equipped cosmetics and body proportions. It
// rebuilds on customizer edits and sign-in/out.
const playerGroup = new Group()
scene.add(playerGroup)
let avatar = null
let animator = null
const emotePlayer = new EmotePlayer() // Boxity emotes, played over the rig after the animator
let generation = 0
let avatarReady = false

function setAvatar(next) {
  if (avatar) playerGroup.remove(avatar)
  disposeAnimator(animator)
  avatar = next
  playerGroup.add(avatar)
  animator = makeAnimator(avatar)
  emotePlayer.bind(avatar) // still in its bind pose: remembers each bone's rest rotation
}

setAvatar(buildDefaultCharacter()) // visible immediately; replaced once the rig loads

async function loadAvatar() {
  // The SDK fires twice per change (optimistic + confirmed); only the newest load may land.
  const mine = ++generation
  try {
    const group = await loadBaseCharacter()
    if (mine !== generation) return
    const equipped = bloxity.authState.user ? bloxity.getEquippedAvatar() : null
    await attachEquippedAccessories(group, equipped, { skinTextureUrl: bloxity.getSkinTextureUrl() })
    if (mine !== generation) return
    applyProportions(group, bloxity.authState.user ? bloxity.getProportions() : null)
    setAvatar(group)
  } finally {
    if (mine === generation) avatarReady = true
  }
}

let signedIn = null
bloxity.subscribeAuth((s) => {
  const now = !!s.user
  if (now !== signedIn) {
    signedIn = now
    loadAvatar() // also runs once at start to swap in the real rig
  }
})
bloxity.onAvatarChanged(loadAvatar)
bloxity.onProportionsChanged(() => applyProportions(avatar, bloxity.getProportions()))
bloxity.onRespawnRequest(() => respawnHere())

// --- Boxity platform features: emotes, chat bubbles, ads, badges ------------------------------
// Emotes: Boxity draws the picker and sends the catalogue id; the clip plays on the player's rig
// (third person only: first person switches over while it plays) and is relayed to the others.
const emotesReady = bloxity.sdk() ? loadEmotes(bloxity.apiUrl()) : Promise.resolve()
let emoteRestoreMode = null
async function playEmote(id) {
  try {
    await emotesReady
    if (run.active) return // nobody sees you in the hunt
    if (!emotePlayer.play(id)) return // unknown id: ignored quietly
    if (getMode() === 'player') {
      emoteRestoreMode = 'player'
      toggleMode()
    }
    netSend('emote', { id })
  } catch {
    // Cosmetic: never break a frame.
  }
}
function stopEmote() {
  emotePlayer.stop()
  if (emoteRestoreMode) {
    if (getMode() === 'character') toggleMode()
    emoteRestoreMode = null
  }
}
bloxity.onEmote(playEmote)

// Chat bubbles: Boxity draws the chat UI; each message goes over its sender's head.
bloxity.onChat((m) => {
  try {
    if (!m || m.isGif) return
    const text = bloxity.bubbleText(m)
    if (!text) return
    if (m.isLocalPlayer) {
      if (getMode() !== 'player') bloxity.attachBubble(playerGroup, text, { height: 8 }) // no head to speak over in first person
    } else remotes?.bubble(m.username, text)
  } catch {
    // Cosmetic.
  }
})

// Ads: Boxity runs every ad itself. During a break the game freezes and goes silent.
let adPaused = false
bloxity.onAdBreak((on) => {
  adPaused = on
  audio.duckForAd(on)
})
bloxity.onBadgeEarned((b) => hud.toast(`Badge earned: ${b?.name ?? 'new badge'}!`))

// --- Modes + keys --------------------------------------------------------------
onModeChanged((mode) => {
  playerGroup.visible = mode !== 'player' // first person: you are the camera
})
onKey('KeyV', toggleMode)
onKey('KeyE', () => (run.active ? run.cashOut() : lobby.interact())) // run: cash out at a station stop
onKey('KeyF', () => run.ping())
onKey('KeyC', () => run.toggleCrouch())
onKey('KeyQ', () => run.scan())
onKey('KeyL', () => run.torch()) // run: the flashlight (gear)
onKey('KeyM', () => hud.toast(audio.toggleMuted() ? 'Sound off (M)' : 'Sound on (M)'))
const respawnHere = () => (run.active ? run.respawn() : respawn())
onKey('KeyR', respawnHere)
onKey('KeyT', () => lobby.toggleStart())
installTouch({ mode: toggleMode, respawn: respawnHere })

// --- Loop -------------------------------------------------------------------
const clock = new Clock()
let shownLoading = true
let readySince = 0

renderer.setAnimationLoop(() => {
  const dt = adPaused ? (clock.getDelta(), 0) : Math.min(clock.getDelta(), 0.1) // clamp huge frames (tab switch, breakpoint); frozen during an ad break

  stepPhysics(dt) // runs the player controller + world at the fixed rate, interpolates bodies
  interpolatePlayer()

  const p = player.renderPosition
  playerGroup.position.set(p.x, p.y, p.z)
  playerGroup.rotation.y = player.facing
  if (emotePlayer.isPlaying() && Math.hypot(player.velocity.x, player.velocity.z) > 0.5) stopEmote() // moving cancels it
  animator?.update(dt, {
    grounded: player.grounded,
    speed: Math.hypot(player.velocity.x, player.velocity.z),
    verticalVelocity: player.velocity.y,
    turn: 0,
  })
  emotePlayer.update(dt)

  updateCamera(camera, dt)
  if (run.active) run.update(dt)
  else {
    lobby.update(dt, camera)
    guide.update(dt, !shownLoading && !partyUi.isOpen())
  }
  remotes.update(dt) // the other real players (lobby: everyone; run: own party on this wagon)
  postfx.render()
  if (!shownLoading) adaptResolution(dt)

  // Loading ends once the scene has drawn and the avatar has had its chance (max ~5 s).
  if (shownLoading) {
    readySince += dt
    if (avatarReady || readySince > 5) {
      shownLoading = false
      bloxity.notifyFirstFrame()
    }
  }
})

window.addEventListener('beforeunload', bloxity.teardown)

// Dev-only console hook, e.g. __game.teleport(-24, 0, 6, Math.PI / 2)
if (import.meta.env.DEV) {
  window.__game = { player, scene, renderer, camera, postfx, bodies: bodyCount, toggleMode, teleport: teleportTo, hud, store, lobby, run, board: boardTrain, setLook, party, partyUi, remotes }
}

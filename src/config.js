// Every tunable constant lives here; the rest of src/ holds no theme values.

// --- Identity -------------------------------------------------------------
export const GAME_SLUG = 'find-the-anomaly' // slug registered on bloxity.io
export const GAME_TITLE = 'Find the Anomaly'

// Forces the Bloxity SDK and avatar CDN to be treated as unavailable (see .env.example).
export const DEV_MODE = import.meta.env.VITE_DEV_MODE === 'true'

// --- Game server (net.js) -------------------------------------------------
// ../Find-the-anomaly-backend (Colyseus room "world"). Built games always go through the Bloxity
// matchmaker; only `npm run dev` uses this URL (VITE_SERVER_URL_DEV overrides it).
export const SERVER_URL = import.meta.env.DEV ? import.meta.env.VITE_SERVER_URL_DEV || 'ws://localhost:2567' : ''
export const NET = {
  saveEvery: 5, // s: progress is sent at most this often (and when the tab hides or closes)
  retry: 2, // s before the first reconnect; doubles after each failed resolve/join...
  retryMax: 30, // ...up to this
  rejoin: 1, // s before resolving again after the room closed
}

// --- World (metres: +X east, +Z south, +Y up) -------------------------------
export const GROUND_Y = 0
// The ground (world.js): one convex slab of land in a sea. The shoreline sweeps from
// the front edge (-Z) back toward +Z on both wings.
export const BEACH = {
  front: -46, // z of the shoreline at the front edge
  back: 90, // z of the back edge
  halfWidth: 75, // x extent of the wings
  wingZ: 24, // z of the shoreline at the far left/right ends
  gateEdge: 21.5, // half-width of the straight shoreline at the front edge
  depth: 4, // slab thickness above the sea floor
  tile: 18, // m per sand texture tile
  fenceHeight: 3, // invisible wall around the sand so nobody walks into the sea
}
export const WATER = { level: -0.6, size: 1400, color: '#12a9e6', shallow: '#7ff0ff' }
export const SPAWN = { x: 0, y: 0.05, z: 7 }
export const SPAWN_FACING = Math.PI // yaw the character faces on spawn (PI = toward -Z)

// --- Player modes (modes.js) -------------------------------------------------
// 'character' = third-person chase cam with the avatar on screen.
// 'player' = first-person, the camera is the player's eyes and the avatar is hidden.
export const MODES = ['character', 'player']
export const START_MODE = 'character'

// --- Physics (physics.js, player.js) ------------------------------------------
export const PHYSICS = {
  gravity: -22, // m/s^2 for dynamic bodies and the player
  fixedStep: 1 / 60, // s per physics tick; rendering interpolates between ticks
  maxSubSteps: 5, // a long frame never runs more ticks than this
  walkSpeed: 8, // m/s
  sprintSpeed: 14, // m/s with Shift held
  accel: 70, // m/s^2 toward the target velocity on the ground
  airAccel: 22, // m/s^2 steering while airborne
  decel: 60, // m/s^2 when no key is held
  turnSpeed: 12, // rad/s the body turns toward its heading
  jumpSpeed: 8.5, // m/s
  coyoteTime: 0.1, // s after leaving a ledge a jump still counts
  jumpBuffer: 0.12, // s a jump pressed before landing is remembered
  stepHeight: 0.45, // m autostep
  maxSlope: 50, // degrees the player can walk up
  snapToGround: 0.4, // m the controller stays glued to downward steps and slopes
  pushMass: 80, // kg the character weighs when shoving crates
  killY: -6, // sank this far: respawn
}
export const PLAYER_DIMS = { radius: 0.75, height: 1.8 } // capsule the character controller moves

// --- Look ------------------------------------------------------------------
export const RENDER = { exposure: 1.0 }
export const FOG = { near: 170, far: 650 }
// The two lighting moods lighting.js blends between (key N toggles).
export const TIME_OF_DAY = {
  transition: 2.5, // s to blend day <-> night
  day: {
    zenith: '#1576f0',
    horizon: '#a9e2ff',
    sunColor: '#fff4de',
    // Sun + hemi + env together keep the pale sand (#eed39c) near its own tan;
    // much more and ACES washes it (and the props) out to grey-white.
    sunIntensity: 2.4,
    sunElevation: 55, // degrees above the horizon
    sunAzimuth: 35, // degrees, 0 = from +Z
    hemiSky: '#e4f2ff',
    hemiGround: '#d8c39a',
    hemiIntensity: 0.8,
    envIntensity: 0.45,
    lampIntensity: 0,
    stars: 0,
    exposure: 0.95,
  },
  night: {
    zenith: '#050b22',
    horizon: '#24345e',
    sunColor: '#9fb4ff', // the moon
    sunIntensity: 0.55,
    sunElevation: 38,
    sunAzimuth: -60,
    hemiSky: '#3a4c80',
    hemiGround: '#1a1a22',
    hemiIntensity: 0.35,
    envIntensity: 0.25,
    lampIntensity: 30,
    stars: 1,
    exposure: 1.15,
  },
}
export const LIGHT = {
  shadowRange: 40, // half-width of the sun's shadow box around the player
  lampColor: '#ffb35c',
  lampDistance: 22,
}

// Default (fallback) character look, used only when player.glb cannot load.
export const CHARACTER_COLORS = { skin: '#f2c79a', suit: '#2f6fd0', hair: '#4a2f1c' }

export const MATERIAL_PBR = {
  PLAYER: { roughness: 0.7, metalness: 0 },
  GROUND: { roughness: 0.95, metalness: 0 },
}

// --- Graphics presets, picked by the Bloxity graphics_quality setting ----------
export const GRAPHICS_PRESETS = {
  Low: { shadows: false, shadowMap: 512, antialias: false, dpr: 1, bloom: false, particles: 0.35 },
  Medium: { shadows: true, shadowMap: 1024, antialias: false, dpr: 1.25, bloom: false, particles: 0.6 },
  High: { shadows: true, shadowMap: 2048, antialias: true, dpr: 2, bloom: true, particles: 1 },
  Ultra: { shadows: true, shadowMap: 4096, antialias: true, dpr: 2, bloom: true, particles: 1 },
}

// Bloom (postfx.js): only HDR-bright pixels (above threshold, linear, before
// tone mapping) glow: neon rails, waterfall, VIP gate, particles. Sunlit sand
// stays under the threshold.
export const BLOOM = { strength: 0.6, radius: 0.35, threshold: 2.0 }
// Neon materials (propkit.js): k = HDR colour multiplier with bloom on; with
// bloom off they are capped at plainMax so they stay coloured, not white.
export const NEON = { k: 3.5, plainMax: 1.2 }

// Phones and tablets default to a lighter preset when the portal sends no value,
// and any preset is capped there (a phone at DPR 3 renders 9x the pixels; bloom
// is a full-screen multi-pass blur, so it stays off on phones).
export const COARSE_POINTER = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
export const DEFAULT_GRAPHICS = COARSE_POINTER ? 'Medium' : 'High'
// shadowEvery: phones redraw the shadow map every 2nd frame from the start (the lights and the
// wagon are fixed; only riders shift a little), halving the shadow pass on weak GPUs.
export const MOBILE_GRAPHICS_CAP = { dpr: 1.5, shadowMap: 1024, particles: 0.6, shadowEvery: 2 }
// Adaptive quality (perf.js), every device: the resolution (pixel ratio) is never lowered.
// While frames average slower than `slowMs` it steps down one level (checked every `every` s,
// after `warmup` s), and back up once they are faster than `fastMs`. Levels are cumulative:
// shadowEvery = redraw the shadow maps every n-th frame (lights are fixed, so this is barely
// visible), msaa = samples of the bloom path's scene target (preset: 4), bloom = the glow pass.
export const ADAPTIVE_QUALITY = {
  enabled: true,
  slowMs: 1000 / 50,
  fastMs: 1000 / 57,
  every: 2,
  warmup: 4,
  maxHold: 32,
  levels: [
    {},
    { shadowEvery: 2 },
    { shadowEvery: 3 },
    { shadowEvery: 3, msaa: 2 },
    { shadowEvery: 4, msaa: 2, bloom: false },
  ],
}

// The preset to render with on this device.
export function graphicsPreset(name) {
  const p = GRAPHICS_PRESETS[name] ?? GRAPHICS_PRESETS[DEFAULT_GRAPHICS]
  if (!COARSE_POINTER) return p
  const cap = MOBILE_GRAPHICS_CAP
  return { ...p, dpr: Math.min(p.dpr, cap.dpr), shadowMap: Math.min(p.shadowMap, cap.shadowMap), bloom: false, particles: Math.min(p.particles, cap.particles), shadowEvery: cap.shadowEvery }
}

// --- Touch controls (touch.js) --------------------------------------------------
export const TOUCH = {
  deadZone: 0.12, // fraction of the joystick radius that does nothing
  lookScale: 1.5, // touch drag pixels -> look, relative to a mouse pixel
  pinchPixelsPerNotch: 30, // finger spread change that equals one wheel notch
}

// --- Camera (camera.js) -------------------------------------------------------
export const CAMERA = {
  fov: 70,
  near: 0.15,
  far: 260, // indoor lobby: a short far plane keeps depth precision high (no z-fighting up close)
  startPitch: 0.14, // radians above the horizon (low chase cam)
  minPitch: -0.35,
  maxPitch: 1.25,
  firstPersonPitch: 1.45, // |pitch| limit looking up/down in player mode
  eyeHeight: 0.92, // eye height as a fraction of player height (player mode)
  distance: 12.4, // resting boom length, m
  minDistance: 2.5, // wheel in past this enters player mode
  maxDistance: 18,
  followLerp: 14, // 1/s: the one smoothing stage, on the point the camera follows
  targetHeight: 1.2, // look-at point as a fraction of player height
  lookSensitivity: 0.0026, // rad per pixel of mouse movement
  zoomStep: 0.9, // m per wheel notch
  zoomEase: 12, // 1/s the zoom glides to its target
  speedFov: 6, // degrees the FOV widens at sprint speed
  speedEase: 3, // 1/s the speed framing eases in and out
  clearEase: 6, // 1/s the boom eases back out once a wall stops blocking it
}

// --- Bloxity (bloxity.js, avatar/) -------------------------------------------------
// SDK setting keys this game listens for; registering a listener makes the control
// appear in the portal's settings menu.
export const SETTINGS = {
  graphics_quality: { def: DEFAULT_GRAPHICS, type: 'enum', values: ['Low', 'Medium', 'High', 'Ultra'] },
  camera_sensitivity: { def: '1', type: 'number', min: 0.1, max: 5 },
  show_fps: { def: 'false', type: 'bool' },
  fullscreen: { def: 'false', type: 'bool' },
}

// The base rig, measured from player.glb: origin at the feet, 6.4 units tall at bind pose.
export const RIG_HEIGHT = 6.4
// Bind-pose values of the rig nodes the SDK proportions drive.
export const RIG = { armOffsetX: 2, legOffsetX: 0.6, neckOffsetY: 0.6 }
// getProportions() ranges, straight from the SDK spec; clamped before they reach the scene graph.
export const PROPORTIONS = {
  height: { def: 1, min: 0.5, max: 1.6 },
  shoulderWidth: { def: 1, min: 0.5, max: 1.5 },
  armLength: { def: 1, min: 0.05, max: 3 },
  legOffsetX: { def: 1, min: -0.7, max: 5 },
  torsoScaleX: { def: 1, min: 0.3, max: 2 },
  neckHeight: { def: 1, min: 0.94, max: 1.2 },
  headScale: { def: 1, min: 0.3, max: 2.6 },
}

// Procedural animation (avatar/animator.js), ported from Clean Leaves for Loot.
// Rotations are radians in CHARACTER space: +X swings a limb backward, +Y yaws, +Z rolls.
const deg = (d) => (d * Math.PI) / 180
export const ANIM = {
  airborneDelay: 0.07, // s off the ground before the air pose (ignores a step down a ledge)
  // Walk -> run is one cycle at two depths; phase advances with distance travelled.
  locomotion: {
    minFrequency: 0.7,
    maxFrequency: 3.6,
    strideDistance: 3.8, // m per cycle
    idleSpeed: 0.6,
    walkSpeed: 2.5,
    runSpeed: 8,
    sprintSpeed: 13,
    hipSwing: { walk: deg(22), run: deg(42), sprint: deg(56) },
    kneeBend: { walk: deg(30), run: deg(58), sprint: deg(72) },
    armSwing: { walk: deg(18), run: deg(36), sprint: deg(52) },
    elbowBend: { walk: deg(14), run: deg(44), sprint: deg(70) },
    torsoTwist: { walk: deg(4), run: deg(7), sprint: deg(9) },
    torsoLean: { walk: deg(3), run: deg(10), sprint: deg(18) },
    headCounterTwist: { walk: deg(2), run: deg(4), sprint: deg(5) },
    torsoRoll: { walk: deg(2), run: deg(3), sprint: deg(3) },
    bob: { walk: 0.03, run: 0.07, sprint: 0.09 }, // m, on the avatar root
    bankAngle: deg(9),
    bankRate: 8,
  },
  idle: {
    breathFrequency: 0.35,
    breathAmount: deg(1.8),
    breathBob: 0.007,
    basePose: {
      ArmL1: { x: deg(-4), z: deg(8) },
      ArmL2: { x: deg(12) },
      ArmR1: { x: deg(-4), z: deg(-8) },
      ArmR2: { x: deg(12) },
      LegL1: { x: deg(-4) },
      LegR1: { x: deg(4) },
    },
  },
  airborne: {
    rise: {
      LegL1: { x: deg(-38) }, LegR1: { x: deg(8) }, LegL2: { x: deg(62) }, LegR2: { x: deg(40) },
      ArmL1: { x: deg(-40), z: deg(34) }, ArmR1: { x: deg(-30), z: deg(-34) },
      ArmL2: { x: deg(30) }, ArmR2: { x: deg(30) }, Spine1: { x: deg(6) },
    },
    fall: {
      LegL1: { x: deg(-14) }, LegR1: { x: deg(10) }, LegL2: { x: deg(22) }, LegR2: { x: deg(18) },
      ArmL1: { x: deg(-70), z: deg(40) }, ArmR1: { x: deg(-60), z: deg(-40) },
      ArmL2: { x: deg(20) }, ArmR2: { x: deg(20) }, Spine1: { x: deg(-4) },
    },
    velocityReference: 8, // m/s vertical speed that reads as fully rising / falling
  },
  landing: {
    duration: 0.16,
    pose: {
      LegL1: { x: deg(-34) }, LegR1: { x: deg(-34) }, LegL2: { x: deg(58) }, LegR2: { x: deg(58) },
      ArmL1: { x: deg(-18), z: deg(20) }, ArmR1: { x: deg(-18), z: deg(-20) }, Spine1: { x: deg(14) },
    },
    bobY: -0.2,
  },
  transitions: { toLocomotion: 0.14, toAirborne: 0.12, toLanding: 0.06 }, // s to blend a pose change
}

export const FONT_FAMILY = 'Fredoka'

export function clamp(n, min, max) {
  return n < min ? min : n > max ? max : n
}

// Coerce one raw SDK string against its SETTINGS entry.
export function coerceSetting(key, raw) {
  const spec = SETTINGS[key]
  if (!spec) return raw
  const value = raw === '' || raw == null ? spec.def : raw
  if (spec.type === 'bool') return value === 'true' || value === true
  if (spec.type === 'enum') return spec.values.includes(value) ? value : spec.def
  const n = Number(value)
  return clamp(Number.isFinite(n) ? n : Number(spec.def), spec.min, spec.max)
}

// --- Lobby (lobby/*.js): the station hall ------------------------------------------
// Hall interior bounds in metres. North (-Z) is the platform wall with the trains.
export const LOBBY = {
  x0: -34, x1: 34, z0: -30, z1: 26,
  height: 13, // ceiling
  tile: 2.4, // floor tile size, m
  colors: {
    floor: '#4a423b', grout: '#231d19', wall: '#2a1d16', wallDark: '#1a120d', beam: '#141010',
    neon: '#ffb21a', neonWarm: '#ff8a1a', trim: '#f5b821', ceiling: '#120d0a',
  },
  platforms: 5, // bays on the north wall
  platformSpacing: 12,
  partySize: 4,
  partyCountdown: 15, // s once someone stands in a bay
  fog: { color: '#120c08', near: 45, far: 140 },
  light: {
    hemiSky: '#ffd9a8', hemiGround: '#2a1a10', hemi: 0.55,
    key: '#ffe2b8', keyIntensity: 1.25, // overhead shadow caster
    env: 0.35,
    lamp: '#ffd08a', lampIntensity: 14, lampDistance: 14,
    platformGlow: '#ff9a2a', platformIntensity: 22, platformDistance: 16,
    exposure: 1.05,
  },
  interactRadius: 3.2, // m to a zone centre that opens its window
}

// --- Parties (party.js, partyui.js; the server's party.ts runs the bays) ----------------
// Step onto a platform bay: the first one in picks size / difficulty / Friends Only in the Create
// Party window; others step in until it departs. Keep sizes, ids and timings in step with the
// backend's src/constants.ts.
export const PARTY = {
  sizes: [1, 2, 3, 4],
  // Riders per wagon x this, by the party's size when it departs (index 0 = solo). Players who are
  // out later do not change it: a team that loses people has a harder train. A teammate still
  // hunting who LEAVES the run (quit, cash out, disconnect) lowers it for the wagons ahead.
  passengers: [1, 1.25, 1.5, 1.75],
  friendCoinBonus: 0.05, // Friends Only: +5% Coins per friend in the party
  decide: 30, // s before the Create Party window auto-cancels (server DECIDE_MS)
  maxBoxityParty: 4, // Boxity friend parties launched together (party.enable)
  // Offline (no server reachable): the bay runs locally with these countdowns.
  depart: 15,
  soloDepart: 5,
  poseEvery: 0.1, // s between pose messages
  remoteLerp: 12, // 1/s: how fast other players ease to their latest pose
  nameTagY: 2.55, // m above the feet
  maxAvatars: 20, // remote players drawn with their real cosmetics (the rest get the default look)
}
// Difficulties (Create Party window, game.js). Coins are multiplied by `coins`. `needs`: the
// PROGRESSION stat that must be >= 1 to pick it (Hard: an engine clear on Normal; Nightmare: one
// on Hard). A rebirth resets those, so each new Line climbs the chain again.
export const DIFFICULTY = {
  // lives: only the tutorial has them (a wrong shot or the clock costs one and the wagon starts
  // again, reshuffled). Everywhere else one wrong shot puts that player out (they spectate the
  // team), and the clock running out ends the run for everyone.
  // The tutorial is a solo practice ride (party size 1, the server enforces it): the Conductor
  // talks you through it (TUTORIAL), the scanner is free, and it pays nothing at all (coins: 0,
  // no Index entries, quests, bests or Wins).
  // time / window scale the whole table (Hard starts about where Normal's W2-3 is, Nightmare
  // about W4-5); timeRamp / windowRamp multiply again per wagon (^ wagon index), so the harder
  // modes also get harder faster; decoys are added to every wagon. TRAIN.floor bounds it all.
  tutorial: { name: 'Tutorial', pips: 1, color: '#4cd964', wagons: 4, time: 1.35, window: 1.4, lives: 2, coins: 0, solo: true },
  normal: { name: 'Normal', pips: 2, color: '#ffc53d', time: 1, window: 1, lives: 0, coins: 1 },
  hard: { name: 'Hard', pips: 3, color: '#ff8a1a', time: 0.85, window: 0.82, timeRamp: 0.98, windowRamp: 0.97, decoys: 1, lives: 0, coins: 1.5, needs: 'clearNormal' },
  nightmare: { name: 'Nightmare', pips: 3, color: '#ff3b30', time: 0.72, window: 0.67, timeRamp: 0.96, windowRamp: 0.95, decoys: 2, lives: 0, coins: 2.2, needs: 'clearHard' },
}
// Endless: after the engine car the train loops its last ENDLESS.loopWagons cars, each lap with
// less time; the run only ends when you die. Opens with an engine clear on Normal (`needs`).
export const ENDLESS = { loopWagons: 3, timePerLap: 0.92, minTime: 0.45, needs: 'clearNormal' }

// The unlock chain (game.js end -> store.recordClear, results screen, Create Party window): each
// first engine clear on a difficulty (not Endless, not the tutorial; alive at the win) opens the
// next goal, grants a reward item (shown in the Inventory, never sold) and pays `coins` once per
// Line. stats[stat] counts the clears in this Line (a rebirth sets them back to 0).
export const PROGRESSION = {
  steps: {
    normal: { stat: 'clearNormal', opens: 'Hard mode and Endless', coins: 1000, reward: { id: 'driver-badge', name: 'Driver Badge', icon: '🚂', desc: 'Reached the engine on Normal.' } },
    hard: { stat: 'clearHard', opens: 'Nightmare mode', coins: 3000, reward: { id: 'night-driver', name: 'Night Driver', icon: '🌒', desc: 'Reached the engine on Hard.' } },
    nightmare: { stat: 'clearNightmare', opens: 'Rebirth: ride the Next Line', coins: 8000, reward: { id: 'last-conductor', name: 'The Last Conductor', icon: '🕯️', desc: 'Reached the engine on Nightmare.' } },
  },
  // Rebirth ("the Next Line", Stats window): open after a Nightmare clear in this Line. Resets
  // Coins, upgrades, the gear items, this Line's clears (Hard and Nightmare lock again) and the
  // checkpoint; keeps cosmetics, reward items, the Index, first-clear bonuses and lifetime stats.
  // Every rebirth adds `bonus` to all ride Coins for good (stats.rebirths).
  rebirth: { needs: 'clearNightmare', bonus: 0.25, resetItems: ['flashlight', 'camera', 'clover'], resetStats: ['clearNormal', 'clearHard', 'clearNightmare', 'reached'] },
}

// --- Economy (store.js, hud.js). Everything is bought with Coins: never premium currency.
export const ECONOMY = {
  startCoins: 0, // new players start with nothing: the first wagons and first-clear bonuses pay for the first buys
  freeChest: { coins: 120, cooldown: 4 * 3600 }, // s between free chest claims (a rewarded ad skips the wait or doubles it, see AD_REWARD)
  starterPack: { price: 900, coins: 0, items: ['lantern', 'gold-ticket'], title: 'Starter Pack' },
  conductorBundle: { price: 2500, items: ['conductor-hat', 'conductor-coat', 'whistle'], title: 'Conductor Bundle' },
  // Gear (flashlight, camera, clover) works on the ride just by being owned (GEAR below for
  // tuning). Together with Sharp Eyes 6 the "engine-ready" kit is ~30k Coins: ~10 h of play.
  shop: [
    { id: 'lantern', name: 'Lantern', price: 400, icon: '🏮', desc: 'A warm glow that follows you.' },
    { id: 'gold-ticket', name: 'Gold Ticket', price: 1200, icon: '🎫', desc: 'Show it off at the gates.' },
    { id: 'flashlight', name: 'Flashlight', price: 2500, icon: '🔦', desc: 'Gear. L on the ride: hold a passenger in its beam and, if it is not human, it shows itself (once per car), no blackout needed.' },
    { id: 'night-shift', name: 'Night Shift Title', price: 3000, icon: '🌙', desc: 'Adds the NIGHT SHIFT title.' },
    { id: 'camera', name: 'Polaroid', price: 6000, icon: '📷', desc: 'Gear. Your first scanner reading in every wagon is a free photo.' },
    { id: 'clover', name: 'Lucky Clover', price: 8000, icon: '🍀', desc: 'Gear. Forgives one wrong shot per ride, but the streak pot is lost.' },
  ],
  upgrades: [
    { id: 'speed', name: 'Walk Speed', icon: '👟', base: 100, step: 1.8, max: 5, desc: '+5% walk speed per level' },
    { id: 'coins', name: 'Coin Bonus', icon: '🪙', base: 150, step: 2, max: 5, desc: '+10% coins per level' },
    { id: 'vision', name: 'Sharp Eyes', icon: '👁', base: 250, step: 1.95, max: 6, desc: 'Anomalies show 0.15 s longer per level' },
  ],
  quests: [
    { id: 'walk', name: 'Walk 300 m around the station', goal: 300, reward: 60 },
    { id: 'jump', name: 'Jump 25 times', goal: 25, reward: 40 },
    { id: 'visit', name: 'Visit all 5 platforms', goal: 5, reward: 80 },
    { id: 'wagons', name: 'Clear 5 wagons', goal: 5, reward: 80 },
    { id: 'darkfinds', name: 'Find 3 monsters that show in the dark', goal: 3, reward: 60 },
    { id: 'clean', name: 'Clear a wagon without a wrong shot', goal: 1, reward: 70 },
    { id: 'reach', name: 'Reach Wagon 5', goal: 5, reward: 100, max: true },
  ],
}

// --- Audio (audio.js): everything synthesised, low-passed, voice-limited ----------
export const AUDIO = {
  volume: 0.8,
  storageKey: 'fta.audio',
  maxVoices: 10, // one-shots sounding at once; the quietest new ones are skipped beyond this
  maxCritical: 6, // scares may go past maxVoices by this many, never further
  liteVoices: 6, // the same two limits on phones/tablets (less audio-thread headroom)
  liteCritical: 4,
  liteSampleRate: 24000, // phones/tablets (not iOS): AudioContext rate; everything is low-passed at 6.5 kHz anyway
  stackDuck: 0.18, // each one-shot already playing lowers a new one: gain 1/sqrt(1 + k*n)
  ambience: 0.22, // lobby ambience bus (distant train passes)
  ride: 0.55, // the wagon: riders, the revolver, impacts
  train: 0.015, // train noise (x ride): rumble, roar, rail clacks, rattles, squeals; barely audible
  lobbyTrain: 0.03, // distant train passes behind the lobby platform wall
  music: 0.34, // the run's dark score (drone, pads, broken music box, tension strings)
  scare: 0.9, // screeches, stingers, the monster
  footstep: 0.32,
  ui: 0.4,
  sfx: 0.5,
  lowpass: 6500, // Hz ceiling for every voice: nothing shrill
  stepDistance: 1.9, // m walked per footstep (sprint uses the same stride)
}

// --- Run: the metro wagon (run/*.js) ------------------------------------------------
// One Soviet-style metro car (81-717 look, after the reference screenshots), built
// far from the lobby in its own scene. Local axes: x across, z along the car;
// -Z is the front (the door ahead), the player boards at the back (+Z).
export const WAGON = {
  origin: { x: 260, y: 0, z: 0 }, // world position of the car's floor centre
  width: 4.2, // inner wall to inner wall, m
  wallHeight: 2.3, // straight wall up to where the barrel roof starts
  roofHeight: 3.3, // ceiling height on the centre line
  // Bays from front to back: e = end bench, d = side doors, b = long bench, v = vestibule.
  bays: [['v', 0.45], ['e', 1.7], ['d', 1.4], ['b', 4.0], ['d', 1.4], ['b', 4.0], ['d', 1.4], ['b', 4.0], ['d', 1.4], ['e', 1.7], ['v', 0.45]],
  seatTop: 0.48,
  seatFront: 1.42, // |x| of the bench front edge
  railX: 1.38, // |x| of the longitudinal grab rails
  railY: 2.02,
  colors: {
    wall: '#bfb070', ceiling: '#4b4429', carpet: '#151413', fabric: '#a4532c', partition: '#5b2418',
    metal: '#6d6d68', darkMetal: '#232325', door: '#2b2b2c', plinth: '#1a1512', strip: '#8d8c86',
    lightPanel: '#fff1cf', skin: '#dcd9cf',
  },
  light: {
    exposure: 1.0,
    hemiSky: '#ffe8b8', hemiGround: '#2a2112', hemi: 0.35,
    top: '#ffe6bd', topIntensity: 1.1, // overhead shadow caster (soft shadows under benches)
    lamp: '#ffe2b0', lampIntensity: 7, lampDistance: 9, lampHdr: 4.2,
    tunnelLamp: '#ffc98a', tunnelIntensity: 10,
    env: 0.28,
  },
  fog: { color: '#0b0905', near: 9, far: 42 },
  ride: { min: 13, max: 18.5, period: 41, railLength: 25, lampSpacing: 26 }, // m/s, s, m
  passengers: 10, // seated (plus one standing by a door)
  time: 90, // s on the run clock
  lives: 2,
  walkSpeed: 4.6, sprintSpeed: 7.4, crouchSpeed: 2.4, crouchDrop: 0.55,
  zoomFov: 0.6, // FOV multiplier while aiming (RMB)
  reload: 1.45, // s, every shot needs a reload
  // The scanner is a last resort: every reading costs Coins (never premium currency), about 4x
  // what the wagon pays (its reward x the difficulty's Coins), at least `min`. Free in the tutorial.
  scanner: { perReward: 4, min: 60 },
  scanTime: 1.1, // s holding LMB/RMB on one passenger before the scanner reads them
  scanShow: 6, // s the read passenger stays tinted (red: not human, grey: human)
  intro: ['One passenger is not human.', 'Shoot it to open the door ahead. Every shot needs a reload.'],
}

// --- Gear (ECONOMY.shop items that work on a ride just by being owned) -------------------
export const GEAR = {
  // Flashlight (item 'flashlight'): L / the LIGHT button toggles a beam from the camera, for
  // `battery` s per wagon. A monster held in the beam (within `cone` = cos of the half angle, and
  // `range` m) for `dwell` s shows itself once per wagon: a reveal window of `hold` s of its own,
  // lights on or off (counts for Caught in the act too).
  flashlight: { battery: 6, cone: 0.982, range: 16, dwell: 0.35, hold: 1.6, color: '#fff2d6', intensity: 26, angle: 0.32, distance: 18 },
  // Polaroid (item 'camera'): the first scanner reading in every wagon is free.
  // Lucky Clover (item 'clover'): the first wrong shot of a ride is forgiven (the streak pot is lost).
}

// --- The tutorial ride (run/game.js + run/hud.js conductor box) ------------------------
// A solo practice ride with no rewards. The Conductor's lines appear in the box at the bottom,
// typed out at `typeSpeed` characters per second; each stays at least `hold` s (longer lines more).
// `cars[i]` plays when car i+1 boots, one line after another. The rest are events. {n} = lives left.
// `hints` (by anomaly id) are said if the player has not found it `hintAfter` s into a car.
export const TUTORIAL = {
  name: 'Conductor',
  typeSpeed: 38,
  hold: 2.6,
  perChar: 0.045,
  hintAfter: 22,
  cars: [
    [
      'Welcome aboard. I am the Conductor, and this is a practice ride.',
      'One passenger in this car is not human. With the lights on, it looks like everyone else.',
      'But the lights here go out. Watch them the moment the lights come back.',
      'For a moment, it shows what it is. Then the lights flicker, and it hides again.',
      'Hold RMB to aim. When you are sure, shoot it with LMB.',
    ],
    [
      'Car two. The moments get shorter the further you go.',
      'Stand where you can see them all before the lights go out.',
    ],
    [
      'Not sure who it is? Press Q for the scanner.',
      'Hold LMB on a passenger to read them. On a real ride every reading costs Coins. Here it is free.',
    ],
    [
      'The last car. No more help from me.',
      'Trust your eyes. One shot, the right one.',
    ],
  ],
  kill: 'Good job! See? That thing was not human. Remember what it did.',
  door: 'The door ahead is open. Walk through it to the next car.',
  wrong: 'That was a person! You lose a life, and the car shifts around you. Again.',
  timeout: 'Too slow. When the clock runs out, it comes for you. Again.',
  lastLife: 'Careful now. One more mistake and the ride is over.',
  lowTime: 'Hurry. Twenty seconds left.',
  blackout: 'Lights out. Get ready: watch them when the lights come back...',
  reveal: 'There! Did you see it? Shoot it, quick, before it hides. Fast shots pay more on a real ride.',
  scanHuman: 'Human. Leave them be.',
  scanMonster: 'Not human. Put it down.',
  won: 'That is the whole ride. You are ready for the real train.',
  lost: 'The train took you. Ride the tutorial again whenever you like.',
  hints: {
    neck: 'When the lights come back, look for a neck that is far too long.',
    turn: 'Heads only turn so far. When the lights come back, look for one facing the wrong way.',
    eyes: 'When the lights come back, look for eyes that still glow.',
    hands: 'One, two... three? Count the hands the moment the lights come back.',
    darkface: 'When the lights come back, look at their faces. One of them is not a face.',
    folded: 'When the lights come back, look for a head lying on a shoulder.',
    stare: 'When the lights come back, they all look ahead. Who is looking at you?',
    jaw: 'Faces here have no mouths. When the lights come back, watch for one that opens.',
    twitch: 'When the lights come back, something stutters like a broken film.',
    still: 'When the lights come back, look up. Whose head is thrown back?',
    float: 'When the lights come back, look at the seats. Someone is not quite sitting on theirs.',
    moved: 'Remember where they sit. After the dark, who moved?',
    freeze: 'When the lights come back, look for hands raised in the air.',
    smile: 'When the lights come back, look at their faces. One of them is grinning.',
    tall: 'When the lights come back, compare them. One is a little too long everywhere.',
    late: 'When the lights come back, look for a head hanging on its chest.',
    whisper: 'Stand close when the lights come back, and listen. Someone is whispering.',
    cracks: 'When the lights come back, listen for cracking bones.',
  },
}

// --- The new-player guide (guide.js): the Conductor offers the Tutorial in the lobby ------
export const GUIDE = {
  delay: 1.5, // s in the lobby (save known) before the card shows
  from: 'The Conductor',
  title: 'First time on the Last Train?',
  text: 'Take the Tutorial: a short solo practice ride where I show you how to spot what is not human. No rewards, no team, no pressure.',
  start: 'Start Tutorial',
  skip: 'Skip',
  skipped: 'Tutorial skipped. You can still pick it at any platform.',
}

// --- The train (run/game.js): wagons from the rear (W1) to the engine (W10) -----------
// One wagon = one level. The same car is re-dressed for each: new riders, a new
// monster hidden among them, a shorter clock and shorter reveal windows as the train goes on.
// Monsters look human until the lights come back after a blackout (TRAIN.reveal).
export const TRAIN = {
  // The level table, one row per wagon (rear -> engine):
  //   riders     seated riders, monsters included (plus one standing by a door)
  //   monsters   how many of them are not human (all must die to open the door)
  //   tiers      anomaly tiers a monster can be given (1 obvious .. 4 audio-only); see run/anomalies.js
  //   anomalies  how many different anomalies each monster shows
  //   decoys     innocent riders with harmless quirks (twitchy, glancing, coughing...)
  //   time       the clock (s)
  //   window     s a monster shows its anomalies once the lights come back after a blackout
  //   oneAtATime each blackout reveals only one monster (the one shown least), taking turns
  //   blackout   the lights die: first (s in), gap [min, max] (s), len (s)
  //   reward     Coins banked when the door opens
  //   kinds      (optional) only these anomalies, the most readable ones, for the first cars
  //   boost      (optional) poses exaggerated by this much (necks longer, heads further round)
  // The curve (Normal) is exponential: very easy at the rear, walling off at the engine. Target
  // fail chance per wagon for a new, un-upgraded player is 1% x 1.75^(w-1) (W1 well under 1%, W3 3%, W5 9%,
  // W7 29%, W8 50%, W9 88%, engine ~99%). The window shrinks about x0.76 per
  // wagon from W2 (6.5 s at W1, 3.8 s at W2, down to
  // the 0.45 s floor). W1-3 are the hook: few riders, a blackout soon after boarding and every
  // ~15 s, only the loudest anomalies (kinds) and exaggerated poses (boost). This table is the
  // same for every party size (solo and teams of 2-4): only teamScale adds to it, from W7. The
  // engine is meant for skill + gear (Sharp Eyes 6, Flashlight, Polaroid, Lucky Clover: GEAR): the
  // median player first clears it after ~10 h. Rewards x1.4 per wagon. Re-tune from playtest.
  wagons: [
    // W1 is the first thing a new player meets: 3 riders, the monster shows all four loud kinds at
    // once, big poses, the lights go out ~6 s in (TRAIN.blackoutGrace) and again ~11 s after each return, and each window lasts 6.5 s.
    { riders: 3, monsters: 1, tiers: [1], kinds: ['darkface', 'eyes', 'hands', 'neck'], boost: 1.5, anomalies: 4, decoys: 0, time: 135, window: 6.5, blackout: { first: 5, gap: [10, 12], len: 2.0 }, reward: 10 },
    { riders: 5, monsters: 1, tiers: [1], kinds: ['darkface', 'eyes', 'hands', 'neck', 'turn'], boost: 1.2, anomalies: 3, decoys: 0, time: 115, window: 3.8, blackout: { first: 8, gap: [15, 19], len: 2.4 }, reward: 14 },
    { riders: 6, monsters: 1, tiers: [1], boost: 1.1, anomalies: 2, decoys: 0, time: 108, window: 2.9, blackout: { first: 10, gap: [18, 24], len: 2.3 }, reward: 20 },
    { riders: 8, monsters: 1, tiers: [1, 2], anomalies: 2, decoys: 1, time: 100, window: 2.2, blackout: { first: 11, gap: [20, 28], len: 2.2 }, reward: 27 },
    { riders: 9, monsters: 1, tiers: [1, 2], anomalies: 1, decoys: 2, time: 94, window: 1.65, blackout: { first: 11, gap: [20, 30], len: 2.1 }, reward: 38 },
    { riders: 10, monsters: 1, tiers: [2], anomalies: 1, decoys: 3, time: 85, window: 1.25, blackout: { first: 11, gap: [16, 24], len: 2.0 }, reward: 54 },
    { riders: 11, monsters: 1, tiers: [2, 3], anomalies: 1, decoys: 4, time: 78, window: 0.95, blackout: { first: 10, gap: [14, 22], len: 2.2 }, reward: 75 },
    { riders: 11, monsters: 2, tiers: [3], anomalies: 1, decoys: 5, time: 70, window: 0.7, oneAtATime: true, blackout: { first: 10, gap: [13, 20], len: 2.3 }, reward: 105 },
    { riders: 12, monsters: 2, tiers: [3, 4], anomalies: 1, decoys: 7, time: 62, window: 0.55, oneAtATime: true, blackout: { first: 9, gap: [12, 18], len: 2.4 }, reward: 148 },
    { boss: true, riders: 12, monsters: 3, tiers: [2, 3], anomalies: 1, decoys: 8, time: 80, window: 0.45, oneAtATime: true, blackout: { first: 9, gap: [12, 18], len: 2.4 }, reward: 300 },
  ],
  // Parties of `size`+ from wagon `from` on: more monsters and decoys (four pairs of eyes must not
  // make the wall easy: a team should clear ~1.5-2x as often as a solo player, not 4x). Applied the
  // same on every teammate (it only depends on the party size the run departed with).
  teamScale: { size: 3, from: 7, monsters: 1, decoys: 2 },
  // Streak pot (push your luck): every cleared wagon adds base x growth^(w-1) Coins (x the Coin
  // Bonus, difficulty and friends multipliers; growth stops at capWagon for Endless) to a pot on
  // top of the banked reward. The pot is paid only by cashing out at a station stop (after
  // clearing a wagon in `stops`; Endless also the engine and every `endlessEvery` after it) or by
  // reaching the engine. A run that ends badly loses it (a solo Revive keeps it). W5 ~105,
  // W8 ~395, engine ~905 Coins on Normal with no upgrades.
  pot: { base: 8, growth: 1.5, capWagon: 10, stops: [5, 8], endlessEvery: 3 },
  // Hard limits after the difficulty and Endless multipliers: a reveal window is never shorter (a
  // pose must stay readable), a clock never less.
  floor: { window: 0.45, time: 40 },
  // Quiet help for new players (never shown): a solo Normal run after `fails` runs in a row lost
  // in the first `wagons` cars, while the best wagon is under `untilBest`, gets those first cars
  // softened. Clearing car `wagons` resets the count (stats.earlyFails).
  assist: { fails: 3, wagons: 3, untilBest: 5, time: 1.15, window: 1.25, decoys: -1 },
  // The train decays as you go forward: each stage (from wagon `from`) sets how
  // bright the panels are (lamp), how many are dead, the lamp tint, how often the
  // tired panel stutters, the fog, exposure, a standing red emergency glow, the
  // grime level of the dressing (0 clean .. 3 the worst: run/dressing.js), how
  // often the third rail arcs outside, and (engine) strobe bursts.
  moods: [
    { name: 'Commuter', from: 1, lamp: 1, dead: 0, tint: '#ffffff', flickerEvery: [7, 19], fog: [9, 42], fogColor: '#0b0905', exposure: 1, red: 0, grime: 0, sparks: [12, 32] },
    { name: 'Late Shift', from: 4, lamp: 0.8, dead: 2, tint: '#f4f0dc', flickerEvery: [3, 9], fog: [7, 32], fogColor: '#0a0805', exposure: 0.93, red: 0, grime: 1, sparks: [8, 22] },
    { name: 'Night Line', from: 7, lamp: 0.55, dead: 3, tint: '#dfe6cf', flickerEvery: [2, 6], fog: [5, 25], fogColor: '#0a0504', exposure: 0.86, red: 0.2, grime: 2, sparks: [5, 14] },
    { name: 'Engine', from: 10, lamp: 0.5, dead: 3, tint: '#ffe0c8', flickerEvery: [1.5, 4], fog: [5, 26], fogColor: '#0d0403', exposure: 0.9, red: 0.3, grime: 3, sparks: [2, 6], strobeEvery: [7, 12] },
  ],
  // The engine car (last row of the table): every blackout, each monster still
  // alive moves closer; when the last one dies the train brakes hard.
  boss: { brake: 2.6 },
  checkpoint: 5, // once a player has reached this wagon, a run can start there (no first-clear bonuses before it)
  // Coins on top of a wagon's reward (all of it times the Coin Bonus upgrade):
  firstClear: [50, 75, 100, 125, 150, 200, 250, 300, 400, 500], // once per wagon, ever
  timeBonusEvery: 12, // +1 Coin per this many seconds left on the clock (small: when the blackouts
  // fall is luck, so speed is paid mostly through `caught`)
  // Caught in the act: a kill while its reveal window is on (or `grace` s after the flicker) pays
  // perReward x the wagon's reward on top (x the Coin Bonus). The skill this rule tests.
  caught: { perReward: 0.5, grace: 1 },
  cleanBonus: 0.2, // +20% for a wagon cleared without a wrong shot
  discoverReward: 25, // first time a kind of anomaly goes into the Index
  killReward: 2, // each monster this player shoots ("Anomalies eliminated")
  // Revive (results screen, solo runs that ended badly): start the wagon you fell in again.
  // Coins only, never premium currency; once per run. Price: perReward x the reward of the wagon
  // you fell in (x the difficulty's Coins), at least `min`: cheap early, a real decision late.
  revive: { perReward: 3, min: 50, perRun: 1 },
  // Boarding screen: waits until every teammate has loaded (or maxWait s), shown at least minShow s.
  boarding: {
    minShow: 2.2,
    maxWait: 15,
    tips: [
      "Check the windows. The glass doesn't always agree.",
      'Heads only turn so far.',
      'Count the hands. Then count them again.',
      'Watch them the moment the lights come back.',
      'One wrong shot and you are off the hunt.',
      'Shoot while it shows itself: Caught in the act pays more.',
      'Listen when it goes quiet.',
    ],
  },
  // Results screen: back to the station on its own after this many s.
  results: { leaveIn: 25 },
  // Blackout director (game.js): a warning stutter before the lights die up to this
  // wagon; no blackout in the first seconds of a wagon or right after a kill.
  blackoutWarnUntil: 5,
  blackoutGrace: 6,
  lastChance: 18, // s left on the clock: one more blackout, so every monster gets a last window
  // The reveal window (game.js): monsters look human until a blackout ends; then, once the lights
  // are back, each shows its anomalies for the wagon's `window` s (+ Sharp Eyes), and a flicker of
  // `flicker` s ends it. `minBlackouts` per wagon at least (a oneAtATime wagon: 2 per monster).
  // From wagon `delayFrom` the reveal waits a random 0..`delay` s after the lights come back.
  reveal: { minBlackouts: 3, flicker: 0.32, settle: 0.15, delay: 0.6, delayFrom: 6 },
  coinBonusPerLevel: 0.1, // Coin Bonus upgrade: +10% banked per level
  sharpEyesPerLevel: 0.15, // s added to every reveal window per Sharp Eyes level (max 6: +0.9 s)
  emergency: '#ff2a14', // red emergency lamp over the front door
  spill: '#ffd29a', // warm light from the next car through the open door
  winTitle: 'You reached the engine.',
  // Results screen lines: [title, subtitle] per ending.
  endings: {
    won: ['Good Ending', 'You reached the engine.'],
    wonTutorial: ['Good Ending', 'Tutorial complete. You are ready to ride.'],
    lostTutorial: ['Bad Ending', 'The practice ride is over. Try it again.'],
    wonTeam: ['Good Ending', 'Your team reached the engine.'],
    lost: ['Bad Ending', 'The train took you.'],
    cashed: ['Cashed Out', 'You stepped off with the streak pot.'],
    cashedTeam: ['Team Cashed Out', 'Your team stepped off with the pot.'],
    lostTeam: ['Bad Ending', 'The train took everyone.'],
  },
}

// --- Bloxity platform features (src/bloxity.js) ----------------------------------------------
// Leaderboards: declared once with Legion.SDK.leaderboard.define(); the SERVER submits the scores
// from state it owns (backend src/boxity/boards.ts). Keep the two lists identical.
export const BOARDS = [
  { id: 'wins', label: 'Wins', order: 'desc', mode: 'best', format: 'number', reset: 'none' },
  { id: 'wagon', label: 'Best wagon', order: 'desc', mode: 'best', format: 'number', reset: 'none' },
  { id: 'found', label: 'Anomalies found', order: 'desc', mode: 'best', format: 'number', reset: 'none' },
  { id: 'coins', label: 'Coins earned', order: 'desc', mode: 'best', format: 'compact', reset: 'weekly' },
]
// Screen ads: the screens the game has (declared once). Gameplay banners stay off (no `show`): the
// hunt needs the whole view. Panels keep the right edge.
export const AD_SCREENS = {
  panel: { slots: [{ position: 'middle-right', sizes: ['160x600', '300x250'] }] },
  lobby: {},
  gameplay: {},
}
// Rewarded ad at the Free Chest (Coins only, never a premium currency): watch one to open the
// chest before its cooldown ends, or to double a chest that is ready.
export const AD_REWARD = { placement: 'free-chest' }

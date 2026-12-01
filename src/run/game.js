// The hunt: the core loop of a run, from the rear wagon to the engine.
//
//   boot   - the car is re-dressed (new riders, one of them the monster), the
//            lights stutter on, the wagon card lands; a short grace.
//   hunt   - the clock runs; the blackout director kills the lights now and
//            then (cut, rolling down the car toward you, or a stuttering
//            brownout), on the level table's rhythm but always often enough for
//            a monster that only shows in the dark; episodes go to the monster
//            that has shown itself least, so each one shows at least twice
//            before the clock runs out, and near the end every hidden one shows
//            once more ('last chance'). The monsters give themselves away through
//            their anomalies (run/anomalies.js), picked per wagon from its tiers. Shooting
//            an innocent costs a heart (and the lights go out on you). Time
//            running out means it comes for you.
//   reveal - the monster was shot: it shrieks, convulses and burns to ash.
//   open   - Coins are banked, the door ahead swings open on the next car.
//   exit   - walk through the door -> transit -> the next wagon (boot).
//   attack - the monster leaps into your face. A heart is lost: the wagon
//            starts again with less time, or with no hearts left the run ends.
//   over / won - the end card; back to the station.
//
// The train decays wagon by wagon (TRAIN.moods: lamps, dead panels, fog, red
// glow, grime; applied by run/index.js setMood). The engine car is the boss:
// strobing arcs, every blackout the survivors move closer, the cab is visible
// through the last door, and the last kill throws the emergency brake.
//
// This file owns rules and timing. It drives the riders (passengers.js), the
// monster (monster.js), the HUD and audio, and writes TARGETS for the lights and
// the camera (game.light, game.cam) that run/index.js renders each frame.
import { Vector3 } from 'three'
import { DIFFICULTY, ENDLESS, PARTY, TRAIN, WAGON } from '../config.js'
import * as audio from '../audio.js'
import * as store from '../store.js'
import { BY_ID, pickAnomalies } from './anomalies.js'

const rand = (a, b) => a + Math.random() * (b - a)
const clamp01 = (k) => (k < 0 ? 0 : k > 1 ? 1 : k)
const ease = (k) => {
  k = clamp01(k)
  return k * k * (3 - 2 * k)
}

// Run options (start(from, opts)): difficulty (DIFFICULTY id), endless, seed (a party's shared seed:
// every teammate's wagons are dressed alike; 0 = random), size (party size: 3+ rides with more
// passengers), friends (Friends Only: +Coins per friend).
// onWagon(i) reports the wagon booted (net: runState); onTeamKill(wagon, index) a monster this player
// shot (net: team kill); teamKill(wagon, index, from) plays a teammate's kill here.
export function createGame({ wagon, passengers, fx, hud, camera, player, postfx, toStart, setMood, onLeave, onWagon, onTeamKill }) {
  const O = WAGON.origin
  const L = wagon.length
  const door = wagon.frontDoor
  const TRAIN_LEN = TRAIN.wagons.length
  let total = TRAIN_LEN // wagons in this run (tutorial: fewer; endless: Infinity)
  const R = { difficulty: 'normal', endless: false, seed: 0, passengers: 1, friends: 0, team: false }
  const diff = () => DIFFICULTY[R.difficulty] ?? DIFFICULTY.normal
  // Endless: past the engine car the train loops its last cars, each lap with less time.
  const loopLen = Math.min(ENDLESS.loopWagons, TRAIN_LEN)
  const levelIndex = (i) => (i < TRAIN_LEN ? i : TRAIN_LEN - loopLen + ((i - TRAIN_LEN) % loopLen))
  const lap = (i) => (i < TRAIN_LEN ? 0 : Math.floor((i - TRAIN_LEN) / loopLen) + 1)

  // Targets read by run/index.js every frame.
  const light = {
    power: 1, // main panels 0..1
    snap: false, // jump to `power` this frame (a relay), instead of easing
    flicker: 0, // s of heavy stutter left
    emergency: 0, // red lamp over the front door 0..1
    redPos: null, // world position for the red light (null = over the door)
    strobe: 0, // 0..1 white strobing (the attack)
    spill: 0, // warm light from the next car through the open door
    roll: null, // rolling blackout: { from (wagon-local z), k 0..1 of the car gone dark }
  }
  const cam = { yaw: 0, pitch: 0, roll: 0, fov: 1, dy: 0 }
  const ride = { brake: 0 } // 0..1, read by run/index.js (the engine car's emergency brake)

  const S = {
    phase: 'idle',
    t: 0, // time in phase
    clock: 0, // run time
    wagon: 0, // 0-based index into TRAIN.wagons
    lives: TRAIN.lives,
    time: 0,
    nextTell: 0,
    earned: 0,
    cleared: 0,
    cause: '', // what started the attack: 'time' | 'shot'
    trauma: 0, // camera shake 0..1
    fovKick: 0,
    blood: 0,
    black: 1,
    horror: 0,
    tear: 0,
    red: 0,
    flash: 0,
    nextBeat: 0,
    doorK: 0,
    silhouette: false,
    whisperAt: -1,
    nextBlackout: 0,
    blackoutLeft: 0, // s of the current blackout left (0 = lights on)
    blackouts: 0, // this wagon
    rolling: null, // { t, len, red } while a rolling blackout sweeps the car
    warned: false,
    killAt: -99,
    lastChance: false,
    wrongs: 0, // wrong shots this wagon (a clean clear pays more)
    nextStrobe: 0, // engine car: s to the next arc-flash burst
    strobeLeft: 0,
    braking: -1, // s into the emergency brake (-1 = not braking)
    last: null, // the monster whose death opens the door
    lunger: null, // the monster that attacks
    forced: null, // dev: anomaly ids for the next dress()
  }

  const camPos = new Vector3()
  const camFwd = new Vector3()
  const headW = new Vector3()
  const tmp = new Vector3()
  const doorPos = new Vector3(O.x, O.y + 1.2, O.z - L / 2)
  // Shared with the riders and monsters each frame (dark: 0..1 lights out; aiming: RMB / AIM held).
  const ctx = { t: 0, camPos, camFwd, parent: wagon.root, dark: 0, aiming: false }
  const alive = () => passengers.monsters.filter((m) => m.alive)
  function nearest() {
    let best = null
    for (const m of alive()) if (!best || m.dist < best.dist) best = m
    return best
  }

  // This wagon's row of TRAIN.wagons with the difficulty, party size and endless lap applied
  // (cached per wagon: update() reads it every frame).
  let lvl = null
  let lvlFor = -1
  function level() {
    if (lvlFor === S.wagon && lvl) return lvl
    const base = TRAIN.wagons[levelIndex(S.wagon)]
    const d = diff()
    const k = d.time * Math.max(ENDLESS.minTime, ENDLESS.timePerLap ** lap(S.wagon))
    lvl = { ...base, time: Math.round(base.time * k), tellHold: base.tellHold * d.tellHold, riders: Math.round(base.riders * R.passengers) }
    lvlFor = S.wagon
    return lvl
  }
  const isLast = () => !R.endless && S.wagon + 1 >= total
  const mood = () => TRAIN.moods.filter((m) => m.from <= S.wagon + 1).pop() ?? TRAIN.moods[0]
  const isBoss = () => !!level().boss
  const setPhase = (p) => {
    S.phase = p
    S.t = 0
  }

  // --- Wagon setup ------------------------------------------------------------------
  function dress() {
    const w = level()
    // A party shares one seed: the same riders, monsters and anomalies in every teammate's car.
    const seed = R.seed ? (R.seed + Math.imul(S.wagon + 1, 0x9e3779b1)) >>> 0 : (Math.random() * 1e9) | 0
    let r = seed
    const rnd = () => ((r = (r * 1664525 + 1013904223) >>> 0) / 4294967296)
    const monsters = []
    for (let i = 0; i < w.monsters; i++) monsters.push(S.forced?.[i] ?? pickAnomalies(w.tiers, w.anomalies, rnd, monsters.flat()))
    S.forced = null
    passengers.populate(seed, { riders: w.riders, monsters, decoys: w.decoys, shy: S.wagon + 1 >= TRAIN.shyFrom })
    setMood?.(mood(), rnd, isBoss())
    ride.brake = 0
    S.braking = -1
    S.strobeLeft = 0
    S.nextStrobe = mood().strobeEvery ? rand(4, 7) : 0
    S.nextBlackout = w.blackout.first + rand(-1, 2)
    S.blackoutLeft = 0
    S.blackouts = 0
    S.rolling = null
    S.warned = false
    S.lastChance = false
    S.wrongs = 0
    light.roll = null
    S.last = S.lunger = null
    door.hinge.rotation.y = 0
    S.doorK = 0
    light.spill = 0
    door.silhouette.visible = false
    S.silhouette = false
    S.nextTell = S.wagon === 0 ? rand(4, 6) : rand(w.tellEvery[0] * 0.6, w.tellEvery[1] * 0.6)
  }

  function boot(time) {
    const w = level()
    dress()
    S.time = time ?? w.time
    fairBlackout()
    if (S.wagon < TRAIN_LEN && R.difficulty !== 'tutorial') store.best('reached', S.wagon + 1)
    onWagon?.(S.wagon)
    if (S.wagon !== S.startWagon || S.startWagon === 0) store.trackMax('reach', S.wagon + 1) // the quest counts wagons walked to
    toStart()
    hud.wagon(S.wagon + 1, total, isBoss())
    hud.time(S.time)
    // Lights come up from black in a stutter.
    light.power = 0
    light.snap = true
    light.emergency = mood().red
    light.redPos = null
    light.strobe = 0
    setPhase('boot')
  }

  // --- Public: start / stop ----------------------------------------------------------
  // from: 0-based wagon to start at (0, or the checkpoint once unlocked).
  function start(from = 0, opts = {}) {
    R.difficulty = DIFFICULTY[opts.difficulty] ? opts.difficulty : 'normal'
    R.endless = !!opts.endless && R.difficulty !== 'tutorial'
    R.seed = opts.seed | 0
    R.passengers = (opts.size ?? 1) >= PARTY.passengersFrom ? PARTY.passengerMul : 1
    R.friends = Math.max(0, opts.friends | 0)
    R.team = (opts.size ?? 1) > 1
    total = R.endless ? Infinity : Math.min(TRAIN_LEN, diff().wagons ?? TRAIN_LEN)
    lvlFor = -1
    // The tutorial is the first cars only (no checkpoint start there).
    from = Math.max(0, Math.min(from, (diff().wagons ?? TRAIN_LEN) - 1))
    S.wagon = from
    S.startWagon = from
    S.lives = diff().lives
    hud.maxLives?.(S.lives)
    S.earned = 0
    S.cleared = 0
    S.clock = 0
    S.black = 1
    S.blood = S.horror = S.tear = S.red = S.trauma = 0
    hud.lives(S.lives)
    hud.hideGameOver()
    store.stat('played')
    audio.musicStart()
    boot()
  }
  function stop() {
    setPhase('idle')
    passengers.clear()
    audio.musicStop()
    postfx?.setHorror(0, 0, 0)
    hud.scare({ vignette: 0, blood: 0, black: 0, grain: 0 })
  }

  // --- Shots -------------------------------------------------------------------------
  const canShoot = () => S.phase === 'hunt' || S.phase === 'boot' || S.phase === 'exit' || S.phase === 'open'

  // Returns 'monster' | 'rider' | 'hit' (already-hurt rider) | null (not a rider).
  function shot(hit) {
    if (!hit) return null
    const who = passengers.owner(hit.object)
    if (!who) return null
    if (who.monster && who.monster.alive && (S.phase === 'hunt' || S.phase === 'boot')) {
      fx.ichor(hit.point)
      if (R.team) onTeamKill?.(S.wagon, passengers.monsters.indexOf(who.monster))
      startReveal(who.monster)
      return 'monster'
    }
    if (who.monster) return 'hit'
    if (!who.hurt()) return 'hit'
    audio.riderHit(hit.point)
    if (S.phase === 'hunt' || S.phase === 'boot') wrongShot()
    return 'rider'
  }

  function loseHeart() {
    S.lives = Math.max(0, S.lives - 1)
    hud.lives(S.lives, { broke: true })
    audio.heartLoss()
    S.blood = 1
    S.trauma = Math.max(S.trauma, 0.7)
    S.horror = Math.max(S.horror, 0.7)
    S.red = 0.5
  }

  // --- The blackout director ----------------------------------------------------------
  // kind: 'cut' (all relays drop at once), 'roll' (panels die one by one, from the
  // far end of the car toward you), 'brown' (a stuttering brownout, not quite dark).
  // Only the red lamp and the tunnel lamps sweeping past are left.
  function blackout(len, red = 0.32, kind = 'cut') {
    if (S.blackoutLeft > 0 || S.rolling) {
      S.blackoutLeft = Math.max(S.blackoutLeft, len)
      return
    }
    S.blackouts++
    S.warned = false
    if (isBoss()) {
      // The engine car: in the dark, every one of them still alive moves closer.
      const wagonNow = S.wagon
      setTimeout(() => {
        if (S.wagon !== wagonNow || S.phase !== 'hunt' || light.power > 0.5) return
        const pz = player.position.z - O.z
        for (const m of alive()) passengers.moveCloser(m.f.life, pz, 2)
        tmp.copy(camPos).addScaledVector(camFwd, -1)
        audio.boneCrack(tmp, 0.45)
      }, (len * 0.45 + (kind === 'roll' ? 1 : 0)) * 1000)
    }
    if (kind === 'roll') {
      // From whichever end is further from the player.
      const lz = player.position.z - O.z
      light.roll = { from: lz > 0 ? -L / 2 : L / 2, k: 0 }
      S.rolling = { t: 0, len, red, dead: 0 }
      return
    }
    if (kind === 'brown') {
      audio.relay(false)
      light.power = 0.2
      light.flicker = len
      light.emergency = 0
      S.blackoutLeft = len
      return
    }
    audio.relay(false)
    light.power = 0
    light.snap = true
    light.flicker = 0
    light.emergency = red
    S.blackoutLeft = len
  }
  function lightsBack() {
    S.blackoutLeft = 0
    S.rolling = null
    light.roll = null
    audio.relay(true)
    light.power = 1
    light.flicker = 0.9
    light.emergency = mood().red
  }
  const showsInDark = (m) => m.ids.some((id) => BY_ID[id]?.trigger === 'blackout')
  // Fairness: a monster that only shows in the dark gets at least two blackouts
  // before the clock runs out (every wagon gets at least one).
  function fairBlackout() {
    const w = level()
    const need = Math.max(0, (alive().some(showsInDark) ? 2 : 1) - S.blackouts)
    if (!need) return
    const cap = (S.time - 6 - need * w.blackout.len) / need
    S.nextBlackout = Math.min(S.nextBlackout, Math.max(3, cap))
  }
  function pickKind() {
    if (S.wagon < 2) return 'cut'
    // A dark-only monster still waiting for its blackouts gets a real one.
    const needDark = alive().some((m) => showsInDark(m)) && S.blackouts < 2
    const r = Math.random()
    if (needDark) return r < 0.55 ? 'cut' : 'roll'
    return r < 0.45 ? 'cut' : r < 0.8 ? 'roll' : 'brown'
  }
  // Episodes go to the monster that has shown itself least; the gap shrinks so each
  // monster with episodes gets at least two before the clock runs out.
  function fairTell() {
    const w = level()
    const owed = alive().reduce((n, m) => n + (m.hasTells ? Math.max(0, 2 - m.episodes) : 0), 0)
    if (!owed) return
    S.nextTell = Math.min(S.nextTell, Math.max(2, (S.time - 4) / owed))
  }

  function wrongShot() {
    S.wrongs++
    loseHeart()
    if (S.lives <= 0) {
      startAttack('shot')
      return
    }
    hud.hint('That was a person.', 3.5)
    // The punishment: the lights die, something laughs right behind you; on later
    // wagons one of them takes the chance to sit closer.
    setTimeout(() => {
      if (S.phase !== 'hunt' && S.phase !== 'boot') return
      audio.musicCut(3)
      blackout(2.3, 0.45)
      S.whisperAt = S.clock + 0.55
      if (S.wagon + 1 >= TRAIN.punishFrom) {
        const m = alive()[Math.floor(Math.random() * alive().length)]
        if (m) passengers.moveCloser(m.f.life, player.position.z - O.z)
      }
    }, 380)
  }

  // --- Monster events -----------------------------------------------------------------
  function monsterEvent(name, p, m) {
    if (name === 'crack') audio.boneCrack(p, 0.55)
    else if (name === 'crack-soft') audio.boneCrack(p, 0.3)
    else if (name === 'murmur') audio.murmur(p)
    else if (name === 'move' && m) {
      // The Wanderer: somewhere else when the lights come back, a little closer to you.
      if (passengers.moveCloser(m.f.life, player.position.z - O.z, 2.2)) audio.rider('shift', p)
    }
    else if (name === 'snap') audio.neckSnap(p)
    else if (name === 'shriek') audio.shriek(p, 1.5, false)
    else if (name === 'lunge') audio.boneCrack(p, 1)
    else if (name === 'burn') {
      fx.burn(p)
      audio.burn(p)
    } else if (name === 'ash') fx.burn(p, true)
    else if (name === 'gone') fx.plume(p)
  }

  // --- Reveal / door ----------------------------------------------------------------------
  // A teammate shot monster `index` of their copy of this wagon (same seed: the same monster).
  function teamKill(wagonIndex, index, from = 'A teammate') {
    if (wagonIndex !== S.wagon || (S.phase !== 'hunt' && S.phase !== 'boot')) return
    const m = passengers.monsters[index]
    if (!m?.alive) return
    hud.hint(`${from} got one.`, 2.5)
    startReveal(m)
  }

  function startReveal(m) {
    m.reveal()
    S.killAt = S.clock
    discover(m)
    audio.stinger('hit')
    audio.musicCut(5)
    if (S.blackoutLeft > 0 || S.rolling) lightsBack()
    light.flicker = 1.7
    S.trauma = Math.max(S.trauma, 0.5)
    S.fovKick = 0.08
    S.horror = 0.6
    S.tear = 0.5
    const left = alive().length
    if (left > 0) {
      // More of them in this car: the hunt goes on (and the clock with it).
      hud.hint(left === 1 ? 'One more. It knows you are looking now.' : `${left} more.`, 3.5)
      return
    }
    S.last = m
    if (isBoss()) S.braking = 0 // the last one dies: someone pulls the emergency brake
    setPhase('reveal')
  }

  // Coin Bonus upgrade x the difficulty x Friends Only (+5% per friend in the party).
  const coinBonus = () => (1 + store.upgradeLevel('coins') * TRAIN.coinBonusPerLevel) * diff().coins * (1 + R.friends * PARTY.friendCoinBonus)

  // The kill puts its anomalies in the Index (Coins the first time for each kind).
  function discover(m) {
    const found = m.ids.filter((id) => store.discover(id))
    if (showsInDark(m)) store.track('darkfinds')
    if (!found.length) return
    const coins = Math.round(found.length * TRAIN.discoverReward * coinBonus())
    store.addCoins(coins)
    S.earned += coins
    setTimeout(() => {
      audio.coins(3)
      hud.bank(`+${coins} Coins<small>NEW IN THE INDEX: ${found.map((id) => BY_ID[id].name.toUpperCase()).join(' · ')}</small>`)
    }, 900)
  }

  function openDoor() {
    const w = level()
    const n = S.wagon + 1
    // Reward + time left + clean clear, a first-clear bonus, all times the Coin Bonus upgrade.
    const timeBonus = Math.floor(Math.max(0, S.time) / TRAIN.timeBonusEvery)
    const clean = S.wrongs === 0
    const first = n <= TRAIN_LEN && R.difficulty !== 'tutorial' && store.firstClear(n) ? TRAIN.firstClear[S.wagon] ?? 0 : 0
    const coins = Math.round(((w.reward + timeBonus) * (clean ? 1 + TRAIN.cleanBonus : 1) + first) * coinBonus())
    store.addCoins(coins)
    S.earned += coins
    S.cleared++
    if (R.difficulty !== 'tutorial') store.best('bestWagon', Math.min(n, TRAIN_LEN))
    if (R.endless) store.best('endlessBest', n)
    store.track('wagons')
    if (clean) store.track('clean')
    audio.coins(6)
    const parts = [`${isBoss() ? 'ENGINE CAR' : `WAGON ${n}`} CLEARED`]
    if (first) parts.push(`FIRST CLEAR +${first}`)
    if (clean) parts.push(`CLEAN +${Math.round(TRAIN.cleanBonus * 100)}%`)
    if (timeBonus) parts.push(`TIME +${timeBonus}`)
    hud.bank(`+${coins} Coins<small>${parts.join(' · ')}</small>`)
    audio.doorOpen(doorPos)
    hud.hint(isBoss() && isLast() ? 'The way to the cab is open.' : 'The door ahead is open.', 4)
    S.silhouette = isBoss() || Math.random() < 0.45
    door.silhouette.visible = S.silhouette
    setPhase('open')
  }

  // --- Attack ---------------------------------------------------------------------------
  function startAttack(cause) {
    S.cause = cause
    audio.relay(false)
    audio.musicCut(6)
    light.power = 0
    light.snap = true
    light.emergency = 0.3
    light.flicker = 0
    S.blackoutLeft = 0
    S.rolling = null
    light.roll = null
    S.lunger = nearest() ?? passengers.monsters[0] ?? null
    hud.quiet()
    setPhase('attack')
  }

  // --- Per frame ------------------------------------------------------------------------
  function update(dt) {
    if (S.phase === 'idle') return
    S.t += dt
    S.clock += dt
    ctx.t = S.clock
    camera.getWorldPosition(camPos)
    camera.getWorldDirection(camFwd)

    ctx.dark = 1 - light.power
    const near = nearest()
    const dist = near ? near.dist : 99
    const m = S.lunger

    const w = level()
    // Engine car: arc-flash bursts outside strobe through the car.
    const md = mood()
    if (md.strobeEvery && S.phase === 'hunt') {
      if (S.strobeLeft > 0) {
        S.strobeLeft -= dt
        if (S.strobeLeft <= 0) light.strobe = 0
      } else if ((S.nextStrobe -= dt) <= 0 && light.power > 0.5) {
        S.nextStrobe = rand(md.strobeEvery[0], md.strobeEvery[1])
        S.strobeLeft = 0.55
        light.strobe = 0.85
        light.flicker = 0.6
        audio.sparks(tmp.set(O.x + (Math.random() < 0.5 ? -2.6 : 2.6), O.y + 1.2, O.z + (Math.random() - 0.5) * L))
        S.trauma = Math.max(S.trauma, 0.15)
      }
    }
    // The emergency brake: screaming wheels, the car lurching, the lights failing.
    if (S.braking >= 0) {
      S.braking += dt
      const k = S.braking / TRAIN.boss.brake
      ride.brake = Math.min(1, k * 1.15)
      if (S.braking < dt * 1.5) {
        audio.squeal(tmp.set(O.x, O.y - 0.5, O.z - L / 2 + 3), TRAIN.boss.brake + 0.5)
        audio.stinger('swell')
        light.flicker = TRAIN.boss.brake
      }
      if (k < 1) S.trauma = Math.max(S.trauma, 0.55 * (1 - k) + 0.2)
      S.lurch = Math.sin(Math.min(1, k) * Math.PI) * 0.06 // the lurch forward
      if (k >= 1 && S.braking < TRAIN.boss.brake + dt * 1.5) {
        audio.relay(false)
        audio.doorSlam(null)
      }
    }
    const lp = player.position
    const lz = lp.z - O.z
    const lx = lp.x - O.x

    switch (S.phase) {
      case 'boot': {
        // Fade in from black as the lights stutter up.
        S.black = Math.max(0, 1 - S.t / 0.9)
        if (S.t > 0.25 && light.power === 0) {
          audio.relay(true)
          light.power = 1
          light.flicker = 1.3
        }
        if (S.t > 0.5 && !S.carded) {
          S.carded = true
          hud.card(isBoss() ? 'Engine Car' : `Wagon ${S.wagon + 1}`, isBoss() ? (R.endless ? `lap ${lap(S.wagon) + 1}` : 'the last car') : R.endless ? 'endless' : `of ${total}`)
          const n = passengers.monsters.length
          const line = isBoss() ? 'They are done hiding. Every time it goes dark, they come closer.' : `${n === 2 ? 'Two' : n === 3 ? 'Three' : n} of them ride in this car.`
          if (n > 1) setTimeout(() => (S.phase === 'boot' || S.phase === 'hunt') && hud.hint(line, 4.5), 2600)
          audio.titleBoom()
          if (S.wagon === 0) setTimeout(() => S.phase === 'boot' || S.phase === 'hunt' ? hud.intro(7.5) : 0, 1800)
          else if (S.wagon === S.startWagon && S.clock < 4) setTimeout(() => (S.phase === 'boot' || S.phase === 'hunt') && hud.hint(`Checkpoint: Wagon ${S.wagon + 1}. The rest of the train is ahead.`, 4), 1800)
        }
        if (S.t > 2.4) {
          S.carded = false
          setPhase('hunt')
          fairTell()
        }
        break
      }
      case 'hunt': {
        S.time -= dt
        hud.time(S.time)
        const hold = w.tellHold + store.upgradeLevel('vision') * TRAIN.sharpEyesPerLevel
        // Episodes: one at a time, to whoever has shown itself least.
        S.nextTell -= dt
        if (S.nextTell <= 0) {
          S.nextTell = rand(w.tellEvery[0], w.tellEvery[1])
          const tellers = alive().filter((a) => a.hasTells && !a.telling)
          const least = Math.min(...tellers.map((a) => a.episodes))
          const pool = tellers.filter((a) => a.episodes === least)
          pool[Math.floor(Math.random() * pool.length)]?.tell(hold)
          fairTell()
        }
        // The blackout director.
        if (S.rolling) {
          // Panels die one by one down the car, each with a relay clunk.
          const R = S.rolling
          R.t += dt
          light.roll.k = Math.min(1, R.t / 0.95)
          const dead = Math.floor(light.roll.k * 7)
          if (dead > R.dead) {
            R.dead = dead
            tmp.set(O.x, O.y + WAGON.roofHeight - 0.1, O.z + light.roll.from - Math.sign(light.roll.from) * light.roll.k * L)
            audio.lampOff(tmp)
          }
          if (light.roll.k >= 1) {
            S.rolling = null
            light.roll = null
            light.power = 0
            light.snap = true
            light.emergency = R.red
            S.blackoutLeft = R.len
            audio.relay(false)
          }
        } else if (S.blackoutLeft > 0) {
          S.blackoutLeft -= dt
          if (S.blackoutLeft <= 0) {
            lightsBack()
            S.nextBlackout = rand(w.blackout.gap[0], w.blackout.gap[1])
            fairBlackout()
          }
        } else {
          S.nextBlackout -= dt
          // Early wagons get a warning: the panels stutter and buzz first.
          if (!S.warned && S.nextBlackout < 0.9 && S.wagon + 1 <= TRAIN.blackoutWarnUntil) {
            S.warned = true
            light.flicker = 0.7
          }
          if (S.nextBlackout <= 0) {
            if (S.t < TRAIN.blackoutGrace || S.clock - S.killAt < 3) S.nextBlackout = 1.5 // not right at the start, nor on top of a kill
            else {
              blackout(w.blackout.len + rand(-0.2, 0.4), 0.32, pickKind())
              audio.heartbeat(0.5)
            }
          }
        }
        // Last chance: near the end every hidden monster shows itself once more.
        if (!S.lastChance && S.time < TRAIN.lastChance) {
          S.lastChance = true
          alive().filter((a) => a.hasTells).forEach((a, i) => setTimeout(() => S.phase === 'hunt' && a.tell(hold), 400 + i * 1500))
          if (alive().some(showsInDark) && S.blackoutLeft <= 0 && !S.rolling) setTimeout(() => S.phase === 'hunt' && blackout(w.blackout.len + 0.6, 0.32, 'cut'), 2200)
        }
        // Heartbeat as time runs short.
        if (S.time < 20) {
          S.nextBeat -= dt
          if (S.nextBeat <= 0) {
            const k = 1 - S.time / 20
            S.nextBeat = 1.05 - k * 0.55
            audio.heartbeat(0.35 + k * 0.65)
          }
        }
        if (S.time <= 0) {
          S.time = 0
          hud.time(0)
          startAttack('time')
        }
        break
      }
      case 'reveal': {
        if (S.last?.mode === 'dead' && S.t > 3.3) openDoor()
        break
      }
      case 'open': {
        // The door swings in on its hinge with a little settle at the end.
        const k = clamp01((S.t - 0.25) / 2.1)
        const swing = ease(k) + Math.sin(k * Math.PI) * 0.04
        S.doorK = swing
        door.hinge.rotation.y = -1.52 * swing
        light.spill = ease(k)
        if (S.t > 1.2) setPhase('exit')
        break
      }
      case 'exit': {
        door.hinge.rotation.y = -1.52 + Math.sin(S.clock * 0.9) * 0.012 // draught
        // The figure behind the glass is gone the moment you come close.
        if (S.silhouette && lz < -L / 2 + 5) {
          S.silhouette = false
          door.silhouette.visible = false
          light.flicker = 0.35
          audio.boneCrack(doorPos, 0.4)
        }
        if (lz < -L / 2 + 0.75 && Math.abs(lx) < 0.6) setPhase('transit')
        break
      }
      case 'transit': {
        S.black = Math.min(1, S.t / 0.45)
        if (S.t > 0.5 && !S.slammed) {
          S.slammed = true
          audio.doorSlam(null)
        }
        if (S.t > 0.75) {
          S.slammed = false
          if (isLast()) {
            win()
            break
          }
          S.wagon++
          if (TRAIN.refillAt.includes(levelIndex(S.wagon) + 1) && S.lives < diff().lives) {
            S.lives++
            setTimeout(() => {
              hud.lives(S.lives, { gained: true })
              hud.hint('You feel steadier. +1 heart', 3)
            }, 1400)
          }
          boot()
        }
        break
      }
      case 'attack': {
        const t = S.t
        // Darkness and your own heartbeat first.
        if (t < 1.25) {
          S.nextBeat -= dt
          if (S.nextBeat <= 0) {
            S.nextBeat = 0.5 - t * 0.15
            audio.heartbeat(0.6 + t * 0.3)
          }
          if (t > 0.1 && !S.swelled) {
            S.swelled = true
            audio.stinger('swell')
          }
        } else if (!S.lunged) {
          S.lunged = true
          m?.lunge()
          audio.shriek(null, 1.5, true)
          audio.stinger('hit')
          S.trauma = 1
          S.fovKick = -0.18
          S.horror = 1
          S.tear = 1
          S.red = 0.7
          S.blood = Math.max(S.blood, 0.65)
          light.strobe = 1
        }
        if (S.lunged && m) {
          m.headWorld(headW)
          light.redPos = headW
          light.emergency = 0.9
          S.trauma = Math.max(S.trauma, 0.75)
        }
        if (t > 2.65 && !S.cut) {
          S.cut = true
          S.black = 1
          light.strobe = 0
          light.power = 0
          light.snap = true
          light.emergency = 0
          light.redPos = null
          if (S.cause === 'time') loseHeart()
          else audio.muffle(2, 500)
          if (m) m.f.root.visible = false
        }
        if (t > 3.9) {
          S.cut = S.lunged = S.swelled = false
          if (S.lives <= 0) gameOver()
          else {
            hud.hint('It let you go. For now.', 3.5)
            boot(Math.max(30, level().time * TRAIN.timeoutRestart))
          }
        }
        break
      }
    }

    // Whisper behind you (wrong shot, in the dark).
    if (S.whisperAt > 0 && S.clock >= S.whisperAt) {
      S.whisperAt = -1
      tmp.copy(camFwd).multiplyScalar(-0.55).add(camPos)
      audio.whisper(tmp)
      S.trauma = Math.max(S.trauma, 0.25)
    }

    // --- Camera: shake (trauma squared), FOV kick ---------------------------------------
    S.trauma = Math.max(0, S.trauma - dt * (S.phase === 'attack' ? 0.4 : 1.4))
    const sh = S.trauma * S.trauma
    const c = S.clock
    cam.yaw = sh * 0.05 * (Math.sin(c * 37.1) + Math.sin(c * 23.7) * 0.6)
    cam.pitch = sh * 0.04 * (Math.sin(c * 31.3 + 1) + Math.sin(c * 19.1) * 0.6) + (S.braking >= 0 ? S.lurch || 0 : 0)
    cam.roll = sh * 0.06 * Math.sin(c * 27.9 + 2)
    S.fovKick *= Math.max(0, 1 - dt * 3)
    cam.fov = 1 + S.fovKick

    // --- Screen ------------------------------------------------------------------------------
    const lowTime = S.phase === 'hunt' ? clamp01(1 - S.time / 30) : 0
    const closeBy = near ? clamp01((3.5 - dist) / 2.5) * 0.4 : 0
    const tension = Math.max(lowTime, closeBy, S.blackoutLeft > 0 ? 0.45 : 0, S.phase === 'attack' ? 1 : 0, isBoss() && S.phase === 'hunt' ? 0.35 : 0)
    audio.musicUpdate(dt, tension)
    S.blood = Math.max(0, S.blood - dt * 0.55)
    S.horror = Math.max(0, S.horror - dt * (S.phase === 'attack' ? 0.15 : 0.9))
    S.tear = Math.max(0, S.tear - dt * (S.phase === 'attack' ? 0.2 : 1.2))
    S.red = Math.max(0, S.red - dt * 0.5)
    const lastHeart = S.lives === 1 && S.phase !== 'over' ? 0.14 + Math.sin(S.clock * 3.2) * 0.06 : 0
    const dark = 1 - light.power
    hud.scare({
      vignette: 0.42 + tension * 0.35 + dark * 0.2,
      blood: Math.max(S.blood, lastHeart),
      black: S.black,
      grain: 0.35 + tension * 0.4 + S.horror * 0.6,
    })
    if (S.phase === 'hunt' || S.phase === 'reveal' || S.phase === 'open' || S.phase === 'exit') S.black = Math.max(0, S.black - dt * 2)
    postfx?.setHorror(Math.max(S.horror, tension * 0.12), S.tear, S.red)
  }

  // --- Endings ---------------------------------------------------------------------------
  function gameOver() {
    setPhase('over')
    S.black = 1
    passengers.clear()
    audio.gameOver()
    audio.musicStop()
    hud.gameOver(
      {
        title: 'The train took you.',
        sub: isBoss() ? 'In the engine car' : R.endless ? `In wagon ${S.wagon + 1} (endless)` : `In wagon ${S.wagon + 1} of ${total}`,
        lines: [
          ['Wagons cleared', R.endless ? `${S.cleared}` : `${S.cleared} / ${total}`],
          ['Coins banked', `${S.earned}`],
          ['Best wagon', `${store.save.stats.bestWagon || 0}`],
          ['It was', S.lunger ? S.lunger.ids.map((id) => BY_ID[id].name).join(', ') : '?'],
        ],
      },
      leave,
    )
  }

  function win() {
    setPhase('won')
    S.black = 1
    passengers.clear()
    // The tutorial is practice: it is not a Win (a Win opens Hard, Nightmare and Endless).
    const tutorial = R.difficulty === 'tutorial'
    store.stat(tutorial ? 'tutorials' : 'wins')
    audio.musicStop()
    audio.titleBoom()
    hud.gameOver(
      {
        title: tutorial ? 'Tutorial complete.' : TRAIN.winTitle,
        sub: tutorial ? 'Win a Normal run to unlock Hard, Nightmare and Endless' : `+1 Win · ${diff().name}`,
        lines: [
          ['Wagons cleared', `${S.cleared} / ${total}`],
          ['Coins banked', `${S.earned}`],
          ['Hearts left', `${S.lives}`],
        ],
      },
      leave,
    )
  }

  function leave() {
    hud.hideGameOver()
    onLeave?.()
  }

  return {
    light,
    cam,
    ride,
    ctx,
    state: S,
    start,
    stop,
    update,
    shot,
    teamKill,
    canShoot,
    monsterEvent,
    get phase() {
      return S.phase
    },
    // Dev: jump straight to a wagon (1-based) / force events.
    debug: {
      goto(n) {
        S.wagon = Math.max(0, Math.min(TRAIN_LEN - 1, n - 1))
        boot()
      },
      attack: () => startAttack('time'),
      reveal: () => alive()[0] && startReveal(alive()[0]),
      tell: (hold = 3) => alive()[0]?.tell(hold),
      blackout: (len = 3, kind = 'cut') => blackout(len, 0.32, kind),
      // Re-dress this wagon with given anomalies, e.g. dress([['hands', 'eyes']]).
      dress(sets) {
        S.forced = sets
        boot(S.time)
      },
      anomalies: () => passengers.monsters.map((a) => a.ids),
    },
  }
}

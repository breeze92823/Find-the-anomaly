// The hunt: the core loop of a run, from the rear wagon to the engine.
//
//   boot   - the car is re-dressed (new riders, one of them the monster), the
//            lights stutter on, the wagon card lands; a short grace.
//   hunt   - the clock runs; the blackout director kills the lights now and
//            then (cut, rolling down the car toward you, or a stuttering
//            brownout), on the level table's rhythm but at least
//            TRAIN.reveal.minBlackouts times per wagon, plus one more near the end
//            ('last chance'). The monsters look human with the lights on. When the
//            lights come back after a blackout, a reveal window opens: for the
//            wagon's `window` s (+ Sharp Eyes) they show their anomalies
//            (run/anomalies.js, picked per wagon from its tiers), then a flicker of
//            the lights ends it. Late wagons (oneAtATime) reveal one monster per
//            blackout, the one shown least. A kill in the window (or just after)
//            pays 'Caught in the act' Coins.
//            Shooting an innocent: in the tutorial it costs a life and the wagon
//            starts again, reshuffled; anywhere else that player is out (it comes for
//            them, then they spectate the team). Time running out means it comes for you.
//   reveal - the monster was shot: it shrieks, convulses and burns to ash.
//   open   - Coins are banked, the door ahead swings open on the next car.
//   exit   - walk through the door -> transit -> the next wagon (boot).
//   attack - the monster leaps into your face. Tutorial: a life is lost and the
//            wagon starts again (new monster, new seats), with none left the run
//            ends. Otherwise the clock running out ends the run for the whole team,
//            and a wrong shot puts this player out.
//   retry  - tutorial, after a wrong shot: the lights die, the car is re-dressed.
//
// The tutorial is a solo practice ride: the Conductor talks the player through it in the box at
// the bottom (hud.conductor, lines in TUTORIAL), the scanner is free, and it pays nothing: no
// Coins, no Index entries, no quests, bests, checkpoint or Win.
//   spectate - out: no clock, no gun; run/index.js follows a living teammate and
//            spectateWagon(i) keeps this car dressed like theirs.
//   over / won - the results screen (onEnd(summary)); revive() starts the wagon
//            again (solo, Coins), otherwise back to the station or ride again.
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
import { DIFFICULTY, ENDLESS, GEAR, PARTY, PLAYER_DIMS, TRAIN, TUTORIAL, WAGON } from '../config.js'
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
// shot (net: team kill); teamKill(wagon, index, from) plays a teammate's kill here; teamLeft(size, at,
// from) a teammate still hunting left the run: wagons from index `at` are dressed for `size` players.
// teamAlive() = teammates still hunting (not out, not finished); onStatus(s) reports this player's
// run status (net: runStatus "ready" | "out" | "won" | "lost"); onOut() this player is out and a
// teammate is still hunting (spectate); onEnd(summary) the run is over for this player (results).
export function createGame({ wagon, passengers, fx, hud, camera, player, postfx, toStart, setMood, onWagon, onTeamKill, teamAlive = () => 0, onStatus, onOut, onEnd }) {
  const O = WAGON.origin
  const L = wagon.length
  const door = wagon.frontDoor
  const TRAIN_LEN = TRAIN.wagons.length
  let total = TRAIN_LEN // wagons in this run (tutorial: fewer; endless: Infinity)
  const R = { difficulty: 'normal', endless: false, seed: 0, passengers: 1, size: 1, friends: 0, team: false, tutorial: false, bay: 0, seats: [] }
  // Party size wagon i is dressed for: the size at departure, lowered from the wagon the server
  // named each time a teammate who was still hunting left (R.seats: [{ at, size }], same for every
  // teammate). Players who are out (wrong shot) never lower it.
  const sizeAt = (i) => {
    let n = R.size
    for (const s of R.seats) if (i >= s.at) n = Math.min(n, s.size)
    return n
  }
  const crowd = (n) => PARTY.passengers[Math.min(n, PARTY.passengers.length) - 1] ?? 1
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
    lives: 0, // tutorial only
    retry: 0, // the tutorial's retries of this wagon (mixed into the dressing seed)
    out: false, // shot a passenger outside the tutorial: spectating
    revives: 0,
    kills: 0, // monsters this player shot ("Correct")
    wrongTotal: 0, // wrong shots this run
    coins: { kills: 0, caught: 0, discover: 0, wagons: 0, bonus: 0, pot: 0 }, // Coins this run, by source
    pot: 0, // streak pot (TRAIN.pot): paid on cash-out or at the engine, lost if the run ends badly
    stop: false, // at a station stop now (door open after a stop wagon): cashOut() is possible
    time: 0,
    win: null, // the reveal window: { delay (s before it opens), left (s), len, who: [monsters] }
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
    hinted: false, // tutorial: the Conductor's hint for this car was said
    saidLow: false, // tutorial: "hurry" said in this car
    saidDark: false, // tutorial: the first blackout was talked through
    learned: [], // tutorial: anomaly names found this ride (the Last Life banner)
  }
  // The Conductor (tutorial only): say() cuts in, queue() waits its turn.
  const say = (text) => R.tutorial && text && hud.conductor?.say(text)
  const queue = (lines) => R.tutorial && lines?.length && hud.conductor?.queue(lines)

  const camPos = new Vector3()
  const camFwd = new Vector3()
  const headW = new Vector3()
  const tmp = new Vector3()
  const doorPos = new Vector3(O.x, O.y + 1.2, O.z - L / 2)
  // Shared with the riders and monsters each frame (dark: 0..1 lights out; aiming: RMB / AIM held).
  const ctx = { t: 0, camPos, camFwd, parent: wagon.root, dark: 0, aiming: false, torch: false } // torch: the flashlight's beam is on (run/index.js)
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
    const i = levelIndex(S.wagon)
    const base = TRAIN.wagons[i]
    const d = diff()
    const F = TRAIN.floor
    // Harder modes start further up the curve (time / window) and climb it faster (the ramps).
    let kTime = d.time * (d.timeRamp ?? 1) ** i * Math.max(ENDLESS.minTime, ENDLESS.timePerLap ** lap(S.wagon))
    let kWin = d.window * (d.windowRamp ?? 1) ** i
    let decoys = base.decoys + (d.decoys ?? 0)
    let monsters = base.monsters
    // Big parties deep in the train: more of them (TRAIN.teamScale; same for every teammate).
    const T = TRAIN.teamScale
    const size = sizeAt(S.wagon)
    if (size >= T.size && i + 1 >= T.from) {
      monsters += T.monsters
      decoys += T.decoys
    }
    if (assisted(i)) {
      kTime *= TRAIN.assist.time
      kWin *= TRAIN.assist.window
      decoys += TRAIN.assist.decoys
    }
    lvl = {
      ...base,
      time: Math.max(F.time, Math.round(base.time * kTime)),
      window: Math.max(F.window, base.window * kWin),
      decoys: Math.max(0, decoys),
      monsters,
      riders: Math.round(base.riders * crowd(size)),
    }
    lvlFor = S.wagon
    return lvl
  }
  // The new-player safety net (TRAIN.assist): solo Normal only (a party shares one dressing, so
  // teammates must see the same car), the first cars, while they keep losing there.
  const assisted = (i) => {
    const A = TRAIN.assist
    const st = store.save.stats
    return !R.team && R.difficulty === 'normal' && i < A.wagons && (st.bestWagon || 0) < A.untilBest && (st.earlyFails || 0) >= A.fails
  }
  // Prices that follow the wagon: what it pays (x the difficulty's Coins) times a factor.
  const priceFor = (P) => Math.max(P.min, Math.round(level().reward * diff().coins * P.perReward))
  const scanPrice = () => (R.tutorial ? 0 : priceFor(WAGON.scanner))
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
    // A tutorial retry mixes in its count: a new monster, new seats.
    const seed = R.seed ? (R.seed + Math.imul(S.wagon + 1, 0x9e3779b1) + Math.imul(S.retry, 0x85ebca6b)) >>> 0 : (Math.random() * 1e9) | 0
    let r = seed
    const rnd = () => ((r = (r * 1664525 + 1013904223) >>> 0) / 4294967296)
    const monsters = []
    for (let i = 0; i < w.monsters; i++) monsters.push(S.forced?.[i] ?? pickAnomalies(w.tiers, w.anomalies, rnd, monsters.flat(), w.kinds))
    S.forced = null
    passengers.populate(seed, { riders: w.riders, monsters, decoys: w.decoys })
    // The first cars exaggerate every pose (TRAIN.wagons[].boost), for every party size.
    for (const m of passengers.monsters) m.boost = w.boost ?? 1
    setMood?.(mood(), rnd, isBoss())
    ride.brake = 0
    S.braking = -1
    S.strobeLeft = 0
    S.nextStrobe = mood().strobeEvery ? rand(4, 7) : 0
    S.nextBlackout = w.blackout.first + rand(-1, 2)
    S.blackoutLeft = 0
    S.blackouts = 0
    S.win = null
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
  }

  function boot(time) {
    const w = level()
    dress()
    S.time = time ?? w.time
    fairBlackout()
    if (S.wagon < TRAIN_LEN && !R.tutorial) store.best('reached', S.wagon + 1)
    onWagon?.(S.wagon)
    if (!R.tutorial && (S.wagon !== S.startWagon || S.startWagon === 0)) store.trackMax('reach', S.wagon + 1) // the quest counts wagons walked to
    S.hinted = S.saidLow = false
    if (R.tutorial) {
      hud.conductor?.car(S.wagon + 1, total)
      // A new car: the Conductor's lesson for it. A retry of the same car: no repeat.
      if (!S.retry) queue(TUTORIAL.cars[S.wagon])
    }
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
    const size = Math.max(1, opts.size | 0 || 1)
    R.passengers = crowd(size)
    R.size = size
    R.seats = []
    R.friends = Math.max(0, opts.friends | 0)
    R.team = size > 1
    R.tutorial = R.difficulty === 'tutorial'
    R.bay = opts.bay ?? 0
    total = R.endless ? Infinity : Math.min(TRAIN_LEN, diff().wagons ?? TRAIN_LEN)
    lvlFor = -1
    // The tutorial is the first cars only (no checkpoint start there).
    from = Math.max(0, Math.min(from, (diff().wagons ?? TRAIN_LEN) - 1))
    S.wagon = from
    S.startWagon = from
    S.lives = R.tutorial ? diff().lives : 0
    hud.maxLives?.(S.lives)
    hud.conductor?.show(R.tutorial)
    S.learned = []
    S.saidDark = false
    S.saidShow = false
    S.earned = 0
    S.cleared = 0
    S.retry = 0
    S.out = false
    S.revives = 0
    S.kills = 0
    S.wrongTotal = 0
    S.lunger = S.last = null
    S.coins = { kills: 0, caught: 0, discover: 0, wagons: 0, bonus: 0, pot: 0 }
    S.pot = 0
    S.stop = false
    S.cloverUsed = false // Lucky Clover: one forgiven wrong shot per ride
    hud.pot?.(0)
    hud.stop?.(null)
    S.clock = 0
    S.black = 1
    S.blood = S.horror = S.tear = S.red = S.trauma = 0
    hud.lives(S.lives)
    if (!R.tutorial) store.stat('played')
    onStatus?.('ready')
    audio.musicStart()
    boot()
  }
  function stop() {
    setPhase('idle')
    hud.conductor?.show(false)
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
      S.kills++
      const coins = R.tutorial ? 0 : Math.round(TRAIN.killReward * coinBonus())
      if (coins) store.addCoins(coins)
      S.earned += coins
      S.coins.kills += coins
      // Caught in the act: shot while its reveal window is on, or just after the flicker.
      const caught = !R.tutorial && S.clock <= (who.monster.caughtUntil ?? -1) ? Math.round(level().reward * TRAIN.caught.perReward * coinBonus()) : 0
      if (caught) {
        store.addCoins(caught)
        S.earned += caught
        S.coins.caught += caught
      }
      startReveal(who.monster)
      if (caught) {
        const left = alive().length
        audio.coins(2)
        hud.hint(`Caught in the act! +${caught} Coins${left ? (left === 1 ? ' · One more.' : ` · ${left} more.`) : ''}`, 3)
      }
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
    if (R.tutorial && S.lives === 1) setTimeout(() => S.phase !== 'over' && S.phase !== 'won' && hud.lastLife?.(S.learned), 900)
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
    endWindow(false)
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
  // reveal: the director's blackout is over, so the reveal window opens (not after a kill).
  function lightsBack(reveal = false) {
    S.blackoutLeft = 0
    S.rolling = null
    light.roll = null
    audio.relay(true)
    light.power = 1
    // A clean return when they are about to show (a long stutter would hide the window).
    light.flicker = reveal ? 0.12 : 0.9
    light.emergency = mood().red
    if (reveal) openWindow()
  }

  // --- The reveal window (TRAIN.reveal) ---------------------------------------------------
  // Opens as the lights come back: after a short settle (and from TRAIN.reveal.delayFrom a random
  // wait) every monster, or on a oneAtATime wagon the one shown least, shows its anomalies for the
  // wagon's window (+ Sharp Eyes); then the lights flicker and it is gone. Decoys stir too.
  const windowLen = () => level().window + store.upgradeLevel('vision') * TRAIN.sharpEyesPerLevel
  function openWindow() {
    const w = level()
    const live = alive()
    if (!live.length || S.phase !== 'hunt') return
    let who = live
    if (w.oneAtATime && live.length > 1) {
      const least = Math.min(...live.map((m) => m.episodes))
      const pool = live.filter((m) => m.episodes === least)
      who = [pool[Math.floor(Math.random() * pool.length)]]
    }
    const V = TRAIN.reveal
    const delay = V.settle + (S.wagon + 1 >= V.delayFrom ? Math.random() * V.delay : 0)
    const len = windowLen()
    S.win = { delay, left: len, len, who }
    passengers.stir(delay + len)
  }
  function windowStep(dt) {
    const W = S.win
    if (!W) return
    if (W.delay > 0) {
      W.delay -= dt
      if (W.delay <= 0) {
        for (const m of W.who) {
          if (!m.alive) continue
          m.show(W.len + 0.1) // endWindow() hides it, in step with the flicker
          m.caughtUntil = S.clock + W.len + TRAIN.caught.grace
        }
        if (R.tutorial && !S.saidShow) {
          S.saidShow = true
          say(TUTORIAL.reveal)
        }
      }
      return
    }
    W.left -= dt
    if (W.left <= 0) endWindow(true)
  }
  // flicker: the lights stutter as it ends (the normal end); otherwise it is just cut.
  function endWindow(flicker) {
    if (!S.win) return
    const opened = S.win.delay <= 0
    S.win = null
    for (const m of passengers.monsters) m.hide?.()
    if (flicker && opened) light.flicker = Math.max(light.flicker, TRAIN.reveal.flicker)
  }

  // A 'dark' kind (run/anomalies.js) counts for the darkfinds quest.
  const showsInDark = (m) => m.ids.some((id) => BY_ID[id]?.dark)
  // Fairness: every wagon gets at least TRAIN.reveal.minBlackouts blackouts (windows) before the
  // clock runs out; a oneAtATime wagon 2 per monster left.
  function fairBlackout() {
    const w = level()
    const want = w.oneAtATime ? Math.max(TRAIN.reveal.minBlackouts, alive().length * 2) : TRAIN.reveal.minBlackouts
    const need = Math.max(0, want - S.blackouts)
    if (!need) return
    const cap = (S.time - 6 - need * (w.blackout.len + windowLen() + 1)) / need
    S.nextBlackout = Math.min(S.nextBlackout, Math.max(3, cap))
  }
  function pickKind() {
    if (S.wagon < 2) return 'cut'
    const r = Math.random()
    return r < 0.45 ? 'cut' : r < 0.8 ? 'roll' : 'brown'
  }

  function wrongShot() {
    S.wrongs++
    S.wrongTotal++
    // Lucky Clover (gear): the first wrong shot of the ride is forgiven, but the pot goes with it.
    if (!R.tutorial && !S.cloverUsed && store.owns('clover')) {
      S.cloverUsed = true
      const lost = S.pot
      S.pot = 0
      hud.pot?.(0)
      light.flicker = 1.2
      audio.boneCrack?.(doorPos, 0.3)
      hud.hint(lost > 0 ? `That was a person. Your Lucky Clover wilts: the ${lost} Coin pot is gone, but you ride on.` : 'That was a person. Your Lucky Clover wilts, but you ride on.', 4.5)
      return
    }
    // Outside the tutorial one wrong shot and you are out: it comes for you, then you watch.
    if (!R.tutorial) {
      hud.hint('That was a person.', 2.5)
      setTimeout(() => (S.phase === 'hunt' || S.phase === 'boot') && startAttack('out'), 650)
      return
    }
    loseHeart()
    if (S.lives <= 0) {
      startAttack('shot')
      return
    }
    // Tutorial: the lights die, something laughs right behind you, and the car is re-dressed:
    // the same wagon again, a new monster in new seats.
    if (R.tutorial) say(S.lives === 1 ? TUTORIAL.lastLife : TUTORIAL.wrong)
    else hud.hint('That was a person. The car shifts around you...', 3.5)
    setTimeout(() => {
      if (S.phase !== 'hunt' && S.phase !== 'boot') return
      audio.musicCut(3)
      blackout(2.3, 0.45)
      S.whisperAt = S.clock + 0.55
      setPhase('retry')
    }, 380)
  }
  // The same wagon again with a new monster and new seats (tutorial: after a life is lost).
  function retryWagon() {
    S.retry++
    S.blackoutLeft = 0
    S.rolling = null
    light.roll = null
    if (!R.tutorial) hud.hint(`Again. ${S.lives === 1 ? 'Last life.' : `${S.lives} lives left.`}`, 3.5)
    boot()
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
    if (wagonIndex !== S.wagon) return
    const m = passengers.monsters[index]
    if (!m?.alive) return
    // Spectating: the kill plays out in this car too, but it is not this player's door to open.
    if (S.phase === 'spectate') {
      m.reveal()
      audio.stinger('hit')
      hud.hint(`${from} got one.`, 2.5)
      return
    }
    if (S.phase !== 'hunt' && S.phase !== 'boot') return
    hud.hint(`${from} got one.`, 2.5)
    startReveal(m)
  }

  // A teammate who was still hunting left (quit, cashed out, disconnected): from wagon `at` on, the
  // cars are dressed for `size` players (fewer riders; no big-party extras under TRAIN.teamScale.size).
  function teamLeft(size, at, from = 'A teammate') {
    if (!R.team || !(size >= 1) || !(at >= 0)) return
    const before = sizeAt(Math.max(at, S.wagon + 1))
    R.seats.push({ at: at | 0, size: size | 0 })
    if (S.phase === 'over' || S.phase === 'won') return
    const lighter = sizeAt(Math.max(at, S.wagon + 1)) < before
    hud.hint(lighter ? `${from} left the train. The next cars are emptier.` : `${from} left the train.`, 3.5)
  }

  function startReveal(m) {
    m.reveal()
    S.killAt = S.clock
    discover(m)
    audio.stinger('hit')
    audio.musicCut(5)
    if (S.blackoutLeft > 0 || S.rolling) lightsBack()
    if (!alive().length) endWindow(false)
    light.flicker = 1.7
    S.trauma = Math.max(S.trauma, 0.5)
    S.fovKick = 0.08
    S.horror = 0.6
    S.tear = 0.5
    const left = alive().length
    if (R.tutorial && left === 0) say(TUTORIAL.kill)
    if (left > 0) {
      // More of them in this car: the hunt goes on (and the clock with it).
      hud.hint(left === 1 ? 'One more. It knows you are looking now.' : `${left} more.`, 3.5)
      return
    }
    S.last = m
    if (isBoss()) S.braking = 0 // the last one dies: someone pulls the emergency brake
    setPhase('reveal')
  }

  // Coin Bonus upgrade x the difficulty x Friends Only (+5% per friend in the party) x the
  // rebirth bonus (+25% per Line, PROGRESSION.rebirth).
  const coinBonus = () => (1 + store.upgradeLevel('coins') * TRAIN.coinBonusPerLevel) * diff().coins * (1 + R.friends * PARTY.friendCoinBonus) * store.rebirthBonus()

  // --- Flashlight (GEAR.flashlight; run/index.js sets ctx.torch while the beam is on) ------
  // A monster held in the beam shows itself once per wagon, lights on or off: a reveal window of
  // its own (GEAR.flashlight.hold s), no blackout needed.
  function torchStep(dt) {
    const G = GEAR.flashlight
    for (const m of alive()) {
      const inBeam = ctx.torch && m.dist < G.range && m.dot > G.cone
      m.beamT = inBeam ? m.beamT + dt : 0
      if (m.beamed || m.beamT < G.dwell) continue
      m.beamed = true
      m.show(G.hold)
      m.caughtUntil = Math.max(m.caughtUntil ?? -1, S.clock + G.hold + TRAIN.caught.grace)
    }
  }

  // --- Streak pot (TRAIN.pot) ------------------------------------------------------------
  // n: 1-based wagon just cleared.
  const potGain = (n) => {
    const P = TRAIN.pot
    return Math.round(P.base * P.growth ** (Math.min(n, P.capWagon) - 1) * coinBonus())
  }
  const isStop = (n) => {
    const P = TRAIN.pot
    return P.stops.includes(n) || (R.endless && n >= TRAIN_LEN && (n - TRAIN_LEN) % P.endlessEvery === 0)
  }
  function payPot() {
    if (S.pot <= 0) return 0
    const coins = S.pot
    store.addCoins(coins)
    store.best('bestPot', coins)
    S.earned += coins
    S.coins.pot += coins
    S.pot = 0
    hud.pot?.(0)
    return coins
  }
  // Station stop -> Cash Out (E / the button): bank the pot and step off; the run ends here.
  function cashOut() {
    if (!S.stop || S.out || (S.phase !== 'open' && S.phase !== 'exit')) return false
    S.stop = false
    hud.stop?.(null)
    const coins = payPot()
    audio.coins(8)
    hud.bank(`+${coins} Coins<small>STREAK POT CASHED OUT</small>`)
    end('cashed')
    return true
  }

  // The kill puts its anomalies in the Index (Coins the first time for each kind).
  function discover(m) {
    // Tutorial: the player learns what it was, but nothing is saved or paid.
    if (R.tutorial) {
      const names = m.ids.map((id) => BY_ID[id]?.name).filter(Boolean)
      for (const n of names) if (!S.learned.includes(n)) S.learned.push(n)
      setTimeout(() => names.length && hud.bank(`ANOMALY FOUND<small>${names.map((n) => n.toUpperCase()).join(' · ')}</small>`), 900)
      return
    }
    const found = m.ids.filter((id) => store.discover(id))
    if (showsInDark(m)) store.track('darkfinds')
    if (!found.length) return
    const coins = Math.round(found.length * TRAIN.discoverReward * coinBonus())
    store.addCoins(coins)
    S.earned += coins
    S.coins.discover += coins
    setTimeout(() => {
      audio.coins(3)
      hud.bank(`+${coins} Coins<small>NEW IN THE INDEX: ${found.map((id) => BY_ID[id].name.toUpperCase()).join(' · ')}</small>`)
    }, 900)
  }

  function openDoor() {
    const w = level()
    const n = S.wagon + 1
    if (R.tutorial) {
      // Practice: the car is cleared, nothing is paid or saved.
      S.cleared++
      hud.bank(`CAR ${n} CLEARED<small>PRACTICE RIDE · NO REWARDS</small>`)
      queue([isLast() ? TUTORIAL.won : TUTORIAL.door])
      audio.doorOpen(doorPos)
      S.silhouette = Math.random() < 0.3
      door.silhouette.visible = S.silhouette
      setPhase('open')
      return
    }
    // Reward + time left + clean clear, a first-clear bonus, all times the Coin Bonus upgrade.
    const timeBonus = Math.floor(Math.max(0, S.time) / TRAIN.timeBonusEvery)
    const clean = S.wrongs === 0
    const first = n <= TRAIN_LEN && R.difficulty !== 'tutorial' && store.firstClear(n) ? TRAIN.firstClear[S.wagon] ?? 0 : 0
    const coins = Math.round(((w.reward + timeBonus) * (clean ? 1 + TRAIN.cleanBonus : 1) + first) * coinBonus())
    store.addCoins(coins)
    S.earned += coins
    S.coins.wagons += coins
    S.cleared++
    if (R.difficulty !== 'tutorial') store.best('bestWagon', Math.min(n, TRAIN_LEN))
    if (R.endless) store.best('endlessBest', n)
    if (n >= TRAIN.assist.wagons) store.setStat('earlyFails', 0)
    store.track('wagons')
    if (clean) store.track('clean')
    audio.coins(6)
    const parts = [`${isBoss() ? 'ENGINE CAR' : `WAGON ${n}`} CLEARED`]
    if (first) parts.push(`FIRST CLEAR +${first}`)
    if (clean) parts.push(`CLEAN +${Math.round(TRAIN.cleanBonus * 100)}%`)
    if (timeBonus) parts.push(`TIME +${timeBonus}`)
    // The streak pot grows (paid later: cash-out or the engine).
    const gain = potGain(n)
    S.pot += gain
    parts.push(`POT +${gain}`)
    hud.pot?.(S.pot)
    hud.bank(`+${coins} Coins<small>${parts.join(' · ')}</small>`)
    audio.doorOpen(doorPos)
    S.stop = isStop(n) && !isLast()
    if (S.stop) hud.stop?.(S.pot, potGain(n + 1))
    else hud.hint(isBoss() && isLast() ? 'The way to the cab is open.' : 'The door ahead is open.', 4)
    S.silhouette = isBoss() || Math.random() < 0.45
    door.silhouette.visible = S.silhouette
    setPhase('open')
  }

  // --- Attack ---------------------------------------------------------------------------
  function startAttack(cause) {
    endWindow(false)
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
          if (S.wagon === 0 && !R.tutorial) setTimeout(() => S.phase === 'boot' || S.phase === 'hunt' ? hud.intro(7.5) : 0, 1800)
          else if (S.wagon > 0 && S.wagon === S.startWagon && S.clock < 4) setTimeout(() => (S.phase === 'boot' || S.phase === 'hunt') && hud.hint(`Checkpoint: Wagon ${S.wagon + 1}. The rest of the train is ahead.`, 4), 1800)
        }
        if (S.t > 2.4) {
          S.carded = false
          setPhase('hunt')
        }
        break
      }
      case 'hunt': {
        S.time -= dt
        hud.time(S.time)
        torchStep(dt)
        windowStep(dt)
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
            lightsBack(true)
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
            // Not right at the start, nor on top of a kill, nor while a window is still on.
            if (S.t < TRAIN.blackoutGrace || S.clock - S.killAt < 3 || S.win) S.nextBlackout = 1.5
            else {
              blackout(w.blackout.len + rand(-0.2, 0.4), 0.32, pickKind())
              if (R.tutorial && !S.saidDark) {
                S.saidDark = true
                say(TUTORIAL.blackout)
              }
              audio.heartbeat(0.5)
            }
          }
        }
        // Last chance: near the end, one more blackout (and so one more window), unless one is
        // already on its way.
        if (!S.lastChance && S.time < TRAIN.lastChance) {
          S.lastChance = true
          if (S.blackoutLeft <= 0 && !S.rolling && !S.win) S.nextBlackout = Math.min(S.nextBlackout, 1.2)
        }
        if (R.tutorial) {
          // The Conductor helps a player who is stuck: a hint about this car's monster.
          if (!S.hinted && S.t > TUTORIAL.hintAfter && alive().length) {
            S.hinted = true
            say(TUTORIAL.hints[alive()[0].ids[0]])
          }
          if (!S.saidLow && S.time < 20) {
            S.saidLow = true
            say(TUTORIAL.lowTime)
          }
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
      case 'retry': {
        // Tutorial wrong shot: dark, a whisper, then the car is re-dressed around you.
        S.black = Math.min(1, Math.max(0, (S.t - 1.2) / 0.6))
        if (S.t > 2.2) retryWagon()
        break
      }
      case 'spectate':
        break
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
        // The end wall stops the capsule at its radius (+ controller skin) from the door, so the
        // trigger sits a little beyond that or it could never fire.
        if (lz < -L / 2 + PLAYER_DIMS.radius + 0.3 && Math.abs(lx) < 0.6) setPhase('transit')
        break
      }
      case 'transit': {
        // Walked on past a station stop: the pot rides on.
        if (S.stop) {
          S.stop = false
          hud.stop?.(null)
        }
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
          S.retry = 0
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
          if (S.cause === 'time' && R.tutorial) {
            loseHeart()
            if (S.lives > 0) say(S.lives === 1 ? TUTORIAL.lastLife : TUTORIAL.timeout)
          }
          else audio.muffle(2, 500)
          if (m) m.f.root.visible = false
        }
        if (t > 3.9) {
          S.cut = S.lunged = S.swelled = false
          if (S.cause === 'out') goOut()
          else if (R.tutorial && S.lives > 0) {
            // Tutorial: the same wagon again, reshuffled, with the full clock.
            S.retry++
            boot()
          } else end('lost')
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
    const lastHeart = R.tutorial && S.lives === 1 && S.phase !== 'over' ? 0.14 + Math.sin(S.clock * 3.2) * 0.06 : 0
    const dark = 1 - light.power
    hud.scare({
      vignette: 0.42 + tension * 0.35 + dark * 0.2,
      blood: Math.max(S.blood, lastHeart),
      black: S.black,
      grain: 0.35 + tension * 0.4 + S.horror * 0.6,
    })
    if (S.phase === 'hunt' || S.phase === 'reveal' || S.phase === 'open' || S.phase === 'exit' || S.phase === 'spectate') S.black = Math.max(0, S.black - dt * 2)
    postfx?.setHorror(Math.max(S.horror, tension * 0.12), S.tear, S.red)
  }

  // --- Out / spectating ---------------------------------------------------------------------
  // A wrong shot outside the tutorial: this player is out for the rest of the run. With a teammate
  // still hunting they watch (run/index.js follows them); otherwise the run is over.
  function goOut() {
    S.out = true
    S.stop = false
    hud.stop?.(null)
    if (teamAlive() <= 0) return end('lost')
    onStatus?.('out')
    passengers.clear()
    dress()
    S.black = 1
    light.power = 1
    light.snap = true
    light.emergency = mood().red
    light.redPos = null
    light.strobe = 0
    audio.musicCut(4)
    setPhase('spectate')
    onOut?.()
  }
  // Spectating: keep this car dressed like the watched teammate's (same seed, same monster).
  function spectateWagon(i) {
    if (S.phase !== 'spectate' || i === S.wagon || i < 0) return
    S.wagon = i
    S.retry = 0
    passengers.clear()
    dress()
    hud.wagon(S.wagon + 1, total, isBoss())
    S.black = 1
  }

  // --- Endings ---------------------------------------------------------------------------
  // result 'won' | 'lost' | 'cashed' (stepped off at a station stop with the pot). The results
  // screen gets everything it shows (the summary).
  function end(result, { spectator = S.out, teamCashed = false } = {}) {
    const won = result === 'won'
    const cashed = result === 'cashed'
    setPhase(won || cashed ? 'won' : 'over')
    S.stop = false
    hud.stop?.(null)
    S.black = 1
    passengers.clear()
    audio.musicStop()
    if (won || cashed) audio.titleBoom()
    else audio.gameOver()
    // Reaching the engine pays the pot (not to a player who was out); otherwise what is left in it
    // is lost (a solo Revive puts this player back on with it).
    if (won && !spectator && !R.tutorial) payPot()
    const potLost = cashed ? 0 : S.pot
    // The tutorial is practice: it is not a Win. A player who was out when the team won does not
    // get the Win either. An engine clear moves the unlock chain on (PROGRESSION): the first one
    // on a difficulty in this Line opens the next goal (results screen: `unlocked`).
    let unlocked = null
    if (won && !spectator) {
      if (R.tutorial) {
        store.stat('tutorials') // a counter only: the tutorial pays nothing
        store.setTutorial('done') // the new-player guide stops offering it (saved on the server)
      } else {
        store.stat('wins')
        unlocked = store.recordClear(R.difficulty)
        if (unlocked) {
          S.earned += unlocked.coins
          S.coins.bonus += unlocked.coins
        }
      }
    }
    // The safety net's count: lost early on Normal (TRAIN.assist).
    if (result === 'lost' && !spectator && R.difficulty === 'normal' && S.wagon < TRAIN.assist.wagons) store.stat('earlyFails')
    if (R.tutorial && !won) say(TUTORIAL.lost)
    onStatus?.(result)
    const lunger = S.lunger ?? S.last
    onEnd?.({
      result,
      tutorial: R.tutorial,
      team: R.team,
      spectator,
      teamCashed, // spectating when the last teammate cashed out (results: the team's ending)
      unlocked, // PROGRESSION step this clear completed for the first time (or null)
      cause: S.cause,
      difficulty: R.difficulty,
      bay: R.bay,
      cleared: S.cleared,
      total,
      endless: R.endless,
      wagon: S.wagon + 1,
      correct: S.kills,
      wrong: S.wrongTotal,
      time: S.clock,
      coins: { ...S.coins },
      earned: S.earned,
      potLost,
      it: result === 'lost' && lunger ? lunger.ids.map((id) => BY_ID[id]).filter(Boolean) : [],
      // Revive: a solo run that ended badly, once per run (run/index.js charges the Coins).
      canRevive: result === 'lost' && !R.team && !R.tutorial && S.revives < TRAIN.revive.perRun,
      revivePrice: priceFor(TRAIN.revive), // the wagon this player fell in
    })
  }
  const win = () => end('won')
  // Spectating, and nobody of the team is hunting any more: their result is ours.
  // teamCashed: no one won, but a teammate stepped off at a station stop with the pot (still a
  // loss for this player: out players lose their own pot).
  const endSpectating = (won, teamCashed = false) => S.phase === 'spectate' && end(won ? 'won' : 'lost', { spectator: true, teamCashed: !won && teamCashed })

  // Results screen -> Revive (already paid): the wagon this player fell in, again, reshuffled.
  function revive() {
    if (S.phase !== 'over' || R.team) return false
    S.revives++
    S.out = false
    S.retry++
    S.lunger = S.last = null
    if (R.tutorial) S.lives = 1
    hud.lives(S.lives, { gained: R.tutorial })
    S.blood = S.horror = S.tear = S.red = S.trauma = 0
    onStatus?.('ready')
    audio.musicStart()
    setTimeout(() => S.phase === 'hunt' && hud.hint('Back on the train. Do not miss this time.', 3.5), 2600)
    boot()
    return true
  }

  // The scanner read a passenger (run/index.js): the Conductor comments in the tutorial.
  function scanned(monster) {
    say(monster ? TUTORIAL.scanMonster : TUTORIAL.scanHuman)
  }

  return {
    light,
    cam,
    scanned,
    scanPrice, // Coins per scanner reading in this wagon (0 in the tutorial)
    get tutorial() {
      return R.tutorial
    },
    ride,
    ctx,
    state: S,
    start,
    stop,
    update,
    shot,
    teamKill,
    teamLeft,
    spectateWagon,
    endSpectating,
    revive,
    cashOut,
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
      out: () => startAttack('out'),
      win: () => win(),
      reveal: () => alive()[0] && startReveal(alive()[0]),
      show: (len = 3) => alive()[0]?.show(len),
      window: () => openWindow(), // a reveal window now, as if the lights just came back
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

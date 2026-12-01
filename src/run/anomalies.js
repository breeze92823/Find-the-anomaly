// The anomaly framework: what gives a monster away. Each entry is data (tier,
// trigger, pick weight, the line the Index will show) plus a small behaviour
// that, every frame, adds pose targets to `out` for monster.js to apply:
//   stretch (m of neck), turn / tilt / nod (rad of extra head rotation),
//   jaw (0..1 open), face (0..1 true face), eyes (0..1 ember eyes), mouth (0..1 maw shown),
//   extra (0..1 extra arms out), lift (m above the seat), still (1 = no idle life),
//   fidget (0..1 restless small motion).
//
// Triggers:
//   tell     an episode the game schedules (rise, hold, fall); 'shy' ones pull back when watched
//   always   a trait it has all the time (some are built into its body: folded, tall)
//   blackout shows only while the lights are out
//   watch    reacts to being looked at
//   zoom     shows only when you aim (RMB / AIM) straight at it
//   audio    only heard, close by or behind your back
//
// Tiers (see TRAIN.wagons[].tiers): 1 obvious, 2 medium, 3 subtle, 4 audio.

const ease = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k))

// Shared episode timing for 'tell' anomalies. Returns 0..1 (how far into the pose);
// clears a.on when done. a: { t, rise, hold, fall, shy, seenAt, crack }.
function episode(a, m, dt, ctx, crackEvery = 0) {
  a.t += dt
  if (a.shy && m.seen && a.seenAt < 0 && a.t > a.rise * 0.6) a.seenAt = a.t
  let end = a.rise + a.hold
  if (a.seenAt > 0) end = Math.min(end, Math.max(a.seenAt + 0.45, a.rise + 0.25))
  if (a.t < a.rise) {
    if (crackEvery) {
      a.crack -= dt
      if (a.crack <= 0) {
        a.crack = crackEvery
        m.emit('crack')
      }
    }
    // Jerky: eased, in small sticky steps.
    const raw = a.t / a.rise
    return ease(Math.floor(raw * 6) / 6 + ease((raw * 6) % 1) / 6)
  }
  if (a.t < end) return 1
  const fall = a.seenAt > 0 ? Math.min(a.fall, 0.28) : a.fall
  const k = (a.t - end) / fall
  if (k >= 1) {
    a.on = false
    return 0
  }
  return 1 - ease(k)
}

export const ANOMALIES = [
  // --- Tier 1: obvious -------------------------------------------------------------------
  {
    id: 'neck',
    name: 'The Long Neck',
    tier: 1,
    trigger: 'tell',
    weight: 3,
    desc: 'Its neck stretches up far past human, the head tipping over.',
    start(a, m, r) {
      Object.assign(a, { rise: 1.1, fall: 0.7, target: 0.42 + r() * 0.18, dir: (r() < 0.5 ? -1 : 1) * (0.35 + r() * 0.25) })
    },
    update(a, m, dt, ctx, out) {
      const k = episode(a, m, dt, ctx, a.rise / 3)
      out.stretch += k * a.target
      out.tilt += k * a.dir + (k > 0.98 ? Math.sin(ctx.t * 1.3) * 0.05 : 0)
    },
  },
  {
    id: 'turn',
    name: 'The Owl',
    tier: 1,
    trigger: 'tell',
    weight: 3,
    desc: 'The head cranks round, bone by bone, much further than a neck allows.',
    start(a, m, r) {
      Object.assign(a, { rise: 0.95, fall: 0.22, target: (r() < 0.5 ? -1 : 1) * (2.5 + r() * 0.55) })
    },
    update(a, m, dt, ctx, out) {
      const k = episode(a, m, dt, ctx, a.rise / 3)
      out.turn += k * a.target
      out.tilt += k * 0.12 * Math.sign(a.target)
      out.stretch += k * 0.05
      if (!a.on) m.emit('snap')
    },
  },
  {
    id: 'eyes',
    name: 'Embers',
    tier: 1,
    trigger: 'blackout',
    beam: true, // also shows in the flashlight's beam (GEAR.flashlight)
    weight: 3,
    desc: 'When the lights die, two red eyes open in its blank face.',
    update(a, m, dt, ctx, out) {
      out.eyes = Math.max(out.eyes, ctx.dark)
    },
  },
  {
    id: 'hands',
    name: 'Too Many Hands',
    tier: 1,
    trigger: 'blackout',
    beam: true, // also shows in the flashlight's beam (GEAR.flashlight)
    weight: 2,
    desc: 'In the dark, more arms unfold from under its coat. They are gone when the lights return.',
    update(a, m, dt, ctx, out) {
      out.extra = Math.max(out.extra, ctx.dark)
    },
  },
  {
    id: 'darkface',
    name: 'The Face in the Dark',
    tier: 1,
    trigger: 'blackout',
    beam: true, // also shows in the flashlight's beam (GEAR.flashlight)
    weight: 2,
    desc: 'Lit only by the red lamp, its face is not a face.',
    update(a, m, dt, ctx, out) {
      out.face = Math.max(out.face, ctx.dark)
      out.eyes = Math.max(out.eyes, ctx.dark * 0.7)
      out.mouth = Math.max(out.mouth, ctx.dark)
      out.jaw = Math.max(out.jaw, ctx.dark * (0.35 + Math.sin(ctx.t * 2.1) * 0.1))
    },
  },
  {
    id: 'folded',
    name: 'The Folded Man',
    tier: 1,
    trigger: 'always',
    weight: 2,
    body: 'folded', // built into its body (passengers.js)
    desc: 'A leg folded up the wrong way, an arm bent back over the shoulder. It does not seem to mind.',
    update(a, m, dt, ctx, out) {
      // The head lies on its shoulder; now and then it rights itself a little with a crack.
      a.t += dt
      if (a.t > a.next) {
        a.t = 0
        a.next = 6 + Math.random() * 8
        m.emit('crack-soft')
      }
      const lift = a.t < 0.8 ? Math.sin((a.t / 0.8) * Math.PI) * 0.35 : 0
      out.tilt += -1.2 + lift
      out.nod += 0.15
    },
    start(a) {
      a.next = 4
    },
  },

  // --- Tier 2: medium ---------------------------------------------------------------------
  {
    id: 'stare',
    name: 'The Watcher',
    tier: 2,
    trigger: 'watch',
    weight: 3,
    desc: 'Turn away and it turns to watch you. Look back and it snaps away.',
    update(a, m, dt, ctx, out) {
      a.unseen = m.seen ? 0 : (a.unseen || 0) + dt
      const want = a.unseen > 3.2 ? 1 : 0
      a.k = a.k || 0
      if (want < a.k && m.seen && a.k > 0.35) m.emit('snap')
      a.k += (want - a.k) * Math.min(1, dt * (want > a.k ? 0.9 : 14))
      out.stareK = Math.max(out.stareK, a.k)
    },
  },
  {
    id: 'jaw',
    name: 'The Split Smile',
    tier: 2,
    trigger: 'tell',
    weight: 2,
    desc: 'Its blank face splits open on a mouth full of teeth, then closes as if nothing happened.',
    start(a) {
      Object.assign(a, { rise: 0.5, fall: 0.3 })
    },
    update(a, m, dt, ctx, out) {
      const k = episode(a, m, dt, ctx)
      out.mouth = Math.max(out.mouth, k)
      out.jaw = Math.max(out.jaw, k * (0.75 + Math.sin(ctx.t * 9) * 0.1))
      out.nod -= k * 0.25
    },
  },
  {
    id: 'twitch',
    name: 'The Glitch',
    tier: 2,
    trigger: 'tell',
    weight: 2,
    desc: 'It jerks and stutters like a skipping film, with a sound like knuckles cracking.',
    start(a) {
      Object.assign(a, { rise: 0.15, fall: 0.15 })
      a.hold = Math.min(a.hold, 0.9)
    },
    update(a, m, dt, ctx, out) {
      const k = episode(a, m, dt, ctx, 0.12)
      const s = Math.floor(ctx.t * 24)
      const n = (x) => (Math.sin(s * 12.9898 + x) * 43758.5453) % 1
      out.turn += k * n(1) * 0.9
      out.tilt += k * n(2) * 0.6
      out.nod += k * n(3) * 0.4
      out.armJerk = Math.max(out.armJerk, k)
    },
  },
  {
    id: 'still',
    name: 'The Statue',
    tier: 2,
    trigger: 'always',
    weight: 2,
    desc: 'The whole car sways and breathes. It does not move at all.',
    update(a, m, dt, ctx, out) {
      out.still = 1
    },
  },
  {
    id: 'float',
    name: 'The Hover',
    tier: 2,
    trigger: 'always',
    weight: 2,
    desc: 'It sits a hand above the seat. The cushion under it is not pressed down.',
    update(a, m, dt, ctx, out) {
      out.lift = Math.max(out.lift, 0.06 + Math.sin(ctx.t * 0.7) * 0.012)
    },
  },
  {
    id: 'moved',
    name: 'The Wanderer',
    tier: 2,
    trigger: 'blackout',
    weight: 2,
    desc: 'Every time the lights go out, it is sitting somewhere else. A little closer.',
    update(a, m, dt, ctx) {
      if (ctx.dark > 0.85 && !a.done) {
        a.done = true
        m.emit('move')
      }
      if (ctx.dark < 0.2) a.done = false
    },
  },

  // --- Tier 3: subtle ---------------------------------------------------------------------
  {
    id: 'freeze',
    name: 'Red Light',
    tier: 3,
    trigger: 'watch',
    weight: 2,
    desc: 'Restless while you look away. The moment you look, it freezes.',
    update(a, m, dt, ctx, out) {
      if (m.seen) out.still = 1
      else out.fidget = 1
    },
  },
  {
    id: 'smile',
    name: 'Close-Up',
    tier: 3,
    trigger: 'zoom',
    weight: 2,
    desc: 'Aim right at it and its face slowly finds a grin.',
    update(a, m, dt, ctx, out) {
      const aimed = ctx.aiming && m.aimed
      a.k = (a.k || 0) + (aimed ? dt / 1.3 : -dt * 4)
      a.k = Math.max(0, Math.min(1, a.k))
      out.mouth = Math.max(out.mouth, a.k)
      out.jaw = Math.max(out.jaw, a.k * 0.14)
      out.face = Math.max(out.face, a.k * 0.45)
      out.eyes = Math.max(out.eyes, a.k * 0.25)
    },
  },
  {
    id: 'tall',
    name: 'Too Tall',
    tier: 3,
    trigger: 'always',
    weight: 2,
    body: 'tall',
    desc: 'Something about its proportions: a little too long in the body, the neck, the arms.',
    update() {},
  },
  {
    id: 'late',
    name: 'The Echo',
    tier: 3,
    trigger: 'always',
    weight: 1,
    desc: 'It sways with the car a beat too late, as if copying the others.',
    update(a, m, dt, ctx, out) {
      out.late = 1
    },
  },

  // --- Tier 4: heard, not seen ----------------------------------------------------------------
  {
    id: 'whisper',
    name: 'The Whisperer',
    tier: 4,
    trigger: 'audio',
    weight: 2,
    desc: 'Stand close and you can hear it whispering. Nobody else can. Its head leans toward you as it does.',
    update(a, m, dt, ctx, out) {
      a.t = (a.t || 0) - dt
      if (m.dist < 2.6 && a.t <= 0) {
        a.t = 3.5 + Math.random() * 3
        a.lean = 1.6
        m.emit('murmur')
      }
      // Also seen (for players with the sound off): it leans in while it whispers.
      a.lean = Math.max(0, (a.lean || 0) - dt)
      const k = Math.min(1, a.lean) * Math.min(1, a.lean * 3)
      out.stareK = Math.max(out.stareK, k * 0.6)
      out.nod -= k * 0.15
    },
  },
  {
    id: 'cracks',
    name: 'Behind You',
    tier: 4,
    trigger: 'audio',
    weight: 2,
    desc: 'Turn your back on it and its bones crack and grind. Its head jerks with every crack.',
    update(a, m, dt, ctx, out) {
      a.t = (a.t || 0) - dt
      if (!m.seen && m.behind && m.dist < 7 && a.t <= 0) {
        a.t = 4 + Math.random() * 4
        a.jerk = 1.2
        m.emit('crack-soft')
      }
      // Also seen: the head is still settling, crooked, when you turn round.
      a.jerk = Math.max(0, (a.jerk || 0) - dt)
      out.tilt += Math.min(1, a.jerk) * 0.35
      out.turn += Math.min(1, a.jerk) * Math.sin(ctx.t * 30) * 0.08
    },
  },
]

export const BY_ID = Object.fromEntries(ANOMALIES.map((a) => [a.id, a]))

// Picks `count` different anomalies for a monster from the allowed tiers
// (weighted), avoiding the ones in `avoid` (another monster in the same car)
// when it can. rnd: seeded random.
export function pickAnomalies(tiers, count, rnd, avoid = []) {
  const pool = ANOMALIES.filter((a) => tiers.includes(a.tier))
  const pickFrom = (list) => {
    let total = 0
    for (const a of list) total += a.weight
    let x = rnd() * total
    for (const a of list) if ((x -= a.weight) <= 0) return a
    return list[list.length - 1]
  }
  const out = []
  let fresh = pool.filter((a) => !avoid.includes(a.id))
  if (fresh.length < count) fresh = pool
  while (out.length < count && fresh.length) {
    const a = pickFrom(fresh)
    out.push(a.id)
    fresh = fresh.filter((b) => b !== a && !(a.body && b.body)) // one body change at most
  }
  return out
}

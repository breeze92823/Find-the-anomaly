// The anomaly framework: what gives a monster away. A monster looks like any other rider
// until the lights come back after a blackout; then, for the wagon's short reveal window
// (TRAIN.wagons[].window, game.js), its anomalies show, and a flicker of the lights ends it.
// Each entry is data (tier, trigger, pick weight, the line the Index will show) plus:
//   show(a, m, dt, ctx, out, k)  every frame of a window, k 0..1 (snaps in, snaps out): adds pose
//                                targets to `out` for monster.js to apply
//   start(a, m, r)               a window begins (pick a direction, play its sound)
//   inDark(a, m, dt, ctx)        every frame, lights on or off (the Wanderer moves in the dark)
// Pose targets: stretch (m of neck), turn / tilt / nod (rad of extra head rotation),
//   jaw (0..1 open), face (0..1 true face), eyes (0..1 ember eyes), mouth (0..1 maw shown),
//   extra (0..1 extra arms out), lift (m above the seat), grow (0..1 too tall), stareK (0..1 head
//   on the player), armJerk (0..1), armsUp (0..1), still (1 = no idle life), late (1 = sways late).
//
// Triggers (the Index icon and the locked-card hint):
//   flash  seen in the window when the lights come back
//   dark   something happens while the lights are out, seen when they come back
//   audio  heard when the lights come back (close by or behind you), with a small visible tell
// `dark: true` kinds count for the 'darkfinds' quest.
//
// Tiers (see TRAIN.wagons[].tiers): 1 obvious, 2 medium, 3 subtle, 4 audio.

export const ANOMALIES = [
  // --- Tier 1: obvious -------------------------------------------------------------------
  {
    id: 'neck',
    name: 'The Long Neck',
    tier: 1,
    trigger: 'flash',
    weight: 3,
    desc: 'When the lights come back, its neck is stretched far past human, the head tipping over.',
    start(a, m, r) {
      a.target = 0.42 + r() * 0.18
      a.dir = (r() < 0.5 ? -1 : 1) * (0.35 + r() * 0.25)
      m.emit('crack')
    },
    show(a, m, dt, ctx, out, k) {
      out.stretch += k * a.target
      out.tilt += k * a.dir
    },
  },
  {
    id: 'turn',
    name: 'The Owl',
    tier: 1,
    trigger: 'flash',
    weight: 3,
    desc: 'When the lights come back, its head is turned all the way round, far further than a neck allows.',
    start(a, m, r) {
      a.target = (r() < 0.5 ? -1 : 1) * (2.5 + r() * 0.55)
      m.emit('snap')
    },
    show(a, m, dt, ctx, out, k) {
      out.turn += k * a.target
      out.tilt += k * 0.12 * Math.sign(a.target)
      out.stretch += k * 0.05
    },
  },
  {
    id: 'eyes',
    name: 'Embers',
    tier: 1,
    trigger: 'flash',
    dark: true,
    weight: 3,
    desc: 'For a moment after the dark, two red eyes are still burning in its blank face.',
    show(a, m, dt, ctx, out, k) {
      out.eyes = Math.max(out.eyes, k)
    },
  },
  {
    id: 'hands',
    name: 'Too Many Hands',
    tier: 1,
    trigger: 'flash',
    dark: true,
    weight: 2,
    desc: 'When the lights return, more arms are still out from under its coat. A flicker, and they are gone.',
    show(a, m, dt, ctx, out, k) {
      out.extra = Math.max(out.extra, k)
    },
  },
  {
    id: 'darkface',
    name: 'The Face in the Dark',
    tier: 1,
    trigger: 'flash',
    dark: true,
    weight: 2,
    desc: 'The lights come back on a face that is not a face.',
    show(a, m, dt, ctx, out, k) {
      out.face = Math.max(out.face, k)
      out.eyes = Math.max(out.eyes, k * 0.7)
      out.mouth = Math.max(out.mouth, k)
      out.jaw = Math.max(out.jaw, k * (0.35 + Math.sin(ctx.t * 2.1) * 0.1))
    },
  },
  {
    id: 'folded',
    name: 'The Folded Man',
    tier: 1,
    trigger: 'flash',
    weight: 2,
    desc: 'When the lights come back, its head lies flat on its shoulder, the neck bent like a broken stem.',
    start(a, m) {
      m.emit('crack-soft')
    },
    show(a, m, dt, ctx, out, k) {
      out.tilt += k * -1.25
      out.nod += k * 0.2
      out.stretch += k * 0.08
    },
  },

  // --- Tier 2: medium ---------------------------------------------------------------------
  {
    id: 'stare',
    name: 'The Watcher',
    tier: 2,
    trigger: 'flash',
    weight: 3,
    desc: 'When the lights come back, every face looks ahead. Its face is turned to you.',
    show(a, m, dt, ctx, out, k) {
      out.stareK = Math.max(out.stareK, k)
    },
  },
  {
    id: 'jaw',
    name: 'The Split Smile',
    tier: 2,
    trigger: 'flash',
    weight: 2,
    desc: 'Its blank face is split open on a mouth full of teeth, then closes as if nothing happened.',
    show(a, m, dt, ctx, out, k) {
      out.mouth = Math.max(out.mouth, k)
      out.jaw = Math.max(out.jaw, k * (0.75 + Math.sin(ctx.t * 9) * 0.1))
      out.nod -= k * 0.25
    },
  },
  {
    id: 'twitch',
    name: 'The Glitch',
    tier: 2,
    trigger: 'flash',
    weight: 2,
    desc: 'It jerks and stutters like a skipping film, with a sound like knuckles cracking.',
    start(a, m) {
      m.emit('crack')
    },
    show(a, m, dt, ctx, out, k) {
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
    trigger: 'flash',
    weight: 2,
    desc: 'When the lights come back, its head is thrown back, staring at the ceiling, frozen stiff.',
    show(a, m, dt, ctx, out, k) {
      out.nod -= k * 0.95
      if (k > 0.5) out.still = 1
    },
  },
  {
    id: 'float',
    name: 'The Hover',
    tier: 2,
    trigger: 'flash',
    weight: 2,
    desc: 'When the lights come back, it is floating above its seat. Then it settles down.',
    show(a, m, dt, ctx, out, k) {
      out.lift = Math.max(out.lift, k * 0.24)
    },
  },
  {
    id: 'moved',
    name: 'The Wanderer',
    tier: 2,
    trigger: 'dark',
    dark: true,
    weight: 2,
    desc: 'Every time the lights go out, it changes seats. A little closer. It is still looking at you when they come back.',
    inDark(a, m, dt, ctx) {
      if (ctx.dark > 0.85 && !a.done) {
        a.done = true
        m.emit('move')
      }
      if (ctx.dark < 0.2) a.done = false
    },
    show(a, m, dt, ctx, out, k) {
      out.stareK = Math.max(out.stareK, k * 0.7)
      out.nod += k * 0.3
    },
  },

  // --- Tier 3: subtle ---------------------------------------------------------------------
  {
    id: 'freeze',
    name: 'Hands Up',
    tier: 3,
    trigger: 'flash',
    weight: 2,
    desc: 'When the lights come back, its arms are up, stiff over its head. A flicker, and they are down.',
    show(a, m, dt, ctx, out, k) {
      out.armsUp = Math.max(out.armsUp, k)
    },
  },
  {
    id: 'smile',
    name: 'Close-Up',
    tier: 3,
    trigger: 'flash',
    weight: 2,
    desc: 'For a moment after the dark, its blank face wears a grin.',
    show(a, m, dt, ctx, out, k) {
      out.mouth = Math.max(out.mouth, k)
      out.jaw = Math.max(out.jaw, k * 0.14)
      out.face = Math.max(out.face, k * 0.45)
      out.eyes = Math.max(out.eyes, k * 0.25)
    },
  },
  {
    id: 'tall',
    name: 'Too Tall',
    tier: 3,
    trigger: 'flash',
    weight: 2,
    desc: 'When the lights come back, it is a little too long in the body, the neck, the arms. Then it is not.',
    show(a, m, dt, ctx, out, k) {
      out.grow = Math.max(out.grow, k)
    },
  },
  {
    id: 'late',
    name: 'The Echo',
    tier: 3,
    trigger: 'flash',
    weight: 1,
    desc: 'When the lights come back, its head hangs limp on its chest, swaying a beat behind the car.',
    show(a, m, dt, ctx, out, k) {
      out.nod += k * 0.85
      if (k > 0.5) out.late = 1
    },
  },

  // --- Tier 4: heard, not seen ----------------------------------------------------------------
  {
    id: 'whisper',
    name: 'The Whisperer',
    tier: 4,
    trigger: 'audio',
    weight: 2,
    desc: 'When the lights come back, it is whispering. Nobody else is. Its head leans toward you as it does.',
    start(a, m) {
      if (m.dist < 7) m.emit('murmur')
    },
    // Also seen (for players with the sound off): it leans in while it whispers.
    show(a, m, dt, ctx, out, k) {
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
    desc: 'When the lights come back, its bones crack and grind, loudest behind your back. Its head jerks with every crack.',
    start(a, m) {
      m.emit(m.behind || m.dist < 5 ? 'crack' : 'crack-soft')
    },
    // Also seen: the head sits crooked, jerking.
    show(a, m, dt, ctx, out, k) {
      out.tilt += k * 0.35
      out.turn += k * Math.sin(ctx.t * 30) * 0.08
    },
  },
]

export const BY_ID = Object.fromEntries(ANOMALIES.map((a) => [a.id, a]))

// Picks `count` different anomalies for a monster from the allowed tiers
// (weighted), avoiding the ones in `avoid` (another monster in the same car)
// when it can. rnd: seeded random.
// kinds (optional): only these ids (the easy first wagons, TRAIN.wagons[].kinds).
export function pickAnomalies(tiers, count, rnd, avoid = [], kinds = null) {
  const pool = ANOMALIES.filter((a) => tiers.includes(a.tier) && (!kinds || kinds.includes(a.id)))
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
    fresh = fresh.filter((b) => b !== a)
  }
  return out
}

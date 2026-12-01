// Run HUD (DOM): timer, wagon counter, hearts, the intro line, centre dot,
// reload hint, key hints for mouse players and a thumb cluster for touch; plus
// the hunt's screen layers: scare overlay (vignette, blood at the edges, the
// blackout, film grain), the wagon title card, the Coins banner, a hint line
// and the spectating bar (out: whose ride you watch, previous / next); the
// tutorial's Conductor box (portrait, name, Car n / m, typed-out lines), the
// Last Life banner, and the scanner's corner brackets while it reads someone. The
// boarding and results screens are run/screens.js. Pure view: run/index.js and
// run/game.js drive it.
import './hud.css'
import { TUTORIAL, WAGON } from '../config.js'
import { paintConductor } from './paint.js'

const HEART = '<svg viewBox="0 0 24 24" class="run-heart"><path d="M12 21s-7.5-4.6-9.6-9.1C.8 8.4 2.9 4.5 6.6 4.5c2.2 0 3.6 1.2 4.4 2.5h2c.8-1.3 2.2-2.5 4.4-2.5 3.7 0 5.8 3.9 4.2 7.4C19.5 16.4 12 21 12 21z"/></svg>'

function el(tag, cls, html = '') {
  const e = document.createElement(tag)
  e.className = cls
  e.innerHTML = html
  return e
}

export function createRunHud(actions) {
  const root = el('div', 'run-hud')

  // --- Screen layers under the HUD (scares) ---------------------------------------
  const layers = el('div', 'run-layers')
  const vig = el('div', 'run-vig')
  const blood = el('div', 'run-blood')
  const grain = document.createElement('canvas')
  grain.className = 'run-grain'
  grain.width = 160
  grain.height = 96
  const black = el('div', 'run-black')
  layers.append(vig, blood, grain, black)

  const top = el('div', 'run-top')
  const timer = el('div', 'run-timer', '1:30')
  const wagonNo = el('div', 'run-wagon', '')
  const hearts = el('div', 'run-hearts', '') // tutorial only (maxLives)
  const intro = el('div', 'run-intro', WAGON.intro.join('<br>'))
  const hint = el('div', 'run-hint', '')
  // The streak pot (TRAIN.pot): hidden while empty.
  const potEl = el('div', 'run-pot', '<small>STREAK POT</small><i class="coin"></i><b>0</b>')
  top.append(timer, wagonNo, hearts, potEl, intro, hint)
  // Station stop: cash out the pot (E / the button) or walk through the door to ride on.
  const stopEl = el(
    'div',
    'run-stop',
    `<small>STATION STOP</small>
     <p class="run-stop-pot"><i class="coin"></i><b>0</b></p>
     <button type="button" class="run-stop-cash"><kbd>E</kbd>Cash Out</button>
     <p class="run-stop-note">Or walk through the door to ride on: the pot grows <span></span> next wagon, but you lose it if the train takes you.</p>`,
  )
  stopEl.querySelector('.run-stop-cash').addEventListener('pointerdown', (e) => {
    e.preventDefault()
    e.stopPropagation()
    actions.cashOut?.()
  })
  const dot = el('div', 'run-dot')
  const reload = el('div', 'run-reload', 'RELOADING')
  const keys = el('div', 'run-keys')
  // scanner: the scanner is out (LMB/RMB hold to scan); price: Coins per reading (0 = free: the
  // tutorial, or the Polaroid's photo when `photo`); battery: the flashlight's s left (null = no
  // flashlight: no key hint, no LIGHT button).
  const keyState = { scanner: null, price: null, battery: null, photo: null }
  function paintKeys(scanner, price, battery = null, photo = false) {
    const secs = battery == null ? null : Math.ceil(battery)
    if (keyState.scanner === scanner && keyState.price === price && keyState.battery === secs && keyState.photo === photo) return
    Object.assign(keyState, { scanner, price, battery: secs, photo })
    root.classList.toggle('has-torch', secs != null)
    const mouse = scanner ? [['LMB', 'Hold: Scan'], ['RMB', 'Hold: Scan']] : [['LMB', 'Shoot'], ['RMB', 'Zoom']]
    const light = secs == null ? [] : [['L', `Light <span>${secs}s</span>`]]
    keys.innerHTML =
      [...mouse, ['F', 'Ping'], ['C', 'Crouch'], ...light, ['G', 'Emotes']].map(([k, t]) => `<div><kbd>${k}</kbd>${t}</div>`).join('') +
      `<div class="big"><kbd>Q</kbd>Scanner <span>${photo ? 'Free photo' : !price ? 'Free' : `<i class="coin"></i>${price}/scan`}</span></div>`
  }
  // The scanner's red corner brackets around the centre while it reads a passenger.
  const scanBox = el('div', 'run-scanbox', '<i></i><i></i><i></i><i></i><b></b>')
  // The tutorial's Conductor: portrait, name, Car n / m and the line being typed out.
  const cond = el('div', 'run-cond', `<span class="run-cond-face"></span><div class="run-cond-body"><div class="run-cond-head"><b>${TUTORIAL.name}</b><span class="run-cond-car"></span></div><p class="run-cond-text"></p></div>`)
  const face = paintConductor(160)
  cond.querySelector('.run-cond-face').appendChild(face)
  const condText = cond.querySelector('.run-cond-text')
  const condCar = cond.querySelector('.run-cond-car')
  // Last Life (tutorial): a dark band across the screen for a few seconds.
  const lastLife = el('div', 'run-lastlife', '<p class="tags"></p><h2>Last Life</h2><hr><p class="sub">One more mistake and the ride is over.</p>')
  const card = el('div', 'run-card', '<b></b><small></small>')
  const bank = el('div', 'run-bank', '')
  // Out: watching a teammate. Big arrow buttons (touch and mouse) and the arrow keys switch.
  const spec = el('div', 'run-spec', '<button type="button" class="prev" aria-label="Previous player">&#8249;</button><div><small>SPECTATING</small><b></b><span>You are out. Your team rides on.</span></div><button type="button" class="next" aria-label="Next player">&#8250;</button>')
  for (const [cls, dir] of [['prev', -1], ['next', 1]]) {
    spec.querySelector(`.${cls}`).addEventListener('pointerdown', (e) => {
      e.preventDefault()
      e.stopPropagation()
      actions.spectate?.(dir)
    })
  }

  // Touch: press-and-hold buttons report down/up; taps report down only.
  const touch = el('div', 'run-touch')
  const button = (cls, label, down, up) => {
    const b = el('button', `run-btn ${cls}`, label)
    b.type = 'button'
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      e.stopPropagation()
      down(b)
    })
    if (up) {
      for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, () => up(b))
    }
    return b
  }
  touch.append(
    button('fire', 'FIRE', actions.fire, actions.fireUp),
    button('aim', 'AIM', (b) => {
      b.classList.toggle('on')
      actions.aim(b.classList.contains('on'))
    }),
    button('crouch', 'CROUCH', (b) => {
      b.classList.toggle('on')
      actions.crouch(b.classList.contains('on'))
    }),
    button('ping', 'PING', actions.ping),
    button('scan', 'SCAN', actions.scan),
    button('light', 'LIGHT', actions.torch), // only with the Flashlight (.has-torch)
    button('sprint', 'RUN', (b) => {
      b.classList.toggle('on')
      actions.sprint(b.classList.contains('on'))
    }),
  )
  // The Polaroid's camera flash.
  const flashEl = el('div', 'run-flash')
  const lightBtn = touch.querySelector('.light')

  // Lobby: leave the ride without leaving the game. Top right (Boxity owns the top left); the
  // confirm card says what this player takes home (Coins earned this ride are already banked)
  // and what is lost (the streak pot, unless at a station stop where leaving cashes it out).
  const lobbyBtn = el('button', 'run-lobby', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4H5v16h5M14 8l-4 4 4 4M10 12h10"/></svg><span>Lobby</span>')
  lobbyBtn.type = 'button'
  lobbyBtn.setAttribute('aria-label', 'Back to the lobby')
  const leaveEl = el(
    'div',
    'run-leave',
    `<div class="run-leave-card" role="dialog" aria-modal="true" aria-labelledby="run-leave-title">
       <h2 id="run-leave-title">Back to the Lobby?</h2>
       <div class="run-leave-rows"></div>
       <p class="run-leave-note"></p>
       <div class="run-leave-btns">
         <button type="button" class="run-leave-cancel">Cancel</button>
         <button type="button" class="run-leave-ok">Go to Lobby</button>
       </div>
     </div>`,
  )
  const tap = (node, fn) =>
    node.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      e.stopPropagation()
      fn()
    })
  tap(lobbyBtn, () => actions.lobby?.())
  tap(leaveEl.querySelector('.run-leave-cancel'), () => closeLeave())
  tap(leaveEl.querySelector('.run-leave-ok'), () => {
    closeLeave()
    actions.leaveRun?.()
  })
  // A tap on the dark backdrop is Cancel too.
  tap(leaveEl, () => closeLeave())
  leaveEl.querySelector('.run-leave-card').addEventListener('pointerdown', (e) => e.stopPropagation())
  function closeLeave() {
    leaveEl.classList.remove('on')
  }
  const coin = (n) => `<i class="coin"></i>${n.toLocaleString()}`
  // earned: Coins this ride (already in the wallet); pot: the streak pot; cash: at a station stop
  // (leaving cashes the pot out); tutorial: pays nothing; team: teammates ride on.
  function confirmLeave({ earned = 0, pot = 0, cash = false, tutorial = false, team = false }) {
    const rows = []
    if (tutorial) {
      rows.push('<div class="row"><span>Practice ride</span><b class="dim">No Coins</b></div>')
    } else {
      rows.push(`<div class="row"><span>Coins earned this ride</span><b>${coin(earned)}</b></div>`)
      if (pot > 0 && cash) rows.push(`<div class="row"><span>Streak pot (cashed out)</span><b>+${coin(pot)}</b></div>`)
      else if (pot > 0) rows.push(`<div class="row lost"><span>Streak pot (lost)</span><b><s>${coin(pot)}</s></b></div>`)
      const total = earned + (cash ? pot : 0)
      rows.push(`<div class="row total"><span>You take home</span><b>${coin(total)}</b></div>`)
    }
    leaveEl.querySelector('.run-leave-rows').innerHTML = rows.join('')
    const note = []
    if (!tutorial && pot > 0 && !cash) note.push('Cash out at the next station stop to keep the pot.')
    if (team) note.push('Your team rides on without you.')
    note.push('The train does not stop while you decide.')
    leaveEl.querySelector('.run-leave-note').textContent = note.join(' ')
    leaveEl.classList.add('on')
  }

  root.append(layers, top, dot, reload, keys, touch, card, bank, spec, scanBox, cond, lastLife, stopEl, flashEl, lobbyBtn)
  document.body.appendChild(leaveEl) // over the boarding / results screens (z-index 40+)

  // Narrow / touch: the Station Stop panel sits under the timer stack (timer, wagon, hearts, pot),
  // measured, so it never covers the pot or the hearts whatever is showing. Wide screens: CSS.
  function placeStop() {
    if (!stopEl.classList.contains('on')) return
    if (!document.body.classList.contains('touch-ui') && window.innerWidth >= 900) {
      stopEl.style.top = ''
      return
    }
    let bottom = 0
    for (const e of [timer, wagonNo, hearts, potEl]) {
      const r = e.getBoundingClientRect()
      if (r.height > 0) bottom = Math.max(bottom, r.bottom)
    }
    if (bottom > 0) stopEl.style.top = `${Math.round(bottom + 10)}px`
  }
  window.addEventListener('resize', () => requestAnimationFrame(placeStop))
  paintKeys(false, 0)
  document.body.appendChild(root)

  // Film grain: a small noise canvas repainted ~20 times a second while visible.
  const gctx = grain.getContext('2d')
  const gimg = gctx.createImageData(grain.width, grain.height)
  let grainOn = 0
  let grainAt = 0
  function paintGrain(now) {
    if (now - grainAt < 50) return
    grainAt = now
    const d = gimg.data
    for (let i = 0; i < d.length; i += 4) {
      const v = (Math.random() * 255) | 0
      d[i] = d[i + 1] = d[i + 2] = v
      d[i + 3] = 255
    }
    gctx.putImageData(gimg, 0, 0)
  }

  const shown = { vig: -1, blood: -1, black: -1, grain: -1 }
  const setOp = (key, node, v) => {
    v = Math.round(Math.max(0, Math.min(1, v)) * 100) / 100
    if (shown[key] === v) return
    shown[key] = v
    node.style.opacity = v
  }

  let introTimer = 0
  let hintTimer = 0
  let cardTimer = 0
  let bankTimer = 0
  let lastText = ''
  let lastLifeTimer = 0

  // The Conductor's lines: one at a time, typed out, each held a while before the next.
  const talk = { lines: [], text: '', shown: 0, holdUntil: 0, timer: 0 }
  function nextLine() {
    const line = talk.lines.shift()
    if (line == null) return
    talk.text = line
    talk.shown = 0
    talk.holdUntil = 0
    condText.textContent = ''
    cond.classList.remove('pop')
    void cond.offsetWidth
    cond.classList.add('pop')
  }
  function talkTick() {
    const now = performance.now() / 1000
    if (talk.shown < talk.text.length) {
      talk.shown = Math.min(talk.text.length, talk.shown + TUTORIAL.typeSpeed * 0.04)
      condText.textContent = talk.text.slice(0, Math.floor(talk.shown))
      if (talk.shown >= talk.text.length) talk.holdUntil = now + Math.max(TUTORIAL.hold, talk.text.length * TUTORIAL.perChar)
    } else if (talk.lines.length && now >= talk.holdUntil) nextLine()
  }
  window.addEventListener('keydown', (e) => {
    if (!root.classList.contains('spectating') || root.classList.contains('ended')) return
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') actions.spectate?.(e.code === 'ArrowLeft' ? -1 : 1)
  })

  const conductor = {
    // The box is up for the whole tutorial ride (the last line stays).
    show(on) {
      cond.classList.toggle('on', on)
      clearInterval(talk.timer)
      talk.lines.length = 0
      talk.text = ''
      condText.textContent = ''
      if (on) talk.timer = setInterval(talkTick, 40)
    },
    car(n, total) {
      condCar.textContent = `Car ${n} / ${total}`
    },
    // After whatever is being said now.
    queue(lines) {
      talk.lines.push(...lines)
      if (talk.shown >= talk.text.length && performance.now() / 1000 >= talk.holdUntil) nextLine()
    },
    // Cuts in: drops the rest of the queue.
    say(line) {
      talk.lines.length = 0
      talk.lines.push(line)
      nextLine()
    },
  }

  return {
    conductor,
    confirmLeave,
    closeLeave,
    // The boarding screen is up: no Lobby button (the screen covers the car).
    boarding(on) {
      root.classList.toggle('boarding', on)
      if (on) closeLeave()
    },
    // tags: anomaly names learned this ride (shown above the title).
    lastLife(tags = []) {
      clearTimeout(lastLifeTimer)
      lastLife.querySelector('.tags').innerHTML = tags.map((t) => `<span>${t.replace(/[&<>]/g, '')}</span>`).join('<i></i>')
      lastLife.classList.remove('on')
      void lastLife.offsetWidth
      lastLife.classList.add('on')
      lastLifeTimer = setTimeout(() => lastLife.classList.remove('on'), 4200)
    },
    keys: paintKeys,
    // The LIGHT button lit while the beam is on.
    torchOn(on) {
      lightBtn.classList.toggle('on', on)
    },
    flash() {
      flashEl.classList.remove('on')
      void flashEl.offsetWidth
      flashEl.classList.add('on')
    },
    // The streak pot's Coins (0 hides it).
    pot(n) {
      potEl.classList.toggle('on', n > 0)
      potEl.querySelector('b').textContent = n.toLocaleString()
      placeStop()
    },
    // Station stop: pot = Coins to cash out, next = what the next wagon would add; null hides it.
    stop(pot, next = 0) {
      stopEl.classList.toggle('on', pot != null)
      if (pot == null) return
      stopEl.querySelector('.run-stop-pot b').textContent = pot.toLocaleString()
      stopEl.querySelector('.run-stop-note span').textContent = `+${next.toLocaleString()}`
      placeStop()
    },
    // k 0..1 while the scanner reads someone; < 0 hides the brackets.
    scanning(k) {
      scanBox.classList.toggle('on', k >= 0)
      if (k >= 0) scanBox.style.setProperty('--k', Math.min(1, k).toFixed(3))
    },
    show(on) {
      document.body.classList.toggle('in-run', on)
      if (!on) {
        for (const b of touch.querySelectorAll('.on')) b.classList.remove('on')
        card.classList.remove('on')
        root.classList.remove('ended', 'spectating', 'boarding')
        lastLife.classList.remove('on')
        scanBox.classList.remove('on')
        conductor.show(false)
        closeLeave()
      }
    },
    // Clears the intro line, hint and card at once (a scare cuts in).
    quiet() {
      clearTimeout(introTimer)
      clearTimeout(hintTimer)
      intro.classList.remove('on')
      hint.classList.remove('on')
      card.classList.remove('on')
    },
    intro(seconds = 7) {
      clearTimeout(introTimer)
      intro.classList.add('on')
      introTimer = setTimeout(() => intro.classList.remove('on'), seconds * 1000)
    },
    time(s) {
      const v = Math.max(0, Math.ceil(s))
      const text = `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`
      if (text !== lastText) {
        lastText = text
        timer.textContent = text
        timer.classList.toggle('low', v <= 15)
      }
    },
    // total: wagons in this run (Infinity = Endless); boss: the engine car.
    wagon(n, total, boss = n >= total) {
      wagonNo.textContent = boss ? 'ENGINE CAR' : total === Infinity ? `WAGON ${n} · ENDLESS` : `WAGON ${n} / ${total}`
    },
    // The run's heart count (difficulty): rebuilds the row.
    maxLives(n) {
      if (hearts.children.length !== n) hearts.innerHTML = HEART.repeat(n)
    },
    // n hearts left; `broke` animates the one just lost, `gained` the one given back.
    lives(n, { broke = false, gained = false } = {}) {
      hearts.querySelectorAll('.run-heart').forEach((h, i) => {
        h.classList.toggle('lost', i >= n)
        h.classList.remove('break', 'gain')
        if (broke && i === n) void h.getBoundingClientRect(), h.classList.add('break')
        if (gained && i === n - 1) void h.getBoundingClientRect(), h.classList.add('gain')
      })
    },
    reloading(on) {
      reload.classList.toggle('on', on)
      dot.classList.toggle('busy', on)
    },
    hint(text, seconds = 4) {
      clearTimeout(hintTimer)
      hint.textContent = text
      hint.classList.add('on')
      hintTimer = setTimeout(() => hint.classList.remove('on'), seconds * 1000)
    },
    card(title, sub = '', seconds = 3.2) {
      clearTimeout(cardTimer)
      card.querySelector('b').textContent = title
      card.querySelector('small').textContent = sub
      card.classList.remove('on')
      void card.offsetWidth
      card.classList.add('on')
      cardTimer = setTimeout(() => card.classList.remove('on'), seconds * 1000)
    },
    bank(text) {
      clearTimeout(bankTimer)
      bank.innerHTML = text
      bank.classList.remove('on')
      void bank.offsetWidth
      bank.classList.add('on')
      bankTimer = setTimeout(() => bank.classList.remove('on'), 2600)
    },
    // { vignette, blood, black, grain } each 0..1.
    scare(s) {
      setOp('vig', vig, s.vignette)
      setOp('blood', blood, s.blood)
      setOp('black', black, s.black)
      setOp('grain', grain, s.grain * 0.16)
      grainOn = s.grain
      if (grainOn > 0.01) paintGrain(performance.now())
    },
    // The run is over (results screen up): the hunt's HUD goes.
    ended(on) {
      root.classList.toggle('ended', on)
      if (on) {
        closeLeave()
        for (const b of touch.querySelectorAll('.on')) b.classList.remove('on')
        card.classList.remove('on')
      }
    },
    // Out: name = the teammate being watched (null = not spectating); many = more than one to pick.
    spectating(name, many = false) {
      root.classList.toggle('spectating', name != null)
      if (name == null) return
      spec.querySelector('b').textContent = name
      spec.classList.toggle('many', many)
      for (const b of touch.querySelectorAll('.on')) b.classList.remove('on')
    },
  }
}

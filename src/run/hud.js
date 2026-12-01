// Run HUD (DOM): timer, wagon counter, hearts, the intro line, centre dot,
// reload hint, key hints for mouse players and a thumb cluster for touch; plus
// the hunt's screen layers: scare overlay (vignette, blood at the edges, the
// blackout, film grain), the wagon title card, the Coins banner, a hint line
// and the end-of-run card. Pure view: run/index.js and run/game.js drive it.
import './hud.css'
import { TRAIN, WAGON } from '../config.js'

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
  const hearts = el('div', 'run-hearts', HEART.repeat(TRAIN.lives))
  const intro = el('div', 'run-intro', WAGON.intro.join('<br>'))
  const hint = el('div', 'run-hint', '')
  top.append(timer, wagonNo, hearts, intro, hint)
  const dot = el('div', 'run-dot')
  const reload = el('div', 'run-reload', 'RELOADING')
  const keys = el(
    'div',
    'run-keys',
    [['LMB', 'Shoot'], ['RMB', 'Zoom'], ['F', 'Ping'], ['C', 'Crouch'], ['G', 'Emotes']].map(([k, t]) => `<div><kbd>${k}</kbd>${t}</div>`).join('') +
      `<div class="big"><kbd>Q</kbd>Scanner <span><i class="coin"></i>${WAGON.scannerPrice}</span></div>`,
  )
  const card = el('div', 'run-card', '<b></b><small></small>')
  const bank = el('div', 'run-bank', '')
  const over = el('div', 'run-over', '<div class="panel"><h2></h2><p class="sub"></p><ul></ul><button type="button">Back to the station</button></div>')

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
    button('fire', 'FIRE', actions.fire),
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
    button('sprint', 'RUN', (b) => {
      b.classList.toggle('on')
      actions.sprint(b.classList.contains('on'))
    }),
  )
  root.append(layers, top, dot, reload, keys, touch, card, bank, over)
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
  let onOver = null
  over.querySelector('button').addEventListener('click', () => onOver?.())
  window.addEventListener('keydown', (e) => {
    if (onOver && (e.code === 'Enter' || e.code === 'Space')) {
      e.preventDefault()
      onOver()
    }
  })

  return {
    show(on) {
      document.body.classList.toggle('in-run', on)
      if (!on) {
        for (const b of touch.querySelectorAll('.on')) b.classList.remove('on')
        over.classList.remove('on')
        card.classList.remove('on')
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
    gameOver({ title, sub, lines }, onClose) {
      over.querySelector('h2').textContent = title
      over.querySelector('.sub').textContent = sub
      over.querySelector('ul').innerHTML = lines.map(([k, v]) => `<li><span>${k}</span><b>${v}</b></li>`).join('')
      onOver = onClose
      over.classList.add('on')
      root.classList.add('ended')
      if (document.pointerLockElement) document.exitPointerLock?.() // the button needs a free cursor
    },
    hideGameOver() {
      over.classList.remove('on')
      root.classList.remove('ended')
      onOver = null
    },
  }
}

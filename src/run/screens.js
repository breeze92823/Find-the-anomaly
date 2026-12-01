// The run's two full-screen cards (DOM), after the reference screenshots:
//
//   boarding - "Now Boarding / The Last Train": the party's passengers with their picture and
//              Loading / Ready, a bar filling as they load, a rotating tip. run/index.js shows it
//              when the party boards and starts the hunt once everyone is ready.
//   results  - the end of a run: Good / Bad Ending, wagons / correct / wrong / time, the Coins
//              earned by source, the daily challenges, a line about what got you, and
//              Ride Again (votes), Back to Station (countdown) and Revive (Coins, solo only).
//
// Pure view: run/index.js feeds it and gets the button presses back. Coins only, never premium
// currency.
import './screens.css'
import { DIFFICULTY, ECONOMY, GAME_TITLE, TRAIN } from '../config.js'
import * as store from '../store.js'

const COIN = '<i class="rs-coin" aria-hidden="true"></i>'
// The quests a ride moves forward (the station's own ones are left for the lobby).
const RIDE_QUESTS = ['wagons', 'darkfinds', 'clean', 'reach']

function el(tag, cls, html = '') {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  e.innerHTML = html
  return e
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const fmt = (n) => Math.round(n).toLocaleString('en-US')
const clock = (s) => {
  const v = Math.max(0, Math.floor(s))
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`
}
const lineName = (bay) => `Line ${(bay | 0) + 1}`
const freeCursor = () => document.pointerLockElement && document.exitPointerLock?.()

// A passenger's round picture: their Bloxity profile picture, or their initial.
function face(m) {
  const initial = esc((m.name || '?').trim().charAt(0).toUpperCase() || '?')
  const img = m.pfp ? `<img src="${esc(m.pfp)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ''
  return `<span class="bs-face${m.me ? ' me' : ''}"><b>${initial}</b>${img}</span>`
}

// --- Boarding ---------------------------------------------------------------------------------
export function createBoarding() {
  const root = el(
    'div',
    'bs',
    `<header class="bs-top"><span class="bs-line"></span><span class="bs-diff"></span></header>
     <div class="bs-glow a"></div><div class="bs-glow b"></div>
     <main class="bs-main">
       <p class="bs-kicker">Now Boarding</p>
       <h1 class="bs-title">The Last Train</h1>
       <p class="bs-sub">Find what doesn't belong.</p>
       <div class="bs-bar"><i></i></div>
       <p class="bs-wait"></p>
       <p class="bs-label">Passengers</p>
       <ul class="bs-people"></ul>
     </main>
     <p class="bs-tip"></p>`,
  )
  document.body.appendChild(root)
  const $ = (q) => root.querySelector(q)
  const bar = $('.bs-bar i')
  const people = $('.bs-people')
  const tip = $('.bs-tip')
  let tipTimer = 0
  let tipAt = 0
  let lastKey = ''

  function nextTip() {
    const tips = TRAIN.boarding.tips
    tipAt = (tipAt + 1 + Math.floor(Math.random() * (tips.length - 1))) % tips.length
    tip.classList.remove('on')
    setTimeout(() => {
      tip.textContent = tips[tipAt]
      tip.classList.add('on')
    }, 350)
  }

  return {
    get open() {
      return root.classList.contains('on')
    },
    // { bay, difficulty }
    show({ bay = 0, difficulty = 'normal' } = {}) {
      const d = DIFFICULTY[difficulty] ?? DIFFICULTY.normal
      $('.bs-line').textContent = `${lineName(bay)} · ${GAME_TITLE}`
      $('.bs-diff').textContent = d.name
      $('.bs-diff').style.color = d.color
      bar.style.transform = 'scaleX(0)'
      lastKey = ''
      people.innerHTML = ''
      tipAt = Math.floor(Math.random() * TRAIN.boarding.tips.length)
      tip.textContent = TRAIN.boarding.tips[tipAt]
      tip.classList.add('on')
      clearInterval(tipTimer)
      tipTimer = setInterval(nextTip, 4200)
      root.classList.remove('leaving')
      root.classList.add('on')
      freeCursor()
    },
    // members: [{ name, pfp, ready, me }]
    update(members) {
      const ready = members.filter((m) => m.ready).length
      const n = Math.max(1, members.length)
      bar.style.transform = `scaleX(${ready / n})`
      $('.bs-wait').innerHTML = ready >= n ? 'All aboard' : `Waiting for Passengers <b>${ready}/${n}</b>`
      const key = members.map((m) => `${m.name}|${m.pfp}|${m.ready}`).join(',')
      if (key === lastKey) return
      lastKey = key
      people.innerHTML = members
        .map((m) => `<li class="${m.ready ? 'ready' : ''}">${face(m)}<span class="bs-name">${esc(m.name)}</span><span class="bs-state">${m.ready ? 'Ready' : 'Loading'}</span></li>`)
        .join('')
    },
    hide() {
      clearInterval(tipTimer)
      root.classList.add('leaving')
      root.classList.remove('on')
    },
  }
}

// --- Results ----------------------------------------------------------------------------------
// actions: { rideAgain(), leave(), revive() -> bool (paid and revived) }
export function createResults(actions) {
  const root = el(
    'div',
    'rs',
    `<div class="rs-scroll"><div class="rs-inner">
       <p class="rs-mode"></p>
       <h1 class="rs-title"></h1>
       <p class="rs-sub"></p>
       <div class="rs-unlock" hidden></div>
       <div class="rs-stats"></div>
       <div class="rs-panels">
         <section class="rs-panel rs-earned"><h3>Coins Earned</h3><ul></ul><div class="rs-total"><span>Total</span><b></b></div></section>
         <section class="rs-panel rs-daily"><h3>Daily Challenges</h3><ul></ul><p class="rs-foot"></p></section>
       </div>
       <p class="rs-line"></p>
       <div class="rs-actions">
         <div class="rs-buttons">
           <button type="button" class="rs-btn rs-again"></button>
           <button type="button" class="rs-btn rs-leave light"></button>
         </div>
         <button type="button" class="rs-revive"><span class="rs-revive-text"><b>Revive</b><small>On the Last Wagon</small></span><span class="rs-price"></span></button>
       </div>
     </div></div>`,
  )
  document.body.appendChild(root)
  const $ = (q) => root.querySelector(q)
  const againBtn = $('.rs-again')
  const leaveBtn = $('.rs-leave')
  const reviveBtn = $('.rs-revive')
  let summary = null
  let voted = false
  let busy = false

  const tap = (btn, fn) =>
    btn.addEventListener('click', (e) => {
      e.preventDefault()
      if (root.classList.contains('on')) fn()
    })
  tap(againBtn, () => {
    if (voted) return
    voted = true
    againBtn.classList.add('voted')
    actions.rideAgain()
  })
  tap(leaveBtn, () => actions.leave())
  tap(reviveBtn, () => {
    if (busy || reviveBtn.disabled) return
    busy = true
    if (actions.revive()) api.hide()
    busy = false
  })

  function daily() {
    const quests = ECONOMY.quests.filter((q) => RIDE_QUESTS.includes(q.id))
    // Unfinished first, then finished; three at most (as on the reference).
    const list = quests.map((q) => ({ q, p: store.questProgress(q), claimed: !!store.save.quests.claimed[q.id] }))
    list.sort((a, b) => (a.p >= a.q.goal) - (b.p >= b.q.goal))
    const shown = list.slice(0, 3)
    $('.rs-daily ul').innerHTML = shown
      .map(({ q, p, claimed }) => {
        const done = p >= q.goal
        return `<li class="${done ? 'done' : ''}"><span class="rs-q">${esc(q.name)}</span>
          <span class="rs-qbar"><i style="transform:scaleX(${Math.min(1, p / q.goal)})"></i></span>
          <span class="rs-qn">${done ? (claimed ? 'Claimed' : 'Done') : `${fmt(p)}/${fmt(q.goal)}`}</span>
          <span class="rs-qr">${COIN}+${fmt(q.reward)}</span></li>`
      })
      .join('')
    const left = shown.some(({ q, p }) => p < q.goal)
    const unclaimed = shown.some(({ q, p, claimed }) => p >= q.goal && !claimed)
    $('.rs-foot').textContent = unclaimed ? 'Claim your rewards at the Daily Quests kiosk' : left ? 'Keep riding to finish them' : 'All done for today'
  }

  function reviveState() {
    const price = summary?.revivePrice ?? 0
    const show = !!summary?.canRevive && price > 0
    reviveBtn.hidden = !show
    if (!show) return
    const short = price - store.save.coins
    reviveBtn.disabled = short > 0
    $('.rs-price').innerHTML = `${COIN}${fmt(price)}`
    reviveBtn.title = short > 0 ? `You need ${fmt(short)} more Coins` : ''
    const keep = summary.potLost > 0 ? `Keep your ${fmt(summary.potLost)} pot` : 'On the Last Wagon'
    reviveBtn.querySelector('small').textContent = short > 0 ? `Need ${fmt(short)} more Coins` : keep
  }

  const api = {
    get open() {
      return root.classList.contains('on')
    },
    // summary: game.js end(); the rest of the screen state comes through setRide / setCountdown.
    show(s) {
      summary = s
      voted = false
      againBtn.classList.remove('voted')
      const cashed = s.result === 'cashed'
      const won = s.result === 'won' || cashed // cashing out at a station stop is a good ending too
      const d = DIFFICULTY[s.difficulty] ?? DIFFICULTY.normal
      root.classList.toggle('won', won)
      root.classList.toggle('lost', !won)
      // The tutorial is practice: no Coins and no daily challenges on its card.
      root.classList.toggle('tutorial', !!s.tutorial)
      $('.rs-mode').textContent = `${d.name} Mode · ${lineName(s.bay)}${s.endless ? ' · Endless' : ''}`
      const E = TRAIN.endings
      const [title, sub] = cashed ? E.cashed : won ? (s.tutorial ? E.wonTutorial : s.spectator ? E.wonTeam : E.won) : s.teamCashed ? E.cashedTeam : s.tutorial ? E.lostTutorial : s.team ? E.lostTeam : E.lost
      $('.rs-title').textContent = title
      $('.rs-sub').textContent = sub
      const stat = (k, v, cls = '') => `<div class="rs-stat ${cls}"><span>${k}</span><b>${v}</b></div>`
      $('.rs-stats').innerHTML =
        stat('Wagons', s.endless ? `${s.cleared}` : `${s.cleared} / ${s.total}`) + stat('Correct', s.correct) + stat('Wrong', s.wrong, s.wrong ? 'bad' : '') + stat('Time', clock(s.time))
      const rows = [
        ['Anomalies eliminated', s.coins.kills],
        ...(s.coins.caught ? [['Caught in the act', s.coins.caught]] : []),
        ['New anomaly discovered', s.coins.discover],
        ['Wagons cleared', s.coins.wagons],
      ]
      if (s.coins.bonus) rows.push(['Bonus', s.coins.bonus])
      if (s.coins.pot) rows.push(['Streak pot', s.coins.pot])
      $('.rs-earned ul').innerHTML =
        rows.map(([k, v]) => `<li><span>${k}</span><b>+${fmt(v)}</b></li>`).join('') +
        (s.potLost > 0 ? `<li class="rs-lost"><span>Streak pot lost</span><b>${fmt(s.potLost)}</b></li>` : '')
      $('.rs-total b').innerHTML = `${COIN}${fmt(s.earned)}`
      daily()
      // The line under the panels: what got you (its own Index description), or the way out.
      let line = ''
      if (s.tutorial) line = won ? 'Practice ride complete. No rewards on the practice train.<br>Pick Normal at a platform for the real ride.' : 'Practice ride over. No rewards on the practice train.<br>Ride Again to try it once more.'
      else if (cashed) line = `You banked the streak pot at Wagon ${s.wagon}.<br>Ride deeper next time and it grows faster.`
      else if (s.teamCashed) line = 'They banked the pot without you.<br>Stay on the hunt to get your share.'
      else if (won) line = s.spectator ? 'They made it without you.<br>Next time, look twice.' : 'The doors open on an empty platform.<br>Nobody else gets off.'
      else if (s.cause === 'out' || s.cause === 'shot') line = 'That was a person.<br>The real one was still watching.'
      else if (s.it.length) line = `You missed one.<br>${esc(s.it[0].desc)}`
      else line = 'The clock ran out.<br>It was right there.'
      $('.rs-line').innerHTML = line
      // A first engine clear on this difficulty (PROGRESSION): what it opened and its reward.
      const u = s.unlocked
      const unlockEl = $('.rs-unlock')
      unlockEl.hidden = !u
      if (u) unlockEl.innerHTML = `<small>UNLOCKED</small><b>${esc(u.opens)}</b><span>${u.reward.icon} ${esc(u.reward.name)} · ${COIN}+${fmt(u.coins)}</span>`
      reviveState()
      root.classList.add('on')
      freeCursor()
    },
    // votes / need: Ride Again (n/m); offline or solo it is (0/1) until pressed.
    setRide(votes, need) {
      againBtn.textContent = `${voted ? 'Waiting' : 'Ride Again'} (${votes}/${need})`
    },
    setCountdown(s) {
      leaveBtn.textContent = `Back to Station in ${Math.max(0, Math.ceil(s))}`
    },
    refresh() {
      if (root.classList.contains('on')) reviveState()
    },
    hide() {
      root.classList.remove('on')
    },
  }
  store.onChange(() => api.refresh())
  return api
}

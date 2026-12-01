// The lobby HUD, laid out after the reference screenshots:
//   left   - Coins panel (+ opens ways to earn coins), Upgrades, Inventory, Index, Stats
//   right  - Starter Pack (priced in Coins: nothing here costs premium currency)
//   centre - interaction prompt, toasts, party countdown banner
// plus one modal window shell that every menu renders into. The left column
// starts under Boxity's reserved toolbar + chat rectangles (bloxity.onReservedAreas).
import './hud.css'
import { DIFFICULTY, ECONOMY, PROGRESSION, TRAIN } from './config.js'
import { ANOMALIES } from './run/anomalies.js'
import * as bloxity from './bloxity.js'
import * as audio from './audio.js'
import * as store from './store.js'

const ICONS = {
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  upgrades: '<svg viewBox="0 0 24 24"><path d="M12 2 21 7v10l-9 5-9-5V7z"/><path d="m8 13 4-3 4 3M8 17l4-3 4 3"/></svg>',
  inventory: '<svg viewBox="0 0 24 24"><path d="M7 8a5 5 0 0 1 10 0v12a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1z"/><path d="M10 4V3h4v1M9 13h6v4H9zM5 12v6M19 12v6"/></svg>',
  index: '<svg viewBox="0 0 24 24"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  stats: '<svg viewBox="0 0 24 24"><path d="M5 20V12M10 20V6M15 20v-9M20 20H3"/></svg>',
  gift: '<svg viewBox="0 0 24 24"><rect x="3" y="9" width="18" height="4" rx="1"/><path d="M5 13v8h14v-8M12 9v12M12 9C9 9 6 4 9 4s3 5 3 5zM12 9c3 0 6-5 3-5s-3 5-3 5z"/></svg>',
}

const coin = '<i></i>'
const TIER_NAMES = { 1: 'Obvious', 2: 'Medium', 3: 'Subtle', 4: 'Heard' }
const TRIGGER_ICONS = { flash: '💡', dark: '🌑', tell: '🦴', always: '🧍', blackout: '🌑', watch: '👀', zoom: '🔍', audio: '👂' }
const TRIGGER_HINTS = {
  flash: 'Shows for a moment when the lights come back.',
  dark: 'Moves while the lights are out. Check when they return.',
  tell: 'It does something now and then. Keep watching.',
  always: 'Something about it is always wrong.',
  blackout: 'Only shows when the lights go out.',
  watch: 'It reacts to being looked at.',
  zoom: 'Aim straight at it.',
  audio: 'When the lights come back, listen. Then watch its head.',
}
const fmt = (n) => Math.floor(n).toLocaleString('en-US')
const el = (tag, cls, html) => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (html != null) e.innerHTML = html
  return e
}
const itemById = (id) =>
  ECONOMY.shop.find((i) => i.id === id) ||
  Object.values(PROGRESSION.steps).find((st) => st.reward.id === id)?.reward ||
  { 'conductor-hat': { name: 'Conductor Hat', icon: '🎩' }, 'conductor-coat': { name: 'Conductor Coat', icon: '🧥' }, whistle: { name: 'Whistle', icon: '📯' } }[id] || { name: id, icon: '❔' }

export function createHud({ onOpenChange, ads } = {}) {
  const root = el('div', 'hud')
  document.body.appendChild(root)

  // --- Left column ---------------------------------------------------------------
  const left = el('div', 'hud-left')
  const coins = el('div', 'hud-coins')
  coins.innerHTML = `<div class="hud-coin-icon"></div><div class="hud-coin-text"><small>Coins</small><b>0</b></div>`
  const plus = el('button', 'hud-plus', ICONS.plus)
  plus.setAttribute('aria-label', 'Earn coins')
  coins.appendChild(plus)
  left.appendChild(coins)
  const coinValue = coins.querySelector('b')
  const dots = {}
  for (const [id, labelText] of [['upgrades', 'Upgrades'], ['inventory', 'Inventory'], ['index', 'Index'], ['stats', 'Stats']]) {
    const b = el('button', 'hud-tile', `${ICONS[id]}<span>${labelText}</span><em class="hud-dot"></em>`)
    b.setAttribute('aria-label', labelText)
    b.addEventListener('click', () => open(id))
    dots[id] = b.querySelector('.hud-dot')
    left.appendChild(b)
  }
  plus.addEventListener('click', () => open('coins'))

  // --- Right: Starter Pack ----------------------------------------------------------
  const right = el('div', 'hud-right')
  const starter = el('button', 'hud-starter', `<div class="hud-ribbon">${coin}${fmt(ECONOMY.starterPack.price)}</div>${ICONS.gift}<span>Starter Pack</span>`)
  starter.addEventListener('click', () => open('starter'))
  right.appendChild(starter)

  // --- Centre ---------------------------------------------------------------------
  const prompt = el('div', 'hud-prompt')
  const promptBtn = el('button')
  prompt.appendChild(promptBtn)
  let promptAction = null
  promptBtn.addEventListener('click', () => promptAction?.())
  const party = el('div', 'hud-party', '<b></b><small></small><button type="button" class="hud-start"><span></span><i></i></button>')
  const startBtn = party.querySelector('.hud-start')
  let onStartToggle = null
  startBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    e.stopPropagation()
    onStartToggle?.()
  })
  const toasts = el('div', 'hud-toasts')
  const fadeEl = el('div', 'hud-fade')

  // --- Window shell -----------------------------------------------------------------
  const back = el('div', 'hud-win-back')
  const win = el('div', 'hud-win')
  win.innerHTML = `<header><h2></h2><div class="hud-balance">${coin}<span></span></div><button class="hud-close" aria-label="Close">✕</button></header><div class="hud-win-body"></div>`
  back.appendChild(win)
  const title = win.querySelector('h2')
  const balance = win.querySelector('.hud-balance span')
  const body = win.querySelector('.hud-win-body')
  win.querySelector('.hud-close').addEventListener('click', () => close())
  back.addEventListener('pointerdown', (e) => {
    if (e.target === back) close()
  })
  // Keep game input (look/joystick) from seeing presses inside windows and the HUD.
  for (const e of [left, right, back, prompt]) e.addEventListener('pointerdown', (ev) => ev.stopPropagation())

  root.append(left, right, prompt, party, toasts, back, fadeEl)

  // Reserved areas: the left column starts under the toolbar + chat.
  bloxity.onReservedAreas((areas) => {
    let bottom = 12
    let topCentre = 12
    for (const a of areas) {
      if (a.left < 200) bottom = Math.max(bottom, a.top + a.height)
      if (a.left < window.innerWidth / 2 && a.left + a.width > window.innerWidth / 2) topCentre = Math.max(topCentre, a.top + a.height)
    }
    const tile = parseFloat(getComputedStyle(root).getPropertyValue('--tile')) || 80
    // Never push the column off-screen on short screens: it may tuck beside the chat feed instead.
    const needed = tile * 4.9 + 40
    const top = Math.min(bottom + 8, Math.max(60, window.innerHeight - needed))
    root.style.setProperty('--reserved-bottom', `${top}px`)
    root.style.setProperty('--reserved-top-centre', `${topCentre}px`)
  })

  // --- State -> HUD -----------------------------------------------------------------
  let current = null // id of the open window
  let shown = -1
  store.onChange((s) => {
    if (shown !== s.coins) {
      if (shown >= 0 && s.coins > shown) {
        coinValue.classList.remove('bump')
        void coinValue.offsetWidth
        coinValue.classList.add('bump')
        setTimeout(() => coinValue.classList.remove('bump'), 180)
      }
      shown = s.coins
      coinValue.textContent = fmt(s.coins)
    }
    balance.textContent = fmt(s.coins)
    starter.classList.toggle('owned', s.starterPack)
    starter.querySelector('.hud-ribbon').innerHTML = s.starterPack ? 'OWNED' : `${coin}${fmt(ECONOMY.starterPack.price)}`
    dots.upgrades.classList.toggle('on', ECONOMY.upgrades.some((u) => store.upgradeLevel(u.id) < u.max && s.coins >= store.upgradeCost(u)))
    if (current) render(current)
  })

  // --- Windows ------------------------------------------------------------------------
  function open(id) {
    if (!RENDER[id]) return
    if (current !== id) audio.open()
    current = id
    render(id)
    back.classList.add('on')
    onOpenChange?.(true)
  }
  function close() {
    if (!current) return
    audio.close()
    current = null
    back.classList.remove('on')
    onOpenChange?.(false)
  }
  function render(id) {
    const r = RENDER[id]
    title.textContent = r.title
    const scroll = body.scrollTop
    body.innerHTML = ''
    r.draw(body)
    body.scrollTop = scroll
  }
  function buy(price, onOk) {
    if (!store.spend(price)) {
      audio.error()
      toast(`You need ${fmt(price - store.save.coins)} more Coins`, true)
      return
    }
    audio.purchase()
    onOk()
  }
  const button = (text, cls, fn, disabled = false) => {
    const b = el('button', `hud-btn ${cls}`, text)
    b.disabled = disabled
    b.addEventListener('click', () => {
      audio.click()
      fn()
    })
    return b
  }

  const RENDER = {
    shop: {
      title: 'Shop',
      draw(b) {
        const grid = el('div', 'hud-grid')
        for (const item of ECONOMY.shop) {
          const card = el('div', 'hud-card', `<div class="ico">${item.icon}</div><h3>${item.name}</h3><p>${item.desc}</p>`)
          if (store.owns(item.id)) {
            const on = store.save.equipped === item.id
            card.appendChild(button(on ? 'Equipped' : 'Equip', on ? 'green' : '', () => store.equip(item.id)))
          } else {
            card.appendChild(
              button(`<span class="hud-price">${coin}</span>${fmt(item.price)}`, '', () =>
                buy(item.price, () => {
                  store.grant([item.id])
                  toast(`Bought ${item.name}!`)
                }),
              ),
            )
          }
          grid.appendChild(card)
        }
        b.appendChild(grid)
      },
    },
    upgrades: {
      title: 'Upgrades',
      draw(b) {
        for (const u of ECONOMY.upgrades) {
          const lvl = store.upgradeLevel(u.id)
          const row = el('div', 'hud-row', `<div class="ico">${u.icon}</div><div class="txt"><b>${u.name}</b><small>${u.desc}</small><div class="hud-pips">${Array.from({ length: u.max }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</div></div>`)
          const act = el('div', 'act')
          if (lvl >= u.max) act.appendChild(button('MAX', 'grey', () => {}, true))
          else {
            const cost = store.upgradeCost(u)
            act.appendChild(
              button(`<span class="hud-price">${coin}</span>${fmt(cost)}`, '', () => {
                if (store.buyUpgrade(u)) {
                  audio.purchase()
                  toast(`${u.name} is now level ${lvl + 1}`)
                } else {
                  audio.error()
                  toast(`You need ${fmt(cost - store.save.coins)} more Coins`, true)
                }
              }),
            )
          }
          row.appendChild(act)
          b.appendChild(row)
        }
      },
    },
    inventory: {
      title: 'Inventory',
      draw(b) {
        if (!store.save.items.length) {
          b.appendChild(el('p', 'hud-note', 'Your bag is empty. Visit the Shop by the west wall, or claim the free chest!'))
          return
        }
        const grid = el('div', 'hud-grid')
        for (const id of store.save.items) {
          const item = itemById(id)
          const on = store.save.equipped === id
          const card = el('div', 'hud-card', `<div class="ico">${item.icon}</div><h3>${item.name}</h3>`)
          card.appendChild(button(on ? 'Equipped' : 'Equip', on ? 'green' : '', () => store.equip(id)))
          grid.appendChild(card)
        }
        b.appendChild(grid)
      },
    },
    index: {
      title: 'Anomaly Index',
      draw(b) {
        const found = store.save.index
        b.appendChild(el('p', 'hud-note', `Shoot a monster and what gave it away is written here (+${TRAIN.discoverReward} Coins the first time). Found ${found.length} / ${ANOMALIES.length}.`))
        const grid = el('div', 'hud-grid')
        ANOMALIES.forEach((a, i) => {
          const no = `#${String(i + 1).padStart(2, '0')}`
          const tier = `<span class="hud-tier t${a.tier}">${TIER_NAMES[a.tier]}</span>`
          if (found.includes(a.id)) grid.appendChild(el('div', 'hud-card', `<div class="ico">${TRIGGER_ICONS[a.trigger]}</div><h3>${no} ${a.name}</h3>${tier}<p>${a.desc}</p>`))
          else grid.appendChild(el('div', 'hud-card locked', `<div class="ico">👁</div><h3>${no} ???</h3>${tier}<p>${TRIGGER_HINTS[a.trigger]}</p>`))
        })
        b.appendChild(grid)
      },
    },
    stats: {
      title: 'Stats',
      draw(b) {
        const s = store.save.stats
        const rows = [
          ['Coins', fmt(store.save.coins)],
          ['Coins earned', fmt(s.coinsEarned)],
          ['Wins', fmt(s.wins)],
          ['Runs played', fmt(s.played)],
          ['Best wagon', `${s.bestWagon || 0} / ${TRAIN.wagons.length}`],
          ['Anomalies found', `${store.save.index.length} / ${ANOMALIES.length}`],
          ['Distance walked', `${fmt(s.walked)} m`],
          ['Jumps', fmt(s.jumps)],
          ['Platforms visited', `${s.platforms.length}/5`],
          ['Items owned', fmt(store.save.items.length)],
        ]
        b.appendChild(el('div', 'hud-stats', rows.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')))
        lineBody(b)
      },
    },
    starter: {
      title: ECONOMY.starterPack.title,
      draw(b) {
        bundle(b, ECONOMY.starterPack, 'starterPack', 'A lantern for dark carriages and a Gold Ticket to flash at the gates. One per player.')
      },
    },
    conductor: {
      title: ECONOMY.conductorBundle.title,
      draw(b) {
        bundle(b, ECONOMY.conductorBundle, 'conductorBundle', '"All aboard!" The full Conductor uniform: hat, coat and the brass whistle.')
      },
    },
    quests: {
      title: 'Daily Quests',
      draw(b) {
        b.appendChild(el('p', 'hud-note', 'New quests every day at midnight.'))
        for (const q of ECONOMY.quests) {
          const p = store.questProgress(q)
          const done = store.save.quests.claimed[q.id]
          const row = el('div', 'hud-row', `<div class="ico">${done ? '✅' : '📋'}</div><div class="txt"><b>${q.name}</b><small>${fmt(p)} / ${q.goal} · reward ${q.reward} Coins</small><div class="hud-bar"><div style="width:${(p / q.goal) * 100}%"></div></div></div>`)
          const act = el('div', 'act')
          if (done) act.appendChild(button('Claimed', 'grey', () => {}, true))
          else
            act.appendChild(
              button('Claim', p >= q.goal ? 'green' : 'grey', () => {
                if (store.claimQuest(q)) {
                  audio.coins(5)
                  toast(`+${q.reward} Coins`)
                } else audio.error()
              }, p < q.goal),
            )
          row.appendChild(act)
          b.appendChild(row)
        }
      },
    },
    chest: {
      title: 'Free Chest',
      draw(b) {
        chestBody(b)
      },
    },
    coins: {
      title: 'Earn Coins',
      draw(b) {
        b.appendChild(el('p', 'hud-note', 'Coins are earned by playing: they can never be bought.'))
        for (const [ico, name, text] of [
          ['🎁', 'Free Chest', `${ECONOMY.freeChest.coins} Coins every ${ECONOMY.freeChest.cooldown / 3600} hours, by the east wall.`],
          ['📋', 'Daily Quests', 'New quests every day, on the train and in the station.'],
          ['🚆', 'Runs', 'Every door you open banks Coins: more for time left, a clean wagon and your first clear.'],
          ['👁', 'Anomaly Index', `+${TRAIN.discoverReward} Coins for each new kind of anomaly you find.`],
        ]) {
          b.appendChild(el('div', 'hud-row', `<div class="ico">${ico}</div><div class="txt"><b>${name}</b><small>${text}</small></div>`))
        }
        chestBody(b)
      },
    },
  }

  function bundle(b, pack, flagKey, blurb) {
    const owned = store.save[flagKey]
    const wrap = el('div', 'hud-bundle')
    const items = el('div', 'items', pack.items.map((id) => `<span>${itemById(id).icon} ${itemById(id).name}</span>`).join(''))
    const side = el('div')
    side.appendChild(el('div', 'hud-big', owned ? 'OWNED' : `<span class="hud-price">${coin}</span> ${fmt(pack.price)}`))
    side.appendChild(el('p', 'hud-note', blurb))
    side.appendChild(
      owned
        ? button('Owned', 'grey', () => {}, true)
        : button('Buy with Coins', '', () =>
            buy(pack.price, () => {
              store.grant(pack.items)
              store.flag(flagKey)
              toast(`${pack.title} unlocked!`)
            }),
          ),
    )
    wrap.append(items, side)
    b.appendChild(wrap)
  }

  // The unlock chain (PROGRESSION) and the Rebirth button, under the Stats. Rebirth needs a
  // second tap within 4 s (it resets Coins, upgrades and gear).
  let rebirthArm = 0
  function lineBody(b) {
    const s = store.save.stats
    const line = store.rebirths() + 1
    const bonus = Math.round((store.rebirthBonus() - 1) * 100)
    b.appendChild(el('h3', 'hud-sub', `Line ${line}${bonus ? ` · +${bonus}% Coins forever` : ''}`))
    const steps = Object.entries(PROGRESSION.steps).map(([id, st]) => {
      const done = (s[st.stat] || 0) > 0
      const open = store.canPick(id)
      const state = done ? '✅' : open ? '🔓' : '🔒'
      return `<div><span>${state} Engine on ${DIFFICULTY[id].name}</span><b>${done ? 'Cleared' : `Opens ${st.opens}`}</b></div>`
    })
    b.appendChild(el('div', 'hud-stats hud-line', steps.join('')))
    const R = PROGRESSION.rebirth
    const can = store.canRebirth()
    const armed = can && performance.now() < rebirthArm
    b.appendChild(
      el(
        'p',
        'hud-note',
        can
          ? `Ride the Next Line: your Coins, upgrades, Flashlight, Polaroid and Lucky Clover reset, and Hard and Nightmare lock again. You keep cosmetics, rewards, the Index and your stats, and earn +${Math.round(R.bonus * 100)}% more Coins forever.`
          : `Reach the engine on Nightmare to unlock Rebirth: start a new Line with +${Math.round(R.bonus * 100)}% Coins forever.`,
      ),
    )
    b.appendChild(
      button(armed ? 'Tap again to confirm' : can ? `Rebirth: Line ${line + 1}` : 'Rebirth locked', armed ? 'red' : can ? '' : 'grey', () => {
        if (!store.canRebirth()) return
        if (performance.now() >= rebirthArm) {
          rebirthArm = performance.now() + 4000
          render('stats')
          setTimeout(() => current === 'stats' && render('stats'), 4100)
          return
        }
        rebirthArm = 0
        store.rebirth()
        audio.purchase()
        toast(`Welcome to Line ${store.rebirths() + 1}! +${Math.round((store.rebirthBonus() - 1) * 100)}% Coins forever.`)
      }, !can),
    )
  }

  let chestTimer = 0
  function chestBody(b) {
    const wait = store.chestWait()
    const box = el('div', 'hud-card')
    box.innerHTML = `<div class="ico">🎁</div><h3>Free Chest</h3>`
    if (wait > 0) {
      const h = Math.floor(wait / 3600)
      const m = Math.floor((wait % 3600) / 60)
      const s = wait % 60
      box.appendChild(el('div', 'hud-big', `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`))
      box.appendChild(button('Come back later', 'grey', () => {}, true))
      if (ads?.available()) box.appendChild(adButton('📺 Watch an ad: open now', { early: true }))
      clearTimeout(chestTimer)
      chestTimer = setTimeout(() => current && (current === 'chest' || current === 'coins') && render(current), 1000)
    } else {
      box.appendChild(el('div', 'hud-big', `+${ECONOMY.freeChest.coins}`))
      box.appendChild(
        button('Claim', 'green', () => {
          const got = store.claimChest()
          if (got) {
            audio.chest()
            setTimeout(() => audio.coins(5), 350)
            toast(`+${got} Coins`)
            api.onChestClaim?.()
          }
        }),
      )
      if (ads?.available()) box.appendChild(adButton(`📺 Watch an ad: x2 (+${ECONOMY.freeChest.coins * 2})`, { double: true }))
    }
    b.appendChild(box)
  }
  // The chest's rewarded-ad button: the reward is only paid once the ad was really watched.
  let adBusy = false
  function adButton(label, claim) {
    return button(label, 'green', async () => {
      if (adBusy) return
      adBusy = true
      try {
        if (!(await ads.show(claim.early ? 'early' : 'double'))) return toast('No reward: the ad was not finished', true)
        const got = store.claimChest(claim)
        if (!got) return
        audio.chest()
        setTimeout(() => audio.coins(5), 350)
        toast(`+${got} Coins`)
        api.onChestClaim?.()
      } finally {
        adBusy = false
        if (current === 'chest') render(current)
      }
    })
  }

  function toast(text, bad = false) {
    const t = el('div', `hud-toast${bad ? ' bad' : ''}`, text)
    toasts.appendChild(t)
    while (toasts.children.length > 3) toasts.firstChild.remove()
    setTimeout(() => t.remove(), 2700)
  }

  const api = {
    open,
    close,
    toast,
    isOpen: () => !!current,
    currentId: () => current,
    onChestClaim: null,
    setPrompt(text, action) {
      if (!text) {
        prompt.classList.remove('on')
        promptAction = null
        return
      }
      if (promptBtn.dataset.text !== text) {
        promptBtn.dataset.text = text
        promptBtn.innerHTML = `<kbd>E</kbd>${text}`
      }
      promptAction = action
      prompt.classList.add('on')
    },
    triggerPrompt() {
      promptAction?.()
    },
    // choice: { label, hint, onToggle } for the start-wagon switch (null = none).
    party(on, head = '', sub = '', choice = null) {
      party.classList.toggle('on', on)
      if (on) {
        party.querySelector('b').textContent = head
        party.querySelector('small').textContent = sub
      }
      startBtn.style.display = on && choice ? '' : 'none'
      onStartToggle = choice?.onToggle ?? null
      if (choice) {
        startBtn.querySelector('span').textContent = choice.label
        startBtn.querySelector('i').textContent = choice.hint
      }
    },
    fade(on) {
      fadeEl.classList.toggle('on', on)
    },
  }
  return api
}

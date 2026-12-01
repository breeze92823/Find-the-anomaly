// The Create Party window (after the reference): party size (1-4, "1.5x Passengers" on 3+),
// difficulty (Tutorial / Normal / Hard / Nightmare; Hard opens with an engine clear on Normal,
// Nightmare with one on Hard: PROGRESSION), Friends Only (+5% Coins per friend), Endless (opens
// with a Normal clear), an optional checkpoint
// start, Invite Friends, Cancel, Create Party, and the Auto-Cancel countdown. The Tutorial is a
// solo practice ride (DIFFICULTY.tutorial.solo): picking it sets the size to 1 and locks the rest. Also the Leave
// button shown while the player waits in a bay, and the Invite Friends list.
import './party.css'
import { DIFFICULTY, PARTY } from './config.js'
import * as bloxity from './bloxity.js'
import * as audio from './audio.js'

const el = (tag, cls, html) => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (html != null) e.innerHTML = html
  return e
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

const ICON = {
  train: '<svg viewBox="0 0 24 24"><rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M9 21l1.5-4M15 21l-1.5-4"/><circle cx="9" cy="14" r=".6"/><circle cx="15" cy="14" r=".6"/></svg>',
  person: '<svg viewBox="0 0 24 24"><circle cx="12" cy="7" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7z"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  invite: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-6.5 7-6.5s7 2.5 7 6.5M19 8v6M16 11h6"/></svg>',
}
// What each locked choice needs (DIFFICULTY[id].needs / ENDLESS.needs -> the short label).
const NEEDS_TEXT = { clearNormal: 'Clear Normal', clearHard: 'Clear Hard' }

export function createPartyUi({ root = document.body } = {}) {
  const wrap = el('div', 'pt')
  root.appendChild(wrap)
  // Game input (look drag, joystick) must not see presses on the party UI.
  wrap.addEventListener('pointerdown', (e) => e.stopPropagation())

  // --- Create Party window -----------------------------------------------------------
  const back = el('div', 'pt-back')
  const win = el('div', 'pt-win')
  back.appendChild(win)
  wrap.appendChild(back)

  // --- Leave button + invite list ----------------------------------------------------
  const leaveBtn = el('button', 'pt-leave', 'Leave')
  leaveBtn.type = 'button'
  wrap.appendChild(leaveBtn)
  let onLeave = null
  leaveBtn.addEventListener('click', () => {
    audio.click?.()
    onLeave?.()
  })

  const inviteBack = el('div', 'pt-back pt-invite-back')
  const invite = el('div', 'pt-win pt-invite')
  inviteBack.appendChild(invite)
  wrap.appendChild(inviteBack)
  inviteBack.addEventListener('pointerdown', (e) => {
    if (e.target === inviteBack) inviteBack.classList.remove('on')
  })

  let opts = null // the open window's callbacks
  let pick = { size: 1, difficulty: 'normal', friendsOnly: false, endless: false, startAt: 1 }
  let countdown = null
  let timer = 0

  const soloOnly = () => !!DIFFICULTY[pick.difficulty]?.solo
  function render() {
    const endlessOpen = opts.endlessOpen
    const soloLock = soloOnly()
    if (soloLock) {
      pick.size = 1
      pick.startAt = 1
    }
    const sizes = PARTY.sizes
      .map((n) => {
        const mul = PARTY.passengers[Math.min(n, PARTY.passengers.length) - 1] ?? 1
        const badge = mul > 1 ? `<em class="pt-badge">${mul}× Passengers</em>` : ''
        const people = `<span class="pt-people">${ICON.person.repeat(n)}</span>`
        const off = soloLock && n > 1
        return `<button type="button" class="pt-card pt-size ${pick.size === n ? 'sel' : ''} ${off ? 'dim' : ''}" data-size="${n}" ${off ? 'aria-disabled="true"' : ''}>${badge}<b>${n}</b><span class="pt-size-text">${n === 1 ? 'Player' : 'Players'}${people}</span></button>`
      })
      .join('')
    const diffs = Object.entries(DIFFICULTY)
      .map(([id, d]) => {
        const locked = !opts.canPick(id)
        const pips = [1, 2, 3].map((k) => `<i style="${k <= d.pips ? `background:${d.color}` : ''}"></i>`).join('')
        const foot = locked ? `<span class="pt-lockline"><i class="pt-pip-off"></i>${NEEDS_TEXT[d.needs] ?? 'Locked'}</span>` : `<span class="pt-pips">${pips}</span>`
        return `<button type="button" class="pt-card pt-diff ${pick.difficulty === id ? 'sel' : ''} ${locked ? 'locked' : ''}" data-diff="${id}" ${locked ? 'aria-disabled="true"' : ''}><b>${d.name}</b>${locked ? `<span class="pt-lock">${ICON.lock}</span>` : ''}${foot}</button>`
      })
      .join('')
    const solo = pick.size === 1
    const friendsOn = pick.friendsOnly && !solo
    const endlessOk = endlessOpen && pick.difficulty !== 'tutorial'
    const endless = endlessOpen
      ? `<button type="button" class="pt-card pt-set pt-endless ${endlessOk ? '' : 'dim'}" data-endless><span class="pt-set-text"><b>Endless</b><small>${pick.difficulty === 'tutorial' ? 'Not in the Tutorial' : 'The train never ends'}</small></span><span class="pt-toggle ${pick.endless && endlessOk ? 'on' : ''}">${pick.endless && endlessOk ? 'On' : 'Off'}</span></button>`
      : `<div class="pt-card pt-set locked"><span class="pt-lock round">${ICON.lock}</span><span class="pt-set-text"><b class="pt-muted">Reach the engine on Normal to unlock Endless</b></span></div>`
    const checkpoint = opts.checkpoint && !soloLock
      ? `<button type="button" class="pt-card pt-set pt-start" data-start><span class="pt-set-text"><b>Start: Wagon ${pick.startAt}</b><small>${pick.startAt === 1 ? 'From the rear car' : 'Your checkpoint'}</small></span><span class="pt-toggle on">Switch</span></button>`
      : ''
    win.innerHTML = `
      <header>
        <span class="pt-icon">${ICON.train}</span>
        <h2>Create Party</h2>
        <div class="pt-auto">Auto-Cancel in <b class="pt-count">${Math.max(0, Math.ceil(opts.cancelAt() / 1000))}</b></div>
        <button type="button" class="pt-x" aria-label="Close">✕</button>
      </header>
      <div class="pt-body">
        <h3>Party Size</h3>
        <div class="pt-row pt-sizes">${sizes}</div>
        <h3>Difficulty</h3>
        <div class="pt-row pt-diffs">${diffs}</div>
        ${soloLock ? '<p class="pt-note">The Tutorial is a solo practice ride: the Conductor shows you how to play. No rewards.</p>' : ''}
        ${endlessOpen ? '' : `<p class="pt-note">${ICON.lock}Reach the engine on Normal to unlock Hard and Endless. Then clear Hard for Nightmare.</p>`}
        <h3>Settings</h3>
        <div class="pt-row pt-sets">
          <button type="button" class="pt-card pt-set ${solo ? 'dim' : ''}" data-friends>
            <span class="pt-avatar">${ICON.person}</span>
            <span class="pt-set-text"><b>Friends Only</b><small class="pt-gold">${solo ? 'For parties of 2+' : `+${Math.round(PARTY.friendCoinBonus * 100)}% Coins Per Friend`}</small></span>
            <span class="pt-toggle ${friendsOn ? 'on' : ''}">${friendsOn ? 'On' : 'Off'}</span>
          </button>
          ${endless}
          ${checkpoint}
        </div>
      </div>
      <footer>
        <button type="button" class="pt-btn pt-inv">${ICON.invite}Invite Friends</button>
        <span class="pt-gap"></span>
        <button type="button" class="pt-btn pt-cancel">Cancel</button>
        <button type="button" class="pt-btn pt-create">Create Party</button>
      </footer>`
    countdown = win.querySelector('.pt-count')
  }

  win.addEventListener('click', (e) => {
    if (!opts) return
    const t = e.target.closest('button')
    if (!t) return
    if (t.classList.contains('pt-x') || t.classList.contains('pt-cancel')) return void opts.onCancel()
    if (t.classList.contains('pt-create')) {
      audio.click?.()
      const solo = soloOnly()
      return void opts.onCreate({
        ...pick,
        size: solo ? 1 : pick.size,
        startAt: solo ? 1 : pick.startAt,
        endless: pick.endless && opts.endlessOpen && pick.difficulty !== 'tutorial',
        friendsOnly: pick.friendsOnly && pick.size > 1 && !solo,
      })
    }
    if (t.classList.contains('pt-inv')) return void openInvites()
    if (t.dataset.size) {
      if (t.classList.contains('dim')) return void flash(t)
      pick.size = +t.dataset.size
    }
    else if (t.dataset.diff) {
      if (t.classList.contains('locked')) return void flash(t)
      pick.difficulty = t.dataset.diff
    } else if ('friends' in t.dataset) {
      if (pick.size === 1) return void flash(t)
      pick.friendsOnly = !pick.friendsOnly
    } else if ('endless' in t.dataset) {
      if (t.classList.contains('dim')) return void flash(t)
      pick.endless = !pick.endless
    } else if ('start' in t.dataset) pick.startAt = pick.startAt === 1 ? opts.checkpoint : 1
    else return
    audio.click?.()
    render()
  })
  function flash(t) {
    t.classList.remove('nope')
    void t.offsetWidth
    t.classList.add('nope')
    audio.error?.()
  }

  // --- Invite Friends ----------------------------------------------------------------
  async function openInvites() {
    audio.click?.()
    inviteBack.classList.add('on')
    invite.innerHTML = `<header><span class="pt-icon">${ICON.invite}</span><h2>Invite Friends</h2><button type="button" class="pt-x" aria-label="Close">✕</button></header><div class="pt-body pt-friends"><p class="pt-note">Loading friends…</p></div>`
    invite.querySelector('.pt-x').onclick = () => inviteBack.classList.remove('on')
    const list = invite.querySelector('.pt-friends')
    if (!bloxity.authState.user) return void (list.innerHTML = '<p class="pt-note">Sign in to Bloxity to invite your friends.</p>')
    const friends = await bloxity.getFriends()
    if (!friends.length) return void (list.innerHTML = '<p class="pt-note">No friends yet. Add friends on Bloxity, then invite them here.</p>')
    const rank = { 'in-game': 0, online: 1, away: 2 }
    friends.sort((a, b) => (rank[a.presence?.status] ?? 3) - (rank[b.presence?.status] ?? 3))
    list.innerHTML = friends
      .map((f) => {
        const status = f.presence?.status ?? 'offline'
        const pfp = /^https?:\/\//.test(f.pfp ?? '') ? `<img src="${esc(f.pfp)}" alt="">` : `<span class="pt-avatar">${ICON.person}</span>`
        return `<div class="pt-friend">${pfp}<span class="pt-set-text"><b>${esc(f.displayName || f.username || 'Friend')}</b><small class="pt-st ${esc(status)}">${esc(status.replace('-', ' '))}</small></span><button type="button" class="pt-btn pt-send" data-id="${esc(f._id ?? '')}">Invite</button></div>`
      })
      .join('')
    list.onclick = async (e) => {
      const b = e.target.closest('.pt-send')
      if (!b || b.disabled) return
      b.disabled = true
      b.textContent = '…'
      const ok = bloxity.canInvite() && (await bloxity.inviteFriend(b.dataset.id))
      b.textContent = ok ? 'Sent ✓' : 'Failed'
      if (!ok) setTimeout(() => ((b.disabled = false), (b.textContent = 'Invite')), 1500)
    }
  }

  return {
    // o: { cancelAt() ms left, canPick(difficulty), endlessOpen, checkpoint (0 = none), onCreate(pick), onCancel() }
    open(o) {
      opts = o
      if (!o.canPick(pick.difficulty)) pick.difficulty = 'normal'
      // A new player (the guide's tutorial not done or skipped) starts on the Tutorial.
      if (o.suggestTutorial) pick.difficulty = 'tutorial'
      if (!o.checkpoint) pick.startAt = 1
      render()
      back.classList.add('on')
      document.pointerLockElement && document.exitPointerLock()
      audio.open?.()
      clearInterval(timer)
      timer = setInterval(() => {
        if (countdown && opts) countdown.textContent = Math.max(0, Math.ceil(opts.cancelAt() / 1000))
      }, 250)
    },
    close() {
      if (!opts) return
      opts = null
      clearInterval(timer)
      back.classList.remove('on')
      inviteBack.classList.remove('on')
    },
    isOpen: () => !!opts,
    // The Leave button under the player while they wait in a bay (fn = null hides it).
    leaveButton(fn) {
      onLeave = fn
      leaveBtn.classList.toggle('on', !!fn)
    },
  }
}

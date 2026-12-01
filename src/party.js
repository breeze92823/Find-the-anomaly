// Parties: the lobby's platform bays, as the server runs them (backend src/party.ts). The lobby
// tells us which bay the player stands in (stand(i)); we tell the server (enterBay / leaveBay), and
// everything drawn about the bays (signs, counters, pads, the banner) comes from the room state, so
// every player in the room sees the same parties.
//
//   empty    -> the first player in becomes the leader: the Create Party window opens (deciding)
//   deciding -> Create Party: the bay is open for PARTY.depart s, others step in up to its size
//               (Friends Only: the leader's Bloxity friends only); Cancel / X / timeout frees it
//   open     -> departs: everyone in it gets `board` with one party id + seed -> onBoard(opts)
//
// Without a server (offline, or still connecting) the player's own bay runs the same flow locally,
// solo. Never throws.
import { DIFFICULTY, LOBBY, PARTY, TRAIN } from './config.js'
import { netSend, onRoom } from './net.js'
import * as bloxity from './bloxity.js'
import * as store from './store.js'

const REFUSED = {
  deciding: 'Someone is setting up a party here. Try another platform.',
  full: 'That party is full.',
  friends: "That party is Friends Only: you're not on the leader's friends list.",
  busy: 'Finish your ride first.',
}

// Hard / Nightmare / Endless open after the first Win on Normal or harder.
export const checkpointOpen = () => (store.save.stats.reached || 0) >= TRAIN.checkpoint

// onBoard(opts) the party departs; onReboard(opts) a `board` while already riding (Ride Again).
export function createParty({ hud, ui, onBoard, onReboard }) {
  let room = null
  let clockOffset = 0 // server time - local time
  const now = () => Date.now() + clockOffset

  // Offline bays (and the shape every caller reads): { phase, leader (true = me), leaderName,
  // size, count, difficulty, endless, friendsOnly, departAt, cancelAt }.
  const emptyBay = () => ({ phase: 'empty', leaderName: '', size: 1, count: 0, difficulty: 'normal', endless: false, friendsOnly: false, departAt: 0, cancelAt: 0, leader: false })
  const local = Array.from({ length: LOBBY.platforms }, emptyBay)

  let standing = -1 // bay the player stands in (from the lobby), -1 = none
  let blocked = -1 // refused / cancelled here: step out before trying again
  let joined = -1 // bay the server (or the local flow) has us in
  let leader = false
  let boarding = false
  let sawDeciding = false // the room state has shown my bay as deciding since the window opened
  let openedAt = 0

  // --- Room wiring ------------------------------------------------------------------
  onRoom((r) => {
    room = r
    joined = -1
    leader = false
    ui.close()
    for (let i = 0; i < local.length; i++) local[i] = emptyBay()
    if (!r) return
    r.onMessage('bayJoined', (m) => {
      joined = m.bay
      leader = !!m.leader
      if (joined !== standing) return void netSend('leaveBay') // stepped out meanwhile
      if (leader) openWindow()
    })
    r.onMessage('bayRefused', (m) => {
      blocked = m.bay
      hud.toast(REFUSED[m.reason] ?? 'You cannot join that party.')
    })
    r.onMessage('partyCancelled', (m) => {
      ui.close()
      joined = -1
      leader = false
      blocked = m.bay
      if (m.reason === 'timeout') hud.toast('Party cancelled: step out and back in to try again.')
    })
    r.onMessage('board', (m) => board(m))
    // A rejoin while standing in a bay: ask again.
    if (standing >= 0 && standing !== blocked) netSend('enterBay', { bay: standing })
  })
  const online = () => !!room

  // The bays as drawn: the server's state, or the local flow offline.
  function bay(i) {
    if (!online()) return local[i]
    const b = room.state?.bays?.[i]
    if (!b) return local[i]
    return b
  }
  function isMine(i) {
    return joined === i
  }

  // --- Create Party window --------------------------------------------------------
  function openWindow() {
    sawDeciding = false
    openedAt = Date.now()
    ui.open({
      cancelAt: () => (online() ? bay(joined)?.cancelAt ?? 0 : local[joined]?.cancelAt ?? 0) - now(),
      checkpoint: checkpointOpen() ? TRAIN.checkpoint : 0,
      canPick: store.canPick, // (difficulty) -> open in the unlock chain (PROGRESSION)
      endlessOpen: store.endlessOpen(),
      suggestTutorial: store.tutorialPending(),
      onCreate: (opts) => create(opts),
      onCancel: () => cancel(),
    })
  }

  async function create(opts) {
    const i = joined
    if (i < 0) return
    let friends = []
    if (opts.friendsOnly && opts.size > 1) friends = (await bloxity.getFriends()).map((f) => String(f._id ?? f.id ?? '')).filter(Boolean)
    if (joined !== i) return // stepped out while the friends list loaded
    const difficulty = store.canPick(opts.difficulty) ? opts.difficulty : 'normal'
    // The tutorial is a solo practice ride from the first car (the server enforces it too).
    const solo = !!DIFFICULTY[difficulty]?.solo
    const msg = { size: solo ? 1 : opts.size, difficulty, endless: store.endlessOpen() && opts.endless, friendsOnly: !solo && opts.friendsOnly, startAt: solo ? 1 : opts.startAt ?? 1, friends: solo ? [] : friends }
    ui.close()
    if (online()) return netSend('createParty', msg)
    // Offline: the same flow, solo.
    Object.assign(local[i], {
      phase: 'open',
      size: msg.size,
      difficulty: msg.difficulty,
      endless: msg.endless && msg.difficulty !== 'tutorial',
      friendsOnly: msg.friendsOnly,
      startAt: msg.startAt,
      cancelAt: 0,
      departAt: now() + (msg.size === 1 ? PARTY.soloDepart : PARTY.depart) * 1000,
    })
  }

  function cancel() {
    ui.close()
    if (joined < 0) return
    blocked = joined
    if (online()) netSend('cancelParty')
    else local[joined] = emptyBay()
    joined = -1
    leader = false
  }

  function enter(i) {
    if (i === blocked) return
    if (online()) return netSend('enterBay', { bay: i })
    // Offline: my own bay, me as its leader.
    local[i] = { ...emptyBay(), phase: 'deciding', leader: true, leaderName: bloxity.displayName?.() || 'Your', count: 1, cancelAt: now() + PARTY.decide * 1000 }
    joined = i
    leader = true
    openWindow()
  }

  function leave() {
    if (joined < 0) return
    ui.close()
    if (online()) netSend('leaveBay')
    else local[joined] = emptyBay()
    joined = -1
    leader = false
  }

  function board(m) {
    const reboard = boarding
    boarding = true
    ui.close()
    joined = -1
    leader = false
    ;(reboard ? onReboard : onBoard)?.({
      bay: m.bay,
      partyId: m.partyId ?? '',
      seed: m.seed | 0,
      difficulty: m.difficulty,
      endless: !!m.endless,
      startAt: m.startAt || 1,
      size: m.size || 1,
      friends: m.friends || 0,
      members: m.members ?? [],
    })
  }

  // The new-player guide's Start Tutorial: a solo practice ride right away (the server boards it;
  // offline the same board runs locally).
  function startTutorial() {
    if (boarding) return
    if (joined >= 0) leave()
    if (online()) return void netSend('startTutorial')
    board({ bay: 0, seed: 0, difficulty: 'tutorial', endless: false, startAt: 1, size: 1, friends: 0, members: [] })
  }

  return {
    bay,
    isMine,
    startTutorial,
    now,
    get joined() {
      return joined
    },
    get online() {
      return online()
    },
    // The lobby's bay detection: i = the bay the player stands in, -1 = none.
    stand(i) {
      if (i === standing || boarding) return
      if (standing >= 0 && joined === standing) leave()
      standing = i
      if (i !== blocked) blocked = -1
      if (i >= 0) enter(i)
    },
    leave() {
      if (joined >= 0) blocked = joined
      leave()
    },
    // Back in the lobby after a run.
    landed() {
      boarding = false
      standing = -1
      blocked = -1
      if (room) netSend('leaveRun')
    },
    update() {
      if (room?.state?.serverTime) clockOffset = room.state.serverTime - Date.now()
      // The deciding window must not outlive the bay (server reset it, someone else got it).
      // (`bayJoined` can arrive before the state patch that shows the bay as deciding: wait for it.)
      if (joined >= 0 && leader && ui.isOpen()) {
        if (bay(joined).phase === 'deciding') sawDeciding = true
        else if (sawDeciding || Date.now() - openedAt > 3000) ui.close()
      }
      if (online() || joined < 0) return
      // Offline timers.
      const b = local[joined]
      if (b.phase === 'deciding' && now() >= b.cancelAt) {
        ui.close()
        blocked = joined
        local[joined] = emptyBay()
        joined = -1
        hud.toast('Party cancelled: step out and back in to try again.')
      } else if (b.phase === 'open' && now() >= b.departAt) {
        const i = joined
        local[i] = emptyBay()
        board({ bay: i, seed: 0, difficulty: b.difficulty, endless: b.endless, startAt: b.startAt, size: 1, friends: 0, members: [] })
      }
    },
  }
}

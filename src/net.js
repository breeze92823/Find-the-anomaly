// Colyseus link to ../Find-the-anomaly-backend (room "world").
// A signed-in player's progress lives on the server: on join it answers with `progress` (the saved
// doc -> store.hydrate), `noProgress` (new account: keep the current state and save it) or
// `serverError` (the save could not be read: never overwrite it). From then on store.snapshot()
// is sent as `saveProgress` whenever it changed, at most every NET.saveEvery s, and when the tab
// hides or closes. Both answers carry `serverTime`, which runs the chest cooldown / quest day.
// Nothing is saved in the browser: the server is the only save. Guests (not signed in to Bloxity)
// and everyone while no server is reachable play on in-memory progress that lasts the page. A guest
// who signs in to a NEW account brings that progress along; an account that has a save loads it
// instead. Signing out starts a fresh guest state.
// The server also sends `leaderboard` { boards: { coins|wins|wagon|found: [{ name, value }] },
// ranks } for the lobby's wall screen. A second live session on the same account evicts the first
// (`replaced`, then the room closes): the evicted tab never rejoins on its own.
// Never throws and never blocks play: without a server the game runs on in-memory progress.
import { Client } from '@colyseus/sdk'
import { DEV_MODE, NET, SERVER_URL } from './config.js'
import { hydrate, onDirty, setClock, snapshot } from './store.js'
import { authState, canResolveServer, getPfp, launchRoomId, locateRoom, partyJoined, resolveServerEndpoint, subscribeAuth, updateRoom } from './bloxity.js'

// settled: the save this session plays on is known (loaded, a new account, or no server to ask):
// the new-player guide waits for it so a returning player is never offered the tutorial.
export const net = { room: null, connected: false, hydrated: false, settled: false }

// --- Identity ---------------------------------------------------------------------
// Signed-in players use their Bloxity id; everyone else a per-browser guest id (never saved on
// the server). Only this id is kept in the browser, never progress. Dev mode (no SDK) plays as a per-browser dev id so a local server with Mongo keeps
// its progress.
function storedId(key, make) {
  try {
    let id = localStorage.getItem(key)
    if (!id) localStorage.setItem(key, (id = make()))
    return id
  } catch {
    return make()
  }
}
const rand = () => Math.random().toString(36).slice(2, 8)
const GUEST = storedId('fta.guest', () => `guest-${rand()}`)
const DEV = DEV_MODE ? storedId('fta.dev', () => `dev-${rand()}`) : ''

function identity() {
  if (DEV) return { userId: DEV, username: `Dev ${DEV.slice(4)}` }
  const u = authState.user
  const id = u && (u._id || u.id || u.userId || u.uid)
  if (!id) return { userId: GUEST, username: authState.guest?.displayName || authState.guest?.username || 'Guest' }
  return { userId: String(id), username: String(u.displayName || u.username || u.name || 'Player') }
}
const isGuestId = (id) => id.startsWith('guest-')

export const hasServer = () => !!(SERVER_URL || canResolveServer())

// --- Saving -----------------------------------------------------------------------
let lastSaved = ''
let savedAt = 0
let sentId = ''
let loadedId = ''
let queued = 0

function send(type, payload) {
  try {
    net.room?.send(type, payload)
  } catch (err) {
    console.warn('[net] send failed', type, err)
  }
}

function serverSave() {
  if (!net.connected || !net.hydrated || isGuestId(sentId)) return
  const snap = JSON.stringify(snapshot())
  if (snap === lastSaved) return
  lastSaved = snap
  send('saveProgress', JSON.parse(snap))
}
// Saves where the current identity's progress lives. Nothing until auth has settled (who is
// playing decides where).
export function saveNow() {
  clearTimeout(queued)
  queued = 0
  savedAt = performance.now()
  if (hasServer() && !authState.ready) return
  serverSave() // guests and no-server play have nowhere to save to: their progress lasts the page
}

// store.js calls this after every change: save soon, but not more often than NET.saveEvery.
function queueSave() {
  if (queued) return
  const wait = Math.max(250, NET.saveEvery * 1000 - (performance.now() - savedAt))
  queued = setTimeout(saveNow, wait)
}

// --- Connection -------------------------------------------------------------------
let onLeaderboard = () => {}
let onReplaced = () => {}
let replaced = false // the account signed in elsewhere: stay out, or the two tabs would evict each other forever
// Multiplayer layers (party.js, remotes.js) hear about every room change: fn(room) on join, fn(null)
// when it closes. joinExtras() adds fields to the join options (avatar, pose).
const roomListeners = new Set()
export function onRoom(fn) {
  roomListeners.add(fn)
  if (net.room) fn(net.room)
  return () => roomListeners.delete(fn)
}
let joinExtras = () => ({})
export const setJoinExtras = (fn) => (joinExtras = fn)
const emitRoom = (room) => {
  for (const fn of roomListeners) {
    try {
      fn(room)
    } catch (err) {
      console.warn('[net] room listener failed', err)
    }
  }
}
export const netSend = (type, payload) => send(type, payload)
function attach(room) {
  net.room = room
  net.connected = true
  emitRoom(room)
  room.onMessage('progress', (doc) => {
    net.hydrated = true
    net.settled = true
    lastSaved = ''
    setClock(doc?.serverTime)
    // A reconnect under the same identity: this tab is newer than the save, so push it instead.
    if (loadedId === sentId || !doc) return saveNow()
    loadedId = sentId
    hydrate(doc)
    saveNow()
  })
  room.onMessage('noProgress', (msg) => {
    net.hydrated = true
    net.settled = true
    setClock(msg?.serverTime)
    loadedId = sentId
    lastSaved = ''
    saveNow()
  })
  room.onMessage('serverError', () => {
    net.hydrated = false
    net.settled = true
    console.warn('[net] server could not read the saved progress; saving is off for this session')
  })
  room.onMessage('leaderboard', (data) => onLeaderboard(data))
  room.onMessage('replaced', () => {
    replaced = true
    onReplaced()
  })
  room.onLeave(() => {
    if (net.room !== room) return
    net.room = null
    net.connected = false
    net.hydrated = false
    updateRoom('')
    emitRoom(null)
    if (!replaced) setTimeout(connect, NET.rejoin * 1000)
  })
}

// A friend invite / Open Rooms "Join" opens the game with ?roomId=: the first join goes to that room
// (when it is still there and has a seat), else matchmaking as usual.
let launchId = launchRoomId()
async function joinAnyRoom(options) {
  const invite = launchId
  launchId = ''
  if (invite && !SERVER_URL) {
    try {
      const at = await locateRoom(invite)
      if (at) return { room: await new Client(at.endpoint).joinById(at.roomId, options), relay: at.relayRoomId }
    } catch (err) {
      console.info('[net] the invited room is gone or full; matchmaking instead', err?.message ?? err)
    }
  }
  if (SERVER_URL) return { room: await new Client(SERVER_URL).joinOrCreate('world', options), relay: '' }
  const { endpoint, relayRoomId } = await resolveServerEndpoint(/^(guest|dev)-/.test(options.userId) ? undefined : options.userId)
  return { room: await new Client(endpoint).joinOrCreate('world', options), relay: relayRoomId }
}

let connecting = false
let retryIn = NET.retry
async function connect() {
  if (!hasServer() || connecting || net.connected) return
  connecting = true
  try {
    const id = identity()
    sentId = id.userId
    const { room, relay } = await joinAnyRoom({ ...joinExtras(), ...id, pfp: getPfp() })
    retryIn = NET.retry
    attach(room)
    const reported = relay ? `${relay}~${room.roomId}` : room.roomId
    updateRoom(reported)
    partyJoined(reported) // a Boxity party launch: every member reports the room they landed in
  } catch (err) {
    console.info(`[net] could not reach the server (retrying in ${retryIn}s); playing without saving`, err?.message ?? err)
    net.settled = true
    setTimeout(connect, retryIn * 1000)
    retryIn = Math.min(retryIn * 2, NET.retryMax)
  } finally {
    connecting = false
  }
}

// setLeaderboard(data): the lobby wall screen's boards. replaced(): this account was opened in
// another tab, which now owns the save (this one stops saving and does not rejoin).
export function initNet({ setLeaderboard, replaced: onReplacedFn } = {}) {
  if (setLeaderboard) onLeaderboard = setLeaderboard
  if (onReplacedFn) onReplaced = onReplacedFn
  onDirty(queueSave)
  window.addEventListener('pagehide', saveNow)
  document.addEventListener('visibilitychange', () => document.hidden && saveNow())
  if (!hasServer()) {
    net.settled = true
    return console.info('[net] no server configured; progress lasts this page')
  }
  subscribeAuth((s) => {
    if (!s.ready) return
    if (!net.connected) return void connect()
    const id = identity()
    if (id.userId === sentId) return send('identify', { username: id.username, pfp: getPfp() })
    // Save under the OLD identity before switching (auth has already moved on).
    serverSave()
    net.hydrated = false
    // Signed out: a fresh guest state (the account's progress stays on the server).
    if (isGuestId(id.userId)) hydrate(null)
    sentId = id.userId
    send('identify', { ...id, pfp: getPfp() })
  })
}

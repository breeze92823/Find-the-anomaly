// The player's save: coins, owned items, upgrade levels, quest progress and stats. Everything is
// bought with Coins. Where it lives is net.js's job: a signed-in player's save is on the game
// server (../Find-the-anomaly-backend, `PlayerDoc`); guests and offline play keep it in this
// browser. This module only holds the state, tells net.js when it changed (onDirty) and takes a
// loaded one (hydrate).
import { DIFFICULTY, ECONOMY, ENDLESS, PROGRESSION } from './config.js'

// The server's clock (net.js sets the offset from `serverTime`): the free chest cooldown and the
// quest day run on it, so changing the device clock gains nothing.
let clockOffset = 0
export const now = () => Date.now() + clockOffset
export function setClock(serverTime) {
  if (typeof serverTime === 'number' && Number.isFinite(serverTime)) clockOffset = serverTime - Date.now()
}
const today = () => new Date(now()).toISOString().slice(0, 10)

function fresh() {
  return {
    coins: ECONOMY.startCoins,
    items: [],
    equipped: null,
    upgrades: {},
    chestAt: 0, // ms of the last free chest claim
    quests: { day: today(), progress: {}, claimed: {} },
    stats: { walked: 0, jumps: 0, coinsEarned: 0, played: 0, wins: 0, platforms: [] },
    starterPack: false,
    conductorBundle: false,
    index: [], // anomaly ids found (run/anomalies.js)
    cleared: [], // wagon numbers cleared at least once (first-clear bonus)
    tutorial: '', // the new-player guide: '' = offer the tutorial, 'done' = finished it, 'skipped'
  }
}

// `save` is exported and read everywhere, so it is replaced in place, never reassigned.
export const save = fresh()

// The keys the server stores (backend PlayerDoc): what snapshot() sends and hydrate() takes.
const KEYS = Object.keys(fresh())
export const snapshot = () => JSON.parse(JSON.stringify(save))
// Loads a saved doc (the server's, or this browser's); null / junk starts over. Unknown keys are ignored.
export function hydrate(raw) {
  const base = fresh()
  const src = raw && typeof raw === 'object' ? raw : {}
  for (const k of KEYS) delete save[k]
  Object.assign(save, base)
  for (const k of KEYS) if (src[k] !== undefined) save[k] = src[k]
  save.stats = { ...base.stats, ...src.stats }
  save.quests = { ...base.quests, ...src.quests }
  if (save.quests.day !== today()) save.quests = { day: today(), progress: {}, claimed: {} }
  // Saves from before the unlock chain: any win used to open Hard / Nightmare / Endless; keep
  // what those players already had (a Normal clear: Hard and Endless).
  if (save.stats.clearNormal == null && !(save.stats.rebirths > 0) && save.stats.wins > 0) save.stats.clearNormal = 1
  for (const fn of listeners) fn(save)
}

const listeners = new Set()
export function onChange(fn) {
  listeners.add(fn)
  fn(save)
  return () => listeners.delete(fn)
}

// net.js: called (after every change) so it can queue a save.
let dirty = () => {}
export const onDirty = (fn) => (dirty = fn)
function commit() {
  for (const fn of listeners) fn(save)
  dirty()
}

export function addCoins(n) {
  save.coins += n
  if (n > 0) save.stats.coinsEarned += n
  commit()
}

// Spends coins; false (and nothing changes) if the player can't afford it.
export function spend(n) {
  if (save.coins < n) return false
  save.coins -= n
  commit()
  return true
}

export const owns = (id) => save.items.includes(id)
export function grant(ids) {
  for (const id of ids) if (!owns(id)) save.items.push(id)
  commit()
}
export function equip(id) {
  save.equipped = save.equipped === id ? null : id
  commit()
}

export const upgradeLevel = (id) => save.upgrades[id] || 0
export function upgradeCost(u) {
  return Math.round(u.base * Math.pow(u.step, upgradeLevel(u.id)))
}
export function buyUpgrade(u) {
  if (upgradeLevel(u.id) >= u.max) return false
  if (!spend(upgradeCost(u))) return false
  save.upgrades[u.id] = upgradeLevel(u.id) + 1
  commit()
  return true
}

// Stats: add to a counter, or keep the best value seen.
export function stat(key, n = 1) {
  save.stats[key] = (save.stats[key] || 0) + n
  commit()
}
export function setStat(key, value) {
  if ((save.stats[key] || 0) === value) return
  save.stats[key] = value
  commit()
}
export function best(key, value) {
  if (value <= (save.stats[key] || 0)) return false
  save.stats[key] = value
  commit()
  return true
}

// --- The unlock chain and rebirth (PROGRESSION) -------------------------------------------
const opened = (needs) => !needs || (save.stats[needs] || 0) >= 1
export const canPick = (difficulty) => opened(DIFFICULTY[difficulty]?.needs)
export const endlessOpen = () => opened(ENDLESS.needs)
export const rebirths = () => save.stats.rebirths || 0
export const rebirthBonus = () => 1 + rebirths() * PROGRESSION.rebirth.bonus
export const canRebirth = () => opened(PROGRESSION.rebirth.needs)
// An engine clear on `difficulty` (game.js). The first one in this Line pays the step's Coins and
// grants its reward item; returns that step (what it opened) or null.
export function recordClear(difficulty) {
  const step = PROGRESSION.steps[difficulty]
  if (!step) return null
  const first = !(save.stats[step.stat] > 0)
  save.stats[step.stat] = (save.stats[step.stat] || 0) + 1
  if (!first) {
    commit()
    return null
  }
  if (!owns(step.reward.id)) save.items.push(step.reward.id)
  addCoins(step.coins) // commits
  return step
}
// The Next Line: back to the start with a permanent Coin bonus.
export function rebirth() {
  if (!canRebirth()) return false
  const R = PROGRESSION.rebirth
  save.coins = ECONOMY.startCoins
  save.upgrades = {}
  save.items = save.items.filter((id) => !R.resetItems.includes(id))
  if (R.resetItems.includes(save.equipped)) save.equipped = null
  for (const k of R.resetStats) save.stats[k] = 0
  save.stats.rebirths = rebirths() + 1
  commit()
  return true
}

// The new-player guide (guide.js): offered while the player has neither finished nor skipped the
// tutorial, and has never ridden a real train (accounts from before the guide have).
export const tutorialPending = () => !save.tutorial && !(save.stats.played > 0) && !(save.stats.tutorials > 0)
// 'done' | 'skipped'; finishing it later turns a skip into 'done', nothing undoes 'done'.
export function setTutorial(state) {
  if (save.tutorial === 'done' || save.tutorial === state) return
  save.tutorial = state
  commit()
}

export function flag(key, value = true) {
  save[key] = value
  commit()
}

// Free chest: seconds left until it can be claimed again (0 = ready).
export function chestWait() {
  const ms = save.chestAt + ECONOMY.freeChest.cooldown * 1000 - now()
  return Math.max(0, Math.ceil(ms / 1000))
}
// opts.early: a watched ad opens the chest before its cooldown ends; opts.double: a watched ad pays it twice.
export function claimChest({ early = false, double = false } = {}) {
  if (chestWait() > 0 && !early) return 0
  save.chestAt = now()
  const coins = ECONOMY.freeChest.coins * (double ? 2 : 1)
  addCoins(coins)
  return coins
}

// Quests + stats.
export function questProgress(q) {
  if (q.id === 'visit') return save.quests.progress.visit?.length || 0
  return Math.min(q.goal, save.quests.progress[q.id] || 0)
}
export function track(id, amount = 1) {
  if (id === 'walk') save.stats.walked += amount
  if (id === 'jump') save.stats.jumps += amount
  save.quests.progress[id] = (save.quests.progress[id] || 0) + amount
  if (id !== 'walk' || Math.floor(save.stats.walked) % 10 === 0) commit()
}
// Quests that count the best value reached (e.g. the furthest wagon today).
export function trackMax(id, value) {
  if (value <= (save.quests.progress[id] || 0)) return
  save.quests.progress[id] = value
  commit()
}

// The Anomaly Index: true the first time an anomaly kind is found.
export function discover(id) {
  if (save.index.includes(id)) return false
  save.index.push(id)
  commit()
  return true
}
// True the first time wagon n (1-based) is cleared.
export function firstClear(n) {
  if (save.cleared.includes(n)) return false
  save.cleared.push(n)
  commit()
  return true
}
export function visitPlatform(n) {
  const list = (save.quests.progress.visit ||= [])
  if (!list.includes(n)) list.push(n)
  if (!save.stats.platforms.includes(n)) save.stats.platforms.push(n)
  commit()
}
export function claimQuest(q) {
  if (save.quests.claimed[q.id] || questProgress(q) < q.goal) return false
  save.quests.claimed[q.id] = true
  addCoins(q.reward)
  return true
}
export const questReady = () => ECONOMY.quests.some((q) => !save.quests.claimed[q.id] && questProgress(q) >= q.goal)

// The player's save: coins, owned items, upgrade levels, quest progress and
// stats, kept in localStorage (no server yet). Everything is bought with Coins.
import { ECONOMY } from './config.js'

const today = () => new Date().toISOString().slice(0, 10)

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
  }
}

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(ECONOMY.storageKey))
    if (raw && typeof raw === 'object') {
      const base = fresh()
      return { ...base, ...raw, stats: { ...base.stats, ...raw.stats }, quests: { ...base.quests, ...raw.quests } }
    }
  } catch {
    // Blocked or corrupt storage: start over.
  }
  return fresh()
}

export const save = load()
if (save.quests.day !== today()) save.quests = { day: today(), progress: {}, claimed: {} }

const listeners = new Set()
export function onChange(fn) {
  listeners.add(fn)
  fn(save)
  return () => listeners.delete(fn)
}

let pending = 0
function commit() {
  for (const fn of listeners) fn(save)
  clearTimeout(pending)
  pending = setTimeout(() => {
    try {
      localStorage.setItem(ECONOMY.storageKey, JSON.stringify(save))
    } catch {
      // Storage blocked: this session only.
    }
  }, 250)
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

export function flag(key, value = true) {
  save[key] = value
  commit()
}

// Free chest: seconds left until it can be claimed again (0 = ready).
export function chestWait() {
  const ms = save.chestAt + ECONOMY.freeChest.cooldown * 1000 - Date.now()
  return Math.max(0, Math.ceil(ms / 1000))
}
export function claimChest() {
  if (chestWait() > 0) return 0
  save.chestAt = Date.now()
  addCoins(ECONOMY.freeChest.coins)
  return ECONOMY.freeChest.coins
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
  if (id === 'jump' || Math.floor(save.stats.walked) % 10 === 0) commit()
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

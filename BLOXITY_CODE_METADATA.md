---
canDie: false
hasScore: true
rewards: true
badges: true
notApplicable:
  gameStore: Nothing is sold for Gems. Every shop item and upgrade is bought with in-game Coins.
---

# Boxity integration decisions

- **canDie: false.** A lost life in the hunt sends the player to spectate their team; there is no respawn countdown for Boxity's death screen to cover.
- **hasScore: true.** Boards (declared in `src/config.js` `BOARDS`, submitted by the server from the saved progress, backend `src/boxity/boards.ts`): `wins`, `wagon` (best wagon), `found` (anomalies), `coins` (earned, weekly).
- **rewards: true.** One rewarded ad, `free-chest`: at the Free Chest, watching it opens the chest before the 4 h cooldown ends, or doubles a chest that is ready. Pays Coins only.
- **badges: true.** 10 badges (emoji icons) awarded by the server from its own counters (`src/boxity/badges.ts` in the backend).
- **Stats** ("Only in this game"): Wins, Best Wagon, Anomalies Found, Coins Earned, reported every 60 s.
- **Screen ads.** Declared screens: `panel`, `lobby`, `gameplay`. Gameplay banners are off.
- **Emotes, overhead chat bubbles, Play with friends, parties, Open Rooms:** supported (room reporter in the backend, `registerFeature('emotes' | 'play_with_friends')`).

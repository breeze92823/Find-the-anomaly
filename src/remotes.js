// Other real players (the room roster, backend PlayerState): sends this player's pose and look,
// and draws everyone else with their Bloxity avatar, a name tag and the procedural animator.
//
// Who is drawn where:
//   this player in the lobby -> everyone else in the lobby (scene "lobby"), in the lobby scene
//   this player on a run     -> only their own party (same `party` id) on the same wagon, in the
//                               run's scene. Other parties' riders are never drawn.
// Poses are feet positions in the scene the sender is in (the wagon scene is at WAGON.origin, so its
// coordinates never overlap the lobby's). Never throws; with no room it draws nobody.
import { Group, Vector3 } from 'three'
import { PARTY } from './config.js'
import { netSend, onRoom, setJoinExtras } from './net.js'
import * as bloxity from './bloxity.js'
import { label } from './propkit.js'
import { buildDefaultCharacter, loadBaseCharacter } from './avatar/character.js'
import { applyProportions, attachEquippedAccessories } from './avatar/loader.js'
import { disposeAnimator, makeAnimator } from './avatar/animator.js'
import { EmotePlayer, emoteById, loadEmotes } from './avatar/emotes.js'

// The look sent to the others: equipped cosmetics, skin texture, body proportions (one JSON string).
function myLook() {
  if (!bloxity.authState.user) return ''
  try {
    const look = { e: bloxity.getEquippedAvatar(), s: bloxity.getSkinTextureUrl(), p: bloxity.getProportions() }
    return look.e || look.s || look.p ? JSON.stringify(look) : ''
  } catch {
    return ''
  }
}

export function createRemotes({ lobbyScene, runScene, player, run }) {
  const lobbyGroup = new Group()
  const runGroup = new Group()
  lobbyScene.add(lobbyGroup)
  runScene.add(runGroup)

  let room = null
  const others = new Map() // sessionId -> remote
  let party = '' // this player's party while on a run ('' = lobby)
  let realLooks = 0 // remotes drawn with real cosmetics (capped: PARTY.maxAvatars)

  setJoinExtras(() => ({ avatar: myLook(), pose: pose() }))
  onRoom((r) => {
    if (r && r !== room) r.onMessage('emote', (m) => playRemoteEmote(m?.from, m?.id))
    room = r
    reported.clear()
    if (r) r._joinedAt = performance.now()
    lastLook = myLook()
    if (!r) for (const sid of [...others.keys()]) drop(sid)
  })

  // A Boxity emote another player picked (relayed by the server): the catalogue clip plays on their rig.
  async function playRemoteEmote(sid, id) {
    try {
      if (typeof id !== 'string' || !sid) return
      if (!emoteById(id)) await loadEmotes(bloxity.apiUrl())
      const e = emoteById(id)
      const r = others.get(sid)
      if (!e || !r || !r.emotes.play(id)) return
      r.emoteUntil = performance.now() + (e.clip?.loop ? 4000 : Math.max(1, Math.min(6, e.clip?.len ?? 2)) * 1000)
    } catch {
      // Cosmetic.
    }
  }

  // --- Sending -----------------------------------------------------------------------
  function pose() {
    const p = player.position
    return { x: p.x, y: p.y, z: p.z, yaw: player.facing, speed: Math.hypot(player.velocity.x, player.velocity.z), air: !player.grounded }
  }
  let sendIn = 0
  let sent = ''
  let lastLook = ''
  function sendPose(dt) {
    sendIn -= dt
    if (sendIn > 0) return
    sendIn = PARTY.poseEvery
    const p = pose()
    const key = `${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)},${p.yaw.toFixed(2)},${p.speed.toFixed(1)},${p.air}`
    if (key === sent) return
    sent = key
    netSend('pose', p)
  }
  // The look changes on customizer edits and sign-in/out.
  const lookChanged = () => {
    const look = myLook()
    if (look === lastLook || !room) return
    lastLook = look
    netSend('setAvatar', { avatar: look })
  }
  bloxity.onAvatarChanged(() => setTimeout(lookChanged, 300))
  bloxity.onProportionsChanged(lookChanged)
  bloxity.subscribeAuth(() => setTimeout(lookChanged, 300))

  // --- Drawing -----------------------------------------------------------------------
  function make(sid, p) {
    const group = new Group()
    const r = { sid, group, avatar: null, animator: null, tag: null, name: '', look: null, gen: 0, real: false, pos: new Vector3(p.x, p.y, p.z), yaw: p.yaw, fresh: true, emotes: new EmotePlayer(), emoteUntil: 0, bubble: null }
    setAvatar(r, buildDefaultCharacter())
    others.set(sid, r)
    return r
  }
  function setAvatar(r, avatar) {
    if (r.avatar) r.group.remove(r.avatar)
    disposeAnimator(r.animator)
    r.avatar = avatar
    r.group.add(avatar)
    r.animator = makeAnimator(avatar)
    r.emotes.bind(avatar)
  }
  function setTag(r, name) {
    if (r.name === name) return
    r.name = name
    if (r.tag) {
      r.group.remove(r.tag)
      r.tag.material.map?.dispose()
      r.tag.material.dispose()
    }
    r.tag = label(name || 'Player', 0.42, { outline: '#111', outlineWidth: 12, font: '600 64px Fredoka, "Arial Black", sans-serif' })
    r.tag.position.y = PARTY.nameTagY
    r.tag.renderOrder = 5
    r.group.add(r.tag)
  }
  async function loadLook(r, raw) {
    const mine = ++r.gen
    if (r.real) realLooks--
    r.real = false
    let look = null
    try {
      look = raw ? JSON.parse(raw) : null
    } catch {
      look = null
    }
    // Everyone gets the Bloxity base rig (player.glb, loaded once and cloned), like the local
    // player; only the first PARTY.maxAvatars with a look get their cosmetics on top.
    const dressed = !!look && realLooks < PARTY.maxAvatars
    if (dressed) {
      r.real = true
      realLooks++
    }
    try {
      const group = await loadBaseCharacter()
      if (mine !== r.gen || !others.has(r.sid)) return
      if (!dressed) return setAvatar(r, group)
      if (look.e && typeof look.e === 'object') await attachEquippedAccessories(group, look.e, { skinTextureUrl: typeof look.s === 'string' ? look.s : null })
      if (mine !== r.gen || !others.has(r.sid)) return
      if (look.p && typeof look.p === 'object') applyProportions(group, look.p)
      setAvatar(r, group)
    } catch (err) {
      console.info('[remotes] could not load a player look', err?.message ?? err)
    }
  }
  function drop(sid) {
    const r = others.get(sid)
    if (!r) return
    r.gen++
    if (r.real) realLooks--
    r.group.parent?.remove(r.group)
    disposeAnimator(r.animator)
    r.emotes.stop(true)
    r.bubble?.remove?.()
    others.delete(sid)
  }

  const seen = new Set()
  const reported = new Set() // sids already announced to Boxity
  let focused = '' // sid the spectating camera rides behind this frame: its name tag would fill the view
  function update(dt) {
    if (!room?.state?.players) return
    sendPose(dt)
    const onRun = run.active
    const myWagon = onRun ? run.wagonIndex : -1
    seen.clear()
    // Friend toasts cover everyone in the room, not just who is drawn this frame.
    const early = performance.now() - (room._joinedAt ??= performance.now()) < 3000
    room.state.players.forEach((p, sid) => {
      if (sid === room.sessionId || reported.has(sid) || !p.username) return
      reported.add(sid)
      bloxity.reportPlayer(p.username, early)
    })
    room.state.players.forEach((p, sid) => {
      if (sid === room.sessionId || p.away) return // away = dropped, may still reconnect
      // On a run: teammates on this wagon who are still hunting (out = spectating, not in the car).
      const visible = onRun ? p.scene === 'run' && !!party && p.party === party && p.wagon === myWagon && p.run !== 'out' : p.scene === 'lobby'
      if (!visible) return
      seen.add(sid)
      const r = others.get(sid) ?? make(sid, p)
      const parent = onRun ? runGroup : lobbyGroup
      if (r.group.parent !== parent) {
        parent.add(r.group)
        r.fresh = true
      }
      setTag(r, p.username || 'Player')
      r.tag.visible = sid !== focused
      if (r.look !== p.avatar) {
        r.look = p.avatar
        loadLook(r, p.avatar)
      }
      // Ease toward the latest pose (snap on the first frame or a teleport).
      const k = Math.min(1, dt * PARTY.remoteLerp)
      const far = Math.abs(p.x - r.pos.x) + Math.abs(p.z - r.pos.z) > 6
      if (r.fresh || far) {
        r.pos.set(p.x, p.y, p.z)
        r.yaw = p.yaw
        r.fresh = false
      } else {
        r.pos.x += (p.x - r.pos.x) * k
        r.pos.y += (p.y - r.pos.y) * k
        r.pos.z += (p.z - r.pos.z) * k
        r.yaw += Math.atan2(Math.sin(p.yaw - r.yaw), Math.cos(p.yaw - r.yaw)) * k
      }
      r.group.position.copy(r.pos)
      r.group.rotation.y = r.yaw
      r.animator?.update(dt, { grounded: !p.air, speed: p.speed, verticalVelocity: p.air ? 1 : 0, turn: 0 })
      if (r.emotes.isPlaying() && (p.speed > 0.5 || performance.now() > r.emoteUntil)) r.emotes.stop()
      r.emotes.update(dt)
    })
    for (const sid of others.keys()) if (!seen.has(sid)) drop(sid)
    focused = ''
  }

  return {
    update,
    // The party this player rides with ('' when back in the lobby).
    setParty(id) {
      party = id || ''
    },
    // A teammate as drawn in the wagon ({ pos, yaw }, eased), or null (spectating camera).
    view(sid) {
      focused = sid
      const r = others.get(sid)
      return r && r.group.parent ? { pos: r.pos, yaw: r.yaw } : null
    },
    // A chat bubble over the player with this display name (Boxity's chat carries names, not session ids).
    bubble(username, text) {
      for (const r of others.values()) {
        if (r.name !== username) continue
        r.bubble?.remove?.()
        r.bubble = bloxity.attachBubble(r.group, text, { height: 8 })
      }
    },
    // Number of others drawn right now.
    get count() {
      return others.size
    },
  }
}

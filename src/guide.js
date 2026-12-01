// The new-player guide: a player who has neither finished nor skipped the tutorial (store
// `tutorial`, saved on the server) is met in the lobby by the Conductor, offering the Tutorial
// ride: Start Tutorial boards a solo practice ride at once (party.startTutorial), Skip saves
// 'skipped' and the card never comes back. Shown once per session, after the save is known
// (net.settled) so a returning player on a new device is never asked again.
import './guide.css'
import { GUIDE } from './config.js'
import * as store from './store.js'
import * as audio from './audio.js'
import { net } from './net.js'
import { paintConductor } from './run/paint.js'

export function createGuide({ party, hud }) {
  const back = document.createElement('div')
  back.className = 'guide'
  back.innerHTML = `<div class="guide-card" role="dialog" aria-modal="true" aria-labelledby="guide-title">
      <span class="guide-face"></span>
      <div class="guide-body">
        <small>${GUIDE.from}</small>
        <h2 id="guide-title">${GUIDE.title}</h2>
        <p>${GUIDE.text}</p>
        <div class="guide-buttons">
          <button type="button" class="guide-start">${GUIDE.start}</button>
          <button type="button" class="guide-skip">${GUIDE.skip}</button>
        </div>
      </div>
    </div>`
  back.querySelector('.guide-face').appendChild(paintConductor(160))
  document.body.appendChild(back)
  // Game input (look drag, joystick, pointer lock) must not see presses on the card.
  back.addEventListener('pointerdown', (e) => e.stopPropagation())

  let offered = false // once per session
  let wait = GUIDE.delay
  const close = () => back.classList.remove('on')
  back.querySelector('.guide-start').addEventListener('click', () => {
    audio.click?.()
    close()
    party.startTutorial()
  })
  back.querySelector('.guide-skip').addEventListener('click', () => {
    audio.click?.()
    close()
    store.setTutorial('skipped')
    hud.toast(GUIDE.skipped)
  })
  // A save that loads late (sign-in) and says the tutorial is done or skipped closes the card.
  store.onChange(() => back.classList.contains('on') && !store.tutorialPending() && close())

  return {
    // Every lobby frame: ready = the lobby is drawn and nothing else is in the way.
    update(dt, ready) {
      if (offered || !ready || !net.settled) return
      if (!store.tutorialPending()) {
        offered = true // a returning player: nothing to offer this session
        return
      }
      if ((wait -= dt) > 0) return
      offered = true
      document.pointerLockElement && document.exitPointerLock?.()
      back.classList.add('on')
      audio.open?.()
    },
    get open() {
      return back.classList.contains('on')
    },
  }
}

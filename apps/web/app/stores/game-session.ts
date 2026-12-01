import {defineStore} from 'pinia'
import {shallowRef} from 'vue'
import type {GameView} from '../utils/lobby-validation'

export const useGameSessionStore = defineStore('game-session', () => {
  const game = shallowRef<GameView>()
  const journal = shallowRef<NonNullable<GameView['journal']>>([])

  function acceptView(view: GameView) {
    if (game.value && view.stateVersion < game.value.stateVersion) return
    game.value = view
    if (view.journal) {
      journal.value = view.journal
    } else if (view.events.length && !journal.value.some(entry => entry.stateVersion === view.stateVersion)) {
      journal.value = [...journal.value, {stateVersion: view.stateVersion, events: view.events}].slice(-50)
    }
  }

  return {game, journal, acceptView}
})

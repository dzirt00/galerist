import {freezeTransition} from './game-events.js'
import type {GameState, PlayerId} from './types.js'

/** Preserve the replaced player's board and every reference to their participant ID. */
export function replacePlayerWithBot(state: GameState, playerId: PlayerId) {
  if (state.status !== 'in_progress' || !state.players.some(player => player.id === playerId && player.kind === 'human')) {
    throw new Error('Replacement requires a human participant in an unfinished game')
  }
  return freezeTransition({
    ...state,
    players: state.players.map(player => player.id === playerId ? {...player, kind: 'bot' as const, name: 'Бот'} : player),
  }, [])
}

import type { GameState, LocationActionCommand, PlayerId } from './types.js'
import type { GameTransition } from './game-events.js'
import { applyLocationAction, validateLocationAction } from './location-action.js'
import { completeEjectionOpportunity, requireEjectionOpportunity } from './ejection-opportunity.js'
import { getEjectionLocationActionTargetInfluence } from './influence-fame-spending.js'

/** Оплачивает действие выдворения до строго предыдущего символа известности, выполняет действие локации и закрывает возможность. */
export function applyEjectionLocationAction(
  state: GameState, playerId: PlayerId, action: LocationActionCommand,
): GameTransition<GameState> {
  const opportunity = requireEjectionOpportunity(state, playerId)
  validateLocationAction(opportunity.locationId, action)
  const player = state.players.find(player => player.id === playerId)!
  const targetInfluence = getEjectionLocationActionTargetInfluence(player.influence)
  if (targetInfluence === null) {
    throw new Error('Insufficient or invalid influence for ejection action')
  }
  const paid: GameState = { ...state, players: state.players.map(current => current.id === playerId
    ? { ...current, influence: targetInfluence } : current) }
  const result = applyLocationAction(paid, playerId, action)
  return completeEjectionOpportunity(result.state, opportunity, [
    { type: 'InfluenceSpent', playerId, spentInfluence: player.influence - targetInfluence },
    ...result.events,
    { type: 'EjectionActionPerformed', playerId },
  ])
}

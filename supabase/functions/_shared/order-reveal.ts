import {applyTurn} from '@galerist/game-engine'
import {isRevealOrders} from './turn-validation.ts'
import {isRecord, type Validator} from './validation.ts'

export type OrderReveal = typeof isRevealOrders extends Validator<infer T> ? T : never

const decline = {typeAction: 'DECLINE'}

export function prepareOrderReveal(intent: OrderReveal) {
  const source = intent.source ?? 'location'
  return {type: 'revealOrders' as const, source, turn: finishOrderReveal(intent, decline)}
}

export function finishOrderReveal(intent: OrderReveal, orderAction: Record<string, unknown>, after?: OrderReveal['turn']['management']) {
  const {movement, playerId, locationAction, management} = intent.turn
  const orderActions = [{typeAction: 'REFRESH'}, orderAction]
  if (intent.source === 'management') {
    const reward = management?.command.orderCardReward
    if (!management || !isRecord(reward)) throw new Error('Missing order reveal reward')
    return {
      type: 'perform_turn' as const, movement, playerId, locationAction,
      management: {timing: management.timing, command: {
        category: 'management_action', orderCardReward: {
          ...reward, choices: {...(isRecord(reward.choices) ? reward.choices : {}), orderActions},
        },
      }},
    }
  }
  const timed = management?.timing === 'before_location' ? management : after
  return {
    type: 'perform_turn' as const, movement, playerId,
    locationAction: {category: 'location_action', receiveOrder: {orderActions}},
    ...(timed ? {management: timed} : {}),
  }
}

export function previewOrderReveal(state: Parameters<typeof applyTurn>[0], reveal: OrderReveal) {
  // The committed reveal fixes the input and version. Only its open order cards are projected
  // until the player accepts or declines and the complete turn is committed.
  return applyTurn(state, prepareOrderReveal(reveal).turn).state
}

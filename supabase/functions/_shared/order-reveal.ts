import {applyEjectionLocationAction, applyEjectionOrderReward, applyTurn} from '@galerist/game-engine'
import {isRevealEjectionOrders, isRevealOrders} from './turn-validation.ts'
import {isRecord, type Validator} from './validation.ts'

export type OrderReveal = typeof isRevealOrders extends Validator<infer T> ? T : never
export type EjectionOrderReveal = typeof isRevealEjectionOrders extends Validator<infer T> ? T : never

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

export function prepareEjectionOrderReveal(intent: EjectionOrderReveal): EjectionOrderReveal {
  const orderActions = [{typeAction: 'REFRESH'}, decline]
  if (intent.action.type === 'applyEjectionLocationAction') {
    return {...intent, action: {type: 'applyEjectionLocationAction',
      command: {category: 'location_action', receiveOrder: {orderActions}}}}
  }
  const {command} = intent.action
  return {...intent, action: {type: 'applyEjectionOrderReward',
    command: {...command, choices: {...(isRecord(command.choices) ? command.choices : {}), orderActions}}}}
}

export function applyEjectionOrderReveal(state: Parameters<typeof applyTurn>[0], playerId: string,
  reveal: EjectionOrderReveal, orderAction: Record<string, unknown> = decline) {
  const orderActions = [{typeAction: 'REFRESH'}, orderAction]
  const {action} = reveal
  if (action.type === 'applyEjectionLocationAction') {
    return applyEjectionLocationAction(state, playerId, {category: 'location_action', receiveOrder: {orderActions}})
  }
  const result = applyEjectionOrderReward(state, playerId,
    {...action.command, choices: {...(isRecord(action.command.choices) ? action.command.choices : {}), orderActions}})
  if (!result.events.some((event: {type: string}) => event.type === 'OrderMarketRefreshed')) {
    throw new Error('Order reward does not reveal orders')
  }
  return result
}

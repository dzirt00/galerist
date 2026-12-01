import type {ConfirmedTurnCommand, OrderRewardAction} from '@galerist/game-engine'

export type PlayingAction = ConfirmedTurnCommand
  | {type: 'revealOrders', turn: ConfirmedTurnCommand, source: 'location' | 'management'}
  | {type: 'finishOrderReveal', orderAction: OrderRewardAction, management?: ConfirmedTurnCommand['management']}

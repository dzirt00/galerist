import type {AuctionAward, ConfirmedTurnCommand, LocationActionCommand, OrderCardReward, OrderRewardAction,
  StartingReputationRequest, VisitorMovementStep} from '@galerist/game-engine'

export type ConsequenceAction =
  | {type: 'resolveStartingReputation', request: StartingReputationRequest}
  | {type: 'declineEjectionOpportunity'}
  | {type: 'applyEjectionLocationAction', command: LocationActionCommand}
  | {type: 'applyEjectionOrderReward', command: OrderCardReward}
  | {type: 'applyEjectionVisitorMovement', steps: readonly VisitorMovementStep[]}
  | {type: 'revealEjectionOrders', action:
      {type: 'applyEjectionLocationAction', command: LocationActionCommand} |
      {type: 'applyEjectionOrderReward', command: OrderCardReward}}
  | {type: 'finishEjectionOrderReveal', orderAction: OrderRewardAction}
  | {type: 'advanceTurn'}
  | {type: 'advanceFinalScoring', choice?: AuctionAward}

export type PlayingAction = ConfirmedTurnCommand
  | {type: 'revealOrders', turn: ConfirmedTurnCommand, source: 'location' | 'management'}
  | {type: 'finishOrderReveal', orderAction: OrderRewardAction, management?: ConfirmedTurnCommand['management']}
  | ConsequenceAction

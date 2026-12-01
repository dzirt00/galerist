// Browser clients assemble commands using projected state and public catalog data.
export { confirmTurnDraft, createTurnDraft, updateTurnDraft } from './turn-draft.js'
export { getTurnDraftVisitorMovementOptions, getTurnDraftRewardOrders } from './turn-draft-choices.js'
export { getEjectionLocationActionTargetInfluence } from './influence-fame-spending.js'
export { setupComponentCatalog } from './component-catalog.js'
export type { ProjectedGameState } from './game-projection.js'
export type { ConfirmedTurnCommand, LocationActionCommand, ManagementActionCommand, ManagementTiming,
  TurnDraft, TurnDraftEdit } from './types.js'
export type { StartingLocationId, SetupTicketColor } from './component-catalog.js'
export type { AuctionAward, OrderCardReward, FinalScoringStage } from './types.js'
export type { StartingReputationRequest } from './starting-reputation.js'

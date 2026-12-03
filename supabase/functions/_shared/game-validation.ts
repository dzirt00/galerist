import {isConfirmedTurnCommand, isConsequenceAction, isFinishEjectionOrderReveal, isFinishOrderReveal,
  isRevealEjectionOrders, isRevealOrders} from './turn-validation.ts'
import {isArrayOf, isBoolean, isIntegerInRange, isNonEmptyString, isObject, isOneOf, isRecord, isUUID, type Validator} from './validation.ts'

const startingLocationIds = [
  'LOC-ARTISTS_COLONY',
  'LOC-MEDIA_CENTER',
  'LOC-INTERNATIONAL_MARKET',
  'LOC-SALES_OFFICE',
] as const
const isStartingLocationId = isOneOf(startingLocationIds)
const isChooseStartingLocation = isObject({
  type: isOneOf(['chooseStartingLocation']),
  locationId: isStartingLocationId,
})
const isStartGame = isObject({type: isOneOf(['startGame'])})
const isChooseBotStartingLocation = isObject({type: isOneOf(['chooseBotStartingLocation'])})
type Turn = typeof isConfirmedTurnCommand extends Validator<infer T> ? T : never
type OrderReveal = typeof isRevealOrders extends Validator<infer T> ? T : never
type FinishOrderReveal = typeof isFinishOrderReveal extends Validator<infer T> ? T : never
type ConsequenceAction = typeof isConsequenceAction extends Validator<infer T> ? T : never
type EjectionOrderReveal = typeof isRevealEjectionOrders extends Validator<infer T> ? T : never
type FinishEjectionOrderReveal = typeof isFinishEjectionOrderReveal extends Validator<infer T> ? T : never
type Action = {type: 'startGame'} | {type: 'chooseBotStartingLocation'} |
  {type: 'chooseStartingLocation', locationId: typeof startingLocationIds[number]} | Turn | OrderReveal | FinishOrderReveal |
  ConsequenceAction | EjectionOrderReveal | FinishEjectionOrderReveal
const isAction = (value: unknown): value is Action =>
  isChooseStartingLocation(value) || isChooseBotStartingLocation(value) || isStartGame(value) || isConfirmedTurnCommand(value) ||
  isRevealOrders(value) || isFinishOrderReveal(value) || isConsequenceAction(value) ||
  isRevealEjectionOrders(value) || isFinishEjectionOrderReveal(value)

export const isSubmitActionRequest = isObject({
  gameId: isUUID,
  clientTurnId: isUUID,
  stateVersion: isIntegerInRange(0, 2_147_483_647),
  actions: (value: unknown): value is [Action] =>
    Array.isArray(value) && value.length === 1 && isAction(value[0]),
})

const isGameSnapshotShape = isObject({
  snapshot: isRecord,
  stateVersion: isIntegerInRange(0, 2_147_483_647),
  creatorId: isUUID,
})
const isTurnClock = isObject({playerId: isUUID, deadlineAt: isIntegerInRange(1, Number.MAX_SAFE_INTEGER)})
export type TurnClock = typeof isTurnClock extends Validator<infer T> ? T : never
const isTurnTimeoutVote = isOneOf(['cancel', 'replace'])
export const isTurnTimeoutRequest = isObject({
  gameId: isUUID, timeoutId: isUUID, decision: isOneOf(['resume', 'cancel', 'replace']),
})
const isTurnTimeout = isObject({
  id: isUUID, playerId: isUUID, mode: isOneOf(['resume', 'vote', 'replacing']), canVote: isBoolean,
  eligibleCount: isIntegerInRange(0, 3), cancelVotes: isIntegerInRange(0, 3), replaceVotes: isIntegerInRange(0, 3),
  vote: (value: unknown) => value === null || isTurnTimeoutVote(value),
})
export type TurnTimeout = typeof isTurnTimeout extends Validator<infer T> ? T : never
type Snapshot = {snapshot: Record<string, unknown>, stateVersion: number, creatorId: string, turnSubmitted?: boolean, automaticTurnAdvance?: boolean,
  orderReveal?: OrderReveal | EjectionOrderReveal, turnClock?: TurnClock | null, turnTimeout?: TurnTimeout}
export const isGameSnapshot = (value: unknown): value is Snapshot =>
  isRecord(value) && (value.turnSubmitted === undefined || isBoolean(value.turnSubmitted)) &&
  (value.automaticTurnAdvance === undefined || isBoolean(value.automaticTurnAdvance)) &&
  (value.orderReveal === undefined || isRevealOrders(value.orderReveal) || isRevealEjectionOrders(value.orderReveal)) &&
  (value.turnClock === undefined || value.turnClock === null || isTurnClock(value.turnClock)) &&
  (value.turnTimeout === undefined || isTurnTimeout(value.turnTimeout)) &&
  isGameSnapshotShape(value)

// These JSON events are written only by trusted server transitions.
export const isActionEvents = isArrayOf(isObject({type: isNonEmptyString}))
export const isGameJournal = isArrayOf(isObject({
  stateVersion: isIntegerInRange(1, 2_147_483_647),
  events: isActionEvents,
}))

export function isTurnEnded(
  stateVersion: number,
  events?: readonly {type: string}[],
  journal?: readonly {stateVersion: number, events: readonly {type: string}[]}[],
) {
  const savedEvents = journal?.find(entry => entry.stateVersion === stateVersion)?.events
  return Boolean(events?.some(event => event.type === 'TurnEnded') || savedEvents?.some(event => event.type === 'TurnEnded'))
}

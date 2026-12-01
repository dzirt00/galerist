import {isConfirmedTurnCommand, isFinishOrderReveal, isRevealOrders} from './turn-validation.ts'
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
type Action = {type: 'startGame'} | {type: 'chooseBotStartingLocation'} |
  {type: 'chooseStartingLocation', locationId: typeof startingLocationIds[number]} | Turn | OrderReveal | FinishOrderReveal
const isAction = (value: unknown): value is Action =>
  isChooseStartingLocation(value) || isChooseBotStartingLocation(value) || isStartGame(value) || isConfirmedTurnCommand(value) ||
  isRevealOrders(value) || isFinishOrderReveal(value)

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
type Snapshot = {snapshot: Record<string, unknown>, stateVersion: number, creatorId: string, turnSubmitted?: boolean, orderReveal?: OrderReveal}
export const isGameSnapshot = (value: unknown): value is Snapshot =>
  isRecord(value) && (value.turnSubmitted === undefined || isBoolean(value.turnSubmitted)) &&
  (value.orderReveal === undefined || isRevealOrders(value.orderReveal)) &&
  isGameSnapshotShape(value)

// These JSON events are written only by trusted server transitions.
export const isActionEvents = isArrayOf(isObject({type: isNonEmptyString}))
export const isGameJournal = isArrayOf(isObject({
  stateVersion: isIntegerInRange(1, 2_147_483_647),
  events: isActionEvents,
}))

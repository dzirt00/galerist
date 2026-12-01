import {isArrayOf, isIntegerInRange, isNonEmptyString, isObject, isOneOf, isRecord, isUUID, type Validator} from './validation.ts'

const isLocation = isOneOf(['LOC-ARTISTS_COLONY', 'LOC-MEDIA_CENTER', 'LOC-SALES_OFFICE', 'LOC-INTERNATIONAL_MARKET'])
const isColor = isOneOf(['W', 'B', 'R'])
const isInfluence = isIntegerInRange(0, 35)
const isSlot = isOneOf([1, 2, 3])
const isNullableId = (value: unknown): value is string | null => value === null || isNonEmptyString(value)
const isAssistantSource = isOneOf(['office', 'location'])

function fields(required: Record<string, Validator<unknown>>, optional: Record<string, Validator<unknown>> = {}) {
  const valid = isObject(required)
  return (value: unknown): value is Record<string, unknown> => valid(value) && Object.entries(value).every(([key, entry]) =>
    Object.hasOwn(required, key) || (Object.hasOwn(optional, key) && optional[key](entry)))
}

function oneOfFields(category: string, variants: Record<string, Validator<unknown>>) {
  return (value: unknown): value is Record<string, unknown> => {
    if (!isRecord(value) || value.category !== category) return false
    const keys = Object.keys(value).filter(key => key !== 'category')
    return keys.length === 1 && Object.hasOwn(variants, keys[0]) && variants[keys[0]](value[keys[0]])
  }
}

const isReplacement = fields({}, {W: isColor, B: isColor, R: isColor})
const isOrderAction = fields({typeAction: isOneOf(['REFRESH', 'DECLINE', 'ACCEPT_ORDER'])}, {
  orderId: isNonEmptyString, orderSlot: isSlot, requestedColor: isColor,
  replacementColorsByRequestedColor: isReplacement,
})
const isFinalOrderAction = (value: unknown): value is Record<string, unknown> =>
  isOrderAction(value) && (value.typeAction === 'DECLINE' || value.typeAction === 'ACCEPT_ORDER')
const isOrderActions = isArrayOf(isOrderAction)
const tickets = {requestedTicketColors: isArrayOf(isColor), replacementColorsByRequestedColor: isReplacement}
const visitor = {visitorId: isNonEmptyString, visitorType: isColor}
const isChoices = fields({}, {...tickets, ...visitor, fameArtistId: isNonEmptyString, orderActions: isOrderActions})
const artist = {playerId: isUUID, artistId: isNonEmptyString}
const market = {playerId: isUUID, cellId: isNonEmptyString, assistantId: isNonEmptyString, assistantSource: isAssistantSource}

const isLocationAction = oneOfFields('location_action', {
  openArtist: fields(artist, {...tickets, ...visitor, fameArtistId: isNonEmptyString}),
  artworkPurchase: fields({...artist, purchaseType: isOneOf(['regular', 'contract'])},
    {...tickets, targetInfluence: isInfluence, fameTargetInfluence: isInfluence}),
  advertisingArtist: fields(artist, {...tickets, ...visitor, targetInfluence: isInfluence}),
  hireAssistants: fields({playerId: isUUID, countAssistants: isIntegerInRange(1, 4)}, {...tickets, targetInfluence: isInfluence}),
  artworkSale: fields({playerId: isUUID, orderId: isNonEmptyString, artworkId: isNonEmptyString},
    {visitorId: isNullableId, orderRewardSide: isOneOf(['coins', 'influence'])}),
  receiveOrder: fields({orderActions: isOrderActions}),
  claimReputationToken: fields({...market, boardCellId: isNonEmptyString, visitorId: isNonEmptyString}, {choices: isChoices}),
  placeAuctionBid: fields(market, {choices: isChoices, targetInfluence: isInfluence}),
})

const isManagementAction = oneOfFields('management_action', {
  visitorMovementSteps: isArrayOf(fields({visitorId: isNonEmptyString, destination: isOneOf(['gallery', 'vestibule', 'plaza'])})),
  orderCardReward: fields({orderSlot: isSlot, assistantId: isNonEmptyString}, {choices: isChoices, assistantSource: isAssistantSource}),
})
const isTimedManagement = fields({timing: isOneOf(['before_location', 'after_location']), command: isManagementAction})

const turnFields = {
  type: isOneOf(['perform_turn']),
  playerId: isUUID,
  movement: fields({category: isOneOf(['movement']), locationId: isLocation}, {assistantId: isNonEmptyString}),
  locationAction: isLocationAction,
}
const isTurnEnvelope = isObject(turnFields)
const isTurnShape = fields(turnFields, {
  management: isTimedManagement,
})

type Turn = (typeof isTurnEnvelope extends Validator<infer T> ? T : never) & {
  management?: {timing: 'before_location' | 'after_location', command: Record<string, unknown>}
}
export const isConfirmedTurnCommand = (value: unknown): value is Turn =>
  isTurnShape(value) && isTurnEnvelope(value)

const isRevealOrdersShape = isObject({type: isOneOf(['revealOrders']), turn: isConfirmedTurnCommand})
export const isRevealOrders = (value: unknown): value is
  {type: 'revealOrders', turn: Turn, source?: 'location' | 'management'} =>
  isRecord(value) && fields({type: isOneOf(['revealOrders']), turn: isConfirmedTurnCommand},
    {source: isOneOf(['location', 'management'])})(value) && isRevealOrdersShape(value) &&
  (!('source' in value) || value.source !== 'management' || isRecord(value.turn.management?.command.orderCardReward))

const finishFields = {type: isOneOf(['finishOrderReveal']), orderAction: isFinalOrderAction}
const isFinishOrderShape = fields(finishFields, {management: isTimedManagement})
export const isFinishOrderReveal = (value: unknown): value is {
  type: 'finishOrderReveal', orderAction: Record<string, unknown>, management?: Turn['management'],
} => isFinishOrderShape(value) && isObject(finishFields)(value)

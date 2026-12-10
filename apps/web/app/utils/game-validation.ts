import {isArrayOf, isBoolean, isIntegerInRange, isNonEmptyString, isObject, isOneOf, isRecord, isUUID, type Validator} from './validation'

const isCount = isIntegerInRange(0, Number.MAX_SAFE_INTEGER)
const isId = isNonEmptyString
const isIds = isArrayOf(isId)
const nullable = <T>(validate: Validator<T>): Validator<T | null> =>
  (value): value is T | null => value === null || validate(value)
const isGenre = isOneOf(['D', 'A', 'S', 'P'])
const isColor = isOneOf(['B', 'R', 'W'])
const isColumn = isOneOf([1, 2, 3])
const isVisitor = isObject({id: isId, type: isColor})
const isTickets = isObject({B: isCount, R: isCount, W: isCount})
const isArtwork = isObject({artworkId: isId, artistId: isId, saleValue: isCount, isMasterpiece: isBoolean})
const isOrder = isObject({orderId: nullable(isId), orderStatus: nullable(isOneOf(['unfulfilled', 'completed'])), assistant: nullable(isId)})
const isAssistant = isObject({assistantId: isId, playerId: isUUID})
const isOpenArtwork = nullable(isObject({artwork: isObject({id: isId}), visitors: isArrayOf(isVisitor)}))
const isBoardShape = isObject({
  playerId: isUUID,
  galleristPosition: isId,
  gallery: isObject({artworkSlots: isArrayOf(nullable(isArtwork)), visitors: isArrayOf(isVisitor)}),
  assistants: isObject({assistantOfficeIds: isIds, assistantHireQueueIds: isIds}),
  contract: nullable(isObject({artistId: isId})),
  boardReputationTokens: isRecord,
  soldArtworkIds: isIds,
  boardOrders: isObject({1: isOrder, 2: isOrder, 3: isOrder}),
  orderRewardSides: isRecord,
})
type Board = (typeof isBoardShape extends Validator<infer T> ? T : never) & {
  thirdPartitionReputationTokenId?: string | null
  reputationTokenArtworkIds?: Record<string, unknown> | null
  ejectedAssistant?: {assistantId: string} | null
}
const isEjectedAssistant = nullable(isObject({assistantId: isId}))
const isBoard = (value: unknown): value is Board => isRecord(value) &&
  (value.thirdPartitionReputationTokenId === undefined || nullable(isId)(value.thirdPartitionReputationTokenId)) &&
  (value.reputationTokenArtworkIds === undefined || nullable(isRecord)(value.reputationTokenArtworkIds)) &&
  (value.ejectedAssistant === undefined || isEjectedAssistant(value.ejectedAssistant)) && isBoardShape(value)

const isArtist = isObject({artistId: isId, genre: isGenre, category: isOneOf(['red', 'blue']),
  isOpen: isBoolean, fame: nullable(isCount), promotionLevel: isIntegerInRange(0, 5)})
const isArtistSetupShape = isObject({artistId: isId, availableSignatureTokenIds: isIds,
  bonus: nullable(isObject({id: isId, reward: isId}))})
type ArtistSetup = (typeof isArtistSetupShape extends Validator<infer T> ? T : never) &
  {collector?: {id: string, type: 'B' | 'R' | 'W'} | null}
const isArtistSetup = (value: unknown): value is ArtistSetup => isRecord(value) &&
  (value.collector === undefined || nullable(isVisitor)(value.collector)) && isArtistSetupShape(value)
const isMarketAssistant = isObject({cellId: isId, playerId: isUUID, assistantId: isId})
const isReputationCell = isObject({cellId: isId, tokenId: isId, column: isColumn, genre: isGenre})
const isLocationToken = isObject({locationId: isId, tokenId: isId})
const isPlayerShape = isObject({id: isUUID, coins: isCount, influence: isIntegerInRange(0, 35), ticketsByColor: isTickets})
const isOrderStatus = isOneOf(['WAITING', 'PENDING', 'REFRESH', 'REFUSAL', 'SUCCESS'])
type Player = (typeof isPlayerShape extends Validator<infer T> ? T : never) &
  {status?: 'WAITING' | 'PENDING' | 'REFRESH' | 'REFUSAL' | 'SUCCESS'}
const isPlayer = (value: unknown): value is Player => isRecord(value) &&
  (value.status === undefined || isOrderStatus(value.status)) && isPlayerShape(value)

const isPlayingProjectionShape = isObject({
  round: isCount,
  players: isArrayOf(isPlayer),
  playerBoards: isArrayOf(isBoard),
  artistMarket: isObject({slots: isArrayOf(isArtist)}),
  artistSetup: isObject({slots: isArrayOf(isArtistSetup)}),
  artworkMarket: isObject({openArtworksByGenre: isObject({D: isOpenArtwork, A: isOpenArtwork, S: isOpenArtwork, P: isOpenArtwork})}),
  orderMarket: isObject({visibleOrders: isObject({1: nullable(isId), 2: nullable(isId), 3: nullable(isId), 4: nullable(isId)}),
    remainingOrderCount: isCount}),
  ticketOffice: isObject({ticketsByColor: isTickets}),
  promotionSupply: isObject({tokenIdsByLevel: isObject({1: isIds, 2: isIds, 3: isIds, 4: isIds, 5: isIds})}),
  internationalMarket: isObject({marketAssistants: isArrayOf(isMarketAssistant),
    marketReputationCells: isArrayOf(isReputationCell), locationReputationTokens: isArrayOf(isLocationToken)}),
  assistantByLocation: isObject({
    'LOC-ARTISTS_COLONY': nullable(isAssistant), 'LOC-MEDIA_CENTER': nullable(isAssistant),
    'LOC-SALES_OFFICE': nullable(isAssistant), 'LOC-INTERNATIONAL_MARKET': nullable(isAssistant),
  }),
  plazaVisitors: isArrayOf(isVisitor),
  visitorBag: isObject({visitorCount: isCount, visitorCountsByType: isObject({W: isCount, B: isCount, R: isCount})}),
  vestibuleVisitors: isArrayOf(isObject({playerId: isUUID, vestibuleVisitor: isVisitor})),
  availableArtworkSales: isArrayOf(isObject({orderId: isId, artworkId: isId})),
  pendingEjectionOpportunity: nullable(isObject({playerId: isUUID,
    locationId: isOneOf(['LOC-ARTISTS_COLONY', 'LOC-MEDIA_CENTER', 'LOC-SALES_OFFICE', 'LOC-INTERNATIONAL_MARKET'])})),
  pendingStartingReputation: isBoolean,
})

export type PlayingProjection = (typeof isPlayingProjectionShape extends Validator<infer T> ? T : never) &
  {ticketDiscard?: {B: number, R: number, W: number}}
export const isPlayingProjection = (value: unknown): value is PlayingProjection => isRecord(value) &&
  (value.ticketDiscard === undefined || isTickets(value.ticketDiscard)) && isPlayingProjectionShape(value)

export const isAvailableMarketColumns = isArrayOf(isColumn)
export const isTurnClock = nullable(isObject({playerId: isUUID, deadlineAt: isIntegerInRange(1, Number.MAX_SAFE_INTEGER)}))
export const isFinalAuctionChoice = nullable(isObject({playerId: isUUID, artworks: isArrayOf(isObject({id: isId, genre: isGenre, coins: isCount}))}))
export const isFinalScoringStage = isOneOf(['market_leadership', 'reputation', 'exhibition', 'auction', 'curator', 'dealer', 'influence', 'complete'])
export const isWinnerIds = isArrayOf(isUUID)
export const isEndConditions = isObject({ticketOfficeEmptyReached: isBoolean, visitorBagEmptyReached: isBoolean, twoSuperstarsReached: isBoolean})
export const isGameEvents = isArrayOf(isObject({type: isId}))
export const isGameJournal = isArrayOf(isObject({stateVersion: isCount, events: isGameEvents}))
export const isFinalScoringAward = isObject({
  type: isOneOf(['MarketLeadershipScored', 'ReputationTokensScored', 'ExhibitionScored', 'CuratorCardScored', 'DealerCardScored', 'InfluenceScored']),
  playerId: isUUID, coinsAwarded: isCount,
})
export const isAuctionArtworkAward = isObject({type: isOneOf(['ExceptionalArtworkAwarded']), playerId: isUUID})
export const isCoinsReceived = isObject({type: isOneOf(['CoinsReceived']), playerId: isUUID, coinsReceived: isCount})
const isRevealInfo = isObject({allowsManagement: isBoolean})
const isRevealSlots = isArrayOf(isObject({slot: isOneOf([1, 2, 3]), occupied: isBoolean}))
export type OrderRevealView = {
  allowsManagement: boolean
  ejection?: boolean
  slots?: {slot: 1 | 2 | 3, occupied: boolean}[]
  movement?: {assistantId: string}
}
const isRevealMovement = isObject({assistantId: isId})
export const isOrderRevealView = (value: unknown): value is OrderRevealView =>
  isRecord(value) && (value.ejection === undefined || isBoolean(value.ejection)) &&
  (value.movement === undefined || isRevealMovement(value.movement)) &&
  (value.slots === undefined || isRevealSlots(value.slots)) && isRevealInfo(value)

import { marketColumns, type ArtworkGenre, type MarketColumn, type SetupTicketColor, type VisitorInstance } from './component-catalog.js'
import type { VisitorMovementDestination, VisitorMovementStep } from './apply-visitor-movement-tickets.js'
import type { BoardOrders } from './player-boards.js'
import type { GameState, LocationActionCommand, PlayerId } from './types.js'
import { getInfluencePaymentTargets } from './influence-spending.js'
import { getInfluenceFameTargets } from './influence-fame-spending.js'

interface VisibleVisitors {
  readonly plazaVisitors: readonly VisitorInstance[]
  readonly vestibuleVisitors: readonly {playerId: string, vestibuleVisitor: VisitorInstance}[]
  readonly artistMarket: {slots: readonly {artistId: string, genre: ArtworkGenre}[]}
  readonly artistSetup: {slots: readonly {artistId: string, collector?: VisitorInstance | null}[]}
  readonly artworkMarket: {openArtworksByGenre: Readonly<Record<ArtworkGenre, {visitors: readonly VisitorInstance[]} | null>>}
}

/** Определяет доступные колонки по посетителям собственного вестибюля (MARKET-001). */
export function determineAvailableMarketColumns(
  state: {players: readonly Pick<GameState['players'][number], 'id'>[],
    vestibuleVisitors: GameState['vestibuleVisitors'], config: {playerCount: number}},
  playerId: PlayerId,
): readonly MarketColumn[] {
  if (!state.players.some(player => player.id === playerId)) throw new Error('Invalid market player')
  const visitors = state.vestibuleVisitors.filter(item => item.playerId === playerId).map(item => item.vestibuleVisitor.type)
  return Object.freeze(([1, 2, 3] as const).filter(column => {
    const {playerCounts, visitorRequirements} = marketColumns[column]
    return playerCounts.some(count => count === state.config.playerCount) &&
      visitorRequirements.every(group => group.some(type => visitors.includes(type)))
  }))
}

export function visitorMovementDestination(from: 'plaza' | 'own_vestibule' | 'other_vestibule'): VisitorMovementDestination {
  if (from === 'plaza') return 'vestibule'
  return from === 'own_vestibule' ? 'gallery' : 'plaza'
}

export function hasVisitorTicket(count: number) {
  return Number.isSafeInteger(count) && count > 0
}

export function hasCollectorCapacity(soldArtworkCount: number, collectorCount: number) {
  return collectorCount < 1 + soldArtworkCount
}

export function getArtworkPurchasePlacementError(
  artworkSlots: readonly ({artistId: string, isMasterpiece: boolean} | null)[],
  artistId: string,
  canAcquireMasterpiece: boolean,
) {
  if (artworkSlots.some(slot => slot?.artistId === artistId)) return `player has artwork this artist ${artistId}`
  const emptyCount = artworkSlots.filter(slot => slot === null).length
  if (emptyCount === 0) return 'Gallery is completely full'
  if (emptyCount === 1 && !artworkSlots.some(slot => slot?.isMasterpiece) && !canAcquireMasterpiece) {
    return 'Last slot can only be filled by a masterpiece'
  }
}

export function getTurnDraftPaymentOptions(coins: number, influence: number, cost: number) {
  return {
    canPayWithCoins: coins >= cost,
    targetInfluences: getInfluencePaymentTargets(influence, cost - coins),
  }
}

export function getTurnDraftFameOptions(influence: number, baseFame: number) {
  return baseFame >= 19 ? [] : getInfluenceFameTargets(influence)
}

/** Варианты видимых фигур с учётом оплаты, если доступен запас билетов на момент управления. */
export function getTurnDraftVisitorMovementOptions(
  view: VisibleVisitors,
  playerId: string,
  galleryVisitors: readonly VisitorInstance[],
  steps: readonly VisitorMovementStep[],
  precedingAction?: LocationActionCommand,
  movementBudget?: {ticketsByColor: Readonly<Record<SetupTicketColor, number>>, soldArtworkCount: number},
) {
  type Position = 'plaza' | 'own_vestibule' | 'other_vestibule'
  const positions = new Map<string, {visitor: VisitorInstance, position: Position}>()
  const put = (visitor: VisitorInstance, position: Position) => positions.set(visitor.id, {visitor, position})
  const rewardedVisitorId = precedingAction?.openArtist?.visitorId ?? precedingAction?.advertisingArtist?.visitorId
    ?? precedingAction?.claimReputationToken?.choices?.visitorId ?? precedingAction?.placeAuctionBid?.choices?.visitorId
  view.plazaVisitors.forEach(visitor => put(visitor, 'plaza'))
  view.vestibuleVisitors.forEach(({playerId: owner, vestibuleVisitor}) =>
    put(vestibuleVisitor, owner === playerId ? 'own_vestibule' : 'other_vestibule'))
  if (precedingAction) {
    const purchasedGenre = view.artistMarket.slots.find(artist => artist.artistId === precedingAction.artworkPurchase?.artistId)?.genre
    if (purchasedGenre) view.artworkMarket.openArtworksByGenre[purchasedGenre]?.visitors.forEach(visitor => put(visitor, 'plaza'))
    const collector = view.artistSetup.slots.find(artist => artist.artistId === precedingAction.openArtist?.artistId)?.collector
    if (collector) put(collector, 'plaza')
    const departingVisitor = galleryVisitors.find(visitor => visitor.id === precedingAction.artworkSale?.visitorId)
    if (departingVisitor) put(departingVisitor, 'plaza')
    const returningVisitor = view.vestibuleVisitors.find(item => item.vestibuleVisitor.id === precedingAction.claimReputationToken?.visitorId)
    if (returningVisitor) put(returningVisitor.vestibuleVisitor, 'plaza')
    if (rewardedVisitorId) positions.delete(rewardedVisitorId)
  }
  const tickets = movementBudget && {...movementBudget.ticketsByColor}
  const soldArtwork = precedingAction?.artworkSale
  const rewardedVisitorType = precedingAction?.openArtist?.visitorType ?? precedingAction?.advertisingArtist?.visitorType
    ?? precedingAction?.claimReputationToken?.choices?.visitorType ?? precedingAction?.placeAuctionBid?.choices?.visitorType
  let collectorCount = galleryVisitors.filter(visitor => visitor.type === 'W' && visitor.id !== soldArtwork?.visitorId).length
  if (rewardedVisitorType === 'W' || view.plazaVisitors.some(visitor => visitor.type === 'W' && visitor.id === rewardedVisitorId)) {
    collectorCount++
  }
  for (const step of steps) {
    const entry = positions.get(step.visitorId)
    if (!entry || visitorMovementDestination(entry.position) !== step.destination) continue
    if (tickets) tickets[entry.visitor.type]--
    if (step.destination === 'gallery' && entry.visitor.type === 'W') collectorCount++
    if (step.destination === 'gallery') positions.delete(step.visitorId)
    else put(entry.visitor, step.destination === 'plaza' ? 'plaza' : 'own_vestibule')
  }
  return [...positions.values()].map(({visitor, position}) => {
    const destination = visitorMovementDestination(position)
    const available = (!tickets || hasVisitorTicket(tickets[visitor.type])) &&
      (!movementBudget || destination !== 'gallery' || visitor.type !== 'W' ||
        hasCollectorCapacity(movementBudget.soldArtworkCount + Number(Boolean(soldArtwork)), collectorCount))
    return {visitor, position, destination, ...(movementBudget && {available})}
  })
}

/** Рассчитывает видимые данные после допустимого управления перед локацией. */
export function previewTurnDraftVisitorMovement(
  view: VisibleVisitors,
  playerId: PlayerId,
  gallery: readonly VisitorInstance[],
  steps: readonly VisitorMovementStep[],
  movementBudget: {ticketsByColor: Readonly<Record<SetupTicketColor, number>>, soldArtworkCount: number},
  discard: Readonly<Record<SetupTicketColor, number>>,
) {
  const ticketsByColor = {...movementBudget.ticketsByColor}
  const ticketDiscard = {...discard}
  const galleryVisitors = [...gallery]
  let plazaVisitors = [...view.plazaVisitors]
  let vestibuleVisitors = [...view.vestibuleVisitors]
  for (const step of steps) {
    const options = getTurnDraftVisitorMovementOptions({...view, plazaVisitors, vestibuleVisitors},
      playerId, galleryVisitors, [], undefined, {...movementBudget, ticketsByColor})
    const choice = options.find(option => option.available && option.visitor.id === step.visitorId && option.destination === step.destination)
    if (!choice) return
    const {visitor, destination} = choice
    ticketsByColor[visitor.type]--
    ticketDiscard[visitor.type]++
    plazaVisitors = plazaVisitors.filter(item => item.id !== visitor.id)
    vestibuleVisitors = vestibuleVisitors.filter(item => item.vestibuleVisitor.id !== visitor.id)
    if (destination === 'plaza') plazaVisitors.push(visitor)
    if (destination === 'vestibule') vestibuleVisitors.push({playerId, vestibuleVisitor: visitor})
    if (destination === 'gallery') galleryVisitors.push(visitor)
  }
  return {ticketsByColor, ticketDiscard, galleryVisitors, plazaVisitors, vestibuleVisitors}
}

/** Видимые карты, к которым действие управления обращается после выбранной продажи или получения. */
export function getTurnDraftRewardOrders(orders: BoardOrders, precedingAction?: LocationActionCommand): BoardOrders {
  const accepted = precedingAction?.receiveOrder?.orderActions?.find(action => action.typeAction === 'ACCEPT_ORDER')
  if (accepted?.orderSlot !== undefined && accepted.orderId) {
    return {...orders, [accepted.orderSlot]: {orderId: accepted.orderId, orderStatus: 'unfulfilled', assistant: null}}
  }
  const soldOrderId = precedingAction?.artworkSale?.orderId
  const completed = ([1, 2, 3] as const).find(slot => soldOrderId && orders[slot].orderId === soldOrderId)
  return completed === undefined ? orders : {...orders, [completed]: {...orders[completed], orderStatus: 'completed', assistant: null}}
}

import type { ArtworkGenre, SetupTicketColor, VisitorInstance } from './component-catalog.js'
import type { VisitorMovementDestination, VisitorMovementStep } from './apply-visitor-movement-tickets.js'
import type { BoardOrders } from './player-boards.js'
import type { LocationActionCommand } from './types.js'

interface VisibleVisitors {
  readonly plazaVisitors: readonly VisitorInstance[]
  readonly vestibuleVisitors: readonly {playerId: string, vestibuleVisitor: VisitorInstance}[]
  readonly artistMarket: {slots: readonly {artistId: string, genre: ArtworkGenre}[]}
  readonly artistSetup: {slots: readonly {artistId: string, collector?: VisitorInstance | null}[]}
  readonly artworkMarket: {openArtworksByGenre: Readonly<Record<ArtworkGenre, {visitors: readonly VisitorInstance[]} | null>>}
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
    const rewardedVisitorId = precedingAction.openArtist?.visitorId ?? precedingAction.advertisingArtist?.visitorId
      ?? precedingAction.claimReputationToken?.choices?.visitorId ?? precedingAction.placeAuctionBid?.choices?.visitorId
    if (rewardedVisitorId) positions.delete(rewardedVisitorId)
  }
  const tickets = movementBudget && {...movementBudget.ticketsByColor}
  let collectorCount = galleryVisitors.filter(visitor => visitor.type === 'W').length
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
      (!movementBudget || destination !== 'gallery' || visitor.type !== 'W' || hasCollectorCapacity(movementBudget.soldArtworkCount, collectorCount))
    return {visitor, position, destination, ...(movementBudget && {available})}
  })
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

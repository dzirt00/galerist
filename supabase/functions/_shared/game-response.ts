import {determineAvailableMarketColumns, getFinalAuctionChoice, projectEventsForViewer, projectGameForViewer} from '@galerist/game-engine'
import {corsHeaders} from '@supabase/supabase-js/cors'
import {applyEjectionOrderReveal, previewOrderReveal, type EjectionOrderReveal, type OrderReveal} from './order-reveal.ts'
import {isTurnEnded, type TurnClock, type TurnTimeout} from './game-validation.ts'

export function gameView(
  state: Parameters<typeof projectGameForViewer>[0], stateVersion: number, creatorId: string, viewerId: string,
  events: readonly {type: string}[] = [],
  turnSubmitted = false,
  journal?: readonly {stateVersion: number, events: readonly {type: string}[]}[],
  orderReveal?: OrderReveal | EjectionOrderReveal,
  turnClock?: TurnClock | null,
  turnTimeout?: TurnTimeout,
) {
  const projection = projectGameForViewer(state, viewerId)
  const isEjectionReveal = orderReveal?.type === 'revealEjectionOrders'
  const chooserId = isEjectionReveal ? state.pendingEjectionOpportunity?.playerId : state.activePlayerId
  const preview = orderReveal?.type === 'revealOrders' ? previewOrderReveal(state, orderReveal)
    : isEjectionReveal && chooserId ? applyEjectionOrderReveal(state, chooserId, orderReveal).state : undefined
  const orders = preview?.orderMarket
  const board = viewerId === chooserId && preview?.playerBoards.find((item: {playerId: string}) => item.playerId === viewerId)
  const movement = board && orderReveal?.type === 'revealOrders' ? orderReveal.turn.movement : undefined
  return {
    gameId: state.id,
    stateVersion,
    creatorId,
    projection: orders ? {...projection, orderMarket: {
      visibleOrders: orders.visibleOrders,
      remainingOrderCount: orders.remainingOrderIds.length,
    }} : projection,
    events: projectEventsForViewer(events, state, viewerId),
    turnSubmitted: turnSubmitted && !isTurnEnded(stateVersion, events, journal),
    turnClock: turnClock ?? null,
    ...(turnTimeout && {turnTimeout}),
    finalAuctionChoice: getFinalAuctionChoice(state),
    availableMarketColumns: determineAvailableMarketColumns(state, viewerId),
    ...(orderReveal && {orderReveal: {
      allowsManagement: orderReveal.type === 'revealOrders' && !orderReveal.turn.management,
      ...(isEjectionReveal && {ejection: true}),
      ...(typeof movement?.assistantId === 'string' && {movement: {assistantId: movement.assistantId}}),
      ...(board && {slots: [1, 2, 3].flatMap(slot => {
        const order = board.boardOrders[slot]
        return order.orderStatus === 'unfulfilled' ? [] : [{slot, occupied: order.orderId !== null}]
      })}),
    }}),
    ...(journal && {journal: journal.map(entry => ({
      stateVersion: entry.stateVersion,
      events: projectEventsForViewer(entry.events, state, viewerId),
    }))}),
  }
}

export function gameResponse(view: ReturnType<typeof gameView> | null) {
  return Response.json(view, {headers: {...corsHeaders, 'Cache-Control': 'no-store'}})
}

import {determineAvailableMarketColumns, projectEventsForViewer, projectGameForViewer} from '@galerist/game-engine'
import {corsHeaders} from '@supabase/supabase-js/cors'
import {previewOrderReveal, type OrderReveal} from './order-reveal.ts'

export function gameView(
  state: Parameters<typeof projectGameForViewer>[0], stateVersion: number, creatorId: string, viewerId: string,
  events: readonly {type: string}[] = [],
  turnSubmitted = false,
  journal?: readonly {stateVersion: number, events: readonly {type: string}[]}[],
  orderReveal?: OrderReveal,
) {
  const projection = projectGameForViewer(state, viewerId)
  const preview = orderReveal && previewOrderReveal(state, orderReveal)
  const orders = preview?.orderMarket
  const board = viewerId === state.activePlayerId && preview?.playerBoards.find((item: {playerId: string}) => item.playerId === viewerId)
  return {
    gameId: state.id,
    stateVersion,
    creatorId,
    projection: orders ? {...projection, orderMarket: {
      visibleOrders: orders.visibleOrders,
      remainingOrderCount: orders.remainingOrderIds.length,
    }} : projection,
    events: projectEventsForViewer(events, state, viewerId),
    turnSubmitted,
    availableMarketColumns: determineAvailableMarketColumns(state, viewerId),
    ...(orderReveal && {orderReveal: {
      allowsManagement: !orderReveal.turn.management,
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

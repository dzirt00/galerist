import {advanceFinalScoring, advanceTurn, applyTurn, chooseBotStartingLocation, chooseBotTurn,
  declineEjectionOpportunity, getFinalAuctionChoice, resolveStartingReputation, restoreGameState,
  setupComponentCatalog} from '@galerist/game-engine'
import type {SupabaseClient} from '@supabase/supabase-js'
import {isGameSnapshot} from './game-validation.ts'
import {applyEjectionOrderReveal, finishOrderReveal} from './order-reveal.ts'
import {isRecord} from './validation.ts'

type Snapshot = typeof isGameSnapshot extends (value: unknown) => value is infer T ? T : never
const decline = {typeAction: 'DECLINE'}

function nextBotAction(current: Snapshot) {
  const state = restoreGameState(current.snapshot)
  if (state.phase === 'finished' || !state.players.some((player: {kind: string}) => player.kind === 'bot')) return null
  const isBot = (id: string | null) => state.players.some((player: {id: string, kind: string}) => player.id === id && player.kind === 'bot')
  const step = <Action extends {type: string}>(playerId: string, action: Action, transition: ReturnType<typeof applyTurn>) =>
    ({playerId, action, transition})
  if (state.phase === 'setup') {
    const id = state.currentStartingLocationPlayerId
    return id && isBot(id) ? step(id, {type: 'chooseBotStartingLocation'}, chooseBotStartingLocation(state)) : null
  }
  if (state.phase === 'final_scoring') {
    const auction = getFinalAuctionChoice(state)
    if (auction && !isBot(auction.playerId)) return null
    const id = auction?.playerId ?? current.creatorId
    const choice = auction?.artworks[0] && {playerId: id, artworkId: auction.artworks[0].id, goalType: 'curator' as const}
    return step(id, {type: 'advanceFinalScoring', ...(choice && {choice})}, advanceFinalScoring(state, choice))
  }
  const reveal = current.orderReveal
  if (reveal?.type === 'revealOrders') {
    if (!isBot(state.activePlayerId)) return null
    return step(state.activePlayerId, {type: 'finishOrderReveal', orderAction: decline},
      applyTurn(state, finishOrderReveal(reveal, decline)))
  }
  const reputation = state.playerBoards.find((board: {playerId: string, reputationTokenArtworkIds?: Record<string, unknown> | null}) => Object.keys(board.reputationTokenArtworkIds ?? {}).length)
  if (reputation) {
    if (!isBot(reputation.playerId)) return null
    const id = reputation.playerId
    const visitorId = state.vestibuleVisitors.find((item: {playerId: string, vestibuleVisitor: {id: string}}) => item.playerId === id)?.vestibuleVisitor.id
    const request = {boardCellId: setupComponentCatalog.boardReputationCells.find((cell: {reward: string, id: string}) => cell.reward === 'INFLUENCE')!.id,
      ...(visitorId && {visitorId})}
    return step(id, {type: 'resolveStartingReputation', request}, resolveStartingReputation(state, id, request))
  }
  const ejection = state.pendingEjectionOpportunity
  if (ejection) {
    if (!isBot(ejection.playerId)) return null
    return reveal?.type === 'revealEjectionOrders'
      ? step(ejection.playerId, {type: 'finishEjectionOrderReveal', orderAction: decline}, applyEjectionOrderReveal(state, ejection.playerId, reveal))
      : step(ejection.playerId, {type: 'declineEjectionOpportunity'}, declineEjectionOpportunity(state, ejection.playerId))
  }
  if (!isBot(state.activePlayerId)) return null
  if (current.turnSubmitted) return step(state.activePlayerId, {type: 'advanceTurn'}, advanceTurn(state))
  const turn = chooseBotTurn(state)
  return turn ? step(state.activePlayerId, turn, applyTurn(state, turn)) : null
}

/** Persist each bot command with the same version check and action journal used by submit-action. */
export async function processBots(admin: SupabaseClient, initial: Snapshot) {
  const gameId = restoreGameState(initial.snapshot).id
  let current = initial
  let changed = false
  for (let count = 0; count < 12; count++) {
    const next = nextBotAction(current)
    if (!next) break
    const {data, error} = await admin.rpc('submit_bot_action', {
      p_game_id: gameId, p_user_id: next.playerId, p_client_turn_id: crypto.randomUUID(),
      p_state_version: current.stateVersion, p_actions: [next.action],
      p_snapshot: next.transition.state, p_events: next.transition.events,
    })
    if (error) throw new Error('Could not save bot action')
    if (!isRecord(data) || data.outcome !== 'saved' || !isGameSnapshot(data)) break
    current = data
    changed = true
  }
  return changed
}

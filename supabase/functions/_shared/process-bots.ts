import {advanceFinalScoring, advanceTurn, applyTurn, chooseBotStartingLocation, chooseBotTurn,
  declineEjectionOpportunity, getFinalAuctionChoice, resolveStartingReputation, restoreGameState,
  setupComponentCatalog} from '@galerist/game-engine'
import type {SupabaseClient} from '@supabase/supabase-js'
import {isActionEvents, isGameJournal, isGameSnapshot, isTurnEnded} from './game-validation.ts'
import {applyEjectionOrderReveal, finishOrderReveal} from './order-reveal.ts'
import {isRecord} from './validation.ts'

type Snapshot = typeof isGameSnapshot extends (value: unknown) => value is infer T ? T : never
const decline = {typeAction: 'DECLINE'}

function nextAutomaticAction(current: Snapshot) {
  const state = restoreGameState(current.snapshot)
  if (state.phase === 'finished') return null
  const hasBots = state.players.some((player: {kind: string}) => player.kind === 'bot')
  const isBot = (id: string | null) => state.players.some((player: {id: string, kind: string}) => player.id === id && player.kind === 'bot')
  const step = <Action extends {type: string}>(playerId: string, action: Action, transition: ReturnType<typeof applyTurn>) =>
    ({playerId, action, transition})
  if (state.phase === 'setup') {
    const id = state.currentStartingLocationPlayerId
    return id && isBot(id) ? step(id, {type: 'chooseBotStartingLocation'}, chooseBotStartingLocation(state)) : null
  }
  if (state.phase === 'final_scoring') {
    if (!hasBots) return null
    const auction = getFinalAuctionChoice(state)
    if (auction && !isBot(auction.playerId)) return null
    const id = auction?.playerId ?? current.creatorId
    const choice = auction?.artworks[0] && {playerId: id, artworkId: auction.artworks[0].id, goalType: 'curator' as const}
    return step(id, {type: 'advanceFinalScoring', ...(choice && {choice})}, advanceFinalScoring(state, choice))
  }
  const reveal = current.orderReveal
  const events = 'events' in current && isActionEvents(current.events) ? current.events : undefined
  const journal = 'journal' in current && isGameJournal(current.journal) ? current.journal : undefined
  if (current.turnSubmitted && isTurnEnded(current.stateVersion, events, journal)) return null
  if (reveal?.type === 'revealOrders') {
    if (!isBot(state.activePlayerId)) return null
    return step(state.activePlayerId, {type: 'finishOrderReveal', orderAction: decline},
      applyTurn(state, finishOrderReveal(reveal, decline)))
  }
  const reputation = state.playerBoards.find((board: {playerId: string, boardReputationTokens: Record<string, string>,
    reputationTokenArtworkIds?: Record<string, unknown> | null}) => Object.keys(board.reputationTokenArtworkIds ?? {}).length)
  if (reputation) {
    if (!isBot(reputation.playerId)) return null
    const id = reputation.playerId
    const visitorId = state.vestibuleVisitors.find((item: {playerId: string, vestibuleVisitor: {id: string}}) => item.playerId === id)?.vestibuleVisitor.id
    const cells: readonly {id: string, reward: string}[] = setupComponentCatalog.boardReputationCells
    const freeCells = cells.filter(cell => !Object.hasOwn(reputation.boardReputationTokens, cell.id))
    const cell = freeCells.find(item => item.reward === 'INFLUENCE') ?? freeCells.find(item => item.reward === 'HIRE-FREE')
    const request = {...(cell && {boardCellId: cell.id}),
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
  if (current.turnSubmitted) {
    if (!isBot(state.activePlayerId) && !current.automaticTurnAdvance) return null
    return step(state.activePlayerId, {type: 'advanceTurn'}, advanceTurn(state))
  }
  if (!isBot(state.activePlayerId)) return null
  const turn = chooseBotTurn(state)
  return turn ? step(state.activePlayerId, turn, applyTurn(state, turn)) : null
}

/** Сохраняет команды ботов и завершает ходы, ожидающие передачи в сохранённых партиях. */
export async function processAutomaticActions(admin: SupabaseClient, initial: Snapshot) {
  const gameId = restoreGameState(initial.snapshot).id
  let current = initial
  let changed = false
  for (let count = 0; count < 12; count++) {
    const next = nextAutomaticAction(current)
    if (!next) break
    const {data, error} = await admin.rpc('submit_bot_action', {
      p_game_id: gameId, p_user_id: next.playerId, p_client_turn_id: crypto.randomUUID(),
      p_state_version: current.stateVersion, p_actions: [next.action],
      p_snapshot: next.transition.state, p_events: next.transition.events,
    })
    if (error) throw new Error('Could not save bot action')
    if (!isRecord(data) || data.outcome !== 'saved' || !isGameSnapshot(data)) break
    current = {...data, automaticTurnAdvance: initial.automaticTurnAdvance}
    changed = true
  }
  return changed
}

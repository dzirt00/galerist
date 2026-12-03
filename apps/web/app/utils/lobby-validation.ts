import {
  isArrayOf,
  isBoolean,
  isIntegerInRange,
  isNonEmptyString,
  isObject,
  isOneOf,
  isRecord,
  isString,
  isUUID, isUUIDorNull
} from './validation'
import type {GameListItem} from '../types/lobby'
import type {GamePlayer} from '~/GameLobby.vue'
import {isAvailableMarketColumns, isEndConditions, isFinalAuctionChoice, isFinalScoringStage, isGameEvents, isGameJournal,
  isOrderRevealView, isPlayingProjection, isTurnClock, isWinnerIds} from './game-validation'

export interface isGamePlayersResponse {
  players: GamePlayer[],
  gameId: string,
  seat_count: number,
  turnDurationMinutes: number,
  creator_id: string
}

export interface DeleteUser {
  gameId: string
}
export const isSeatCount = isOneOf([2, 3, 4])
export const isTurnDurationMinutes = isOneOf([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
const isGameListItemShape = isObject({
  id: isNonEmptyString, seat_count: isSeatCount, occupiedSeatCount: isIntegerInRange(0, 4),
  hasPassword: isBoolean, turnDurationMinutes: isTurnDurationMinutes, display_name: isNonEmptyString
})

export function isGameListItem(value: unknown): value is GameListItem {
  return isGameListItemShape(value) && value.occupiedSeatCount <= value.seat_count
}

export const isGameList = isArrayOf(isGameListItem)

export const isResponseCreateGame = isObject({
  id: isString, creator_id: isString, seat_count: isSeatCount, hasPassword: isBoolean,
  occupiedSeats: isArrayOf(isObject({user_id: isString})),
  turnDurationMinutes: isTurnDurationMinutes,
  display_name: isNonEmptyString
})

const isGamePlayersResponseShape = isObject({
  gameId: isString,
  creator_id: isUUID,
  seat_count: isSeatCount,
  turnDurationMinutes: isTurnDurationMinutes,
  players: isArrayOf(isObject({
    user_id: isUUIDorNull,
    isReady: isBoolean,
    display_name: isNonEmptyString,
    seat_id: isUUID,
    is_bot: isBoolean,
  })),
})

export function isGamePlayersResponse(value: unknown): value is isGamePlayersResponse {
  return isGamePlayersResponseShape(value) &&
    value.players.every(el => (el.is_bot && el.user_id === null) || (!el.is_bot && el.user_id !== null))
}

export const isReadyResult = isObject({isReady: isBoolean})
export const isSettingsResult = isObject({seat_count: isSeatCount, turnDurationMinutes: isTurnDurationMinutes})
export const isAddBot = isObject({
  gameId: isUUID,
  seat_id: isUUID,
})
const isResponseDeleteUserShare = isObject({gameId: isUUID})

export function isResponseDeleteUser(value: unknown): value is DeleteUser {
  return isResponseDeleteUserShare(value) && !('code' in value)
}
export const isProfile = isObject({id: isNonEmptyString, created_at: isNonEmptyString, display_name: isNonEmptyString})

const isSetupGoal = isObject({id: isNonEmptyString})
const isSetupGoals = isObject({curatorGoal: isSetupGoal, dealerGoal: isSetupGoal})
export const startingLocationLabels = {
  'LOC-ARTISTS_COLONY': 'Сообщество художников',
  'LOC-MEDIA_CENTER': 'Медиацентр',
  'LOC-INTERNATIONAL_MARKET': 'Международный рынок',
  'LOC-SALES_OFFICE': 'Отдел продаж',
} as const
export type StartingLocationId = keyof typeof startingLocationLabels
const isStartingLocationId = (value: unknown): value is StartingLocationId =>
  isString(value) && Object.hasOwn(startingLocationLabels, value)
export const isStateVersion = isIntegerInRange(0, 2_147_483_647)
const isSetupFields = isObject({
  setupStage: isOneOf(['choosing_starting_locations', 'complete']),
  currentStartingLocationPlayerId: isUUIDorNull,
  availableStartingLocationIds: isArrayOf(isStartingLocationId),
})
const isGameViewShape = isObject({
  gameId: isUUID,
  stateVersion: isStateVersion,
  creatorId: isUUID,
  projection: isObject({
    phase: isOneOf(['setup', 'regular_play', 'ending_current_round', 'final_round', 'final_scoring', 'finished']),
    players: isArrayOf(isObject({id: isUUID, name: isNonEmptyString, kind: isOneOf(['human', 'bot'])})),
    activePlayerId: isUUIDorNull,
    privateGoals: isObject({goalsByPlayer: isRecord}),
  }),
})
const isTurnTimeoutVote = isOneOf(['cancel', 'replace'])
const isTurnTimeout = isObject({
  id: isUUID, playerId: isUUID, mode: isOneOf(['resume', 'vote', 'replacing']), canVote: isBoolean,
  eligibleCount: isIntegerInRange(0, 3), cancelVotes: isIntegerInRange(0, 3), replaceVotes: isIntegerInRange(0, 3),
  vote: (value: unknown) => value === null || isTurnTimeoutVote(value),
})

export function readGameView(data: unknown, gameId: string | null, viewerId: string) {
  if (!isGameViewShape(data) || (gameId !== null && data.gameId !== gameId)) return null
  const {players, phase, activePlayerId, privateGoals} = data.projection
  const goals = privateGoals.goalsByPlayer[viewerId]
  const canRevealGoals = phase === 'final_scoring' || phase === 'finished'
  if (!isSetupGoals(goals) || (!canRevealGoals && Object.keys(privateGoals.goalsByPlayer).length !== 1) ||
    !isSeatCount(players.length) || !players.some(player => player.id === viewerId && player.kind === 'human') ||
    !players.some(player => player.id === data.creatorId && player.kind === 'human') ||
    (activePlayerId !== null && !players.some(player => player.id === activePlayerId))) return null
  const {events, journal, turnSubmitted, availableMarketColumns, orderReveal, turnClock, turnTimeout, finalAuctionChoice} = data as Record<string, unknown>
  if ((events !== undefined && !isGameEvents(events)) || (journal !== undefined && !isGameJournal(journal)) ||
    (turnSubmitted !== undefined && !isBoolean(turnSubmitted)) ||
    (availableMarketColumns !== undefined && !isAvailableMarketColumns(availableMarketColumns)) ||
    (orderReveal !== undefined && !isOrderRevealView(orderReveal)) ||
    (turnClock !== undefined && !isTurnClock(turnClock)) ||
    (turnTimeout !== undefined && !isTurnTimeout(turnTimeout)) ||
    (finalAuctionChoice !== undefined && !isFinalAuctionChoice(finalAuctionChoice))) return null
  const isParticipant = (id: string) => players.some(player => player.id === id)
  if ((turnClock && (!isParticipant(turnClock.playerId) || !['regular_play', 'ending_current_round', 'final_round'].includes(phase))) ||
    (turnTimeout && turnTimeout.playerId !== turnClock?.playerId) ||
    (finalAuctionChoice && (!isParticipant(finalAuctionChoice.playerId) || phase !== 'final_scoring' || !finalAuctionChoice.artworks.length))) return null
  const savedEvents = journal?.find(entry => entry.stateVersion === data.stateVersion)?.events
  const turnEnded = events?.some(event => event.type === 'TurnEnded') || savedEvents?.some(event => event.type === 'TurnEnded')
  const view = {gameId: data.gameId, stateVersion: data.stateVersion, creatorId: data.creatorId, players, goals, activePlayerId,
    events: events ?? [], journal, turnSubmitted: turnSubmitted === true && !turnEnded, availableMarketColumns: availableMarketColumns ?? [], orderReveal,
    turnClock: turnClock ?? null, turnTimeout, finalAuctionChoice: finalAuctionChoice ?? null}
  const projection: unknown = data.projection
  const board = isPlayingProjection(projection) ? projection : null
  if (isRecord(projection) && 'playerBoards' in projection && (!board || !board.playerBoards.some(item => item.playerId === viewerId))) return null
  if (phase !== 'setup') {
    const {finalScoringStage, winnerIds} = data.projection as Record<string, unknown>
    if ((finalScoringStage !== undefined && !isFinalScoringStage(finalScoringStage)) ||
      (winnerIds !== undefined && (!isWinnerIds(winnerIds) || !winnerIds.length || !winnerIds.every(isParticipant)))) return null
    return {...view, phase, board, finalScoringStage, winnerIds: winnerIds ?? [],
      endConditions: isEndConditions(projection) ? projection : null}
  }
  if (!isSetupFields(data.projection)) return null
  const {setupStage, currentStartingLocationPlayerId, availableStartingLocationIds} = data.projection
  if (setupStage === 'choosing_starting_locations'
    ? !players.some(player => player.id === currentStartingLocationPlayerId) || !availableStartingLocationIds.length
    : currentStartingLocationPlayerId !== null) return null
  return {...view, phase, board, setupStage, currentStartingLocationPlayerId, availableStartingLocationIds}
}

export type GameView = NonNullable<ReturnType<typeof readGameView>>

import {createGame, replacePlayerWithBot, restoreGameState} from '@galerist/game-engine'
import type {SupabaseClient} from '@supabase/supabase-js'
import {gameCancellationResponse} from '../_shared/game-cancellation.ts'
import {processAutomaticActions} from '../_shared/process-bots.ts'
import {gameResponse, gameView} from '../_shared/game-response.ts'
import {isGameJournal, isGameSnapshot, isTurnTimeoutRequest} from '../_shared/game-validation.ts'
import {jsonError, lobbyExpiredResponse, withAuthenticatedRequest} from '../_shared/http.ts'
import {isGameIdRequest, isGameStartRoster, isSeatCount} from '../_shared/lobby-validation.ts'
import {isRecord, isUUID} from '../_shared/validation.ts'

const failure = 'Не удалось запустить партию. Попробуйте ещё раз.'
const readFailure = 'Не удалось загрузить партию. Попробуйте ещё раз.'

function startError(code: string, gameId: string): Response {
  if (code === 'P1011') return lobbyExpiredResponse(gameId)
  if (code === '42501') return jsonError(403, 'Запустить партию может только текущий создатель комнаты.')
  if (code === 'P0002') return jsonError(404, 'Открытая комната не найдена.')
  if (code === 'P1013') return jsonError(409, 'Для запуска нужны от двух до четырёх участников в пределах вместимости.')
  if (code === 'P1014') return jsonError(409, 'Дождитесь готовности всех участников.')
  if (code === 'P1015') return jsonError(409, 'Состав комнаты изменился. Обновите его и попробуйте ещё раз.')
  return jsonError(500, failure)
}

async function loadGame(admin: SupabaseClient, gameId: string | null, viewerId: string,
  timeout?: {timeoutId: string, decision: string}) {
  const args = {p_game_id: gameId, p_user_id: viewerId}
  const {data, error} = await admin.rpc('game_timeout_request', {
    ...args, ...(timeout && {p_timeout_id: timeout.timeoutId, p_decision: timeout.decision}),
  })
  if (error) return jsonError(500, readFailure)
  if (data === null) return gameId === null ? gameResponse(null) : jsonError(404, 'Партия недоступна.')
  const cancellation = gameCancellationResponse(data)
  if (cancellation) return cancellation
  if (!isGameSnapshot(data)) return jsonError(500, readFailure)
  const state = restoreGameState(data.snapshot)
  if (data.turnTimeout?.mode === 'replacing') {
    const replacement = replacePlayerWithBot(state, data.turnTimeout.playerId)
    const result = await admin.rpc('replace_timed_out_player', {
      p_game_id: state.id, p_timeout_id: data.turnTimeout.id, p_state_version: data.stateVersion, p_snapshot: replacement.state,
    })
    if (result.error) return jsonError(500, readFailure)
    const updated = await admin.rpc('game_timeout_request', {...args, p_game_id: state.id})
    if (updated.error || !isGameSnapshot(updated.data)) return gameCancellationResponse(updated.data) ?? jsonError(500, readFailure)
    if (updated.data.turnTimeout) return projectGame(updated.data, gameId, viewerId)
    return loadGame(admin, state.id, viewerId)
  }
  const game = !data.turnTimeout && await processAutomaticActions(admin, data)
    ? await admin.rpc('game_timeout_request', {...args, p_game_id: state.id}) : {data, error: null}
  if (game.error || !isGameSnapshot(game.data)) return gameCancellationResponse(game.data) ?? jsonError(500, readFailure)
  return projectGame(game.data, gameId, viewerId)
}

function projectGame(data: Parameters<typeof processAutomaticActions>[1], gameId: string | null, viewerId: string) {
  const state = restoreGameState(data.snapshot)
  if (gameId !== null && state.id !== gameId) return jsonError(500, readFailure)
  const {journal, turnSubmitted} = data as Record<string, unknown>
  if (journal !== undefined && !isGameJournal(journal)) return jsonError(500, readFailure)
  return gameResponse(gameView(state, data.stateVersion, data.creatorId, viewerId, [], turnSubmitted === true, journal,
    data.orderReveal, data.turnClock, data.turnTimeout))
}

const start = withAuthenticatedRequest('POST', failure, async (request, {user, createAdminClient}) => {
  const body: unknown = await request.json().catch(() => null)
  if (!isGameIdRequest(body)) return jsonError(400, 'Некорректный ID комнаты.')
  const gameId = body.gameId.toLowerCase()
  const admin = createAdminClient()
  if (admin instanceof Response) return admin
  if (isRecord(body) && ('timeoutId' in body || 'decision' in body)) {
    if (!isTurnTimeoutRequest(body)) return jsonError(400, 'Некорректное решение по таймеру.')
    return loadGame(admin, gameId, user.id, body)
  }
  const args = {p_game_id: gameId, p_user_id: user.id}
  const prepared = await admin.rpc('prepare_game_start', args)
  if (prepared.error) return startError(prepared.error.code, gameId)
  if (isRecord(prepared.data) && 'snapshot' in prepared.data) {
    return loadGame(admin, gameId, user.id)
  }
  if (!isGameStartRoster(prepared.data)) return jsonError(500, failure)

  const players = prepared.data.players
  const playerCount = players.length
  if (!isSeatCount(playerCount)) return jsonError(500, failure)
  // The engine accepts safe integers. Fill all 53 bits without exposing the seed.
  const [high, low] = crypto.getRandomValues(new Uint32Array(2))
  const seed = (high & 0x1f_ffff) * 2 ** 32 + low
  const {state} = createGame({gameId, config: {seed, playerCount}, players})
  const saved = await admin.rpc('start_game', {...args, p_players: players, p_snapshot: state})
  if (saved.error) return startError(saved.error.code, gameId)
  return loadGame(admin, gameId, user.id)
})

const read = withAuthenticatedRequest('GET', readFailure, async (request, {user, createAdminClient}) => {
  const gameId = new URL(request.url).searchParams.get('gameId')
  if (gameId !== null && !isUUID(gameId)) return jsonError(400, 'Некорректный ID комнаты.')
  const admin = createAdminClient()
  if (admin instanceof Response) return admin
  return loadGame(admin, gameId?.toLowerCase() ?? null, user.id)
})

Deno.serve(request => request.method === 'GET' ? read(request) : start(request))

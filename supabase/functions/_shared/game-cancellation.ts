import {jsonError} from './http.ts'
import {isRecord, isUUID} from './validation.ts'

export function gameCancellationResponse(data: unknown) {
  if (!isRecord(data) || data.outcome !== 'cancelled' || !isUUID(data.gameId)) return
  const {code, gameId} = data
  let message: string
  switch (code) {
    case 'GAME_PLAYER_REPLACED': message = 'Участники проголосовали за замену вашего игрока ботом.'; break
    case 'GAME_INACTIVE': message = 'Партия отменена после 24 часов без запросов участников.'; break
    case 'GAME_CANCELLED': message = 'Участники проголосовали за отмену партии.'; break
    default: return
  }
  const response = jsonError(410, message, {code, gameId})
  response.headers.set('Cache-Control', 'no-store')
  return response
}

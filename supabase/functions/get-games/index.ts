import {corsHeaders} from '@supabase/supabase-js/cors'
import {jsonError, withAuthenticatedRequest} from '../_shared/http.ts'
import {isGameListItem} from '../_shared/lobby-validation.ts'
import {isUUID} from '../_shared/validation.ts'

const failure = 'Не удалось восстановить лобби. Попробуйте ещё раз.'

Deno.serve(withAuthenticatedRequest('GET', failure, async (request, {user, createAdminClient}) => {
  const gameId = new URL(request.url).searchParams.get('gameId')
  if (gameId !== null && !isUUID(gameId)) return jsonError(400, 'Некорректный ID комнаты')

  const supabaseAdmin = createAdminClient()
  if (supabaseAdmin instanceof Response) return supabaseAdmin

  const {data, error} = await supabaseAdmin.rpc('get_games', {
    p_user_id: user.id,
    p_game_id: gameId,
  })
  if (error) return jsonError(500, failure)
  if (data === null) {
    return Response.json(null, {status: 200, headers: corsHeaders})
  }
  if (!isGameListItem(data) || data.occupiedSeatCount < 1) {
    return jsonError(500, 'Некорректный ответ сервера')
  }
  const {id, seat_count, occupiedSeatCount, hasPassword, turnDurationMinutes, display_name} = data
  return Response.json({
    id,
    seat_count,
    occupiedSeatCount,
    hasPassword,
    turnDurationMinutes,
    display_name
  }, {status: 200, headers: corsHeaders})
}))

import {applyTurn, chooseBotStartingLocation, chooseStartingLocation, restoreGameState, startGame} from '@galerist/game-engine'
import {gameResponse, gameView} from '../_shared/game-response.ts'
import {isActionEvents, isGameJournal, isGameSnapshot, isSubmitActionRequest} from '../_shared/game-validation.ts'
import {jsonError, withAuthenticatedRequest} from '../_shared/http.ts'
import {finishOrderReveal, prepareOrderReveal, previewOrderReveal} from '../_shared/order-reveal.ts'
import {isRecord} from '../_shared/validation.ts'

const failure = 'Не удалось подтвердить команду. Попробуйте ещё раз.'

Deno.serve(withAuthenticatedRequest('POST', failure, async (request, {user, createAdminClient}) => {
  const body: unknown = await request.json().catch(() => null)
  if (!isSubmitActionRequest(body)) return jsonError(400, 'Некорректная команда партии.')
  const admin = createAdminClient()
  if (admin instanceof Response) return admin

  const gameId = body.gameId.toLowerCase()
  const [action] = body.actions
  const commandPlayerId = action.type === 'perform_turn' ? action.playerId
    : action.type === 'revealOrders' ? action.turn.playerId : user.id
  if (commandPlayerId !== user.id) {
    return jsonError(403, 'Подтверждать ход можно только за своего игрока.')
  }
  const intent = action.type === 'chooseStartingLocation'
    ? {type: action.type, locationId: action.locationId}
    : action.type === 'startGame' || action.type === 'chooseBotStartingLocation' ? {type: action.type}
      : action.type === 'revealOrders' ? prepareOrderReveal(action) : action
  const args = {
    p_game_id: gameId, p_user_id: user.id, p_client_turn_id: body.clientTurnId,
    p_state_version: body.stateVersion, p_actions: [intent],
  }
  const prepared = await admin.rpc('submit_game_action', args)
  if (prepared.error) return jsonError(500, failure)
  if (!isRecord(prepared.data) || prepared.data.outcome !== 'ready') {
    return actionResponse(prepared.data, gameId, user.id)
  }
  if (!isGameSnapshot(prepared.data)) return jsonError(500, failure)
  const state = restoreGameState(prepared.data.snapshot)
  if (state.id !== gameId) return jsonError(500, failure)
  if (action.type === 'startGame' && prepared.data.creatorId !== user.id) {
    return jsonError(403, 'Начать обычную игру может только создатель комнаты.')
  }
  if (action.type === 'chooseBotStartingLocation' && prepared.data.creatorId !== user.id) {
    return jsonError(403, 'Запустить выбор локации бота может только создатель комнаты.')
  }
  const isSetupAction = intent.type === 'startGame' || intent.type === 'chooseStartingLocation' || intent.type === 'chooseBotStartingLocation'
  if (isSetupAction && state.phase !== 'setup') return jsonError(409, 'Подготовка партии уже завершена.')

  const reveal = prepared.data.orderReveal
  const currentView = () => gameView(state, prepared.data.stateVersion, prepared.data.creatorId, user.id, [],
    prepared.data.turnSubmitted === true, undefined, reveal)
  if (!isSetupAction && state.activePlayerId !== user.id) {
    return turnError(403, 'Сейчас ход другого игрока.', currentView())
  }
  if (!isSetupAction && prepared.data.turnSubmitted === true) {
    return turnError(409, 'Этот ход уже подтверждён. Дождитесь разрешения его последствий.', currentView())
  }
  if (reveal && intent.type !== 'finishOrderReveal') {
    return turnError(409, 'Новые заказы уже открыты. Выберите одну из карт или откажитесь от заказа.', currentView())
  }
  if (intent.type === 'finishOrderReveal' && (!reveal || (intent.management &&
    (reveal.turn.management || intent.management.timing !== 'after_location')))) {
    return turnError(409, 'Выберите открытый заказ или откажитесь. Доступно одно действие управления за ход.', currentView())
  }

  let transition
  try {
    switch (intent.type) {
      case 'startGame': transition = startGame(state); break
      case 'chooseStartingLocation': transition = chooseStartingLocation(state, user.id, intent.locationId); break
      case 'chooseBotStartingLocation': transition = chooseBotStartingLocation(state); break
      case 'perform_turn': transition = applyTurn(state, intent); break
      case 'revealOrders':
        previewOrderReveal(state, intent)
        transition = {state: prepared.data.snapshot, events: []}
        break
      case 'finishOrderReveal':
        if (!reveal) return jsonError(500, failure)
        transition = applyTurn(state, finishOrderReveal(reveal, intent.orderAction, intent.management))
        break
    }
  } catch (error) {
    if (!isSetupAction) {
      const reason = error instanceof Error ? turnRejectionReasons.get(error.message) : undefined
      return turnError(409, reason ?? 'Выбранный ход недоступен. Проверьте варианты и ресурсы на поле.', currentView())
    }
    if (error instanceof Error) {
      switch (error.message) {
        case 'Game can only be started after setup is complete':
          return jsonError(409, 'Дождитесь, пока все участники выберут стартовые локации.')
        case 'Only the current player can choose a starting location':
          return jsonError(403, 'Сейчас стартовую локацию выбирает другой игрок.')
        case 'Starting locations can only be chosen during setup':
          return jsonError(409, 'Все стартовые локации уже выбраны.')
        case 'Starting location must be available':
          return jsonError(409, 'Эта стартовая локация уже занята.')
        case 'Current starting location player must be a bot':
          return jsonError(409, 'Сейчас стартовую локацию выбирает человек.')
      }
    }
    return jsonError(500, failure)
  }
  const saved = await admin.rpc('submit_game_action', {
    ...args, p_snapshot: transition.state, p_events: transition.events,
  })
  return saved.error ? jsonError(500, failure) : actionResponse(saved.data, gameId, user.id)
}))

function actionResponse(data: unknown, gameId: string, viewerId: string) {
  if (!isRecord(data)) return jsonError(500, failure)
  const {outcome, events} = data
  if (outcome === 'unavailable') return jsonError(404, 'Партия недоступна.')
  if (outcome === 'request_conflict') {
    return jsonError(409, 'Этот запрос уже использован для другой команды.', {code: 'REQUEST_CONFLICT', gameId})
  }
  if (!isGameSnapshot(data)) return jsonError(500, failure)
  const state = restoreGameState(data.snapshot)
  if (state.id !== gameId) return jsonError(500, failure)
  if (outcome === 'version_conflict') {
    const journal = 'journal' in data && isGameJournal(data.journal) ? data.journal : undefined
    const game = gameView(state, data.stateVersion, data.creatorId, viewerId, [], data.turnSubmitted === true, journal, data.orderReveal)
    const response = jsonError(409, 'Партия обновилась. Проверьте текущее состояние и повторите выбор.', {
      code: 'VERSION_CONFLICT', gameId, game,
    })
    response.headers.set('Cache-Control', 'no-store')
    return response
  }
  if (outcome === 'saved' && isActionEvents(events)) {
    return gameResponse(gameView(state, data.stateVersion, data.creatorId, viewerId, events, data.turnSubmitted === true, undefined, data.orderReveal))
  }
  return jsonError(500, failure)
}

function turnError(status: number, message: string, game: ReturnType<typeof gameView>) {
  const response = jsonError(status, message, {code: 'TURN_REJECTED', gameId: game.gameId, game})
  response.headers.set('Cache-Control', 'no-store')
  return response
}

const turnRejectionReasons = new Map([
  ['Invalid movement', 'Переместите галериста в другую локацию.'],
  ['Opening requires a closed artist', 'Выберите закрытого художника.'],
  ['Player already has an active contract', 'Сначала используйте действующий контракт.'],
  ['Fame bonus requires a selected open artist', 'Выберите открытого художника для бонуса известности.'],
  ['Selected visitor unavailable in permitted source', 'Выбранный посетитель недоступен.'],
  ['Artist bonus requires two different ticket colors', 'Выберите два билета разных цветов.'],
  ['Market column unavailable', 'Эта колонка рынка недоступна с текущими посетителями вестибюля.'],
  ['Market cell occupied', 'Клетку рынка уже заняли.'],
  ['Reputation genre requires acquired artwork', 'Для этого ряда нужна приобретённая работа соответствующего жанра.'],
  ['Player already owns a market reputation token', 'Вы уже получили жетон репутации международного рынка.'],
  ['Collector capacity exceeded', 'В вашей галерее нет места для ещё одного коллекционера.'],
  ['Selected visitor is unavailable in the permitted source', 'Выбранный посетитель недоступен.'],
  ['Insufficient influence for promotion', 'Для следующего уровня рекламы нужно больше влияния.'],
  ['Insufficient coins for auction bid', 'Для ставки не хватает монет.'],
  ['Artwork sale is unavailable', 'Для этой работы больше нет подходящего заказа.'],
  ['Resolve starting reputation before another turn', 'Сначала нужно разрешить стартовую репутацию.'],
  ['Invalid pending ejection opportunity', 'Сначала нужно разрешить выдворение.'],
])

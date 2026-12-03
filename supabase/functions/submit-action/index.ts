import {advanceFinalScoring, advanceTurn, applyEjectionLocationAction, applyEjectionOrderReward, applyEjectionVisitorMovement,
  applyTurn, chooseBotStartingLocation, chooseStartingLocation, declineEjectionOpportunity, getFinalAuctionChoice, hasPendingStartingReputation,
  resolveStartingReputation, restoreGameState, startGame} from '@galerist/game-engine'
import {gameCancellationResponse} from '../_shared/game-cancellation.ts'
import {gameResponse, gameView} from '../_shared/game-response.ts'
import {isActionEvents, isGameJournal, isGameSnapshot, isSubmitActionRequest} from '../_shared/game-validation.ts'
import {jsonError, withAuthenticatedRequest} from '../_shared/http.ts'
import {applyEjectionOrderReveal, finishOrderReveal, prepareEjectionOrderReveal, prepareOrderReveal, previewOrderReveal} from '../_shared/order-reveal.ts'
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
      : action.type === 'revealOrders' ? prepareOrderReveal(action)
        : action.type === 'revealEjectionOrders' ? prepareEjectionOrderReveal(action) : action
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
  const turnSubmitted = prepared.data.turnSubmitted === true
  const currentView = () => gameView(state, prepared.data.stateVersion, prepared.data.creatorId, user.id, [],
    turnSubmitted, undefined, reveal, prepared.data.turnClock)
  const isOrdinaryAction = intent.type === 'perform_turn' || intent.type === 'revealOrders' || intent.type === 'finishOrderReveal'
  if ((isOrdinaryAction || intent.type === 'advanceTurn') && state.activePlayerId !== user.id) {
    return turnError(403, 'Сейчас ход другого игрока.', currentView())
  }
  if (isOrdinaryAction && turnSubmitted) {
    return turnError(409, 'Этот ход уже подтверждён. Дождитесь разрешения его последствий.', currentView())
  }
  const expectedFinish = reveal?.type === 'revealOrders' ? 'finishOrderReveal'
    : reveal?.type === 'revealEjectionOrders' ? 'finishEjectionOrderReveal' : undefined
  if (reveal && intent.type !== expectedFinish) {
    return turnError(409, 'Новые заказы уже открыты. Выберите одну из карт или откажитесь от заказа.', currentView())
  }
  if (intent.type === 'finishOrderReveal' && (reveal?.type !== 'revealOrders' || (intent.management &&
    (reveal.turn.management || intent.management.timing !== 'after_location')))) {
    return turnError(409, 'Выберите открытый заказ или откажитесь. Доступно одно действие управления за ход.', currentView())
  }
  if (intent.type === 'finishEjectionOrderReveal' && reveal?.type !== 'revealEjectionOrders') {
    return turnError(409, 'Сначала откройте новые заказы.', currentView())
  }
  const isEjection = intent.type === 'declineEjectionOpportunity' || intent.type === 'applyEjectionLocationAction' ||
    intent.type === 'applyEjectionOrderReward' || intent.type === 'applyEjectionVisitorMovement' ||
    intent.type === 'revealEjectionOrders' || intent.type === 'finishEjectionOrderReveal'
  if (isEjection && state.pendingEjectionOpportunity?.playerId !== user.id) {
    return turnError(403, 'Действие выдворения доступно только владельцу выдворенной фишки.', currentView())
  }
  if (intent.type === 'advanceTurn' && !turnSubmitted) {
    return turnError(409, 'Сначала подтвердите ход.', currentView())
  }
  if ((isEjection || intent.type === 'resolveStartingReputation') && !turnSubmitted) {
    return turnError(409, 'Последствия доступны после подтверждения хода.', currentView())
  }
  if (intent.type === 'advanceFinalScoring') {
    const auction = getFinalAuctionChoice(state)
    if (auction && auction.playerId !== user.id) {
      return turnError(403, 'Сейчас работу на аукционе выбирает другой игрок.', currentView())
    }
    if (auction && !intent.choice) {
      return turnError(409, 'Выберите аукционную работу и карту целей.', currentView())
    }
    if (intent.choice && intent.choice.playerId !== user.id) {
      return turnError(403, 'Выбирать аукционную работу можно только за себя.', currentView())
    }
  }

  let transition
  try {
    switch (intent.type) {
      case 'startGame': transition = startGame(state); break
      case 'chooseStartingLocation': transition = chooseStartingLocation(state, user.id, intent.locationId); break
      case 'chooseBotStartingLocation': transition = chooseBotStartingLocation(state); break
      case 'perform_turn': transition = applyTurn(state, intent); break
      case 'resolveStartingReputation': transition = resolveStartingReputation(state, user.id, intent.request); break
      case 'declineEjectionOpportunity': transition = declineEjectionOpportunity(state, user.id); break
      case 'applyEjectionLocationAction': transition = applyEjectionLocationAction(state, user.id, intent.command); break
      case 'applyEjectionOrderReward': transition = applyEjectionOrderReward(state, user.id, intent.command); break
      case 'applyEjectionVisitorMovement': transition = applyEjectionVisitorMovement(state, user.id, intent.steps); break
      case 'revealEjectionOrders':
        applyEjectionOrderReveal(state, user.id, intent)
        transition = {state: prepared.data.snapshot, events: []}
        break
      case 'finishEjectionOrderReveal':
        if (reveal?.type !== 'revealEjectionOrders') return jsonError(500, failure)
        transition = applyEjectionOrderReveal(state, user.id, reveal, intent.orderAction)
        break
      case 'advanceTurn': transition = advanceTurn(state); break
      case 'advanceFinalScoring': transition = advanceFinalScoring(state, intent.choice); break
      case 'revealOrders':
        previewOrderReveal(state, intent)
        transition = {state: prepared.data.snapshot, events: []}
        break
      case 'finishOrderReveal':
        if (reveal?.type !== 'revealOrders') return jsonError(500, failure)
        transition = applyTurn(state, finishOrderReveal(reveal, intent.orderAction, intent.management))
        break
    }
    const completesAction = intent.type === 'perform_turn' || intent.type === 'finishOrderReveal' ||
      intent.type === 'resolveStartingReputation' || (isEjection && intent.type !== 'revealEjectionOrders')
    if (completesAction && prepared.data.automaticTurnAdvance === true &&
      !transition.state.pendingEjectionOpportunity && !hasPendingStartingReputation(transition.state)) {
      const next = advanceTurn(transition.state)
      transition = {state: next.state, events: [...transition.events, ...next.events]}
    }
  } catch (error) {
    if (!isSetupAction) {
      const reason = error instanceof Error ? turnRejectionReasons.get(error.message) : undefined
      return turnError(409, reason ?? 'Команда недоступна. Проверьте варианты и ресурсы на поле.', currentView())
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
  const cancellation = gameCancellationResponse(data)
  if (cancellation) return cancellation
  if (!isRecord(data)) return jsonError(500, failure)
  const {outcome, events} = data
  if (outcome === 'unavailable') return jsonError(404, 'Партия недоступна.')
  if (outcome === 'request_conflict') {
    return jsonError(409, 'Этот запрос уже использован для другой команды.', {code: 'REQUEST_CONFLICT', gameId})
  }
  if (!isGameSnapshot(data)) return jsonError(500, failure)
  const state = restoreGameState(data.snapshot)
  if (state.id !== gameId) return jsonError(500, failure)
  if (outcome === 'turn_timeout') {
    return turnError(409, 'Время хода истекло. Откройте решение по таймеру.',
      gameView(state, data.stateVersion, data.creatorId, viewerId, [], data.turnSubmitted === true,
        undefined, data.orderReveal, data.turnClock, data.turnTimeout))
  }
  if (outcome === 'version_conflict') {
    const journal = 'journal' in data && isGameJournal(data.journal) ? data.journal : undefined
    const game = gameView(state, data.stateVersion, data.creatorId, viewerId, [], data.turnSubmitted === true, journal, data.orderReveal, data.turnClock)
    const response = jsonError(409, 'Партия обновилась. Проверьте текущее состояние и повторите выбор.', {
      code: 'VERSION_CONFLICT', gameId, game,
    })
    response.headers.set('Cache-Control', 'no-store')
    return response
  }
  if (outcome === 'saved' && isActionEvents(events)) {
    return gameResponse(gameView(state, data.stateVersion, data.creatorId, viewerId, events, data.turnSubmitted === true, undefined, data.orderReveal, data.turnClock))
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
  ['Board reputation cell unavailable', 'Выберите свободную клетку репутации на планшете.'],
  ['Assistant unavailable in office', 'Выбранного помощника больше нет в вашем офисе.'],
  ['Selected assistant must be in the player office', 'Выбранный помощник больше не находится в вашем офисе.'],
  ['Assistant unavailable at location', 'Выбранный помощник больше не находится на вашей локации.'],
  ['Selected assistant must be at the player location', 'Выбранный помощник больше не находится на вашей локации.'],
  ['Selected visitor must be in player vestibule', 'Выберите посетителя из своего вестибюля.'],
  ['Collector capacity exceeded', 'В вашей галерее нет места для ещё одного коллекционера.'],
  ['Selected visitor is unavailable in the permitted source', 'Выбранный посетитель недоступен.'],
  ['Insufficient influence for promotion', 'Для следующего уровня рекламы нужно больше влияния.'],
  ['Insufficient coins for auction bid', 'Для ставки не хватает монет.'],
  ['Artwork sale is unavailable', 'Для этой работы больше нет подходящего заказа.'],
  ['Resolve starting reputation before another turn', 'Сначала нужно разрешить стартовую репутацию.'],
  ['Invalid pending ejection opportunity', 'Сначала нужно разрешить выдворение.'],
  ['Resolve starting reputation before advancing turn', 'Сначала нужно разрешить стартовую репутацию.'],
  ['Cannot advance turn with a pending ejection opportunity', 'Сначала нужно разрешить выдворение.'],
  ['Resolve starting reputation before ejection', 'Сначала нужно разрешить стартовую репутацию.'],
  ['Choose an available reputation board cell', 'Выберите доступную клетку репутации на планшете.'],
  ['Choose a visitor from own vestibule', 'Выберите посетителя из своего вестибюля.'],
  ['No pending starting reputation', 'У вас нет ожидающей стартовой репутации.'],
  ['Auction artwork unavailable', 'Выбранная аукционная работа недоступна.'],
])

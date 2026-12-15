import {describe, expect, it} from 'vitest'
import {applyTurn, applyEjectionLocationAction, calculateGoalCardCoins, chooseBotAuctionAward, chooseBotEjection, chooseBotStartingLocation, chooseBotTurn,
  chooseStartingLocation, createGame, getFinalAuctionChoice, replacePlayerWithBot, restoreGameState,
  setupComponentCatalog, startGame, type GameState} from '../src/index.js'

describe('first-level bot', () => {
  it('leaves a spare assistant on departure and preserves its owner across a snapshot', () => {
    const players = Array.from({length: 3}, (_, i) => ({id: String(i), name: 'Игрок ' + (i + 1), kind: 'bot' as const}))
    let {state} = createGame({gameId: 'simulation', config: {seed: 1, playerCount: 3}, players})
    while (state.currentStartingLocationPlayerId) state = chooseBotStartingLocation(state).state
    const start = startGame(state).state
    const original = JSON.stringify(start)
    const command = chooseBotTurn(start)!
    const playerId = start.activePlayerId
    const board = start.playerBoards.find(item => item.playerId === playerId)!
    const location = setupComponentCatalog.startingLocationOrder.find(id => id === board.galleristPosition)!
    const assistantId = command.movement.assistantId
    expect(board.assistants.assistantOfficeIds).toContain(assistantId)
    const next = restoreGameState(JSON.parse(JSON.stringify(applyTurn(start, command).state)))
    expect(next.assistantByLocation[location]).toEqual({playerId, assistantId})
    expect(next.playerBoards.find(item => item.playerId === playerId)!.assistants.assistantOfficeIds)
      .not.toContain(assistantId)
    expect(JSON.stringify(start)).toBe(original)
  })

  it('uses two tickets and replays a productive response for the displaced bot', () => {
    const players = Array.from({length: 4}, (_, i) => ({id: String(i), name: 'Игрок ' + (i + 1), kind: 'bot' as const}))
    let {state} = createGame({gameId: 'simulation', config: {seed: 0, playerCount: 4}, players})
    while (state.currentStartingLocationPlayerId) state = chooseBotStartingLocation(state).state
    const start = startGame(state).state
    expect(chooseBotEjection(start)).toBeNull()
    const command = chooseBotTurn(start)!
    expect(command.management?.command.visitorMovementSteps).toHaveLength(2)
    const pending = applyTurn(start, command).state
    const saved = JSON.stringify(pending)
    const id = pending.pendingEjectionOpportunity!.playerId
    expect(chooseBotTurn(pending)).toBeNull()
    const choice = chooseBotEjection(pending)!
    expect(choice).toEqual(chooseBotEjection(restoreGameState(JSON.parse(saved))))
    if (choice.action.type !== 'applyEjectionLocationAction') throw new Error('Expected a location action')
    expect(choice.transition).toEqual(applyEjectionLocationAction(pending, id, choice.action.command))
    expect(choice.transition.state.pendingEjectionOpportunity).toBeNull()
    expect(choice.transition.state.activePlayerId).toBe(start.activePlayerId)
    expect(JSON.stringify(pending)).toBe(saved)
    expect(chooseBotEjection({...pending, players: pending.players.map(player =>
      player.id === id ? {...player, kind: 'human'} : player)})).toBeNull()
  })

  function playing() {
    const players = [{id: 'human', name: 'Анна', kind: 'human'}, {id: 'bot', name: 'Бот', kind: 'bot'}] as const
    let {state} = createGame({gameId: 'test', config: {seed: 19, playerCount: 2}, players})
    while (state.currentStartingLocationPlayerId) {
      state = state.currentStartingLocationPlayerId === 'bot' ? chooseBotStartingLocation(state).state :
        chooseStartingLocation(state, 'human', state.availableStartingLocationIds[0]!).state
    }
    return startGame(state).state
  }

  it('keeps the original player ID and uses a reproducible engine command on a restored snapshot', () => {
    const state = playing()
    const activeId = state.activePlayerId
    const botState = state.players.find(player => player.id === activeId)!.kind === 'human'
      ? replacePlayerWithBot(state, activeId).state : state
    const snapshot = restoreGameState(JSON.parse(JSON.stringify(botState)))
    const action = chooseBotTurn(botState)
    expect(action?.playerId).toBe(activeId)
    expect(chooseBotTurn(snapshot)).toEqual(action)
    expect(applyTurn(snapshot, action!).events).toEqual(applyTurn(botState, action!).events)
    expect(botState.activePlayerId).toBe(activeId)
    expect(botState.playerBoards).toEqual(state.playerBoards)
  })

  it('keeps the old player and board intact after replacing a human', () => {
    const state = playing()
    const replaced = replacePlayerWithBot(state, 'human').state
    expect(replaced.players.find(player => player.id === 'human')).toMatchObject({name: 'Бот', kind: 'bot'})
    expect(state.players.find(player => player.id === 'human')).toMatchObject({name: 'Анна', kind: 'human'})
    expect(replaced.playerBoards).toEqual(state.playerBoards)
    expect(restoreGameState(JSON.parse(JSON.stringify(replaced)))).toEqual(replaced)
  })

  it('chooses the auction goal with the larger increase in final coins', () => {
    const playingState = playing()
    const state: GameState = {...playingState, phase: 'final_scoring', finalScoringStage: 'auction',
      activePlayerId: null, endTriggeredRound: playingState.round, finalInfluenceScored: false,
      internationalMarket: {...playingState.internationalMarket, marketAssistants: [{
        cellId: setupComponentCatalog.marketBidCells[0]!.id, playerId: 'bot', assistantId: 'ASSISTANT-3', bid: 1,
      }]}}
    const pending = getFinalAuctionChoice(state)!
    const award = chooseBotAuctionAward(state)!
    const board = state.playerBoards.find(item => item.playerId === pending.playerId)!
    const goals = state.privateGoals.goalsByPlayer[pending.playerId]!
    const genre = setupComponentCatalog.artworks.find(item => item.id === award.artworkId)!.genre
    const exhibited = board.gallery.artworkSlots.flatMap(item => item
      ? [setupComponentCatalog.artworks.find(artwork => artwork.id === item.artworkId)!.genre] : [])
    const sold = board.soldArtworkIds.map(id => setupComponentCatalog.artworks.find(item => item.id === id)!.genre)
    const curatorGain = calculateGoalCardCoins(goals.curatorGoal, [...exhibited, genre])
      - calculateGoalCardCoins(goals.curatorGoal, exhibited)
    const dealerGain = calculateGoalCardCoins(goals.dealerGoal, [...sold, genre])
      - calculateGoalCardCoins(goals.dealerGoal, sold)
    expect(award.goalType).toBe(curatorGain >= dealerGain ? 'curator' : 'dealer')
    expect(award.playerId).toBe(pending.playerId)
  })
})

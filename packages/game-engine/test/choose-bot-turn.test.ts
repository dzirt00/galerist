import {describe, expect, it} from 'vitest'
import {applyTurn, chooseBotStartingLocation, chooseBotTurn, chooseStartingLocation, createGame,
  replacePlayerWithBot, restoreGameState, startGame} from '../src/index.js'

describe('first-level bot', () => {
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
})

import {strict as assert} from 'node:assert'
import {
  advanceFinalScoring, advanceTurn, applyTurn, chooseBotStartingLocation, chooseBotTurn, chooseStartingLocation,
  createGame, declineEjectionOpportunity, getFinalAuctionChoice, resolveStartingReputation,
  replacePlayerWithBot, restoreGameState, startGame,
} from '../dist/index.js'

const startingSeed = Number(process.argv[2] ?? 0)
const seedCount = Number(process.argv[3] ?? 1)
const humanCount = process.argv.includes('--mixed') ? 2 : process.argv.includes('--solo') ? 1 : 0
assert.ok(Number.isSafeInteger(startingSeed) && Number.isSafeInteger(seedCount) && seedCount > 0)

const failures = []
let completed = 0
let total = 0
for (let seed = startingSeed; seed < startingSeed + seedCount; seed++) {
  for (const playerCount of [2, 3, 4]) {
    if (playerCount <= humanCount) continue
    total++
    const players = Array.from({length: playerCount}, (_, index) => ({
      id: String(index), name: 'Игрок ' + (index + 1), kind: index < humanCount ? 'human' : 'bot',
    }))
    try {
      let {state} = createGame({gameId: 'simulation', config: {seed, playerCount}, players})
      while (state.currentStartingLocationPlayerId !== null) {
        const id = state.currentStartingLocationPlayerId
        state = players.find(player => player.id === id).kind === 'human'
          ? chooseStartingLocation(state, id, state.availableStartingLocationIds[0]).state
          : chooseBotStartingLocation(state).state
      }
      state = startGame(state).state
      for (let turn = 0; state.phase !== 'finished' && turn < 180; turn++) {
        if (state.phase === 'final_scoring') {
          const auction = getFinalAuctionChoice(state)
          state = advanceFinalScoring(state, auction ? {
            playerId: auction.playerId, artworkId: auction.artworks[0].id, goalType: 'curator',
          } : undefined).state
          continue
        }
        const actor = state.players.find(player => player.id === state.activePlayerId)
        // A scripted human uses the same legal candidates and submits to the original mixed snapshot.
        const command = chooseBotTurn(actor.kind === 'human' ? replacePlayerWithBot(state, actor.id).state : state)
        if (!command) {
          const player = state.players.find(item => item.id === state.activePlayerId)
          const board = state.playerBoards.find(item => item.playerId === state.activePlayerId)
          const details = process.argv.includes('--debug') ? `: ${JSON.stringify({
            player, board, plaza: state.plazaVisitors, vestibule: state.vestibuleVisitors,
            artists: state.artistMarket.slots, tickets: state.ticketOffice,
          })}` : ''
          throw new Error(`no candidate on turn ${turn + 1}${details}`)
        }
        state = applyTurn(state, command).state
        const reputation = state.playerBoards.find(board => Object.keys(board.reputationTokenArtworkIds ?? {}).length)
        if (reputation) {
          const visitor = state.vestibuleVisitors.find(item => item.playerId === reputation.playerId)
          state = resolveStartingReputation(state, reputation.playerId, {
            boardCellId: 'BOARD-REP-R3-L', ...(visitor && {visitorId: visitor.vestibuleVisitor.id}),
          }).state
        }
        if (state.pendingEjectionOpportunity) {
          state = declineEjectionOpportunity(state, state.pendingEjectionOpportunity.playerId).state
        }
        state = advanceTurn(state).state
      }
      assert.equal(state.phase, 'finished')
      assert.deepEqual(restoreGameState(JSON.parse(JSON.stringify(state))), state)
      completed++
    } catch (error) {
      failures.push({seed, playerCount, error: error.message})
      console.error(JSON.stringify(failures.at(-1)))
    }
  }
}

console.log(`Completed ${completed}/${total} games from seed ${startingSeed}.`)
if (failures.length) process.exitCode = 1

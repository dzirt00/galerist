import {strict as assert} from 'node:assert'
import {
  advanceFinalScoring, advanceTurn, applyTurn, chooseBotEjection, chooseBotAuctionAward, chooseBotStartingLocation, chooseBotTurn, chooseStartingLocation,
  createGame, declineEjectionOpportunity, getFinalAuctionChoice, resolveStartingReputation,
  replacePlayerWithBot, restoreGameState, startGame,
  setupComponentCatalog,
} from '../dist/index.js'

const startingSeed = Number(process.argv[2] ?? 0)
const seedCount = Number(process.argv[3] ?? 1)
const humanCount = process.argv.includes('--mixed') ? 2 : process.argv.includes('--solo') ? 1 : 0
assert.ok(Number.isSafeInteger(startingSeed) && Number.isSafeInteger(seedCount) && seedCount > 0)

// Supply a saved choose-bot-turn.js from the previous build next to the engine modules.
const baselinePath = process.argv.find(arg => arg.startsWith('--baseline='))?.split('=')[1]
const baseline = baselinePath ? await import(baselinePath) : null
const seats = baseline ? [0, 1, 2, 3] : [null]
const failures = []
let completed = 0
let total = 0
for (let seed = startingSeed; seed < startingSeed + seedCount; seed++) {
  for (const seat of seats) for (const playerCount of baseline ? [4] : [2, 3, 4]) {
    const old = id => baseline && Number(id) !== seat
    const responses = {}
    const assistants = Array(playerCount).fill(0)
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
          // Script a human auction choice without changing the saved players.
          const choice = auction ? chooseBotAuctionAward({...state, players: state.players.map(player =>
            player.id === auction.playerId ? {...player, kind: 'bot'} : player)}) : undefined
          state = advanceFinalScoring(state, choice).state
          continue
        }
        const actor = state.players.find(player => player.id === state.activePlayerId)
        // A scripted human uses the same legal candidates and submits to the original mixed snapshot.
        const choose = old(actor.id) ? baseline.chooseBotTurn : chooseBotTurn
        const command = choose(actor.kind === 'human' ? replacePlayerWithBot(state, actor.id).state : state)
        if (!command) {
          const player = state.players.find(item => item.id === state.activePlayerId)
          const board = state.playerBoards.find(item => item.playerId === state.activePlayerId)
          const details = process.argv.includes('--debug') ? `: ${JSON.stringify({
            player, board, plaza: state.plazaVisitors, vestibule: state.vestibuleVisitors,
            artists: state.artistMarket.slots, tickets: state.ticketOffice,
          })}` : ''
          throw new Error(`no candidate for ${old(actor.id) ? "baseline" : "current"} on turn ${turn + 1}${details}`)
        }
        if (command.movement.assistantId) assistants[Number(actor.id)]++
        state = applyTurn(state, command).state
        for (let pending = 0; pending < 4; pending++) {
          const reputation = state.playerBoards.find(board => Object.keys(board.reputationTokenArtworkIds ?? {}).length)
          if (reputation) {
            const visitor = state.vestibuleVisitors.find(item => item.playerId === reputation.playerId)
            const colors = setupComponentCatalog.ticketColors
            const choices = {
              fameArtistId: state.artistMarket.slots.find(artist => artist.isOpen)?.artistId,
              requestedTicketColors: colors.slice(0, 2),
              replacementColorsByRequestedColor: Object.fromEntries(colors.map(color =>
                [color, colors.find(other => other !== color)])),
              visitorType: state.plazaVisitors.find(item => item.type !== 'W')?.type ?? 'B',
            }
            const cells = setupComponentCatalog.boardReputationCells.filter(cell =>
              !Object.hasOwn(reputation.boardReputationTokens, cell.id))
            const priority = cell => cell.reward === 'INFLUENCE' ? 0 : cell.reward === 'HIRE-FREE' ? 1 : 2
            cells.sort((a, b) => priority(a) - priority(b))
            let resolved = false
            for (const cell of cells) {
              try {
                state = resolveStartingReputation(state, reputation.playerId, {
                  boardCellId: cell.id, ...(visitor && {visitorId: visitor.vestibuleVisitor.id}), choices,
                }).state
                resolved = true
                break
              } catch { /* Try another legal board reward. */ }
            }
            if (!resolved) {
              if (cells.length) throw new Error('no valid starting reputation choice')
              state = resolveStartingReputation(state, reputation.playerId).state
            }
            continue
          }
          if (!state.pendingEjectionOpportunity) break
          const id = state.pendingEjectionOpportunity.playerId
          if ((old(id) && !baseline.chooseBotEjection) || state.players.find(player => player.id === id).kind === 'human') {
            state = declineEjectionOpportunity(state, id).state
          } else {
            const choice = old(id) ? baseline.chooseBotEjection(state) : chooseBotEjection(state)
            if (!old(id)) responses[choice.action.type] = (responses[choice.action.type] ?? 0) + 1
            state = choice.transition.state
          }
        }
        state = advanceTurn(state).state
      }
      assert.equal(state.phase, 'finished')
      assert.deepEqual(restoreGameState(JSON.parse(JSON.stringify(state))), state)
      completed++
      console.log(JSON.stringify({seed, playerCount, seat, responses, assistants, winners: state.winnerIds,
        market: state.players.map(player => state.internationalMarket.marketAssistants
          .filter(item => item.playerId === player.id).map(item => item.cellId)),
        coins: state.players.map(player => ({id: player.id, coins: player.coins}))}))
    } catch (error) {
      failures.push({seed, playerCount, seat, error: error.message})
      console.error(JSON.stringify(failures.at(-1)))
    }
  }
}

console.log(`Completed ${completed}/${total} games from seed ${startingSeed}.`)
if (failures.length) process.exitCode = 1

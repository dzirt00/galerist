import { deepFreeze, setupComponentCatalog } from './component-catalog.js'
import type { GameState, PlayerId } from './types.js'
import { getAvailableArtworkSales } from './available-artwork-sales.js'
import { hasPendingStartingReputation } from './starting-reputation.js'

/** Создаёт проекцию для viewer без seed и скрытых порядков по ADR-001. */
export function projectGameForViewer(
  state: GameState,
  viewerId: PlayerId | null,
) {
  if (viewerId !== null && !state.players.some(player => player.id === viewerId)) {
    throw new Error('Viewer must be a player or null')
  }

  // До подсчёта видны только собственные цели; наблюдатель не получает ни одной.
  const revealAllGoals = state.phase === 'final_scoring' || state.phase === 'finished'
  const visibleGoals = revealAllGoals
    ? state.privateGoals.goalsByPlayer
    : viewerId === null
      ? {}
      : { [viewerId]: state.privateGoals.goalsByPlayer[viewerId]! }

  const phaseFields = state.phase === 'setup'
    ? {
        setupStage: state.setupStage,
        currentStartingLocationPlayerId: state.currentStartingLocationPlayerId,
        availableStartingLocationIds: state.availableStartingLocationIds,
      }
    : {
        firstPlayerId: state.firstPlayerId,
        ...('endTriggeredRound' in state
          ? { endTriggeredRound: state.endTriggeredRound }
          : {}),
      }
  const winnerIds = (state.phase === 'finished' && 'winnerIds' in state) ? state.winnerIds : undefined
  const playerBoard = viewerId === null ? undefined : state.playerBoards.find(board => board.playerId === viewerId)
  if (viewerId !== null && !playerBoard) throw new Error('Viewer player board is missing')

  const visitorCountsByType = { W: 0, B: 0, R: 0 }
  for (const visitor of state.visitorBag.visitors) {
    visitorCountsByType[visitor.type]++
  }

  const projection = {
    config: { playerCount: state.config.playerCount },
    players: state.players,
    phase: state.phase,
    status: state.status,
    round: state.round,
    ticketOfficeEmptyReached: state.ticketOfficeEmptyReached,
    visitorBagEmptyReached: state.visitorBagEmptyReached,
    twoSuperstarsReached: state.twoSuperstarsReached,
    auctionAwards: state.auctionAwards,
    ...('finalScoringStage' in state ? { finalScoringStage: state.finalScoringStage } : {}),
    activePlayerId: state.activePlayerId,
    assistantByLocation: state.assistantByLocation,
    ...phaseFields,
    orderMarket: {
      visibleOrders: state.orderMarket.visibleOrders,
      remainingOrderCount: state.orderMarket.remainingOrderIds.length,
    },
    ticketOffice: state.ticketOffice,
    ticketDiscard: state.ticketDiscard,
    promotionSupply: state.promotionSupply,
    artistMarket: {
      slots: state.artistMarket.slots,
      unselectedArtistCount: state.artistMarket.unselectedArtistIds.length,
    },
    artistSetup: {
      slots: state.artistSetup.slots,
      unusedBonusCount: state.artistSetup.unusedBonuses.length,
    },
    visitorBag: { visitorCount: state.visitorBag.visitors.length, visitorCountsByType },
    internationalMarket: {
      marketAssistants: state.internationalMarket.marketAssistants,
      marketReputationCells: state.internationalMarket.marketReputationCells,
      locationReputationTokens: state.internationalMarket.locationReputationTokens,
      remainingReputationTokenCount: state.internationalMarket.remainingReputationTokenIds.length,
    },
    artworkMarket: {
      openArtworksByGenre: state.artworkMarket.openArtworksByGenre,
      deferredArtworkCount: setupComponentCatalog.genreOrder.length,
      remainingArtworkCountsByGenre: Object.fromEntries(
        setupComponentCatalog.genreOrder.map(genre => [
          genre,
          state.artworkMarket.remainingArtworksByGenre[genre].length,
        ]),
      ),
    },
    masterpieceAuction: state.masterpieceAuction,
    privateGoals: {
      goalsByPlayer: visibleGoals,
      remainingCuratorGoalCount: state.privateGoals.remainingCuratorGoals.length,
      remainingDealerGoalCount: state.privateGoals.remainingDealerGoals.length,
    },
    pendingEjectionOpportunity: state.pendingEjectionOpportunity,
    pendingStartingReputation: hasPendingStartingReputation(state),
    playerBoards: state.playerBoards,
    availableArtworkSales: playerBoard ? getAvailableArtworkSales(playerBoard) : [],
    plazaVisitors: state.plazaVisitors,
    vestibuleVisitors: state.vestibuleVisitors,
    winnerIds,
    intermediateScoringStatus: state.intermediateScoringStatus
  }

  // Независимая копия не позволяет проекции ссылаться на изменяемые объекты входного снимка.
  return deepFreeze(structuredClone(projection))
}

export type ProjectedGameState = ReturnType<typeof projectGameForViewer>

import {setupComponentCatalog} from './component-catalog.js'
import {calculateGoalCardCoins, getFinalAuctionChoice} from './final-scoring.js'
import type {AuctionAward, GameState} from './types.js'

/** Chooses the auction artwork and goal that maximize this bot's final coins. */
export function chooseBotAuctionAward(state: GameState): AuctionAward | null {
  const pending = getFinalAuctionChoice(state)
  if (!pending || state.players.find(player => player.id === pending.playerId)?.kind !== 'bot') return null
  const board = state.playerBoards.find(item => item.playerId === pending.playerId)
  const goals = state.privateGoals.goalsByPlayer[pending.playerId]
  if (!board || !goals) return null
  const genreByArtworkId = new Map(setupComponentCatalog.artworks.map(artwork => [artwork.id, artwork.genre] as const))
  const exhibited = board.gallery.artworkSlots.flatMap(item => item ? [genreByArtworkId.get(item.artworkId)!] : [])
  const sold = board.soldArtworkIds.map(id => genreByArtworkId.get(id)!)
  const curatorBase = calculateGoalCardCoins(goals.curatorGoal, exhibited)
  const dealerBase = calculateGoalCardCoins(goals.dealerGoal, sold)
  let best: {award: AuctionAward, coins: number} | null = null
  for (const artwork of pending.artworks) {
    for (const goalType of ['curator', 'dealer'] as const) {
      const gain = goalType === 'curator'
        ? calculateGoalCardCoins(goals.curatorGoal, [...exhibited, artwork.genre]) - curatorBase
        : calculateGoalCardCoins(goals.dealerGoal, [...sold, artwork.genre]) - dealerBase
      const coins = artwork.coins + gain
      if (!best || coins > best.coins) {
        best = {award: {playerId: pending.playerId, artworkId: artwork.id, goalType}, coins}
      }
    }
  }
  return best?.award ?? null
}

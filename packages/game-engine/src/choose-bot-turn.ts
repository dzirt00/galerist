import {createHash} from 'node:crypto'
import {applyTurn} from './apply-turn.js'
import {setupComponentCatalog as catalog, type SetupTicketColor, type StartingLocationId} from './component-catalog.js'
import {getAvailableArtworkSales} from './available-artwork-sales.js'
import {validateArtworkPurchaseAvailability} from './artwork-purchase-payment-state.js'
import {determineAvailableMarketColumns} from './international-market.js'
import {getTurnDraftVisitorMovementOptions} from './turn-draft-choices.js'
import {calculateGoalCardCoins} from './final-scoring.js'
import type {ConfirmedTurnCommand, GameState, LocationActionCommand} from './types.js'
import type {OrderRewardChoices} from './order-reward-effect.js'

const sales = 'LOC-SALES_OFFICE'
const artists = 'LOC-ARTISTS_COLONY'
const media = 'LOC-MEDIA_CENTER'
const market = 'LOC-INTERNATIONAL_MARKET'
const slots = [1, 2, 3] as const

/** Chooses a reproducible legal turn by evaluating candidates with the same command used for human turns. */
export function chooseBotTurn(state: GameState): ConfirmedTurnCommand | null {
  const activePlayer = state.players.find(item => item.id === state.activePlayerId)
  const activeBoard = state.playerBoards.find(item => item.playerId === activePlayer?.id)
  if (activePlayer?.kind !== 'bot' || !activeBoard) return null
  const player = activePlayer
  const board = activeBoard
  const playerId = player.id
  const goal = state.privateGoals.goalsByPlayer[playerId]
  const genreByArtworkId = new Map(catalog.artworks.map(artwork => [artwork.id, artwork.genre] as const))
  function positionValue(position: GameState) {
    const playerBoard = position.playerBoards.find(item => item.playerId === playerId)!
    const exhibited = playerBoard.gallery.artworkSlots.flatMap(item => item ? [item] : [])
    const exhibitedGenres = exhibited.map(item => genreByArtworkId.get(item.artworkId)!)
    const soldGenres = playerBoard.soldArtworkIds.map(id => genreByArtworkId.get(id)!)
    const completedOrders = Object.values(playerBoard.boardOrders).filter(order => order.orderStatus === 'completed').length
    const exhibitionValue = exhibited.reduce((sum, item) => sum + item.saleValue, 0)
    const curatorValue = goal ? calculateGoalCardCoins(goal.curatorGoal, exhibitedGenres) : 0
    const dealerValue = goal ? calculateGoalCardCoins(goal.dealerGoal, soldGenres) : 0
    return exhibitionValue * 0.9 + curatorValue * 0.9 + dealerValue * 0.9 + completedOrders * 4
  }
  const currentPositionValue = positionValue(state)
  const colors = [...catalog.ticketColors].sort((a, b) => state.ticketOffice.ticketsByColor[b] - state.ticketOffice.ticketsByColor[a])
  const firstColor = colors[0]!
  const twoColors = colors.slice(0, 2)
  const fameArtistId = state.artistMarket.slots.find(artist => artist.isOpen && artist.fame !== 19)?.artistId
  const choices = {
    requestedTicketColors: twoColors,
    ...(fameArtistId && {fameArtistId}),
    visitorType: state.plazaVisitors.find(visitor => visitor.type !== 'W')?.type ?? 'B',
    orderActions: [{typeAction: 'DECLINE'}],
  } as const satisfies OrderRewardChoices
  const replacementColorsByRequestedColor = Object.fromEntries(colors.map(color =>
    [color, colors.find(replacement => replacement !== color)!]))
  const tickets = {replacementColorsByRequestedColor}
  let best: {command: ConfirmedTurnCommand, score: number, weight: number} | undefined
  const candidates: {command: ConfirmedTurnCommand, weight: number}[] = []
  const officeAssistant = board.assistants.assistantOfficeIds[0]
  const currentLocation = catalog.startingLocationOrder.find(location => location === board.galleristPosition)
  const canLeaveAssistant = officeAssistant !== undefined && currentLocation !== undefined
    && state.assistantByLocation[currentLocation] === null
  const availableOrderRewards = officeAssistant ? slots.filter(slot => {
    const order = board.boardOrders[slot]
    return order.orderId && order.assistant === null
  }).flatMap(orderSlot => [choices, {...choices, requestedTicketColors: [firstColor]}].map(rewardChoices => ({
    category: 'management_action' as const, orderCardReward: {orderSlot, assistantId: officeAssistant,
      choices: {...rewardChoices, ...tickets}},
  }))) : []

  function consider(locationId: StartingLocationId, action: Omit<LocationActionCommand, 'category'>, weight = 0, assistantId?: string) {
    if (board.galleristPosition === locationId) return
    const locationAction = {category: 'location_action' as const, ...action}
    const command: ConfirmedTurnCommand = {type: 'perform_turn', playerId, movement: {
      category: 'movement', locationId, ...(assistantId && {assistantId}),
    }, locationAction}
    candidates.push({command, weight})
    if (!score(command, weight)) return
    const steps = getTurnDraftVisitorMovementOptions(state, playerId, board.gallery.visitors, [], locationAction)
      .filter(option => option.destination !== 'plaza' && player.ticketsByColor[option.visitor.type] > 0)
    for (const candidate of steps) score({...command, management: {timing: 'after_location', command: {
      category: 'management_action', visitorMovementSteps: [{visitorId: candidate.visitor.id, destination: candidate.destination}],
    }}}, weight)
  }

  function score(option: ConfirmedTurnCommand, weight: number) {
    let result: ReturnType<typeof applyTurn>
    try {
      result = applyTurn(state, option)
    } catch {
      return false
    }
    const next = result.state.players.find(item => item.id === playerId)!
    const nextBoard = result.state.playerBoards.find(item => item.playerId === playerId)!
    const jitter = createHash('sha256').update(JSON.stringify([state.config.seed, state.round, option]), 'utf8').digest()[0]! / 256
    const fame = result.events.reduce((sum, event) =>
      sum + (event.type === 'ArtistFameIncreased' ? (event.fame - event.previousFame) * 0.5 + Number(event.fame === 19) * 3 : 0), 0)
    const saleOpportunity = result.events.reduce((sum, event) =>
      sum + (event.type === 'ArtworkSold' ? Math.max(0, event.saleValue - 8) * 0.6 : 0), 0)
    const ticketSupply = colors.reduce((sum, color) =>
      sum + state.ticketOffice.ticketsByColor[color] - result.state.ticketOffice.ticketsByColor[color], 0)
    const usableAssistants = nextBoard.assistants.assistantOfficeIds.length + nextBoard.locationAssistants.length
    const lowReserves = Math.max(0, 5 - next.coins) * 2 + Math.max(0, 2 - next.influence) * 1.5
    const noAssistants = usableAssistants === 0 ? 6 : 0
    const score = weight + jitter / 4 + (next.coins - player.coins) * 0.8 + (next.influence - player.influence) * 0.48
      + (next.acquiredArtworkCount - player.acquiredArtworkCount) * 1 + (next.soldArtworkCount - player.soldArtworkCount) * 2
      + positionValue(result.state) - currentPositionValue
      + (nextBoard.gallery.visitors.length - board.gallery.visitors.length) * 9
      + result.events.filter(event => event.type === 'VisitorMoved').length * 0.65
      + fame + saleOpportunity + ticketSupply * 0.85 + (state.visitorBag.visitors.length - result.state.visitorBag.visitors.length)
      - lowReserves - noAssistants
    if (!best || score > best.score) best = {command: option, score, weight}
    return true
  }

  for (const artist of state.artistMarket.slots) {
    const artistId = artist.artistId
    if (!artist.isOpen) {
      if (!board.contract && board.galleristPosition !== artists) {
        const reward = state.artistSetup.slots.find(item => item.artistId === artistId)?.bonus?.reward
        const visitors = reward === 'VISITOR-ANY' || reward === 'VISITOR-BR' ? botRewardVisitors(state) : [{}]
        for (const visitor of visitors) consider(artists, {openArtist: {...choices, playerId, artistId, ...visitor, ...tickets}}, 1)
      }
      continue
    }
    const work = state.artworkMarket.openArtworksByGenre[artist.genre]?.artwork
    const ticketReward = catalog.artworks.find(item => item.id === work?.id)?.ticketReward
    const requestedTicketColors: readonly SetupTicketColor[] | undefined = ticketReward === 'ANY' ? [firstColor]
      : ticketReward === 'DIFF2' ? twoColors
      : ticketReward === 'R+(B/W)' ? ['R', colors.find(color => color !== 'R')!]
      : ticketReward === 'B+(R/W)' ? ['B', colors.find(color => color !== 'B')!] : undefined
    const purchaseType = board.contract?.artistId === artistId ? 'contract' as const : 'regular' as const
    if (work && board.galleristPosition !== artists && purchaseAvailable(state, playerId, artistId, purchaseType)) {
      for (const targetInfluence of [undefined, 5, 0]) {
        consider(artists, {artworkPurchase: {playerId, artistId, purchaseType,
          ...(targetInfluence === undefined ? {} : {targetInfluence}), ...(requestedTicketColors && {requestedTicketColors}), ...tickets}},
        purchaseType === 'contract' ? 2 : 0)
      }
    }
    const nextLevel = artist.promotionLevel + 1 as 1 | 2 | 3 | 4 | 5
    const tokenId = state.promotionSupply.tokenIdsByLevel[nextLevel]?.[0]
    const token = catalog.promotionTokens.find(item => item.id === tokenId)
    if (token && board.galleristPosition !== media) {
      const visitors = token.reward === 'VISITOR-ANY' ? botRewardVisitors(state) : [{}]
      for (const visitor of visitors) {
        for (const targetInfluence of [undefined, 5, 0]) {
          consider(media, {advertisingArtist: {playerId, artistId,
            ...(targetInfluence === undefined ? {} : {targetInfluence}), ...visitor,
            requestedTicketColors: token.reward === 'TICKET-DIFF2' ? twoColors : [firstColor], ...tickets}}, 1)
        }
      }
    }
  }

  const fullOffice = board.assistants.assistantOfficeIds.length === 4
  if ((!fullOffice || canLeaveAssistant) && board.assistants.assistantHireQueueIds.length) {
    for (const targetInfluence of [undefined, 5, 0]) consider(media, {hireAssistants: {
      playerId, countAssistants: 1, ...(targetInfluence === undefined ? {} : {targetInfluence}), requestedTicketColors: [firstColor], ...tickets,
    }}, 0.8, fullOffice ? officeAssistant : undefined)
  }

  const artworkGenres = board.gallery.artworkSlots.flatMap(artwork => artwork
    ? [catalog.artworks.find(item => item.id === artwork.artworkId)?.genre] : [])
  const unfulfilledOrders = slots.filter(slot => board.boardOrders[slot].orderStatus === 'unfulfilled').length
  for (const slot of slots) {
    const order = board.boardOrders[slot]
    if (order.orderStatus === 'unfulfilled') continue
    for (const orderId of Object.values(state.orderMarket.visibleOrders)) {
      if (!orderId) continue
      const matches = artworkGenres.includes(catalog.orders.find(item => item.id === orderId)?.genre)
      if (matches || unfulfilledOrders === 0) consider(sales, {receiveOrder: {orderActions: [{
        typeAction: 'ACCEPT_ORDER', orderId, orderSlot: slot, requestedColor: firstColor, ...tickets,
      }]}}, matches ? 6 : -1)
    }
  }
  for (const sale of getAvailableArtworkSales(board)) {
    for (const visitorId of board.gallery.visitors.length ? board.gallery.visitors.map(visitor => visitor.id) : [null]) {
      consider(sales, {artworkSale: {playerId, ...sale, visitorId,
        orderRewardSide: board.gallery.visitors.find(visitor => visitor.id === visitorId)?.type === 'R' ? 'influence' : 'coins'}})
    }
  }
  consider(sales, {receiveOrder: {orderActions: choices.orderActions}}, -4)
  consider(sales, {receiveOrder: {orderActions: [{typeAction: 'REFRESH'}, {typeAction: 'DECLINE'}]}}, -3)
  const assistantId = officeAssistant ?? board.locationAssistants[0]?.assistantId
  if (assistantId && board.galleristPosition !== market) {
    const columns = determineAvailableMarketColumns(state, playerId)
    const occupied = new Set(state.internationalMarket.marketAssistants.map(item => item.cellId))
    const assistant = {playerId, assistantId, assistantSource: officeAssistant ? 'office' as const : 'location' as const,
      choices: {...choices, ...tickets}}
    for (const cell of catalog.marketBidCells.filter(cell => columns.includes(cell.column) && !occupied.has(cell.id))) {
      for (const targetInfluence of [undefined, 5, 0]) {
        consider(market, {placeAuctionBid: {...assistant, cellId: cell.id, ...(targetInfluence === undefined ? {} : {targetInfluence})}}, 2)
      }
    }
    const visitorId = state.vestibuleVisitors.find(item => item.playerId === playerId)?.vestibuleVisitor.id
    if (visitorId) {
      const freeCells = catalog.boardReputationCells.filter(cell => !Object.hasOwn(board.boardReputationTokens, cell.id) &&
        (board.thirdPartitionReputationTokenId === null || cell.reward !== 'HIRE-FREE'))
      const boardCell = freeCells.find(cell => cell.reward === 'INFLUENCE') ??
        freeCells.find(cell => cell.reward === 'COINS') ?? freeCells.find(cell => cell.reward !== 'VISITOR-ANY')
      if (boardCell) for (const cell of state.internationalMarket.marketReputationCells.filter(cell =>
        columns.includes(cell.column) && !occupied.has(cell.cellId))) {
        consider(market, {claimReputationToken: {...assistant, cellId: cell.cellId, boardCellId: boardCell.id, visitorId}}, 4)
      }
    }
  }
  for (const reward of availableOrderRewards) {
    if (best) score({...best.command, management: {timing: 'after_location', command: reward}}, best.weight)
  }
  if (!best) {
    for (const {command, weight} of candidates) {
      for (const reward of availableOrderRewards) score({...command, management: {timing: 'before_location', command: reward}}, weight)
    }
  }
  return best?.command ?? null
}



function botRewardVisitors(state: GameState) {
  return [
    ...state.plazaVisitors.map(visitor => ({visitorId: visitor.id})),
    ...(['B', 'R', 'W'] as const).map(visitorType => ({visitorType})),
  ]
}

function purchaseAvailable(state: GameState, playerId: string, artistId: string, purchaseType: 'contract' | 'regular') {
  try {
    validateArtworkPurchaseAvailability(state, {playerId, artistId, purchaseType})
    return true
  } catch {
    return false
  }
}

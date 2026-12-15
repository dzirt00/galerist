import {createHash} from 'node:crypto'
import {applyEjectionLocationAction} from './apply-ejection-location-action.js'
import {applyEjectionOrderReward} from './apply-ejection-order-reward.js'
import {applyEjectionVisitorMovement} from './apply-ejection-visitor-movement.js'
import {declineEjectionOpportunity} from './decline-ejection-opportunity.js'
import {applyVisitorMovementTickets, type VisitorMovementStep} from './apply-visitor-movement-tickets.js'
import {calculateIntermediateIncome} from './intermediate-income.js'
import {calculateFinalInfluenceCoins} from './influence-scoring.js'
import {getEjectionLocationActionTargetInfluence} from './influence-fame-spending.js'
import {applyLocationAction} from './location-action.js'
import {applyTurn} from './apply-turn.js'
import {setupComponentCatalog as catalog, type SetupTicketColor, type StartingLocationId} from './component-catalog.js'
import {getAvailableArtworkSales} from './available-artwork-sales.js'
import {validateArtworkPurchaseAvailability} from './artwork-purchase-payment-state.js'
import {determineAvailableMarketColumns} from './international-market.js'
import {getTurnDraftVisitorMovementOptions} from './turn-draft-choices.js'
import {auctionArtworkCoins, calculateGoalCardCoins, calculateMarketLeadership, determineAuctionOrder, reputationReward} from './final-scoring.js'
import type {ConfirmedTurnCommand, GameState, LocationActionCommand, OrderCardReward} from './types.js'
import type {OrderRewardChoices} from './order-reward-effect.js'

const sales = 'LOC-SALES_OFFICE'
const artists = 'LOC-ARTISTS_COLONY'
const media = 'LOC-MEDIA_CENTER'
const market = 'LOC-INTERNATIONAL_MARKET'
const slots = [1, 2, 3] as const

/** Chooses a reproducible legal turn by evaluating candidates with the same command used for human turns. */
export function chooseBotTurn(state: GameState): ConfirmedTurnCommand | null {
  if (state.pendingEjectionOpportunity) return null
  return evaluateChoices(state)?.turn ?? null
}

type EjectionAction =
  | {type: 'declineEjectionOpportunity'}
  | {type: 'applyEjectionVisitorMovement', steps: readonly VisitorMovementStep[]}
  | {type: 'applyEjectionOrderReward', command: OrderCardReward}
  | {type: 'applyEjectionLocationAction', command: LocationActionCommand}

type ResponseChoice = {action: EjectionAction, transition: ReturnType<typeof applyTurn>, score: number}

export function chooseBotEjection(state: GameState): ResponseChoice | null {
  return state.pendingEjectionOpportunity ? evaluateChoices(state)?.ejection ?? null : null
}

function evaluateChoices(state: GameState) {
  const opportunity = state.pendingEjectionOpportunity
  const activePlayer = state.players.find(item => item.id === (opportunity?.playerId ?? state.activePlayerId))
  const activeBoard = state.playerBoards.find(item => item.playerId === activePlayer?.id)
  if (activePlayer?.kind !== 'bot' || !activeBoard) return null
  const player = activePlayer
  const board = activeBoard
  const playerId = player.id
  const goal = state.privateGoals.goalsByPlayer[playerId]
  const genreByArtworkId = new Map(catalog.artworks.map(artwork => [artwork.id, artwork.genre] as const))
  const future = state.phase === 'final_round' ? 0 : state.phase === 'ending_current_round' ? 0.45 : 1
  // Styles rotate over seats with the seed, without consulting other players' goals.
  const style = (state.config.seed + state.players.indexOf(player)) % 3
  const trading = style === 0
  const exhibiting = style === 1
  const collecting = style === 2
  function positionValue(position: GameState) {
    const playerBoard = position.playerBoards.find(item => item.playerId === playerId)!
    const exhibited = playerBoard.gallery.artworkSlots.flatMap(item => item ? [item] : [])
    const exhibitedGenres = exhibited.map(item => genreByArtworkId.get(item.artworkId)!)
    const soldGenres = playerBoard.soldArtworkIds.map(id => genreByArtworkId.get(id)!)
    const completedOrders = Object.values(playerBoard.boardOrders).filter(order => order.orderStatus === 'completed').length
    const exhibitionValue = exhibited.reduce((sum, item) => sum + item.saleValue, 0)
    const curatorValue = goal ? calculateGoalCardCoins(goal.curatorGoal, exhibitedGenres) : 0
    const dealerValue = goal ? calculateGoalCardCoins(goal.dealerGoal, soldGenres) : 0
    const visitors = playerBoard.gallery.visitors
    const income = calculateIntermediateIncome({
      investors: visitors.filter(v => v.type === 'B').length,
      celebrities: visitors.filter(v => v.type === 'R').length,
      collectors: visitors.filter(v => v.type === 'W').length,
    })
    const rivalValue = position.playerBoards.filter(other => other.playerId !== playerId)
      .reduce((sum, other) => sum + other.gallery.artworkSlots.reduce((n, work) => n + (work?.saleValue ?? 0), 0), 0)
    // The first income sources can be reused across multiple board rewards.
    const recurring = Math.min(6, income.coins) * 2.4 + Math.min(5, income.influence) * 1.6
    return recurring * future + exhibitionValue + curatorValue + dealerValue + completedOrders * (trading ? 3 : 1) * future
      + Math.min(exhibited.length, 3) * (exhibiting ? 2 : 1) * future
      - rivalValue * 0.45 / (position.players.length - 1)
  }
  const currentPositionValue = positionValue(state)
  function marketValue(position: GameState) {
    const playerBoard = position.playerBoards.find(item => item.playerId === playerId)!
    const placements = position.internationalMarket.marketAssistants.filter(item => item.playerId === playerId).length
    const leadership = calculateMarketLeadership(position.players, position.internationalMarket.marketAssistants)
      .filter(item => item.playerId === playerId).reduce((sum, item) => sum + item.coinsAwarded, 0)
    let bonusInfluence = 0
    const reputation = Object.values(playerBoard.boardReputationTokens).reduce((sum, token) => {
      const reward = reputationReward(position, playerId, token)
      bonusInfluence += reward.influence
      return sum + reward.coins + future * (collecting ? 2 : 1)
    }, 0)
    const owner = position.players.find(item => item.id === playerId)!
    const influence = calculateFinalInfluenceCoins(Math.min(35, owner.influence + bonusInfluence))
    const columns = determineAvailableMarketColumns(position, playerId)
    const vestibule = columns.reduce<number>((sum, column) => sum + (column === 1 ? 2 : 3.5), 0)
    const rank = determineAuctionOrder(position).indexOf(playerId)
    // Estimate remaining works after earlier bidders take the most expensive ones.
    const prizes = position.masterpieceAuction.artworks.map(work => ({
      genre: work.genre, coins: auctionArtworkCoins(position, work.genre),
    })).sort((a, b) => b.coins - a.coins)
    let auction = 0
    if (rank >= 0 && rank < prizes.length && goal) {
      const shown = playerBoard.gallery.artworkSlots.flatMap(work => work ? [genreByArtworkId.get(work.artworkId)!] : [])
      const sold = playerBoard.soldArtworkIds.map(id => genreByArtworkId.get(id)!)
      const curator = calculateGoalCardCoins(goal.curatorGoal, shown)
      const dealer = calculateGoalCardCoins(goal.dealerGoal, sold)
      const gain = Math.max(...prizes.slice(rank).map(work => work.coins + Math.max(
        calculateGoalCardCoins(goal.curatorGoal, [...shown, work.genre]) - curator,
        calculateGoalCardCoins(goal.dealerGoal, [...sold, work.genre]) - dealer)))
      const bids = position.internationalMarket.marketAssistants
      const total = (id: string) => bids.reduce((n, item) => n + (item.playerId === id ? item.bid ?? 0 : 0), 0)
      const lead = total(playerId) - Math.max(...position.players.filter(p => p.id !== playerId).map(p => total(p.id)))
      const security = Math.min(1, Math.max(0, lead) / 4)
      auction = gain * (1 - future * (0.35 - security * 0.20))
    }
    return influence + leadership * (1 - 0.45 * future) + placements * future + reputation + vestibule * future + auction
  }
  const currentMarketValue = marketValue(state)
  const colors = [...catalog.ticketColors].sort((a, b) => state.ticketOffice.ticketsByColor[b] - state.ticketOffice.ticketsByColor[a])
  const firstColor = colors[0]!
  const twoColors = colors.slice(0, 2)
  const owned = board.gallery.artworkSlots.map(work => work?.artistId)
  const fameArtistId = state.artistMarket.slots.filter(artist => artist.isOpen && artist.fame !== 19)
    .sort((a, b) => owned.filter(id => id === b.artistId).length - owned.filter(id => id === a.artistId).length)[0]?.artistId
  const choices = {
    requestedTicketColors: twoColors,
    ...(fameArtistId && {fameArtistId}),
    visitorType: state.plazaVisitors.find(visitor => visitor.type !== 'W')?.type ?? 'B',
    orderActions: [{typeAction: 'DECLINE'}],
  } as const satisfies OrderRewardChoices
  const replacementColorsByRequestedColor = Object.fromEntries(colors.map(color =>
    [color, colors.find(replacement => replacement !== color)!]))
  const tickets = {replacementColorsByRequestedColor}
  type Candidate = {command: ConfirmedTurnCommand, weight: number, score: number, position: GameState}
  const shortlist: Candidate[] = []
  let best: {command: ConfirmedTurnCommand, score: number, weight: number} | undefined
  const responses: ResponseChoice[] = []
  const ranked: Candidate[] = []
  const candidates: {command: ConfirmedTurnCommand, weight: number}[] = []
  const officeAssistant = board.assistants.assistantOfficeIds[0]
  const currentLocation = catalog.startingLocationOrder.find(location => location === board.galleristPosition)
  const canLeaveAssistant = officeAssistant !== undefined && currentLocation !== undefined
    && state.assistantByLocation[currentLocation] === null
  const placedAssistant = Object.values(state.assistantByLocation).find(item => item?.playerId === playerId)
  const rewardAssistant = officeAssistant ?? board.ejectedAssistant?.assistantId ?? placedAssistant?.assistantId
  const rewardSource = officeAssistant ? 'office' as const : board.ejectedAssistant ? 'ejected' as const : 'location' as const
  const availableOrderRewards = rewardAssistant ? slots.filter(slot => {
    const order = board.boardOrders[slot]
    return order.orderId && order.assistant === null
  }).flatMap(orderSlot => [choices, {...choices, requestedTicketColors: [firstColor]}].map(rewardChoices => ({
    category: 'management_action' as const, orderCardReward: {orderSlot, assistantId: rewardAssistant, assistantSource: rewardSource,
      choices: {...rewardChoices, ...tickets}},
  }))) : []

  function tryEjection(action: EjectionAction, weight = 0) {
    let transition: ReturnType<typeof applyTurn>
    try {
      switch (action.type) {
        case 'declineEjectionOpportunity': transition = declineEjectionOpportunity(state, playerId); break
        case 'applyEjectionLocationAction': transition = applyEjectionLocationAction(state, playerId, action.command); break
        case 'applyEjectionVisitorMovement': transition = applyEjectionVisitorMovement(state, playerId, action.steps); break
        case 'applyEjectionOrderReward': transition = applyEjectionOrderReward(state, playerId, action.command); break
      }
    } catch { return }
    const score = value(transition, weight)
    responses.push({action, transition, score})
  }

  function movements(position: GameState) {
    const owner = position.players.find(item => item.id === playerId)!
    const gallery = position.playerBoards.find(item => item.playerId === playerId)!.gallery
    const paths: VisitorMovementStep[][] = []
    function extend(steps: VisitorMovementStep[]) {
      const seen = new Set<string>()
      for (const option of getTurnDraftVisitorMovementOptions(position, playerId, gallery.visitors, steps, undefined, owner)) {
        const key = option.destination + option.visitor.type
        if (!option.available || option.destination === 'plaza' || seen.has(key)) continue
        seen.add(key)
        const path = [...steps, {visitorId: option.visitor.id, destination: option.destination}]
        paths.push(path)
        if (path.length < 2) extend(path)
      }
    }
    extend([])
    return paths
  }

  const canVisit = (location: StartingLocationId) => opportunity
    ? opportunity.locationId === location : board.galleristPosition !== location
  function consider(locationId: StartingLocationId, action: Omit<LocationActionCommand, 'category'>, weight = 0, assistantId?: string, before?: VisitorMovementStep[]) {
    if (!canVisit(locationId)) return
    const locationAction = {category: 'location_action' as const, ...action}
    if (opportunity) {
      tryEjection({type: 'applyEjectionLocationAction', command: locationAction}, weight)
      return
    }
    const command: ConfirmedTurnCommand = {type: 'perform_turn', playerId, movement: {
      category: 'movement', locationId, ...(assistantId && {assistantId}),
    }, locationAction, ...(before && {management: {timing: 'before_location', command: {
      category: 'management_action', visitorMovementSteps: before,
    }} as const})}
    candidates.push({command, weight})
    score(command, weight)
  }

  function score(option: ConfirmedTurnCommand, weight: number) {
    let result: ReturnType<typeof applyTurn>
    try {
      result = applyTurn(state, option)
    } catch {
      return false
    }
    const score = value(result, weight) + jitterFor(option)
    const candidate = {command: option, weight, score, position: result.state}
    shortlist.push(candidate)
    if (!option.management) ranked.push(candidate)
    if (!best || score > best.score) best = {command: option, score, weight}
    return true
  }

  function jitterFor(option: ConfirmedTurnCommand) {
    return createHash('sha256').update(JSON.stringify([state.config.seed, state.round, option]), 'utf8').digest()[0]! / 1024
  }

  function value(result: ReturnType<typeof applyTurn>, weight: number) {
    const next = result.state.players.find(item => item.id === playerId)!
    const nextBoard = result.state.playerBoards.find(item => item.playerId === playerId)!
    const fame = result.events.reduce((sum, event) =>
      sum + (event.type === 'ArtistFameIncreased' ? (event.fame - event.previousFame) * 0.5 + Number(event.fame === 19) * 3 : 0), 0)
    const ticketSupply = colors.reduce((sum, color) =>
      sum + state.ticketOffice.ticketsByColor[color] - result.state.ticketOffice.ticketsByColor[color], 0)
    const locations = catalog.startingLocationOrder.filter(id => result.state.assistantByLocation[id]?.playerId === playerId)
    const usableAssistants = nextBoard.assistants.assistantOfficeIds.length + locations.length
    const lowReserves = Math.max(0, 5 - next.coins) * 2 + Math.max(0, 2 - next.influence) * 1.5
    const noAssistants = usableAssistants === 0 ? 6 : 0
    const stranded = next.coins < 4 && next.influence < 2 && (usableAssistants === 0 ||
      !result.state.vestibuleVisitors.some(item => item.playerId === playerId))
    const reserveRisk = stranded ? 18 : 0
    const blocked = nextBoard.galleristPosition === sales && next.coins < 4 &&
      next.influence === 0 && usableAssistants === 0 && result.state.phase !== 'final_round'
    const checkpoint = getEjectionLocationActionTargetInfluence(next.influence)
    const flexibility = checkpoint === null ? 0 : 1.5 + checkpoint * 0.18 + (5 - (next.influence - checkpoint)) * 0.25
    const ticketsHeld = colors.reduce((n, color) => n + next.ticketsByColor[color], 0)
    const reserve = Math.min(1, ticketsHeld) * 1.1 + flexibility
    const locationValue = locations.reduce((n, location) => {
      const demand = location === artists || location === market ? 2.2 : 1.4
      return n + demand * (next.influence || ticketsHeld ? 1 : 0.25)
    }, 0)
    return (blocked ? -100 : 0) + (weight + reserve + locationValue) * future + (next.coins - player.coins) * (1 - 0.12 * future)
      + (next.acquiredArtworkCount - player.acquiredArtworkCount) * (player.acquiredArtworkCount ? 4 : 9) * future
      + positionValue(result.state) - currentPositionValue
      + marketValue(result.state) - currentMarketValue
      + (nextBoard.gallery.visitors.length - board.gallery.visitors.length) * 2.5 * future
      + result.events.filter(event => event.type === 'VisitorMoved').length * 0.35 * future
      + (fame + ticketSupply * 0.85 + state.visitorBag.visitors.length - result.state.visitorBag.visitors.length) * future
      - (lowReserves + noAssistants + reserveRisk) * future
  }

  for (const artist of state.artistMarket.slots) {
    const artistId = artist.artistId
    if (!artist.isOpen) {
      if (!board.contract && canVisit(artists)) {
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
    if (work && canVisit(artists) && purchaseAvailable(state, playerId, artistId, purchaseType)) {
      for (const targetInfluence of [undefined, 5, 0]) {
        consider(artists, {artworkPurchase: {playerId, artistId, purchaseType,
          ...(targetInfluence === undefined ? {} : {targetInfluence}), ...(requestedTicketColors && {requestedTicketColors}), ...tickets}},
        purchaseType === 'contract' ? 2 : 0)
      }
    }
    const nextLevel = artist.promotionLevel + 1 as 1 | 2 | 3 | 4 | 5
    const tokenId = state.promotionSupply.tokenIdsByLevel[nextLevel]?.[0]
    const token = catalog.promotionTokens.find(item => item.id === tokenId)
    if (token && canVisit(media)) {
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
      if (matches || unfulfilledOrders === 0 || player.coins < 6 || player.influence < 3) consider(sales, {receiveOrder: {orderActions: [{
        typeAction: 'ACCEPT_ORDER', orderId, orderSlot: slot, requestedColor: firstColor, ...tickets,
      }]}}, matches ? 6 : catalog.orders.find(item => item.id === orderId)?.reward === 'COINS' ? 3 : -1)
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
  const assistantId = rewardAssistant
  if (assistantId && canVisit(market)) {
    const occupied = new Set(state.internationalMarket.marketAssistants.map(item => item.cellId))
    const assistant = {playerId, assistantId, assistantSource: rewardSource,
      choices: {...choices, ...tickets}}
    // Reserve the free hire cell for the automatic starting token.
    const rewards = catalog.boardReputationCells.filter(cell => !Object.hasOwn(board.boardReputationTokens, cell.id) &&
      (board.thirdPartitionReputationTokenId === null || cell.reward !== 'HIRE-FREE'))
    const initial = determineAvailableMarketColumns(state, playerId)
    function marketActions(position: GameState, before?: VisitorMovementStep[]) {
      const columns = determineAvailableMarketColumns(position, playerId).filter(column => !before || !initial.includes(column))
      if (!columns.length) return
      for (const cell of catalog.marketBidCells.filter(cell => columns.includes(cell.column) && !occupied.has(cell.id))) {
        const bidChoices = cell.reward === 'TICKET-ANY' ? {...assistant.choices, requestedTicketColors: [firstColor]} : assistant.choices
        for (const targetInfluence of [undefined, 5, 0]) {
          consider(market, {placeAuctionBid: {...assistant, choices: bidChoices, cellId: cell.id, ...(targetInfluence === undefined ? {} : {targetInfluence})}}, 1, undefined, before)
        }
      }
      const visitors = new Map(position.vestibuleVisitors.filter(item => item.playerId === playerId)
        .map(item => [item.vestibuleVisitor.type, item.vestibuleVisitor.id]))
      for (const cell of position.internationalMarket.marketReputationCells.filter(cell =>
        columns.includes(cell.column) && !occupied.has(cell.cellId))) {
        for (const visitorId of visitors.values()) for (const boardCell of rewards) {
          consider(market, {claimReputationToken: {...assistant, cellId: cell.cellId, boardCellId: boardCell.id, visitorId}}, 2, undefined, before)
        }
      }
    }
    marketActions(state)
    if (!opportunity) {
      const seen = new Set<string>()
      for (const path of movements(state)) {
        if (path.some(step => step.destination !== 'vestibule')) continue
        let position: GameState
        try { position = applyVisitorMovementTickets(state, playerId, path).state } catch { continue }
        const key = determineAvailableMarketColumns(position, playerId).join()
        if (seen.has(key)) continue
        seen.add(key)
        marketActions(position, path)
      }
    }
  }
  if (opportunity) {
    tryEjection({type: 'declineEjectionOpportunity'})
    for (const steps of movements(state)) tryEjection({type: 'applyEjectionVisitorMovement', steps})
    for (const reward of availableOrderRewards) tryEjection({type: 'applyEjectionOrderReward', command: reward.orderCardReward})
    return {turn: null, ejection: responses.sort((a, b) => b.score - a.score)[0] ?? null}
  }
  // Limit the second pass to promising actions to bound server CPU time.
  for (const entry of ranked.sort((a, b) => b.score - a.score).slice(0, 4)) {
    for (const steps of movements(entry.position)) score({...entry.command, management: {
      timing: 'after_location', command: {category: 'management_action', visitorMovementSteps: steps},
    }}, entry.weight)
  }
  for (const reward of availableOrderRewards) {
    if (best) score({...best.command, management: {timing: 'after_location', command: reward}}, best.weight)
  }
  if (!best) {
    for (const {command, weight} of candidates) {
      for (const reward of availableOrderRewards) score({...command, management: {timing: 'before_location', command: reward}}, weight)
    }
  }
  if (canLeaveAssistant && future && best) {
    // Replay the complete command so the same assistant cannot be used twice.
    for (const entry of shortlist.slice().sort((a, b) => b.score - a.score).slice(0, 4)) {
      if (!entry.command.movement.assistantId) score({...entry.command, movement: {
        ...entry.command.movement, assistantId: board.assistants.assistantOfficeIds.at(-1)!,
      }}, entry.weight)
    }
  }
  if (!future || !best) return {turn: best?.command ?? null, ejection: null}

  // Bounded forecast: compare the best continuation at another location on the
  // visible board. Opponents may change it. Never commit the forecast as a turn.
  const continuations = new Map<string, ConfirmedTurnCommand>()
  for (const entry of ranked) {
    const action = entry.command.locationAction
    const key = action.artworkPurchase?.artistId ?? action.claimReputationToken?.cellId
      ?? action.placeAuctionBid?.cellId ?? entry.command.movement.locationId
    if (!continuations.has(key)) continuations.set(key, entry.command)
  }
  let planned = best.command
  let highest = -Infinity
  const options = shortlist.sort((a, b) => b.score - a.score)
  const diverse = catalog.startingLocationOrder.flatMap(location => {
    const candidate = options.find(item => item.command.movement.locationId === location)
    return candidate ? [candidate] : []
  })
  for (const entry of new Set([...options.slice(0, 3), ...diverse])) {
    const here = entry.command.movement.locationId
    const base = positionValue(entry.position) + marketValue(entry.position)
    const cash = entry.position.players.find(p => p.id === playerId)!.coins
    let gain = 0
    for (const command of [...continuations.values()].slice(0, 7)) {
      if (command.movement.locationId === here) continue
      const action = command.locationAction
      let projected: GameState
      try { projected = applyLocationAction(entry.position, playerId, action).state } catch { continue }
      const coins = projected.players.find(p => p.id === playerId)!.coins
      gain = Math.max(gain, positionValue(projected) + marketValue(projected) - base + coins - cash)
    }
    const estimate = entry.score + Math.min(20, gain) * (state.phase === 'ending_current_round' ? 0.65 : 0.22)
    if (estimate > highest) {
      highest = estimate
      planned = entry.command
    }
  }
  return {turn: planned, ejection: null}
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

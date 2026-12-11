import {readGameView, startingLocationLabels, type StartingLocationId} from '../utils/lobby-validation'
import {locationActions} from '../utils/turn-choices'

const owner = '11111111-1111-4111-8111-111111111111'
const guest = '22222222-2222-4222-8222-222222222222'
const gameId = '33333333-3333-4333-8333-333333333333'
const artistId = 'ART-D-BLUE-1'
const artworkId = 'WORK-D-05'
const tickets = {B: 5, W: 5, R: 5}
const emptyOrder = {orderId: null, orderStatus: null, assistant: null}
const turn = '.game-status button[aria-controls="game-action"]'
const field = (id: string, value: string) => `[data-choice="${id}"] button[data-value="${value}"]`
const locations = Object.keys(startingLocationLabels) as StartingLocationId[]
const locationButton = (id: StartingLocationId) => `[data-location="${id}"] .location-name`
const actionSteps = (id: StartingLocationId, index: number) => [locationButton(id),
  `.location-action-modal-choices button:nth-child(${index + 1})`, field('leave-assistant', '')]

type Scenario = {id: string, label: string, steps?: string[], expected?: string}
const artists = 'LOC-ARTISTS_COLONY'
const sales = 'LOC-SALES_OFFICE'
const saleVariants = ['artwork-sale-assistant', 'artwork-sale-full-office']
const salesScenarios = [sales.toLowerCase(), ...locationActions[sales].map(action => action.value), ...saleVariants]
const actionFields: Record<string, string> = {
  openArtist: '[data-choice="artist"]',
  artworkPurchase: '[data-choice="artist"]',
  advertisingArtist: '[data-choice="artist"] .promotion-card',
  hireAssistants: '[data-choice="count"]',
  receiveOrder: '.order-selection__card',
  artworkSale: '[data-choice="sale"] .sale-card',
  claimReputationToken: '.market-choice-surface .market-piece[data-playable="true"]',
  placeAuctionBid: '.market-choice-surface .market-bid[data-playable="true"]',
}
export const modalScenarios: Scenario[] = [
  {id: 'turn', label: 'Начало хода', steps: [turn]},
  ...locations.flatMap(id => [
    {id: id.toLowerCase(), label: `${startingLocationLabels[id]} · выбор действия`, steps: [locationButton(id)]},
    ...locationActions[id].map((action, index) => ({id: action.value, label: action.label, steps: actionSteps(id, index), expected: actionFields[action.value]})),
  ]),
  {id: 'artwork-sale-assistant', label: 'Продажа · помощник вернётся в офис', steps: actionSteps(sales, 1), expected: actionFields.artworkSale},
  {id: 'artwork-sale-full-office', label: 'Продажа · офис заполнен', steps: actionSteps(sales, 1), expected: actionFields.artworkSale},
  {id: 'contract', label: 'Покупка по контракту', steps: [...actionSteps(artists, 1), field('artist', artistId)], expected: field('purchase-type', 'contract')},
  {id: 'buy-with-influence', label: 'Покупка · оплата влиянием', steps: [...actionSteps(artists, 1), field('artist', artistId), field('purchase-type', 'regular')], expected: '[data-choice="target-influence"]'},
  {id: 'confirmation', label: 'Подтверждение хода · открытие художника', steps: [...actionSteps(artists, 0), field('artist', 'ART-P-BLUE-1'), '.turn-draft button[type="submit"]'], expected: '.turn-confirmation[open]'},
  {id: 'management', label: 'Управление галереей', steps: [turn, '.game-modes button:last-child']},
  {id: 'order-reveal', label: 'Заказы после раскрытия', expected: '.order-selection__card'},
  {id: 'ejection', label: 'Выдворение · выбор действия'},
  {id: 'ejection-order-reveal', label: 'Выдворение · заказы после раскрытия', expected: '.consequence-order-card'},
  {id: 'starting-location', label: 'Подготовка · выбор стартовой локации', steps: [turn]},
  {id: 'starting-reputation', label: 'Размещение стартового жетона репутации'},
  {id: 'auction', label: 'Финальный аукцион · выбор шедевра'},
  {id: 'results', label: 'Итоги партии', expected: 'table[aria-label="Начисления по этапам"]'},
  {id: 'artist', label: 'Подробности художника', steps: ['.artist-card']},
  {id: 'artwork', label: 'Подробности работы', steps: ['.artwork-card']},
  {id: 'order', label: 'Подробности заказа', steps: ['.order-help']},
  {id: 'location-token', label: 'Подробности жетона локации', steps: ['.location-token']},
  {id: 'own-tablet', label: 'Мой планшет', steps: ['.game-status button[aria-controls="player-tablet"]'], expected: '#player-tablet[open]'},
  {id: 'guest-tablet', label: 'Планшет другого игрока', steps: ['button[aria-label="Открыть планшет · Борис"]'], expected: '#player-tablet[open]'},
  {id: 'journal', label: 'Подтверждённый журнал', steps: ['.game-table-header button[aria-controls="game-action"]']},
  {id: 'timeout-resume', label: 'Время хода истекло · продолжить ход'},
  {id: 'timeout-vote', label: 'Время хода истекло · голосование'},
  {id: 'timeout-wait', label: 'Время хода истекло · ожидание решения'},
  {id: 'timeout-replacing', label: 'Время хода истекло · замена игрока'},
]

export function modalPreviewGame(id: string) {
  const profileId = id === 'timeout-vote' ? guest : owner
  const setup = id === 'starting-location'
  const reputation = id === 'starting-reputation'
  const auction = id === 'auction'
  const finished = id === 'results'
  const ejection = id === 'ejection' || id === 'ejection-order-reveal'
  const reveal = id === 'order-reveal' || id === 'ejection-order-reveal'
  const timeout = id.startsWith('timeout-')
  const poor = id === 'buy-with-influence'
  const purchase = poor || id === 'contract' || id === 'artworkPurchase'
  const visitors = [{id: 'collector', type: 'W'}, {id: 'investor', type: 'B'}, {id: 'celebrity', type: 'R'}]
  const artist = {artistId, genre: 'D', category: 'blue', isOpen: true, fame: 3, promotionLevel: 0}
  const closedArtist = {artistId: 'ART-P-BLUE-1', genre: 'P', category: 'blue', isOpen: false, fame: null, promotionLevel: 0}
  const goals = {curatorGoal: {id: 'CURATOR-01'}, dealerGoal: {id: 'DEALER-01'}}
  const galleryWork = {artworkId: 'WORK-D-02', artistId, saleValue: 6, isMasterpiece: false}
  const data = {
    gameId, creatorId: owner, stateVersion: 4, turnSubmitted: ejection || reputation,
    availableMarketColumns: [1, 3],
    journal: finished ? [
      {stateVersion: 3, events: [{type: 'FinalScoringStarted'}, {type: 'ExhibitionScored', playerId: owner, coinsAwarded: 8},
        {type: 'ReputationTokensScored', playerId: guest, coinsAwarded: 4}]},
      {stateVersion: 4, events: [{type: 'FinalScoringCompleted', winnerIds: [owner]}]},
    ] : [{stateVersion: 3, events: [{type: 'GalleristMoved', playerId: owner, locationId: artists}, {type: 'ArtistOpened', artistId}]}],
    ...(reveal && {orderReveal: {allowsManagement: !ejection, ejection}}),
    ...(auction && {finalAuctionChoice: {playerId: owner, artworks: [{id: artworkId, genre: 'D', coins: 7}, {id: 'WORK-P-01', genre: 'P', coins: 0}]}}),
    ...(timeout && {
      turnClock: {playerId: owner, deadlineAt: 1},
      turnTimeout: {id: gameId, playerId: owner, mode: id === 'timeout-resume' ? 'resume' : id === 'timeout-replacing' ? 'replacing' : 'vote',
        canVote: profileId === guest, eligibleCount: 1, cancelVotes: 0, replaceVotes: 0, vote: null},
    }),
    projection: {
      phase: setup ? 'setup' : auction ? 'final_scoring' : finished ? 'finished' : 'regular_play',
      ...(setup && {setupStage: 'choosing_starting_locations', currentStartingLocationPlayerId: owner, availableStartingLocationIds: locations}),
      ...(auction && {finalScoringStage: 'auction'}),
      ...(finished && {finalScoringStage: 'complete', winnerIds: [owner]}),
      round: 2, activePlayerId: auction || finished ? null : owner,
      players: [owner, guest].map((playerId, index) => ({id: playerId, name: index ? 'Борис' : 'Анна', kind: 'human',
        coins: poor ? 0 : finished ? index ? 16 : 20 : 12, influence: poor ? 5 : 20, ticketsByColor: tickets})),
      privateGoals: {goalsByPlayer: {[profileId]: goals, ...((auction || finished) && {[guest]: goals})}},
      playerBoards: [owner, guest].map((playerId, index) => ({
        playerId, galleristPosition: index ? artists : salesScenarios.includes(id) ? 'LOC-MEDIA_CENTER' : sales,
        gallery: {artworkSlots: [purchase && !index ? null : galleryWork, null, null, null], visitors: [{id: `gallery-${index}`, type: 'W'}]},
        assistants: {assistantOfficeIds: !index && id === 'artwork-sale-full-office'
          ? ['assistant-0', 'assistant-2', 'assistant-3', 'assistant-4'] : [`assistant-${index}`],
        assistantHireQueueIds: [`hire-${index}-1`, `hire-${index}-2`]},
        contract: id === 'contract' ? {artistId} : null,
        boardReputationTokens: {'BOARD-REP-R2-L': 'REP-003'}, soldArtworkIds: ['WORK-P-02'],
        boardOrders: {1: {orderId: 'ORDER-01', orderStatus: 'unfulfilled',
          assistant: !index && saleVariants.includes(id) ? 'assistant-on-order' : null}, 2: emptyOrder, 3: emptyOrder},
        orderRewardSides: {}, thirdPartitionReputationTokenId: 'REP-001',
        ...(reputation && !index && {reputationTokenArtworkIds: {'REP-001': galleryWork.artworkId}}),
      })),
      artistMarket: {slots: [artist, closedArtist, ...(id === 'advertisingArtist' ? [
        {artistId: 'ART-A-RED-7', genre: 'A', category: 'red', isOpen: true, fame: 10, promotionLevel: 1},
        {artistId: 'ART-S-BLUE-3', genre: 'S', category: 'blue', isOpen: true, fame: 16, promotionLevel: 3},
      ] : [])]},
      artistSetup: {slots: [{artistId, availableSignatureTokenIds: ['signature-1'], bonus: null},
        {artistId: closedArtist.artistId, availableSignatureTokenIds: ['signature-2'], bonus: {id: 'bonus-1', reward: 'COINS'}}]},
      artworkMarket: {openArtworksByGenre: {D: {artwork: {id: artworkId}, visitors: []}, A: null, S: null, P: null}},
      orderMarket: {visibleOrders: {1: reveal ? 'ORDER-08' : 'ORDER-03', 2: 'ORDER-05', 3: 'ORDER-07', 4: 'ORDER-09'}, remainingOrderCount: 12},
      ticketOffice: {ticketsByColor: tickets},
      promotionSupply: {tokenIdsByLevel: {1: ['PROMOTION-1-1'], 2: ['PROMOTION-2-1'], 3: [], 4: ['PROMOTION-4-1'], 5: []}},
      internationalMarket: {marketAssistants: [], marketReputationCells: [{cellId: 'MARKET-REP-C1-D', tokenId: 'REP-017', column: 1, genre: 'D'}],
        locationReputationTokens: [{locationId: artists, tokenId: 'REP-001'}]},
      assistantByLocation: Object.fromEntries(locations.map(location => [location, null])),
      plazaVisitors: visitors, visitorBag: {visitorCount: 20, visitorCountsByType: {W: 6, B: 7, R: 7}},
      vestibuleVisitors: visitors.map(visitor => ({playerId: owner, vestibuleVisitor: {...visitor, id: `vestibule-${visitor.id}`}})),
      availableArtworkSales: [{orderId: 'ORDER-01', artworkId: galleryWork.artworkId}],
      pendingEjectionOpportunity: ejection ? {playerId: owner, locationId: 'LOC-SALES_OFFICE'} : null,
      pendingStartingReputation: reputation,
    },
  }
  const game = readGameView(data, gameId, profileId)
  if (!game?.board) throw new Error(`Некорректный сценарий модалки: ${id}`)
  return {game, profileId}
}

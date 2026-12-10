import {setupComponentCatalog as catalog} from '@galerist/game-engine'
import {startingLocationLabels, type StartingLocationId} from './lobby-validation'
import {artistNames, artworkNames} from './component-names'
import {reputationDetails} from './scoring-labels'

export const genres = {D: 'Цифровое искусство', A: 'Живопись', S: 'Скульптура', P: 'Фотография'}
export const artistCategoryLabels = {blue: 'Синий', red: 'Красный'}
export const visitors = {W: 'Коллекционер', B: 'Инвестор', R: 'Знаменитость'}
export const visitorIcons = {W: 'collector', B: 'investor', R: 'celebrity'}
export const artworkTicketRewardLabels: Readonly<Record<string, string>> = {
  ANY: 'Билет любого цвета', DIFF2: 'Два билета разных цветов', B: 'Коричневый билет', R: 'Розовый билет', W: 'Белый билет',
  'B+R+W': 'По одному билету каждого цвета', 'R+(B/W)': 'Розовый билет и ещё один на выбор: коричневый или белый',
  'B+(R/W)': 'Коричневый билет и ещё один на выбор: розовый или белый', '—': 'Билетов нет',
}
export const ticketColors = {W: 'Белый', B: 'Коричневый', R: 'Розовый'}
export const rewardIcons: Record<string, string> = {
  COINS: 'money', INFLUENCE: 'influence', 'FAME-C': 'star', 'HIRE-FREE': 'staff', 'ORDER-ACTION': 'order',
  'TICKET-ANY': 'ticket', 'TICKET-DIFF2': 'ticket', 'TICKET-B': 'ticket', 'TICKET-R': 'ticket',
  'VISITOR-ANY': 'visitors', 'VISITOR-BR': 'visitors', 'VISITOR-BAG': 'visitors',
}
export const rewardText: Record<string, string> = {
  COINS: 'Монеты', INFLUENCE: 'Влияние', 'FAME-C': 'Известность художника', 'HIRE-FREE': 'Бесплатный наём помощника',
  'ORDER-ACTION': 'Действие заказа', 'TICKET-ANY': 'Билет любого цвета', 'TICKET-DIFF2': 'Два билета разных цветов',
  'TICKET-B': 'Коричневый билет', 'TICKET-R': 'Розовый билет',
  'VISITOR-ANY': 'Любой посетитель', 'VISITOR-BR': 'Инвестор или знаменитость', 'VISITOR-BAG': 'Посетитель из мешочка',
}
export const galleryIncomeText = {
  coins: '2 монеты за каждого инвестора в вашей галерее + 1 монета за каждого коллекционера.',
  influence: '2 влияния за каждую знаменитость в вашей галерее + 1 влияние за каждого коллекционера.',
}
const openingBonuses: Readonly<Record<string, {label: string, explanation: string}>> = {
  COINS: {label: 'Монеты', explanation: galleryIncomeText.coins},
  INFLUENCE: {label: 'Влияние', explanation: galleryIncomeText.influence},
  'FAME-C': {label: 'Известность', explanation: 'Добавьте 1 известность за каждого коллекционера в вашей галерее одному открытому художнику на выбор.'},
  'TICKET-DIFF2': {label: '2 разных билета', explanation: 'Выберите два билета разных цветов. Если нужного билета нет в кассе, может понадобиться обмен.'},
  'VISITOR-ANY': {label: '1 посетитель', explanation: 'Переместите в свою галерею посетителя на выбор с площади. Если площадь пуста, выберите доступный тип из мешочка.'},
}

export function artistOpeningBonus(reward: string | undefined) {
  return reward && Object.hasOwn(openingBonuses, reward) ? openingBonuses[reward] : undefined
}

const eventLabels: Record<string, string> = {
  StartingLocationChosen: 'Выбрана стартовая локация',
  GameStarted: 'Игра началась',
  RoundStarted: 'Начался раунд',
  TurnStarted: 'Начался ход',
  GalleristMoved: 'Галерист переместился',
  AssistantLeftAtLocation: 'Помощник оставлен в локации',
  ManagementActionStarted: 'Действие управления',
  ArtistOpened: 'Художник открыт',
  ArtistBonusClaimed: 'Получен бонус открытия',
  ContractSigned: 'Подписан контракт',
  ArtworkPurchased: 'Куплена работа',
  ArtworkSold: 'Продана работа',
  OrderTaken: 'Получен заказ',
  OrderMarketRefreshed: 'Заказы обновлены',
  OrderCompleted: 'Заказ выполнен',
  OrderRewardSideSelected: 'Выбрана сторона награды',
  AssistantAssignedToOrder: 'Помощник назначен на заказ',
  ArtistPromoted: 'Художник получил рекламу',
  ArtistFameIncreased: 'Известность художника выросла',
  AssistantsHired: 'Наняты помощники',
  TicketSpent: 'Потрачен билет',
  TicketReceived: 'Получен билет',
  CoinsSpent: 'Потрачены монеты',
  CoinsReceived: 'Получены монеты',
  InfluenceSpent: 'Потрачено влияние',
  InfluenceReceived: 'Получено влияние',
  VisitorMoved: 'Посетитель переместился',
  ReputationTokenClaimed: 'Получен жетон репутации',
  AuctionBidPlaced: 'Сделана ставка',
  AssistantPlacedOnMarket: 'Помощник занял клетку рынка',
  EjectionOpportunityGranted: 'Доступно действие выдворения',
  EjectionActionPerformed: 'Выполнено действие выдворения',
  EjectionActionDeclined: 'Игрок пропустил действие выдворения',
  GalleristReturnedHome: 'Галерист вернулся в галерею',
  AssistantReturnedHome: 'Помощник вернулся в офис',
  BoardRewardClaimed: 'Получена награда планшета',
  ReputationTokenRemoved: 'Удалён стартовый жетон репутации',
  TurnEnded: 'Ход завершён',
  RoundEnded: 'Раунд завершён',
  IntermediateIncomeAwarded: 'Начислен промежуточный доход',
  GameEndTriggered: 'Началось доигрывание текущего раунда',
  FinalRoundStarted: 'Начался финальный раунд',
  FinalRoundEnded: 'Финальный раунд завершён',
  FinalScoringStarted: 'Начался финальный подсчёт',
  MarketLeadershipScored: 'Подсчитано лидерство на рынке',
  ReputationTokensScored: 'Подсчитана репутация',
  ExhibitionScored: 'Подсчитана выставка',
  ExceptionalArtworkAwarded: 'Выдана аукционная работа',
  AuctionResolved: 'Аукцион завершён',
  CuratorCardScored: 'Подсчитаны цели куратора',
  DealerCardScored: 'Подсчитаны цели дилера',
  InfluenceScored: 'Подсчитано итоговое влияние',
  WinnerDetermined: 'Определены победители',
  GameFinished: 'Партия завершена',
  FinalScoringCompleted: 'Финальный подсчёт завершён',
}

export function locationLabel(id: string) {
  return id === 'HOME' ? 'Галерея' : startingLocationLabels[id.replace(/_EJECT$/, '') as StartingLocationId] ?? id
}

export function artistLabel(id: string) {
  const artist = catalog.artists.find(item => item.id === id)
  const name = artistName(id)
  return artist ? `${name} · ${genres[artist.genre]}` : name
}

export function artistName(id: string) {
  return artistNames[id] ?? 'Художник'
}

export function artworkLabel(id: string) {
  return artworkNames[id] ? `«${artworkNames[id]}»` : 'Произведение'
}

export const artworkGenreLabels = {D: 'Цифровая работа', A: 'Картина', S: 'Скульптура', P: 'Фотография'}
const orderRewards: Readonly<Record<string, string>> = {
  'ORDER-ACTION': 'Новый заказ',
  'HIRE-FREE': 'Бесплатный наём',
}
export const orderGenreIcons = {D: 'order-digital', P: 'order-photo', S: 'order-sculpture', A: 'order-painting'} as const
export const orderRewardIcons: Readonly<Record<string, string>> = {
  COINS: 'order-coins', INFLUENCE: 'order-influence', 'ORDER-ACTION': 'order-action',
  'HIRE-FREE': 'order-hire', 'VISITOR-BR': 'order-visitors', 'VISITOR-BAG': 'order-visitors',
}

export function orderCardDisplay(id: string) {
  const order = catalog.orders.find(item => item.id === id)
  if (!order) return undefined
  const rewardLabel = orderRewards[order.reward] ?? rewardText[order.reward] ?? 'Награда'
  const genreLabel = artworkGenreLabels[order.genre]
  return {...order, genreLabel, rewardLabel, label: `${genreLabel} · ${rewardLabel}`}
}

export function orderLabel(id: string) {
  return orderCardDisplay(id)?.label ?? 'Заказ'
}

export function orderPlacementRewardLabel(position: 1 | 2 | 3) {
  const cell = catalog.boardOrderCells.find(item => item.position === position)
  return cell && rewardText[cell.reward]
}

export function journalLabel(event: {type: string}) {
  const label = eventLabels[event.type] ?? event.type
  if (event.type === 'VisitorMoved' && 'from' in event && event.from === 'visitorBag' && 'to' in event && event.to === 'gallery') {
    return 'Посетитель из мешочка отправлен прямо в галерею'
  }
  if (event.type === 'OrderRewardSideSelected' && 'orderRewardSide' in event) {
    return `${label} · ${event.orderRewardSide === 'coins' ? 'Монеты' : 'Влияние'}`
  }
  if ('artworkId' in event && typeof event.artworkId === 'string') return `${label} · ${artworkLabel(event.artworkId)}`
  if ('artistId' in event && typeof event.artistId === 'string') return `${label} · ${artistLabel(event.artistId)}`
  if ('tokenId' in event && typeof event.tokenId === 'string') {
    const token = reputationDetails(event.tokenId)
    if (token) return `${label} · ${token.name}`
  }
  if ('locationId' in event && typeof event.locationId === 'string') return `${label} · ${locationLabel(event.locationId)}`
  if ('to' in event && typeof event.to === 'string' && /^LOC-/.test(event.to)) return `${label} · ${locationLabel(event.to)}`
  if ('orderId' in event && typeof event.orderId === 'string') return `${label} · ${orderLabel(event.orderId)}`
  return label
}

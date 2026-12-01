import {setupComponentCatalog as catalog} from '@galerist/game-engine'
import {startingLocationLabels, type StartingLocationId} from './lobby-validation'

export const genres = {D: 'Цифровое искусство', A: 'Живопись', S: 'Скульптура', P: 'Фотография'}
export const visitors = {W: 'Коллекционер', B: 'Инвестор', R: 'Знаменитость'}
export const ticketColors = {W: 'Белый', B: 'Коричневый', R: 'Розовый'}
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
}

export function locationLabel(id: string) {
  return id === 'HOME' ? 'Галерея' : startingLocationLabels[id.replace(/_EJECT$/, '') as StartingLocationId] ?? id
}

export function artistLabel(id: string) {
  const artist = catalog.artists.find(item => item.id === id)
  return artist ? `${genres[artist.genre]} · ${id}` : id
}

export function orderLabel(id: string) {
  const order = catalog.orders.find(item => item.id === id)
  return order ? `${genres[order.genre]} · ${id}` : id
}

export function journalLabel(event: {type: string}) {
  const label = eventLabels[event.type] ?? event.type
  if (event.type === 'OrderRewardSideSelected' && 'orderRewardSide' in event) {
    return `${label} · ${event.orderRewardSide === 'coins' ? 'Монеты' : 'Влияние'}`
  }
  if ('artistId' in event && typeof event.artistId === 'string') return `${label} · ${artistLabel(event.artistId)}`
  if ('locationId' in event && typeof event.locationId === 'string') return `${label} · ${locationLabel(event.locationId)}`
  if ('to' in event && typeof event.to === 'string' && /^LOC-/.test(event.to)) return `${label} · ${locationLabel(event.to)}`
  if ('orderId' in event && typeof event.orderId === 'string') return `${label} · ${orderLabel(event.orderId)}`
  return label
}

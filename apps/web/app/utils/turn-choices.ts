import {setupComponentCatalog as catalog, getTurnDraftRewardOrders, getTurnDraftVisitorMovementOptions,
  type LocationActionCommand, type ManagementActionCommand,
  type OrderRewardAction, type OrderRewardChoices, type SetupTicketColor, type StartingLocationId} from '@galerist/game-engine'
import type {ChoiceField, ChoiceOption} from '../TurnChoiceFields.vue'
import {artistLabel, artworkLabel, genres, orderLabel, ticketColors, visitors} from './game-labels'
import {reputationDetails} from './scoring-labels'
import type {PlayingProjection} from './game-validation'

export const locationActions = {
  'LOC-ARTISTS_COLONY': [{value: 'openArtist', label: 'Открыть художника'}, {value: 'artworkPurchase', label: 'Купить работу'}],
  'LOC-MEDIA_CENTER': [{value: 'advertisingArtist', label: 'Рекламировать художника'}, {value: 'hireAssistants', label: 'Нанять помощников'}],
  'LOC-SALES_OFFICE': [{value: 'receiveOrder', label: 'Получить заказ'}, {value: 'artworkSale', label: 'Продать работу'}],
  'LOC-INTERNATIONAL_MARKET': [{value: 'claimReputationToken', label: 'Получить жетон репутации'}, {value: 'placeAuctionBid', label: 'Сделать ставку'}],
} satisfies Record<StartingLocationId, ChoiceOption[]>

const orderSlots = [1, 2, 3] as const
const colors = catalog.ticketColors.map(value => ({value, label: ticketColors[value]}))
const rewardSides = [{value: 'coins', label: 'Монеты'}, {value: 'influence', label: 'Влияние'}]
const idOptions = (ids: readonly string[], label: (id: string) => string = id => id) => ids.map(value => ({value, label: label(value)}))
const field = (id: string, label: string, options: readonly ChoiceOption[], required = true): ChoiceField => ({id, label, options, required})
const color = (value: string | undefined) => catalog.ticketColors.find(ticket => ticket === value)
const slot = (value: string | undefined) => orderSlots.find(number => String(number) === value)
type Values = Readonly<Record<string, string>>
type Board = PlayingProjection['playerBoards'][number]
type Visitor = PlayingProjection['plazaVisitors'][number]
type VisitorStep = NonNullable<ManagementActionCommand['visitorMovementSteps']>[number]
const visitorOptions = (items: readonly Visitor[]) => items.map(item => ({value: item.id, label: `${visitors[item.type]} · ${item.id}`}))
const numberedOptions = (count: number) => Array.from({length: count}, (_, index) => ({value: String(index + 1), label: String(index + 1)}))

export function turnChoices(projection: PlayingProjection, owner: Board, playerId: string, availableColumns: readonly number[],
  orderReveal?: {slots?: {slot: 1 | 2 | 3, occupied: boolean}[]}, ejectionInfluence?: number | null) {
  const {artistMarket, artistSetup, artworkMarket, internationalMarket, vestibuleVisitors, plazaVisitors} = projection
  const ownVestibule = vestibuleVisitors.filter(item => item.playerId === playerId).map(item => item.vestibuleVisitor)
  const resources = projection.players.find(item => item.id === playerId)
  const influence = [{value: '0', label: '0'}, ...numberedOptions(ejectionInfluence ?? resources?.influence ?? 0)]
  const ownedLocations = Object.values(projection.assistantByLocation).filter(item => item?.playerId === playerId)
  const assistants = [
    ...owner.assistants.assistantOfficeIds.map(value => ({value, label: `Офис · ${value}`, source: 'office' as const})),
    ...ownedLocations.flatMap(item => item ? [{value: item.assistantId, label: `Локация · ${item.assistantId}`, source: 'location' as const}] : []),
    ...(ejectionInfluence !== undefined && owner.ejectedAssistant ? [{value: owner.ejectedAssistant.assistantId,
      label: `Выдворенный помощник · ${owner.ejectedAssistant.assistantId}`, source: 'ejected' as const}] : []),
  ]
  const openArtists = artistMarket.slots.filter(item => item.isOpen)
  const closedArtists = owner.contract ? [] : artistMarket.slots.filter(item => !item.isOpen)
  const purchasableArtists = openArtists.filter(item => artworkMarket.openArtworksByGenre[item.genre] &&
    (owner.contract?.artistId === item.artistId ||
      artistSetup.slots.some(setup => setup.artistId === item.artistId && setup.availableSignatureTokenIds.length)))
  const promotionToken = (artistId: string) => {
    const artist = openArtists.find(item => item.artistId === artistId)
    if (!artist) return
    return catalog.promotionTokens.find(token => token.level === artist.promotionLevel + 1 &&
      Object.values(projection.promotionSupply.tokenIdsByLevel).some(ids => ids.includes(token.id)))
  }
  const eligiblePromotion = openArtists.filter(item => promotionToken(item.artistId))
  const occupiedCells = new Set(internationalMarket.marketAssistants.map(item => item.cellId))
  const repCells = internationalMarket.marketReputationCells.filter(item => availableColumns.includes(item.column) && !occupiedCells.has(item.cellId))
  const bidCells = catalog.marketBidCells.filter(item => availableColumns.includes(item.column) && !occupiedCells.has(item.id))
  const boardCells = catalog.boardReputationCells.filter(item => !Object.hasOwn(owner.boardReputationTokens, item.id))
  const salePairs = projection.availableArtworkSales.map(pair => ({...pair, key: `${pair.orderId}/${pair.artworkId}`}))
  const orderChoices = Object.values(projection.orderMarket.visibleOrders).filter((id): id is string => id !== null)
  const eligibleSlots = orderSlots.filter(number => owner.boardOrders[number].orderStatus !== 'unfulfilled')
    .map(number => ({slot: number, occupied: owner.boardOrders[number].orderId !== null}))

  function orderFields(values: Values, prefix = ''): ChoiceField[] {
    const mode = values[prefix + 'order-mode']
    const destination = slot(values[prefix + 'order-slot'])
    const offers = !prefix && orderReveal?.slots ? orderReveal.slots : eligibleSlots
    const occupied = offers.find(item => item.slot === destination)?.occupied
    if (mode !== 'ACCEPT_ORDER') return [field(prefix + 'order-mode', 'Выбор заказа', [
      {value: 'ACCEPT_ORDER', label: 'Взять открытый заказ'},
      ...(ejectionInfluence === undefined || orderReveal ? [{value: 'DECLINE', label: 'Отказаться'}] : []),
      ...(prefix || !orderReveal ? [{value: 'REFRESH', label: 'Обновить открытые заказы'}] : []),
    ])]
    return [...orderFields({}, prefix),
      field(prefix + 'order-id', 'Открытый заказ', idOptions(orderChoices, orderLabel)),
      field(prefix + 'order-slot', 'Клетка для заказа', offers.map(item => ({
        value: String(item.slot), label: `${item.slot} · ${item.occupied ? 'заменить выполненный' : 'свободная'}`,
      }))),
      ...(destination === 3 && !occupied ? [field(prefix + 'order-color', 'Билет за третью клетку', colors)] : []),
      ...replacementFields(occupied ? [] : [destination === 1 ? 'B' : destination === 2 ? 'R' : color(values[prefix + 'order-color'])], prefix),
    ]
  }

  function replacementFields(requested: readonly (SetupTicketColor | undefined)[], prefix: string) {
    return [...new Set(requested)].flatMap(ticket =>
      ticket ? [field(prefix + 'replace-' + ticket, `Замена при отсутствии билета «${ticketColors[ticket]}»`,
        colors.filter(item => item.value !== ticket), false)]
        : [])
  }

  function ticketFields(count: number, values: Values, prefix = '') {
    const first = color(values[prefix + 'ticket-1'])
    const second = color(values[prefix + 'ticket-2'])
    if (count === 0) return []
    return [
      field(prefix + 'ticket-1', 'Первый билет', colors),
      ...(count === 2 ? [field(prefix + 'ticket-2', 'Второй билет', colors.filter(item => item.value !== first))] : []),
      ...replacementFields(count === 2 ? [first, second] : [first], prefix),
    ]
  }

  function rewardFields(reward: string | undefined, values: Values, prefix = '', openedArtistId?: string): ChoiceField[] {
    switch (reward) {
      case 'TICKET-ANY': return ticketFields(1, values, prefix)
      case 'TICKET-DIFF2': return ticketFields(2, values, prefix)
      case 'TICKET-B': return replacementFields(['B'], prefix)
      case 'TICKET-R': return replacementFields(['R'], prefix)
      case 'FAME-C': return [field(prefix + 'fame-artist', 'Художник для повышения известности', idOptions(
        [...openArtists.map(item => item.artistId), ...(openedArtistId ? [openedArtistId] : [])], artistLabel))]
      case 'VISITOR-ANY':
      case 'VISITOR-BR':
      case 'VISITOR-BAG': {
        const eligible = reward === 'VISITOR-BR' ? plazaVisitors.filter(item => item.type !== 'W') : plazaVisitors
        if (reward !== 'VISITOR-BAG' && eligible.length) {
          return [field(prefix + 'reward-visitor', 'Посетитель с площади', visitorOptions(eligible))]
        }
        return projection.visitorBag.visitorCount > 0
          ? [field(prefix + 'reward-visitor-type', 'Тип посетителя из мешочка', catalog.ticketColors
            .filter(value => reward !== 'VISITOR-BR' || value !== 'W').map(value => ({value, label: visitors[value]})))]
          : []
      }
      case 'ORDER-ACTION': return orderFields(values, prefix)
      default: return []
    }
  }

  function orderActions(values: Values, prefix = ''): OrderRewardAction[] | undefined {
    switch (values[prefix + 'order-mode']) {
      case 'REFRESH': return [{typeAction: 'REFRESH'}, {typeAction: 'DECLINE'}]
      case 'DECLINE': return [{typeAction: 'DECLINE'}]
      case 'ACCEPT_ORDER': {
        const orderSlot = slot(values[prefix + 'order-slot'])
        if (!orderSlot) return
        return [{typeAction: 'ACCEPT_ORDER', orderId: values[prefix + 'order-id'], orderSlot,
          requestedColor: color(values[prefix + 'order-color']), replacementColorsByRequestedColor: replacements(values, prefix)}]
      }
    }
  }

  function replacements(values: Values, prefix = '') {
    return Object.fromEntries(catalog.ticketColors.flatMap(ticket => {
      const selected = color(values[prefix + 'replace-' + ticket])
      return selected ? [[ticket, selected] as const] : []
    }))
  }

  function choices(values: Values, prefix = ''): OrderRewardChoices {
    const requestedTicketColors = [color(values[prefix + 'ticket-1']), color(values[prefix + 'ticket-2'])].filter(item => item !== undefined)
    return {
      ...(requestedTicketColors.length && {requestedTicketColors}),
      replacementColorsByRequestedColor: replacements(values, prefix),
      visitorId: values[prefix + 'reward-visitor'] || undefined,
      visitorType: color(values[prefix + 'reward-visitor-type']),
      fameArtistId: values[prefix + 'fame-artist'] || undefined,
      orderActions: orderActions(values, prefix),
    }
  }

  const payment = (id = 'target-influence', label = 'Остаток влияния после оплаты') => field(id, label, influence, false)
  const movementLabels = {other_vestibule: 'чужой вестибюль → площадь', plaza: 'площадь → вестибюль', own_vestibule: 'вестибюль → галерея'}
  function movementVisitors(steps: readonly VisitorStep[], precedingAction?: LocationActionCommand) {
    const budget = resources && !precedingAction
      ? {ticketsByColor: resources.ticketsByColor, soldArtworkCount: owner.soldArtworkIds.length}
      : undefined
    return getTurnDraftVisitorMovementOptions(projection, playerId, owner.gallery.visitors, steps, precedingAction, budget)
      .map(({visitor, position, destination, available}) => ({
        value: visitor.id, label: `${visitors[visitor.type]} · ${visitor.id} · ${movementLabels[position]}`,
        visitor, position, destination, available: available !== false,
      }))
  }

  function actionFields(action: string, values: Values): ChoiceField[] {
    const artistId = values.artist ?? ''
    const artist = artistMarket.slots.find(item => item.artistId === artistId)
    switch (action) {
      case 'openArtist':
        return [field('artist', 'Закрытый художник', idOptions(closedArtists.map(item => item.artistId), artistLabel)),
          ...rewardFields(artistSetup.slots.find(item => item.artistId === artistId)?.bonus?.reward, values, '', artistId)]
      case 'artworkPurchase': {
        const artwork = artist && artworkMarket.openArtworksByGenre[artist.genre]?.artwork
        const definition = catalog.artworks.find(item => item.id === artwork?.id)
        const ways = [
          ...(artistSetup.slots.some(item => item.artistId === artistId && item.availableSignatureTokenIds.length) ? [{value: 'regular', label: 'Обычная'}] : []),
          ...(owner.contract?.artistId === artistId ? [{value: 'contract', label: 'По контракту'}] : []),
        ]
        return [field('artist', 'Художник', idOptions(purchasableArtists.map(item => item.artistId), id => {
          const item = purchasableArtists.find(artist => artist.artistId === id)!
          const work = artworkMarket.openArtworksByGenre[item.genre]
          return work ? `${artistLabel(id)} · ${artworkLabel(work.artwork.id)}` : artistLabel(id)
        })), field('purchase-type', 'Способ покупки', ways), payment(),
        ...(definition?.fameGain === 'X' ? [] : [payment('fame-influence', 'Остаток влияния после повышения известности')]),
        ...purchaseTickets(definition?.ticketReward, values)]
      }
      case 'advertisingArtist': {
        const token = promotionToken(artistId)
        return [field('artist', 'Открытый художник', idOptions(eligiblePromotion.map(item => item.artistId), id =>
          `${artistLabel(id)} · уровень ${promotionToken(id)?.level}`)),
        payment('target-influence', 'Остаток влияния после повышения известности'), ...rewardFields(token?.reward, values)]
      }
      case 'hireAssistants': {
        const freeOffice = 4 - owner.assistants.assistantOfficeIds.length
        const max = Math.min(owner.assistants.assistantHireQueueIds.length, freeOffice + Number(Boolean(values['leave-assistant'])))
        const rewards = catalog.hireQueue.slice(8 - owner.assistants.assistantHireQueueIds.length,
          8 - owner.assistants.assistantHireQueueIds.length + Number(values.count ?? 0))
        return [field('count', 'Количество помощников', numberedOptions(Math.max(0, max))), payment(),
          ...(rewards.some(item => item.reward === 'TICKET-ANY') ? ticketFields(1, values) : []),
          ...replacementFields(rewards.flatMap(item => item.reward === 'TICKET-B' ? ['B'] : item.reward === 'TICKET-R' ? ['R'] : []), '')]
      }
      case 'receiveOrder': return orderFields(values)
      case 'artworkSale': {
        const saleVisitor = owner.gallery.visitors.find(item => item.id === values['sale-visitor'])
        const sideRequired = saleVisitor?.type === 'W' || owner.gallery.visitors.length === 0
        return [field('sale', 'Работа и заказ', salePairs.map(pair => ({value: pair.key, label: `${artworkLabel(pair.artworkId)} · ${orderLabel(pair.orderId)}`}))),
          ...(owner.gallery.visitors.length ? [field('sale-visitor', 'Посетитель для возврата на площадь', visitorOptions(owner.gallery.visitors))] : []),
          ...(sideRequired ? [field('side', 'Верхняя сторона награды', rewardSides)] : [])]
      }
      case 'claimReputationToken': {
        const selected = boardCells.find(item => item.id === values['board-cell'])
        return [field('cell', 'Клетка рынка', repCells.map(item => ({
          value: item.cellId, label: `${genres[item.genre]} · колонка ${item.column} · ${reputationDetails(item.tokenId)?.name ?? 'Жетон репутации'}`,
        }))), field('board-cell', 'Клетка репутации на планшете', boardCells.map(item => ({
          value: item.id, label: `${item.row} · ${item.side === 'L' ? 'левая' : 'правая'}`,
        }))), field('market-visitor', 'Вернуть посетителя из вестибюля', visitorOptions(ownVestibule)),
        field('assistant', 'Помощник', assistants), ...rewardFields(selected?.reward, values)]
      }
      case 'placeAuctionBid': {
        const selected = bidCells.find(item => item.id === values.cell)
        return [field('cell', 'Клетка аукциона', bidCells.map(item => ({
          value: item.id, label: `Колонка ${item.column} · ${item.bid} монет`,
        }))), field('assistant', 'Помощник', assistants), payment(), ...rewardFields(selected?.reward, values)]
      }
      default: return []
    }
  }

  function purchaseTickets(reward: string | undefined, values: Values) {
    if (reward === 'DIFF2') return ticketFields(2, values)
    if (reward === 'ANY') return ticketFields(1, values)
    const fixed = reward === 'R+(B/W)' ? 'R' : reward === 'B+(R/W)' ? 'B' : undefined
    if (fixed) {
      return [field('ticket-1', `Дополнительный билет к билету «${ticketColors[fixed]}»`, colors.filter(item => item.value !== fixed)),
        ...replacementFields([fixed, color(values['ticket-1'])], '')]
    }
    return replacementFields(catalog.ticketColors.filter(ticket => reward?.includes(ticket)), '')
  }

  function locationAction(action: string, values: Values): LocationActionCommand | undefined {
    const category = 'location_action' as const
    const artist = {playerId, artistId: values.artist ?? ''}
    const {visitorId, visitorType, fameArtistId, requestedTicketColors, replacementColorsByRequestedColor} = choices(values)
    const tickets = {requestedTicketColors, replacementColorsByRequestedColor}
    const targetInfluence = values['target-influence'] ? Number(values['target-influence']) : undefined
    const marketAssistant = assistants.find(item => item.value === values.assistant)
    const market = {playerId, cellId: values.cell ?? '', assistantId: marketAssistant?.value ?? '',
      assistantSource: marketAssistant?.source ?? 'office' as const, choices: choices(values)}
    switch (action) {
      case 'openArtist': return {category, openArtist: {...artist, visitorId, visitorType, fameArtistId, ...tickets}}
      case 'artworkPurchase': {
        const selected = openArtists.find(item => item.artistId === artist.artistId)
        const artwork = selected && artworkMarket.openArtworksByGenre[selected.genre]?.artwork
        const reward = catalog.artworks.find(item => item.id === artwork?.id)?.ticketReward
        const fixed = reward === 'R+(B/W)' ? 'R' : reward === 'B+(R/W)' ? 'B' : undefined
        return {category, artworkPurchase: {...artist, ...tickets,
          requestedTicketColors: fixed && requestedTicketColors ? [fixed, ...requestedTicketColors] : requestedTicketColors,
          purchaseType: values['purchase-type'] === 'contract' ? 'contract' : 'regular',
          targetInfluence, fameTargetInfluence: values['fame-influence'] ? Number(values['fame-influence']) : undefined}}
      }
      case 'advertisingArtist': return {category, advertisingArtist: {...artist, visitorId, visitorType, targetInfluence, ...tickets}}
      case 'hireAssistants': return {category, hireAssistants: {playerId, countAssistants: Number(values.count), targetInfluence, ...tickets}}
      case 'receiveOrder': return {category, receiveOrder: {orderActions: orderActions(values)}}
      case 'artworkSale': {
        const pair = salePairs.find(item => item.key === values.sale)
        if (!pair) return
        const side = rewardSides.find(item => item.value === values.side)
        return {category, artworkSale: {playerId, orderId: pair.orderId, artworkId: pair.artworkId,
          visitorId: values['sale-visitor'] || null, orderRewardSide: side?.value === 'coins' ? 'coins' : side ? 'influence' : undefined}}
      }
      case 'claimReputationToken':
        return {category, claimReputationToken: {...market, boardCellId: values['board-cell'] ?? '', visitorId: values['market-visitor'] ?? ''}}
      case 'placeAuctionBid': return {category, placeAuctionBid: {...market, targetInfluence}}
    }
  }

  function managementFields(values: Values, precedingAction?: LocationActionCommand): ChoiceField[] {
    if (values['management-type'] !== 'order') return []
    const orders = getTurnDraftRewardOrders(owner.boardOrders, precedingAction)
    const rewardSlots = orderSlots.filter(number => orders[number].orderId && !orders[number].assistant)
    const orderSlot = slot(values['reward-slot'])
    const order = orderSlot && orders[orderSlot]
    const reward = order && order.orderStatus === 'unfulfilled' ? catalog.orders.find(item => item.id === order.orderId)?.reward : undefined
    return [field('reward-slot', 'Карта заказа', rewardSlots.map(number => ({value: String(number), label: orderLabel(orders[number].orderId!)}))),
      field('reward-assistant', 'Помощник для заказа', assistants), ...rewardFields(reward, values, 'management-')]
  }

  function managementAction(values: Values, steps: readonly VisitorStep[]): ManagementActionCommand | undefined {
    const category = 'management_action'
    if (values['management-type'] === 'visitors' && steps.length) return {category, visitorMovementSteps: steps}
    if (values['management-type'] !== 'order') return
    const orderSlot = slot(values['reward-slot'])
    const assistant = assistants.find(item => item.value === values['reward-assistant'])
    if (orderSlot && assistant) return {category, orderCardReward: {
      orderSlot, assistantId: assistant.value, assistantSource: assistant.source, choices: choices(values, 'management-'),
    }}
  }

  function startingReputationFields(values: Values): ChoiceField[] {
    if (Object.keys(owner.boardReputationTokens).length) return []
    const selected = boardCells.find(item => item.id === values['reputation-cell'])
    return [
      field('reputation-cell', 'Клетка репутации на планшете', boardCells.map(item => ({
        value: item.id, label: `${item.row} · ${item.side === 'L' ? 'левая' : 'правая'} · ${rewardLabels[item.reward] ?? item.reward}`,
      }))),
      ...(ownVestibule.length ? [field('reputation-visitor', 'Вернуть посетителя из вестибюля', visitorOptions(ownVestibule))] : []),
      ...rewardFields(selected?.reward, values, 'reputation-'),
    ]
  }

  function startingReputationRequest(values: Values) {
    if (Object.keys(owner.boardReputationTokens).length) return {}
    return {boardCellId: values['reputation-cell'], visitorId: values['reputation-visitor'], choices: choices(values, 'reputation-')}
  }

  return {assistants, actionFields, locationAction, managementAction, managementFields, movementVisitors, orderFields, orderActions,
    startingReputationFields, startingReputationRequest}
}

const rewardLabels: Record<string, string> = {
  'COINS': 'Монеты', 'INFLUENCE': 'Влияние', 'FAME-C': 'Известность художника',
  'HIRE-FREE': 'Бесплатный наём помощника',
  'TICKET-ANY': 'Билет', 'TICKET-DIFF2': 'Два разных билета',
  'VISITOR-ANY': 'Посетитель', 'VISITOR-BR': 'Инвестор или знаменитость', 'VISITOR-BAG': 'Посетитель из мешочка',
  'ORDER-ACTION': 'Действие заказа',
}

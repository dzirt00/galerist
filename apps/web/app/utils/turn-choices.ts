import {setupComponentCatalog as catalog, getTurnDraftRewardOrders, getTurnDraftVisitorMovementOptions,
  calculateArtworkPurchaseFameGain, calculateInfluenceAfterGain, getTurnDraftPaymentOptions, getTurnDraftFameOptions, hasCollectorCapacity,
  calculateAdditionalFameFromInfluenceSpend, calculateArtworkSaleValue, calculateCoinsFromInfluenceSpend, getArtworkSaleValueThresholds,
  calculateArtworkPurchaseCost, calculateIntermediateIncome, determineAvailableMarketColumns, getArtworkPurchasePlacementError,
  marketColumns, previewTurnDraftVisitorMovement, replaceUnavailableTicket,
  type LocationActionCommand, type ManagementActionCommand,
  type OrderRewardAction, type OrderRewardChoices, type SetupTicketColor, type StartingLocationId} from '@galerist/game-engine'
import type {ChoiceField, ChoiceOption} from '../TurnChoiceFields.vue'
import {artistCategoryLabels, artistLabel, artistName, artworkGenreLabels, artworkLabel, genres, locationLabel, orderCardDisplay, orderGenreIcons, orderLabel, orderPlacementRewardLabel, rewardIcons, ticketColors, visitors} from './game-labels'
import {coinLabel, reputationDetails} from './scoring-labels'
import type {OrderRevealView, PlayingProjection} from './game-validation'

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
type Values = Readonly<Partial<Record<string, string>>>
type Board = PlayingProjection['playerBoards'][number]
type Visitor = PlayingProjection['plazaVisitors'][number]
type VisitorStep = NonNullable<ManagementActionCommand['visitorMovementSteps']>[number]
const visitorOptions = (items: readonly Visitor[]) => items.map(item => ({value: item.id, label: `${visitors[item.type]} · ${item.id}`}))
const numberedOptions = (count: number) => Array.from({length: count}, (_, index) => ({value: String(index + 1), label: String(index + 1)}))
const officeAssistantLabel = 'Ассистент · офис'
const locationAssistantLabel = (locationId: string) => `Ассистент с локации «${locationLabel(locationId)}»`

export function turnChoices(projection: PlayingProjection, owner: Board, playerId: string, availableColumns: readonly number[],
  orderReveal?: Pick<OrderRevealView, 'movement' | 'slots'>, ejectionInfluence?: number | null) {
  const {artistMarket, artistSetup, artworkMarket, internationalMarket, vestibuleVisitors, plazaVisitors} = projection
  const ownVestibule = vestibuleVisitors.filter(item => item.playerId === playerId).map(item => item.vestibuleVisitor)
  const resources = projection.players.find(item => item.id === playerId)
  const influence = ejectionInfluence ?? resources?.influence ?? 0
  const coins = resources?.coins ?? 0
  const ejectionCost = resources && ejectionInfluence != null ? resources.influence - ejectionInfluence : 0
  const paymentOptions = (cost: number, budget = influence) => getTurnDraftPaymentOptions(coins, budget, cost)
  const affordable = (cost: number, budget = influence) => {
    const payment = paymentOptions(cost, budget)
    return payment.canPayWithCoins || payment.targetInfluences.length > 0
  }
  const marketAssistantIds = new Set(internationalMarket.marketAssistants
    .filter(item => item.playerId === playerId).map(item => item.assistantId))
  const ownedLocations = Object.entries(projection.assistantByLocation)
    .flatMap(([locationId, item]) => item?.playerId === playerId && !marketAssistantIds.has(item.assistantId)
      ? [{value: item.assistantId, label: locationAssistantLabel(locationId), source: 'location' as const}] : [])
  const assistants = [
    ...owner.assistants.assistantOfficeIds.map(value => ({value, label: officeAssistantLabel, source: 'office' as const})),
    ...ownedLocations,
    ...(ejectionInfluence !== undefined && owner.ejectedAssistant ? [{value: owner.ejectedAssistant.assistantId,
      label: 'Выдворенный ассистент', source: 'ejected' as const}] : []),
  ]
  const openArtists = artistMarket.slots.filter(item => item.isOpen)
  const collectorCount = owner.gallery.visitors.filter(visitor => visitor.type === 'W').length
  const galleryIncome = calculateIntermediateIncome({collectors: collectorCount,
    investors: owner.gallery.visitors.filter(visitor => visitor.type === 'B').length,
    celebrities: owner.gallery.visitors.filter(visitor => visitor.type === 'R').length})
  const canTakeCollector = hasCollectorCapacity(owner.soldArtworkIds.length, collectorCount)
  const canTakeVisitor = (visitor: Visitor) => visitor.type !== 'W' || canTakeCollector
  const bagVisitorTypes = catalog.ticketColors.filter(type =>
    projection.visitorBag.visitorCountsByType[type] > 0 && (type !== 'W' || canTakeCollector))
  const hasVisitorRewardChoice = plazaVisitors.length
    ? plazaVisitors.some(canTakeVisitor)
    : bagVisitorTypes.length > 0
  const closedArtists = owner.contract ? [] : artistMarket.slots.filter(item => {
    const setup = artistSetup.slots.find(setup => setup.artistId === item.artistId)
    return !item.isOpen && setup?.availableSignatureTokenIds.length && setup.bonus &&
      (item.category !== 'red' || setup.collector?.type === 'W') &&
      (setup.bonus.reward !== 'VISITOR-ANY' || hasVisitorRewardChoice ||
        (plazaVisitors.length === 0 && projection.visitorBag.visitorCount === 0))
  })
  const purchasableArtists = openArtists.flatMap(artist => {
    const {artistId, fame} = artist
    const setup = artistSetup.slots.find(item => item.artistId === artistId)
    const byContract = owner.contract?.artistId === artistId
    if (fame === null || !setup || !artworkMarket.openArtworksByGenre[artist.genre] ||
      (!byContract && (fame === 19 || !setup.availableSignatureTokenIds.length)) ||
      getArtworkPurchasePlacementError(owner.gallery.artworkSlots, artistId, byContract && fame === 19)) return []
    const purchaseType = byContract ? 'contract' : 'regular'
    const initialFame = catalog.artists.find(item => item.id === artistId)?.initialFame ?? fame
    const cost = calculateArtworkPurchaseCost(purchaseType, initialFame, fame)
    return affordable(cost) ? [{...artist, fame, purchaseType, cost}] : []
  })
  const promotionToken = (artistId: string) => {
    const artist = openArtists.find(item => item.artistId === artistId)
    if (!artist) return
    const level = ([1, 2, 3, 4, 5] as const).find(level => level === artist.promotionLevel + 1)
    if (level === undefined) return
    const tokenId = projection.promotionSupply.tokenIdsByLevel[level][0]
    return catalog.promotionTokens.find(token => token.id === tokenId)
  }
  const eligiblePromotion = openArtists.filter(item => {
    const token = promotionToken(item.artistId)
    return item.fame !== null && token && token.influenceCost <= influence && (token.reward !== 'VISITOR-ANY' || hasVisitorRewardChoice)
  })
  const occupiedCells = new Set(internationalMarket.marketAssistants.map(item => item.cellId))
  const acquiredArtworkIds = new Set([...owner.soldArtworkIds, ...owner.gallery.artworkSlots.flatMap(item => item ? [item.artworkId] : [])])
  const acquiredGenres = new Set(catalog.artworks.filter(item => acquiredArtworkIds.has(item.id)).map(item => item.genre))
  const repCells = internationalMarket.marketReputationCells.filter(item =>
    availableColumns.includes(item.column) && !occupiedCells.has(item.cellId) && acquiredGenres.has(item.genre))
  const bidInfluence = (column: keyof typeof marketColumns) => calculateInfluenceAfterGain(influence, marketColumns[column].influence)
  const bidCells = catalog.marketBidCells.filter(item =>
    availableColumns.includes(item.column) && !occupiedCells.has(item.id) && affordable(item.bid, bidInfluence(item.column)) &&
    canChooseBoardReward(item.reward))
  const freeReputationCells = catalog.boardReputationCells.filter(item => !Object.hasOwn(owner.boardReputationTokens, item.id))
  const boardCells = freeReputationCells.filter(item => canChooseBoardReward(item.reward))
  function canChooseBoardReward(reward: string) {
    if (reward === 'FAME-C') return openArtists.length > 0
    if (reward === 'VISITOR-ANY' && plazaVisitors.length > 0) return hasVisitorRewardChoice
    return true
  }
  const salePairs = projection.availableArtworkSales.map(pair => ({...pair, key: `${pair.orderId}/${pair.artworkId}`}))
  const orderChoices = Object.values(projection.orderMarket.visibleOrders).filter((id): id is string => id !== null)
  const eligibleSlots = orderSlots.filter(number => owner.boardOrders[number].orderStatus !== 'unfulfilled')
    .map(number => ({slot: number, occupied: owner.boardOrders[number].orderId !== null}))
  const orderStatus = resources?.status ?? 'WAITING'
  const recyclableOrders = catalog.orders.length - projection.playerBoards.reduce((count, board) =>
    count + Object.values(board.boardOrders).filter(order => order.orderId !== null).length, 0)
  const hireQueue = catalog.hireQueue.slice(catalog.hireQueue.length - owner.assistants.assistantHireQueueIds.length)
  const hireCost = (count: number) => hireQueue.slice(0, count).reduce((total, item) => total + item.cost, 0)
  const hireTicketRewards = (count: number, chosen?: SetupTicketColor) => hireQueue.slice(0, count)
    .map(item => item.reward === 'TICKET-B' ? 'B' as const : item.reward === 'TICKET-R' ? 'R' as const :
      item.reward === 'TICKET-ANY' ? chosen : undefined)
  const departure = catalog.startingLocationOrder.find(id => id === owner.galleristPosition)
  const canLeaveAssistant = ejectionInfluence === undefined && departure !== undefined &&
    projection.assistantByLocation[departure] === null

  function assistantsAfterMovement(values: Values) {
    if (ejectionInfluence !== undefined) return assistants
    const destination = catalog.startingLocationOrder.find(id => id === values.location)
    if (!destination) return assistants
    const returning = projection.assistantByLocation[destination]
    const leftAssistant = orderReveal?.movement?.assistantId ?? (canLeaveAssistant ? values['leave-assistant'] : undefined)
    const moved = assistants.map(item => departure && item.value === leftAssistant
      ? {...item, label: locationAssistantLabel(departure), source: 'location' as const}
      : item)
    if (returning?.playerId !== playerId || returning.assistantId === leftAssistant) return moved
    const officeHasRoom = moved.filter(item => item.source === 'office').length < 4
    return moved.flatMap(item => item.value !== returning.assistantId ? [item] : officeHasRoom
      ? [{...item, label: officeAssistantLabel, source: 'office' as const}] : [])
  }

  function hireCounts(values: Values) {
    const moved = assistantsAfterMovement(values)
    const orderAssistant = values.timing === 'before_location' && values['management-type'] === 'order'
      ? values['reward-assistant'] : undefined
    const freeOffice = 4 - moved.filter(item => item.source === 'office' && item.value !== orderAssistant).length
    return numberedOptions(Math.max(0, Math.min(hireQueue.length, freeOffice)))
      .filter(option => affordable(hireCost(Number(option.value))))
  }

  function saleOptions(values: Values): ChoiceOption[] {
    const moved = assistantsAfterMovement(values)
    const rewardSlot = values.timing === 'before_location' && values['management-type'] === 'order'
      ? slot(values['reward-slot']) : undefined
    const rewardAssistant = rewardSlot && !owner.boardOrders[rewardSlot].assistant
      ? moved.find(item => item.value === values['reward-assistant']) : undefined
    let officeCount = moved.filter(item => item.source === 'office' && item.value !== rewardAssistant?.value).length
    if (rewardSlot && rewardAssistant && officeCount < 4) {
      const rewardOrder = owner.boardOrders[rewardSlot]
      const reward = rewardOrder.orderStatus === 'unfulfilled' && catalog.orders.find(item => item.id === rewardOrder.orderId)?.reward
      const replacementSlot = reward === 'ORDER-ACTION' && orderActions(values, 'management-')
        ?.find(item => item.typeAction === 'ACCEPT_ORDER')?.orderSlot
      if ((reward === 'HIRE-FREE' && owner.assistants.assistantHireQueueIds.length) ||
        (replacementSlot && owner.boardOrders[replacementSlot].assistant)) officeCount++
    }

    return salePairs.flatMap(pair => {
      const work = owner.gallery.artworkSlots.find(item => item?.artworkId === pair.artworkId)
      const orderSlot = orderSlots.find(number => owner.boardOrders[number].orderId === pair.orderId)
      if (!work || !orderSlot) return []
      const order = orderCardDisplay(pair.orderId)
      const hasAssistant = Boolean(owner.boardOrders[orderSlot].assistant || (rewardSlot === orderSlot && rewardAssistant))
      const assistantOutcome = !hasAssistant ? 'Без помощника' : officeCount < 4
        ? `Помощник с заказа №${orderSlot} вернётся в офис`
        : 'Офис заполнен. Помощник будет удалён из игры'
      const artwork = artworkLabel(pair.artworkId)
      const orderName = `Заказ №${orderSlot} · ${orderLabel(pair.orderId)}`
      const artist = artistMarket.slots.find(item => item.artistId === work.artistId)
      const author = artist && {
        name: artistName(artist.artistId), category: artist.category, categoryLabel: artistCategoryLabels[artist.category],
        genreLabel: artworkGenreLabels[artist.genre], fame: artist.fame ?? undefined, promotionLevel: artist.promotionLevel,
        fameProgression: getArtworkSaleValueThresholds(artist.artistId),
      }
      return [{value: pair.key, label: `${artwork} · ${orderName} · Выручка ${coinLabel(work.saleValue)} · ${assistantOutcome}`,
        sale: {artworkId: pair.artworkId, artwork, coins: work.saleValue, orderName, author,
          orderIcon: order ? orderGenreIcons[order.genre] : 'order', assistantOutcome, hasAssistant,
          removesAssistant: hasAssistant && officeCount >= 4}}]
    })
  }

  function orderFields(values: Values, prefix = '', precedingAction?: LocationActionCommand): ChoiceField[] {
    const mode = values[prefix + 'order-mode']
    const destination = slot(values[prefix + 'order-slot'])
    const orders = getTurnDraftRewardOrders(owner.boardOrders, precedingAction)
    const offers = !prefix && orderReveal?.slots ? orderReveal.slots : precedingAction
      ? orderSlots.filter(number => orders[number].orderStatus !== 'unfulfilled')
        .map(number => ({slot: number, occupied: orders[number].orderId !== null}))
      : eligibleSlots
    const continuingReveal = !prefix && orderReveal !== undefined
    const precedingOrderAction = precedingAction?.receiveOrder || precedingAction?.claimReputationToken?.choices?.orderActions ||
      precedingAction?.placeAuctionBid?.choices?.orderActions
    const managementUsedOrderAction = !prefix && values.timing === 'before_location' && values['management-type'] === 'order' &&
      Boolean(values['management-order-mode'])
    const canContinue = !precedingOrderAction && !managementUsedOrderAction
    const canStart = canContinue &&
      (orderStatus === 'PENDING' || (orderStatus === 'WAITING' && offers.length > 0))
    const canDecline = continuingReveal || (canContinue && orderStatus === 'REFRESH')
    const canAccept = (canDecline || canStart) && orderChoices.length && offers.length
    const occupied = offers.find(item => item.slot === destination)?.occupied
    if (mode !== 'ACCEPT_ORDER') return [field(prefix + 'order-mode', 'Выбор заказа', [
      ...(canAccept ? [{value: 'ACCEPT_ORDER', label: 'Взять открытый заказ'}] : []),
      ...(canDecline ? [{value: 'DECLINE', label: 'Отказаться'}] : []),
      ...(!continuingReveal && canStart && recyclableOrders >= 4 ? [{value: 'REFRESH', label: 'Обновить открытые заказы'}] : []),
    ])]
    return [...orderFields({}, prefix, precedingAction),
      field(prefix + 'order-id', 'Открытый заказ', idOptions(orderChoices, orderLabel)),
      field(prefix + 'order-slot', 'Клетка для заказа', offers.map(item => ({
        value: String(item.slot), label: `${item.slot} · ${item.occupied ? 'заменить выполненный' : orderPlacementRewardLabel(item.slot) ?? 'свободная'}`,
      }))),
      ...(destination === 3 && !occupied ? [field(prefix + 'order-color', 'Билет за третью клетку', colors)] : []),
      ...replacementFields(occupied ? [] : [destination === 1 ? 'B' : destination === 2 ? 'R' : color(values[prefix + 'order-color'])], values, prefix),
    ]
  }

  function previewTicketReward(
    requested: readonly (SetupTicketColor | undefined)[],
    getReplacement: (ticket: SetupTicketColor) => SetupTicketColor | undefined,
    supplyAfterLocation?: ReturnType<typeof initialTicketSupply>,
  ) {
    let supplies = supplyAfterLocation ?? initialTicketSupply()
    const gained = {B: 0, R: 0, W: 0}
    const required: {ticket: SetupTicketColor, options: typeof colors}[] = []
    for (const ticket of requested) {
      if (!ticket) continue
      if (supplies.office[ticket] > 0) {
        supplies.office[ticket]--
        gained[ticket]++
        continue
      }
      const options = colors.filter(option => option.value !== ticket && supplies.office[option.value] > 0)
      if (supplies.discard[ticket] === 0 || options.length === 0) continue
      required.push({ticket, options})
      const selected = options.find(option => option.value === getReplacement(ticket))
      if (!selected) break
      const replacement = replaceUnavailableTicket({supplies, requiredColor: ticket, replacementColor: selected.value})
      supplies = {office: ticketCounts(replacement.supplies.office), discard: ticketCounts(replacement.supplies.discard)}
      if (replacement.grantedColor) gained[ticket]++
    }
    return {required, supplies, gained}
  }

  function initialTicketSupply() {
    return {office: {...projection.ticketOffice.ticketsByColor}, discard: projection.ticketDiscard ?? {B: 0, R: 0, W: 0}}
  }

  function replacementFields(requested: readonly (SetupTicketColor | undefined)[], values: Values, prefix: string,
    precedingAction?: LocationActionCommand) {
    const start = precedingAction && locationTicketPreview(precedingAction).supplies
    const preview = previewTicketReward(requested, ticket => color(values[prefix + 'replace-' + ticket]), start)
    return preview.required.map(({ticket, options}) =>
      field(prefix + 'replace-' + ticket, `Чем заменить билет «${ticketColors[ticket]}» в кассе`, options))
  }

  function ticketFields(count: number, values: Values, prefix = '', precedingAction?: LocationActionCommand) {
    const first = color(values[prefix + 'ticket-1'])
    const second = color(values[prefix + 'ticket-2'])
    if (count === 0) return []
    return [
      field(prefix + 'ticket-1', 'Первый билет', colors),
      ...(count === 2 ? [field(prefix + 'ticket-2', 'Второй билет', colors.filter(item => item.value !== first))] : []),
      ...replacementFields(count === 2 ? [first, second] : [first], values, prefix, precedingAction),
    ]
  }

  function rewardFields(reward: string | undefined, values: Values, prefix = '', openedArtistId?: string,
    precedingAction?: LocationActionCommand): ChoiceField[] {
    switch (reward) {
      case 'TICKET-ANY': return ticketFields(1, values, prefix, precedingAction)
      case 'TICKET-DIFF2': return ticketFields(2, values, prefix, precedingAction)
      case 'TICKET-B': return replacementFields(['B'], values, prefix, precedingAction)
      case 'TICKET-R': return replacementFields(['R'], values, prefix, precedingAction)
      case 'FAME-C': return [field(prefix + 'fame-artist', 'Художник для повышения известности', idOptions(
        [...openArtists.map(item => item.artistId), ...(openedArtistId ? [openedArtistId] : [])], artistLabel))]
      case 'VISITOR-ANY':
      case 'VISITOR-BR':
      case 'VISITOR-BAG': {
        const eligible = reward === 'VISITOR-BR' ? plazaVisitors.filter(item => item.type !== 'W') : plazaVisitors
        if (reward !== 'VISITOR-BAG' && eligible.length) {
          return [field(prefix + 'reward-visitor', 'Посетитель с площади', visitorOptions(eligible.filter(canTakeVisitor)))]
        }
        return projection.visitorBag.visitorCount > 0
          ? [{...field(prefix + 'reward-visitor-type', 'Выберите посетителя из мешочка', bagVisitorTypes
            .filter(value => value !== 'W' || reward !== 'VISITOR-BR').map(value => ({value, label: visitors[value]}))),
          description: 'Выбранный посетитель сразу отправится в вашу галерею.'}]
          : []
      }
      case 'ORDER-ACTION': return orderFields(values, prefix, precedingAction)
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

  function payment(cost: number, budget = influence) {
    const options = paymentOptions(cost, budget)
    return {
      ...field('target-influence', 'Остаток влияния после оплаты', options.targetInfluences.map(target => {
        const coins = calculateCoinsFromInfluenceSpend(budget, target)
        return {value: String(target), label: `Остаток влияния ${target}, +${coinLabel(coins)}`,
          influencePayment: {remainingInfluence: target, coins}}
      }), !options.canPayWithCoins),
      description: options.targetInfluences.length ? 'Потратьте влияние, чтобы получить монеты для этой оплаты.' : undefined,
    }
  }

  function hiringPreview(count: number, values: Values) {
    const cost = hireCost(count)
    const rewards = hireQueue.slice(0, count)
    const coinReward = rewards.some(item => item.reward === 'COINS') ? galleryIncome.coins : 0
    const paymentField = payment(cost)
    const remainingCoins = (convertedCoins: number) => coins + convertedCoins - cost + coinReward
    const balance = (convertedCoins: number) => `Останется · ${coinLabel(remainingCoins(convertedCoins))}`
    const requested = hireTicketRewards(count, color(values['ticket-1']))
    const tickets = previewTicketReward(requested, ticket => color(values['replace-' + ticket]))
    const ticketRewards = catalog.ticketColors.flatMap(ticket => tickets.gained[ticket] ? [`Билет «${ticketColors[ticket]}»`] : [])
    if (tickets.required.some(({ticket, options}) => !options.some(option => option.value === values['replace-' + ticket]))) {
      ticketRewards.push('Нужно выбрать замену билета')
    }
    if (rewards.some(item => item.reward === 'TICKET-ANY') && !color(values['ticket-1'])) ticketRewards.push('Билет на выбор')
    const bonuses = [
      ...ticketRewards,
      ...(galleryIncome.influence > 0 && rewards.some(item => item.reward === 'INFLUENCE') ? [`До +${galleryIncome.influence} влияния`] : []),
      ...(coinReward ? [`+${coinLabel(coinReward)}`] : []),
    ]
    const summary = [
      `Стоимость · ${coinLabel(cost)}`,
      ...(bonuses.length ? [`Бонус · ${bonuses.join(', ')}`] : []),
      ...(ejectionCost ? [`За выдворение · ${ejectionCost} влияния → отметка ${influence}`] : []),
    ].join(' · ')
    const options = paymentField.options.map(option => ({
      ...option, description: balance(option.influencePayment.coins),
    }))
    const directPayment = balance(0)
    const possibleBalances = paymentField.options.map(option => remainingCoins(option.influencePayment.coins))
    const minBalance = Math.min(...possibleBalances)
    const maxBalance = Math.max(...possibleBalances)
    const influencePayment = possibleBalances.length
      ? `Останется при доплате влиянием · ${minBalance === maxBalance ? coinLabel(maxBalance) : `${minBalance}–${coinLabel(maxBalance)}`}`
      : 'Нужна доплата влиянием'
    return {
      summary: `${summary} · ${paymentField.required ? influencePayment : directPayment}`,
      hiring: {
        cost,
        balance: !paymentField.required ? String(remainingCoins(0)) : !possibleBalances.length ? undefined
          : minBalance === maxBalance ? String(maxBalance) : `${minBalance}–${maxBalance}`,
        needsInfluence: paymentField.required,
        coinReward,
        influenceReward: rewards.some(item => item.reward === 'INFLUENCE') ? galleryIncome.influence : 0,
        tickets: ticketRewards,
        ejection: ejectionCost ? `−${ejectionCost} → ${influence}` : undefined,
      },
      payment: {
        ...paymentField,
        options,
        description: summary,
        skipLabel: `Оплатить монетами · ${directPayment}`,
      },
    }
  }
  const fameAfterSpend = (baseFame: number, budget: number, target: number) =>
    Math.min(19, baseFame + calculateAdditionalFameFromInfluenceSpend(budget, target))

  function famePayment(artistId: string, budget: number, currentFame: number, baseFameGain: number, id = 'target-influence', showSpend = false) {
    const baseFame = Math.min(19, currentFame + baseFameGain)
    const outcome = (fame: number) => {
      const superstarBonus = showSpend && currentFame < 19 && fame === 19 ? ' · Суперзвезда: +5 монет' : ''
      return `известность ${currentFame} → ${fame} (+${fame - currentFame}) · цена продажи ${coinLabel(calculateArtworkSaleValue(artistId, fame))}${superstarBonus}`
    }
    const options = getTurnDraftFameOptions(budget, baseFame).map(target => {
      const fame = fameAfterSpend(baseFame, budget, target)
      const result = showSpend ? `Расход влияния ${budget - target} · ${outcome(fame)}` : outcome(fame)
      return {value: String(target), label: `Остаток влияния ${target} · ${result}`,
        famePayment: {remainingInfluence: target, outcome: result}}
    })
    return {
      ...field(id, 'Остаток влияния после повышения известности', options, false),
      description: `Без дополнительной траты влияния · ${outcome(baseFame)}`,
    }
  }

  function promotionDetails(artist: typeof openArtists[number], token: NonNullable<ReturnType<typeof promotionToken>>, values: Values) {
    const remaining = influence - token.influenceCost
    const budget = token.reward === 'INFLUENCE' ? calculateInfluenceAfterGain(remaining, galleryIncome.influence) : remaining
    const visitor = plazaVisitors.length
      ? plazaVisitors.find(item => item.id === values['reward-visitor'] && canTakeVisitor(item))?.type
      : bagVisitorTypes.find(type => type === values['reward-visitor-type'])
    const collectorAvailable = plazaVisitors.length ? plazaVisitors.some(item => item.type === 'W' && canTakeVisitor(item)) : bagVisitorTypes.includes('W')
    const otherVisitorAvailable = plazaVisitors.length ? plazaVisitors.some(item => item.type !== 'W') : bagVisitorTypes.some(type => type !== 'W')
    const choosingVisitor = token.reward === 'VISITOR-ANY' && !visitor
    const baseGain = 1 + collectorCount + Number(token.reward === 'VISITOR-ANY' && (visitor === 'W' || (choosingVisitor && !otherVisitorAvailable)))
    const fame = Math.min(19, artist.fame! + baseGain)
    const maxFame = Math.min(19, fame + Number(choosingVisitor && collectorAvailable && otherVisitorAvailable))
    const saleValue = calculateArtworkSaleValue(artist.artistId, fame)
    const maxSaleValue = calculateArtworkSaleValue(artist.artistId, maxFame)
    const price = saleValue === maxSaleValue ? coinLabel(saleValue) : `${saleValue}–${coinLabel(maxSaleValue)}`
    const reward = token.reward === 'INFLUENCE' ? `+${budget - remaining} влияния (на шкале ${budget})`
      : token.reward === 'COINS' ? coinLabel(galleryIncome.coins)
      : token.reward === 'VISITOR-ANY' ? `${visitor ? visitors[visitor] : 'Посетитель на выбор'} в галерею`
      : rewardLabels[token.reward]
    const spend = ejectionCost ? `${token.influenceCost + ejectionCost} (${ejectionCost} за действие при выдворении + ${token.influenceCost} за рекламу)` : token.influenceCost
    const works = owner.gallery.artworkSlots.flatMap(work => work?.artistId === artist.artistId
      ? [{artworkId: work.artworkId, label: artworkLabel(work.artworkId)}] : [])
    const summary = [
      `Расход влияния ${spend} → отметка ${remaining}`,
      `Бонус · ${reward}`,
      `Работы в вашей галерее · ${works.length ? works.map(work => work.label).join(', ') : 'нет'}`,
    ].join(' · ')
    const preview = `${summary} · Цена продажи после рекламы · ${price}`
    return {baseGain, budget, summary, preview, price, reward, remaining, works,
      fame: `${artist.fame} → ${maxFame === fame ? fame : `${fame}–${maxFame}`}`}
  }

  function purchaseDetails(artist: typeof purchasableArtists[number], values: Values) {
    const offer = artworkMarket.openArtworksByGenre[artist.genre]
    const definition = catalog.artworks.find(item => item.id === offer?.artwork.id)
    const paymentField = payment(artist.cost)
    const selectedPayment = paymentField.options.find(option => option.value === values['target-influence'])
    const fameBudget = selectedPayment ? Number(selectedPayment.value) : influence
    const baseGain = definition ? calculateArtworkPurchaseFameGain(definition.fameGain, collectorCount) : 0
    const baseFame = Math.min(19, artist.fame + baseGain)
    const fameField = baseGain ? famePayment(artist.artistId, fameBudget, artist.fame, baseGain, 'fame-influence') : undefined
    const fameChoice = fameField?.options.find(option => option.value === values['fame-influence'])
    return {offer, definition, paymentField, fameField, fame: fameChoice
      ? fameAfterSpend(baseFame, fameBudget, Number(fameChoice.value)) : baseFame}
  }

  function artworkPurchasePreviews(values: Values) {
    return purchasableArtists.flatMap(artist => {
      const current = values.artist === artist.artistId ? values : {}
      const {offer, definition, fame} = purchaseDetails(artist, current)
      if (!offer || !definition) return []
      const ticketFields = purchaseTickets(definition.ticketReward, current)
      const unresolved = ticketFields.some(item => !item.options.some(option => option.value === current[item.id]))
      const command = locationAction('artworkPurchase', {...current, artist: artist.artistId})
      const tickets = !unresolved && command ? locationTicketPreview(command).gained : undefined
      return [{artistId: artist.artistId, id: offer.artwork.id, genre: artist.genre, cost: artist.cost,
        artistName: artistName(artist.artistId), artistCategory: artist.category,
        artistCategoryLabel: artistCategoryLabels[artist.category], artistGenreLabel: artworkGenreLabels[artist.genre],
        purchaseType: artist.purchaseType, ticketReward: definition.ticketReward, tickets, visitors: offer.visitors,
        previousFame: artist.fame, fame, saleValue: calculateArtworkSaleValue(artist.artistId, fame)}]
    })
  }
  const movementLabels = {other_vestibule: 'чужой вестибюль → площадь', plaza: 'площадь → вестибюль', own_vestibule: 'вестибюль → галерея'}
  function orderTicket(action?: OrderRewardAction) {
    if (action?.typeAction !== 'ACCEPT_ORDER' || !action.orderSlot || owner.boardOrders[action.orderSlot].orderId) return []
    return [action.orderSlot === 1 ? 'B' as const : action.orderSlot === 2 ? 'R' as const : action.requestedColor]
  }

  function locationTicketReward(action: LocationActionCommand): {
    requested: readonly (SetupTicketColor | undefined)[],
    replacements?: Readonly<Partial<Record<SetupTicketColor, SetupTicketColor>>>,
  } {
    if (action.artworkPurchase) {
      const purchase = action.artworkPurchase
      const artist = artistMarket.slots.find(item => item.artistId === purchase.artistId)
      const reward = artist && catalog.artworks.find(item => item.id === artworkMarket.openArtworksByGenre[artist.genre]?.artwork.id)?.ticketReward
      return {requested: purchase.requestedTicketColors ?? catalog.ticketColors.filter(ticket => reward?.includes(ticket)),
        replacements: purchase.replacementColorsByRequestedColor}
    }
    if (action.hireAssistants) return {requested: hireTicketRewards(action.hireAssistants.countAssistants, action.hireAssistants.requestedTicketColors?.[0]),
      replacements: action.hireAssistants.replacementColorsByRequestedColor}
    if (action.receiveOrder) {
      const accepted = action.receiveOrder.orderActions?.find(item => item.typeAction === 'ACCEPT_ORDER')
      return {requested: orderTicket(accepted), replacements: accepted?.replacementColorsByRequestedColor}
    }
    const marketReward = action.claimReputationToken
      ? catalog.boardReputationCells.find(item => item.id === action.claimReputationToken?.boardCellId)?.reward
      : catalog.marketBidCells.find(item => item.id === action.placeAuctionBid?.cellId)?.reward
    const marketChoices = action.claimReputationToken?.choices ?? action.placeAuctionBid?.choices
    const choices = action.openArtist ?? action.advertisingArtist ?? marketChoices
    const accepted = marketChoices?.orderActions?.find(item => item.typeAction === 'ACCEPT_ORDER')
    if (accepted) return {requested: orderTicket(accepted), replacements: accepted.replacementColorsByRequestedColor}
    return {requested: marketReward === 'TICKET-B' ? ['B'] : marketReward === 'TICKET-R' ? ['R'] : choices?.requestedTicketColors ?? [],
      replacements: choices?.replacementColorsByRequestedColor}
  }

  function movementTickets(precedingAction?: LocationActionCommand) {
    const tickets = ticketCounts(resources?.ticketsByColor ?? {})
    if (!precedingAction) return tickets
    const {gained} = locationTicketPreview(precedingAction)
    for (const ticket of catalog.ticketColors) tickets[ticket] += gained[ticket]
    return tickets
  }

  function locationTicketPreview(action: LocationActionCommand) {
    const {requested, replacements} = locationTicketReward(action)
    return previewTicketReward(requested, ticket => replacements?.[ticket])
  }

  function movementVisitors(steps: readonly VisitorStep[], precedingAction?: LocationActionCommand) {
    const budget = {ticketsByColor: movementTickets(precedingAction), soldArtworkCount: owner.soldArtworkIds.length}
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
        const buyerTarget = purchasableArtists.find(item => item.artistId === artistId)
        const details = buyerTarget && purchaseDetails(buyerTarget, values)
        return [field('artist', 'У кого купить работу', purchasableArtists.map(item => {
          const work = artworkMarket.openArtworksByGenre[item.genre]!
          const method = item.purchaseType === 'contract' ? 'По контракту' : 'Обычная покупка'
          return {value: item.artistId, label: `${method} · ${artistLabel(item.artistId)} · ${artworkLabel(work.artwork.id)} · ${coinLabel(item.cost)}`}
        })), ...(buyerTarget && details ? [
          field('purchase-type', 'Способ покупки', [{value: buyerTarget.purchaseType, label: buyerTarget.purchaseType === 'contract' ? 'По контракту' : 'Обычная'}]),
          {...details.paymentField, skipLabel: 'Оплатить монетами',
            description: `Цена покупки · ${coinLabel(buyerTarget.cost)}. Работа пополнит вашу галерею.`},
          ...(details.fameField ? [details.fameField] : []),
          ...purchaseTickets(details.definition?.ticketReward, values),
        ] : [])]
      }
      case 'advertisingArtist': {
        const token = promotionToken(artistId)
        const options = eligiblePromotion.map(item => {
          const nextToken = promotionToken(item.artistId)!
          const {preview, price, reward, remaining, works, fame} = promotionDetails(item, nextToken, {})
          return {
            value: item.artistId,
            label: `${artistLabel(item.artistId)} · уровень ${nextToken.level}`,
            description: preview,
            promotion: {name: artistName(item.artistId), genre: genres[item.genre], category: item.category,
              categoryLabel: artistCategoryLabels[item.category], level: `${item.promotionLevel} → ${nextToken.level}`,
              spend: nextToken.influenceCost + ejectionCost,
              spendBreakdown: ejectionCost ? `${ejectionCost} за выдворение + ${nextToken.influenceCost} за рекламу` : undefined,
              remaining, fame, price, reward, rewardIcon: rewardIcons[nextToken.reward], works},
          }
        })
        const rewards = rewardFields(token?.reward, values)
        if (!token || token.influenceCost > influence || artist?.fame == null) return [field('artist', 'Открытый художник', options), ...rewards]
        const {baseGain, budget, summary, preview} = promotionDetails(artist, token, values)
        const payment = famePayment(artistId, budget, artist.fame, baseGain, 'target-influence', true)
        return [
          field('artist', 'Открытый художник', options),
          ...rewards.map(item => ({...item, description: [preview, item.description].filter(Boolean).join(' · ')})),
          {...payment, description: `${summary} · ${payment.description}`},
        ]
      }
      case 'hireAssistants': {
        const counts = hireCounts(values).map(option => {
          const {summary, hiring} = hiringPreview(Number(option.value), {})
          return {...option, label: `Помощники: ${option.label}`, description: summary, hiring}
        })
        const count = Number(counts.find(option => option.value === values.count)?.value ?? 0)
        const rewards = hireQueue.slice(0, count)
        return [field('count', 'Количество помощников', counts),
          ...(count > 0 ? [hiringPreview(count, values).payment] : []),
          ...(rewards.some(item => item.reward === 'TICKET-ANY') ? [field('ticket-1', 'Билет за наём', colors)] : []),
          ...replacementFields(hireTicketRewards(count, color(values['ticket-1'])), values, '')]
      }
      case 'receiveOrder': return orderFields(values)
      case 'artworkSale': {
        const saleVisitor = owner.gallery.visitors.find(item => item.id === values['sale-visitor'])
        const sideRequired = saleVisitor?.type === 'W' || owner.gallery.visitors.length === 0
        return [field('sale', 'Работа и заказ', saleOptions(values)),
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
        field('assistant', 'Помощник', locationAssistants(values)), ...rewardFields(selected?.reward, values)]
      }
      case 'placeAuctionBid': {
        const selected = bidCells.find(item => item.id === values.cell)
        return [field('cell', 'Клетка аукциона', bidCells.map(item => ({
          value: item.id, label: `Колонка ${item.column} · ${item.bid} монет`,
        }))), field('assistant', 'Помощник', locationAssistants(values)),
        ...(selected ? [payment(selected.bid, bidInfluence(selected.column))] : []), ...rewardFields(selected?.reward, values)]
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
        ...replacementFields([fixed, color(values['ticket-1'])], values, '')]
    }
    return replacementFields(catalog.ticketColors.filter(ticket => reward?.includes(ticket)), values, '')
  }

  function locationAction(action: string, values: Values): LocationActionCommand | undefined {
    const category = 'location_action' as const
    const artist = {playerId, artistId: values.artist ?? ''}
    const {visitorId, visitorType, fameArtistId, requestedTicketColors, replacementColorsByRequestedColor} = choices(values)
    const tickets = {requestedTicketColors, replacementColorsByRequestedColor}
    const targetInfluence = values['target-influence'] ? Number(values['target-influence']) : undefined
    const marketAssistant = locationAssistants(values).find(item => item.value === values.assistant)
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
    const frontReward = (number: 1 | 2 | 3) => orders[number].orderStatus === 'unfulfilled'
      ? catalog.orders.find(item => item.id === orders[number].orderId)?.reward : undefined
    const openedArtist = precedingAction?.openArtist?.artistId
    const rewardSlots = orderSlots.filter(number => orders[number].orderId && !orders[number].assistant &&
      (orders[number].orderStatus === 'unfulfilled' || owner.orderRewardSides[number] === 'coins' ||
        owner.orderRewardSides[number] === 'influence' || precedingAction?.artworkSale?.orderId === orders[number].orderId) &&
      rewardFields(frontReward(number), {}, 'management-', openedArtist, precedingAction).every(item => !item.required || item.options.length))
    const orderSlot = slot(values['reward-slot'])
    const reward = orderSlot && frontReward(orderSlot)
    return [field('reward-slot', 'Карта заказа', rewardSlots.map(number => ({value: String(number), label: orderLabel(orders[number].orderId!)}))),
      field('reward-assistant', 'Помощник для заказа', managementAssistants(values, precedingAction)),
      ...rewardFields(reward, values, 'management-', openedArtist, precedingAction)]
  }

  function locationAssistants(values: Values) {
    return assistantsAfterMovement(values).filter(item => !(values.timing === 'before_location' &&
      values['management-type'] === 'order' && item.value === values['reward-assistant']))
  }

  function managementAssistants(values: Values, precedingAction?: LocationActionCommand) {
    const usedAssistant = precedingAction?.claimReputationToken?.assistantId ?? precedingAction?.placeAuctionBid?.assistantId
    const available = assistantsAfterMovement(values).filter(item => item.value !== usedAssistant)
    const soldOrderId = precedingAction?.artworkSale?.orderId
    const replacedSlot = precedingAction?.receiveOrder?.orderActions?.find(action => action.typeAction === 'ACCEPT_ORDER')?.orderSlot
    const releasedOrder = replacedSlot === undefined
      ? Object.values(owner.boardOrders).find(order => order.orderId === soldOrderId)
      : owner.boardOrders[replacedSlot]
    const returnedAssistant = releasedOrder?.assistant
    const hiredAssistants = owner.assistants.assistantHireQueueIds.slice(0, precedingAction?.hireAssistants?.countAssistants ?? 0)
    const added = [...hiredAssistants, ...(returnedAssistant && available.filter(item => item.source === 'office').length < 4 ? [returnedAssistant] : [])]
    return [...available, ...added.map(value => ({value, label: officeAssistantLabel, source: 'office' as const}))]
  }

  function managementAction(values: Values, steps: readonly VisitorStep[], precedingAction?: LocationActionCommand): ManagementActionCommand | undefined {
    const category = 'management_action'
    if (values['management-type'] === 'visitors' && steps.length) return {category, visitorMovementSteps: steps}
    if (values['management-type'] !== 'order') return
    const orderSlot = slot(values['reward-slot'])
    const assistant = managementAssistants(values, precedingAction).find(item => item.value === values['reward-assistant'])
    if (orderSlot && assistant) return {category, orderCardReward: {
      orderSlot, assistantId: assistant.value, assistantSource: assistant.source, choices: choices(values, 'management-'),
    }}
  }

  function startingReputationFields(values: Values): ChoiceField[] {
    if (!freeReputationCells.length) return []
    const selected = freeReputationCells.find(item => item.id === values['reputation-cell'])
    const reward = selected?.reward === 'VISITOR-ANY' && !canChooseBoardReward(selected.reward) ? undefined : selected?.reward
    return [
      field('reputation-cell', 'Выберите клетку для стартового жетона репутации', freeReputationCells.map(item => ({
        value: item.id, label: `${item.row} · ${item.side === 'L' ? 'левая' : 'правая'} · ${rewardLabels[item.reward] ?? item.reward}`,
      }))),
      ...(ownVestibule.length ? [field('reputation-visitor', 'Вернуть посетителя из вестибюля', visitorOptions(ownVestibule))] : []),
      ...rewardFields(reward, values, 'reputation-'),
    ]
  }

  function startingReputationRequest(values: Values) {
    if (!freeReputationCells.length) return {}
    return {boardCellId: values['reputation-cell'], visitorId: values['reputation-visitor'], choices: choices(values, 'reputation-')}
  }

  function availableLocationActions(location: StartingLocationId, values: Values) {
    const atLocation = {location, timing: values.timing, 'management-type': values['management-type'],
      'management-order-mode': values['management-order-mode'], 'reward-assistant': values['reward-assistant'],
      'leave-assistant': values['leave-assistant']}
    const possibilities = canLeaveAssistant && values['leave-assistant'] === undefined
      ? [atLocation, ...assistants.filter(item => item.source === 'office' || item.value === projection.assistantByLocation[location]?.assistantId)
        .map(item => ({...atLocation, 'leave-assistant': item.value}))]
      : [atLocation]
    return locationActions[location].filter(option => possibilities.some(selection =>
      actionFields(option.value, selection).every(item => !item.required || item.options.length)))
  }

  function movementAssistantOptions(location: StartingLocationId, action: string, values: Values) {
    const available = (assistantId: string) => availableLocationActions(location, {...values, 'leave-assistant': assistantId})
      .some(option => option.value === action)
    return {options: assistants.filter(item => available(item.value)), required: !available('')}
  }

  function reputationUnavailableReason(values: Values) {
    const location = 'LOC-INTERNATIONAL_MARKET'
    if (availableLocationActions(location, values).some(option => option.value === 'claimReputationToken')) return ''
    if (!ownVestibule.length) return 'Для жетона репутации нужен посетитель в вашем вестибюле.'
    if (!acquiredGenres.size) return 'Для жетона репутации нужна выставленная или проданная работа подходящего жанра.'
    if (!repCells.length) return 'В доступных колонках нет свободного жетона для жанров ваших выставленных и проданных работ.'
    if (!locationAssistants({...values, location}).length) return 'Для размещения на рынке нужен доступный помощник.'
    return 'Для жетона репутации нужна доступная клетка на планшете.'
  }

  function managementOptions(values: Values, precedingAction?: LocationActionCommand) {
    return [
      ...(movementVisitors([], precedingAction).some(option => option.available) ? [{value: 'visitors', label: 'Переместить посетителей'}] : []),
      ...(managementFields({location: values.location, 'leave-assistant': values['leave-assistant'],
        'management-type': 'order'}, precedingAction).every(item => !item.required || item.options.length)
        ? [{value: 'order', label: 'Получить награду заказа'}] : []),
    ]
  }

  function playersAfterOrderIncome(values: Values) {
    const orderSlot = slot(values['reward-slot'])
    if (!orderSlot || !resources || !values['reward-assistant']) return
    const order = owner.boardOrders[orderSlot]
    const reward = order.orderStatus === 'completed'
      ? owner.orderRewardSides[orderSlot] === 'coins' ? 'COINS' : owner.orderRewardSides[orderSlot] === 'influence' ? 'INFLUENCE' : undefined
      : catalog.orders.find(item => item.id === order.orderId)?.reward
    if (reward !== 'COINS' && reward !== 'INFLUENCE') return
    return projection.players.map(item => item.id !== playerId ? item : {
      ...item,
      coins: item.coins + (reward === 'COINS' ? galleryIncome.coins : 0),
      influence: calculateInfluenceAfterGain(item.influence, reward === 'INFLUENCE' ? galleryIncome.influence : 0),
    })
  }

  return {assistants, actionFields, artworkPurchasePreviews, availableLocationActions, locationAction, managementAction, managementFields,
    managementOptions, movementAssistantOptions, movementVisitors, orderFields, orderActions, reputationUnavailableReason,
    startingReputationFields, startingReputationRequest, playersAfterOrderIncome}
}

export function turnChoicesAfterVisitorMovement(
  projection: PlayingProjection, board: Board, steps: readonly VisitorStep[],
) {
  const playerId = board.playerId
  const resources = projection.players.find(item => item.id === playerId)
  if (!resources) return
  const preview = previewTurnDraftVisitorMovement(projection, playerId, board.gallery.visitors, steps,
    {ticketsByColor: resources.ticketsByColor, soldArtworkCount: board.soldArtworkIds.length}, ticketCounts(projection.ticketDiscard ?? {}))
  if (!preview) return
  const {galleryVisitors, ticketsByColor, ...table} = preview
  const players = projection.players.map(item => item.id === playerId ? {...item, ticketsByColor} : item)
  const next = {...projection, ...table, players}
  const columns = determineAvailableMarketColumns({...next, config: {playerCount: players.length}}, playerId)
  return turnChoices(next, {...board, gallery: {...board.gallery, visitors: galleryVisitors}}, playerId, columns)
}

function ticketCounts(counts: Readonly<Record<string, number>>) {
  return {B: counts.B ?? 0, R: counts.R ?? 0, W: counts.W ?? 0}
}

const rewardLabels: Record<string, string> = {
  'COINS': 'Монеты', 'INFLUENCE': 'Влияние', 'FAME-C': 'Известность художника',
  'HIRE-FREE': 'Бесплатный наём помощника',
  'TICKET-ANY': 'Билет', 'TICKET-DIFF2': 'Два разных билета',
  'VISITOR-ANY': 'Посетитель', 'VISITOR-BR': 'Инвестор или знаменитость', 'VISITOR-BAG': 'Посетитель из мешочка',
  'ORDER-ACTION': 'Действие заказа',
}

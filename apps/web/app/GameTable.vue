<script setup lang="ts">
import {computed, nextTick, ref, watch} from 'vue'
import {calculateArtworkPurchaseCost, calculateFinalInfluenceCoins, calculateInfluenceAfterGain, calculateIntermediateIncome, calculateMarketLeadership, getArtworkSaleValueThresholds, marketColumns, setupComponentCatalog as catalog} from '@galerist/game-engine'
import BoardIcon from './BoardIcon.vue'
import ArtistPreview from './ArtistPreview.vue'
import ArtworkImage from './ArtworkImage.vue'
import ArtworkPurchaseSummary from './ArtworkPurchaseSummary.vue'
import BoardVisitor from './BoardVisitor.vue'
import PlayerTablet from './PlayerTablet.vue'
import OrderRewardDetails from './OrderRewardDetails.vue'
import ReputationTokenGraphic from './ReputationTokenGraphic.vue'
import TurnDraftPanel from './TurnDraftPanel.vue'
import TurnConsequences from './TurnConsequences.vue'
import FinalScoringPanel from './FinalScoringPanel.vue'
import GameTurnClock from './GameTurnClock.vue'
import {artistCategoryLabels, artistLabel, artistName, artistOpeningBonus, artworkGenreLabels, artworkLabel, artworkTicketRewardLabels, genres, journalLabel, orderCardDisplay, orderGenreIcons, orderRewardIcons, rewardIcons, rewardText, ticketColors, visitorIcons, visitors} from './utils/game-labels'
import {coinLabel, reputationDetails} from './utils/scoring-labels'
import {startingLocationLabels, type GameView, type StartingLocationId} from './utils/lobby-validation'
import type {ConsequenceAction, PlayingAction} from './types/playing-action'
import {locationActions} from './utils/turn-choices'

const props = defineProps<{
  game: GameView
  profileId: string
  journal: NonNullable<GameView['journal']>
  locked: boolean
  networkStatus: string
}>()
const emit = defineEmits<{confirmTurn: [command: PlayingAction, version: number], createGame: [],
  chooseStartingLocation: [locationId: StartingLocationId]}>()
const tablet = ref<HTMLDialogElement>()
const tabletOpen = ref(false)
const tabletPlayerId = ref<string>()
const tabletChoiceHeading = ref<HTMLElement>()
const actionDialog = ref<HTMLDialogElement>()
const panel = ref<'turn' | 'journal' | 'card'>('turn')
const selectedCardId = ref('')
const showJournal = computed(() => panel.value === 'journal')
const projection = computed(() => props.game.board)
const board = computed(() => projection.value?.playerBoards.find(item => item.playerId === props.profileId))
const resources = computed(() => projection.value?.players.find(item => item.id === props.profileId))
const activePlayer = computed(() => props.game.players.find(item => item.id === props.game.activePlayerId))
const clockPlayer = computed(() => props.game.players.find(item => item.id === props.game.turnClock?.playerId))
const viewedPlayerId = computed(() => tabletPlayerId.value ?? props.profileId)
const isOwnTablet = computed(() => viewedPlayerId.value === props.profileId)
const ownTabletOpen = computed(() => tabletOpen.value && isOwnTablet.value)
const viewedBoard = computed(() => projection.value?.playerBoards.find(item => item.playerId === viewedPlayerId.value))
const viewedResources = computed(() => projection.value?.players.find(item => item.id === viewedPlayerId.value))
const viewedPlayerName = computed(() => props.game.players.find(item => item.id === viewedPlayerId.value)?.name)
const tabletGoals = computed(() => isOwnTablet.value ? props.game.goals : undefined)
const isSetup = computed(() => props.game.phase === 'setup')
const returnToPanelLabel = computed(() => isSetup.value ? 'Вернуться к стартовым локациям' : 'Вернуться к ходу')
const startingLocations = computed(() => {
  const game = props.game
  return game.phase === 'setup' && game.setupStage === 'choosing_starting_locations' &&
    game.currentStartingLocationPlayerId === props.profileId && !props.locked
    ? game.availableStartingLocationIds : []
})
const hasStartingChoice = computed(() => startingLocations.value.length > 0)
const startingPromptTitle = computed(() => hasStartingChoice.value ? 'Поставьте галериста' : 'Выбор стартовых локаций')
const isPlaying = computed(() => ['regular_play', 'ending_current_round', 'final_round'].includes(props.game.phase))
const canDraft = computed(() => isPlaying.value && props.game.activePlayerId === props.profileId && !props.game.turnSubmitted &&
  !projection.value?.pendingEjectionOpportunity && !projection.value?.pendingStartingReputation)
const isReputationOwner = computed(() => Boolean(Object.keys(board.value?.reputationTokenArtworkIds ?? {}).length))
const consequence = computed(() => {
  if (!isPlaying.value || !props.game.turnSubmitted) return null
  if (projection.value?.pendingStartingReputation) return isReputationOwner.value ? 'reputation' : null
  return projection.value?.pendingEjectionOpportunity?.playerId === props.profileId ? 'ejection' : null
})
const isFinished = computed(() => props.game.phase === 'finished')
const scoringGame = computed(() => props.game.phase === 'final_scoring' || props.game.phase === 'finished' ? props.game : null)
const panelHeading = computed(() => isSetup.value || scoringGame.value || consequence.value ? '' : canDraft.value ? 'Черновик хода' : 'Состояние хода')
const turnTitle = computed(() => scoringGame.value ? phaseLabel.value : isSetup.value ? 'Подготовка партии'
  : consequence.value === 'reputation' ? 'Стартовая репутация' : consequence.value === 'ejection' ? 'Выдворение' : panelHeading.value)
const turnButtonLabel = computed(() => scoringGame.value?.phase === 'finished' ? 'Итоги партии' : canDraft.value ? 'Открыть ход' : turnTitle.value)
const turnNeedsAction = computed(() => !props.locked && (canDraft.value || consequence.value === 'ejection'))
const endConditions = computed(() => {
  const conditions = props.game.phase === 'setup' ? null : props.game.endConditions
  return conditions ? [
    {id: 'tickets', label: 'Касса билетов опустела', reached: conditions.ticketOfficeEmptyReached},
    {id: 'visitors', label: 'Мешок посетителей опустел', reached: conditions.visitorBagEmptyReached},
    {id: 'superstars', label: 'Два художника стали суперзвёздами', reached: conditions.twoSuperstarsReached},
  ].map(item => ({...item, status: item.reached ? 'Достигнуто' : 'В ожидании'})) : []
})
const phaseLabels = {setup: 'Подготовка партии', regular_play: 'Обычная игра', ending_current_round: 'Завершение раунда', final_round: 'Финальный раунд',
  final_scoring: 'Финальный подсчёт', finished: 'Партия завершена'}
const phaseLabel = computed(() => phaseLabels[props.game.phase])
const heading = computed(() => {
  if (!isPlaying.value) return phaseLabel.value
  if (consequence.value === 'ejection') return 'Ваше действие выдворения'
  if (props.game.turnSubmitted) return 'Ход подтверждён'
  if (activePlayer.value?.id === props.profileId) return `Ваш ход, ${activePlayer.value.name}`
  return activePlayer.value ? `Ход игрока ${activePlayer.value.name}` : phaseLabel.value
})
const panelStatus = computed(() => {
  if (props.game.orderReveal) return 'Новые заказы открыты. Игрок выбирает карту или отказывается от заказа.'
  if (projection.value?.pendingStartingReputation) return 'Ожидается разрешение стартовой репутации.'
  if (projection.value?.pendingEjectionOpportunity) return 'Ожидается действие выдворения.'
  if (props.game.turnSubmitted) return 'Ход сохранён. Передаём ход…'
  return isPlaying.value ? 'Ожидаем подтверждения хода активным игроком.' : phaseLabel.value
})
const labelByPlayer = computed(() => new Map(props.game.players.map(item => [item.id, item.name])))
const seatByPlayer = computed(() => new Map(props.game.players.map((item, index) => [item.id, index + 1])))
const viewedPlayerSeat = computed(() => seatByPlayer.value.get(viewedPlayerId.value))
const genreIcons = {D: 'digital', A: 'painting', S: 'sculpture', P: 'photo'}
const artworkById = new Map(catalog.artworks.map(item => [item.id, item]))
const ticketRewardMarks: Record<string, readonly string[]> = {
  ANY: ['any'], DIFF2: ['distinct'], B: ['B'], R: ['R'], 'B+R+W': ['B', 'R', 'W'],
  'R+(B/W)': ['R', 'BW'], 'B+(R/W)': ['B', 'RW'],
}
const locationDisplay = {
  'LOC-ARTISTS_COLONY': {name: 'Художники', label: 'Открытие / Покупка'},
  'LOC-MEDIA_CENTER': {name: 'Медиацентр', label: 'Реклама / Наём'},
  'LOC-INTERNATIONAL_MARKET': {name: 'Рынок', label: 'Репутация / Ставка'},
  'LOC-SALES_OFFICE': {name: 'Отдел продаж', label: 'Заказ / Продажа'},
}
const locationActionIcons: Readonly<Record<string, string>> = {
  openArtist: 'action-discover-artist', artworkPurchase: 'action-buy-artwork',
  advertisingArtist: 'action-advertise-artist', hireAssistants: 'action-hire-assistants',
  claimReputationToken: 'action-claim-reputation', placeAuctionBid: 'action-auction-bid',
  receiveOrder: 'action-receive-order', artworkSale: 'action-sell-artwork',
}
const locationChoiceIcons: Readonly<Record<string, string>> = {
  'LOC-ARTISTS_COLONY': 'action-discover-artist',
  'LOC-MEDIA_CENTER': 'media',
  'LOC-INTERNATIONAL_MARKET': 'action-auction-bid',
  'LOC-SALES_OFFICE': 'sale',
}
const draftPanel = ref<InstanceType<typeof TurnDraftPanel>>()
const consequencePanel = ref<InstanceType<typeof TurnConsequences>>()
const interaction = computed(() => canDraft.value ? draftPanel.value : consequencePanel.value)
const activeField = computed(() => interaction.value?.field)
const modes = computed(() => interaction.value?.modes ?? [])
const canChooseManagement = computed(() => canDraft.value && modes.value.some(mode => mode.value === 'management' && !mode.disabled))
const modeTitle = computed(() => consequence.value === 'ejection' ? 'Выдворение' : 'Выбор действия')
const canStartFromLocation = computed(() => canDraft.value && !activeField.value &&
  modes.value.some(mode => mode.value === 'location' && !mode.selected && !mode.disabled) &&
  !modes.value.some(mode => mode.selected))
const visitorTargets = computed(() => interaction.value?.visitorTargets)
const bagVisitors = computed(() => (['W', 'B', 'R'] as const).map(type => ({
  type, label: visitors[type], count: projection.value?.visitorBag.visitorCountsByType[type],
})))
const draftedVisitorSteps = computed(() => interaction.value?.visitorSteps ?? [])
const visibleVisitorList = computed(() => {
  const view = projection.value
  if (!view) return []
  return [
    ...view.plazaVisitors, ...view.vestibuleVisitors.map(item => item.vestibuleVisitor),
    ...view.playerBoards.flatMap(item => item.gallery.visitors),
    ...Object.values(view.artworkMarket.openArtworksByGenre).flatMap(item => item?.visitors ?? []),
    ...view.artistSetup.slots.flatMap(item => item.collector ? [item.collector] : []),
  ]
})
const visitorById = computed(() => new Map(visibleVisitorList.value.map(item => [item.id, item])))
const plazaVisitors = computed(() => visitorTargets.value?.filter(item => item.position === 'plaza').map(item => item.visitor) ??
  projection.value?.plazaVisitors ?? [])
const visitorPositions = computed(() => new Map(visitorTargets.value?.map(item => [item.value, item.position])))
const movedToGallery = computed(() => draftedVisitorSteps.value.flatMap(step => {
  const visitor = visitorById.value.get(step.visitorId)
  return step.destination === 'gallery' && visitor ? [visitor] : []
}))
const galleryRows = computed(() => projection.value?.playerBoards.map(item => {
  const artworks = item.gallery.artworkSlots.filter(work => work !== null).map(work => {
    const genre = artworkById.get(work.artworkId)?.genre
    const name = artworkLabel(work.artworkId)
    const author = artistName(work.artistId)
    const category = catalog.artists.find(artist => artist.id === work.artistId)?.category
    const categoryLabel = category && artistCategoryLabels[category]
    const genreLabel = genre ? artworkGenreLabels[genre] : undefined
    const price = coinLabel(work.saleValue)
    return {...work, genre, genreLabel, author, category, categoryLabel, price, priceId: `sale-price-${item.playerId}-${work.artworkId}`,
      title: [genreLabel, name, author, categoryLabel, `Цена продажи · ${price}`].filter(Boolean).join(' · ')}
  })
  return {
  id: item.playerId, label: labelByPlayer.value.get(item.playerId), seat: seatByPlayer.value.get(item.playerId),
  title: item.playerId === props.profileId ? 'Ваша галерея' : labelByPlayer.value.get(item.playerId),
  tabletLabel: item.playerId === props.profileId ? undefined : `Открыть планшет · ${labelByPlayer.value.get(item.playerId)}`,
  galleristHome: item.galleristPosition === 'HOME',
  artworks,
  displaySlots: item.gallery.artworkSlots.map((work, index) => ({index,
    artwork: work ? artworks.find(artwork => artwork.artworkId === work.artworkId) : undefined})),
  visitors: [
    ...item.gallery.visitors.filter(visitor => !visitorPositions.value.has(visitor.id)),
    ...(item.playerId === props.profileId ? movedToGallery.value : []),
  ],
  vestibule: visitorTargets.value && item.playerId === props.profileId
    ? visitorTargets.value.filter(target => target.position === 'own_vestibule').map(target => target.visitor)
    : projection.value?.vestibuleVisitors.filter(visitor => visitor.playerId === item.playerId &&
      (!visitorTargets.value || visitorPositions.value.get(visitor.vestibuleVisitor.id) === 'other_vestibule')).map(visitor => visitor.vestibuleVisitor),
  }
}) ?? [])
const ownGallery = computed(() => galleryRows.value.find(item => item.id === props.profileId))
const locations = computed(() => catalog.startingLocationOrder.map(id => ({
  id, ...locationDisplay[id], title: startingLocationLabels[id],
  selected: interaction.value?.selectedLocation === id,
  actions: isSetup.value ? [] : locationActions[id].map(action => ({...action, icon: locationActionIcons[action.value] ?? 'order',
    selected: interaction.value?.selectedAction === action.value && interaction.value?.selectedLocation === id,
    available: interaction.value?.selectedLocation === id && boardTargets.value.has(action.value)})),
  reason: board.value?.galleristPosition === id ? 'Ваш галерист уже в этой локации.' : '',
  occupants: projection.value?.playerBoards
    .filter(item => item.galleristPosition === id || item.galleristPosition === id + '_EJECT')
    .map(item => ({id: item.playerId, label: labelByPlayer.value.get(item.playerId), seat: seatByPlayer.value.get(item.playerId)})),
  assistant: labelByPlayer.value.get(projection.value?.assistantByLocation[id]?.playerId ?? ''),
  assistantSeat: seatByPlayer.value.get(projection.value?.assistantByLocation[id]?.playerId ?? ''),
  reputation: reputationDetails(projection.value?.internationalMarket.locationReputationTokens.find(item => item.locationId === id)?.tokenId ?? ''),
})))
const locationRows = computed(() => locations.value.map(item => ({
  ...item, playable: isSetup.value ? startingLocations.value.includes(item.id) : boardTargets.value.has(item.id) ||
    (canStartFromLocation.value && Boolean(draftPanel.value?.destinations.some(destination => destination.id === item.id && !destination.disabled))),
  actionLabel: isSetup.value ? undefined : item.label,
  descriptionId: isSetup.value && item.reputation ? `starting-reputation-${item.id}` : undefined,
})))
const actionLocation = computed(() => activeField.value?.id === 'action'
  ? locationRows.value.find(item => item.id === interaction.value?.selectedLocation) : undefined)
const artistBonusIncome = computed(() => calculateIntermediateIncome({
  investors: board.value?.gallery.visitors.filter(visitor => visitor.type === 'B').length ?? 0,
  celebrities: board.value?.gallery.visitors.filter(visitor => visitor.type === 'R').length ?? 0,
  collectors: board.value?.gallery.visitors.filter(visitor => visitor.type === 'W').length ?? 0,
}))
const artistBonusCoins = computed(() => artistBonusIncome.value.coins)
const artistBonusInfluence = computed(() => calculateInfluenceAfterGain(resources.value?.influence ?? 0, artistBonusIncome.value.influence) - (resources.value?.influence ?? 0))
const artistBonusIcon = (reward: string | undefined) => reward === 'COINS' ? 'resource-coins'
  : reward === 'INFLUENCE' ? 'resource-influence' : rewardIcons[reward ?? '']
const artistBonusText = (reward: string | undefined, label: string) => reward === 'COINS' ? `+${artistBonusCoins.value}`
  : reward === 'INFLUENCE' ? `+${artistBonusInfluence.value}` : label
const artistRows = computed(() => (['D', 'A', 'S', 'P'] as const).map(id => {
  const artwork = projection.value?.artworkMarket.openArtworksByGenre[id]
  const definition = artwork && artworkById.get(artwork.artwork.id)
  return {
    id, label: artworkGenreLabels[id], icon: genreIcons[id], artwork, definition, artworkTitle: artwork ? artworkLabel(artwork.artwork.id) : undefined,
    ticketReward: definition ? artworkTicketRewardLabels[definition.ticketReward] : undefined,
    ticketMarks: definition ? ticketRewardMarks[definition.ticketReward] : undefined,
    artists: projection.value?.artistMarket.slots.filter(item => item.genre === id).map(item => {
      const prepared = projection.value?.artistSetup.slots.find(slot => slot.artistId === item.artistId)
      const openingBonus = item.isOpen ? undefined : artistOpeningBonus(prepared?.bonus?.reward)
      const artistDefinition = catalog.artists.find(artist => artist.id === item.artistId)
      const initialFame = artistDefinition?.initialFame
      const purchaseCost = item.fame === null ? undefined
        : calculateArtworkPurchaseCost('regular', initialFame ?? item.fame, item.fame)
      const fameAndPurchaseCost = purchaseCost === undefined ? undefined : `${item.fame} / ${purchaseCost}`
      const fameProgression = getArtworkSaleValueThresholds(item.artistId)
      return {
        ...item, title: artistLabel(item.artistId), name: artistName(item.artistId),
        status: item.isOpen ? `Известность / цена покупки · ${fameAndPurchaseCost ?? '—'}` : 'Закрыт',
        fameAndPurchaseCost, fameProgression, genreLabel: artworkGenreLabels[id],
        categoryLabel: artistCategoryLabels[item.category],
        initialFame, initialPromotion: artistDefinition?.initialPromotion,
        startingPurchaseCost: initialFame === undefined ? undefined
          : coinLabel(calculateArtworkPurchaseCost('regular', initialFame, initialFame)),
        openingBonusIcon: openingBonus ? artistBonusIcon(prepared?.bonus?.reward) : undefined,
        openingBonusText: openingBonus ? artistBonusText(prepared?.bonus?.reward, openingBonus.label) : undefined,
        signatures: prepared?.availableSignatureTokenIds ?? [],
        openingBonus,
        bonusDescriptionId: openingBonus ? `artist-bonus-${item.artistId}` : undefined,
      }
    }),
  }
}))
const closedArtistChoice = computed(() => activeField.value?.id === 'artist' && interaction.value?.selectedAction === 'openArtist')
const artistOptionById = computed(() => new Map(closedArtistChoice.value
  ? artistRows.value.flatMap(row => (row.artists ?? []).map(artist => [artist.artistId, artist] as const))
  : []))
const orders = computed(() => Object.entries(projection.value?.orderMarket.visibleOrders ?? {}).map(([slot, id]) => {
  const definition = id ? orderCardDisplay(id) : undefined
  return {slot, id, label: definition?.label ?? (id ? 'Заказ' : 'Пусто'),
    genreLabel: definition?.genreLabel ?? 'Заказ',
    icon: definition ? orderGenreIcons[definition.genre] : 'order',
    rewardIcon: orderRewardIcons[definition?.reward ?? ''] ?? rewardIcons[definition?.reward ?? ''] ?? 'order',
    reward: definition?.rewardLabel}
}))
const market = computed(() => {
  const columns = ([1, 2, 3] as const).filter(column =>
    marketColumns[column].playerCounts.some(count => count === props.game.players.length))
  const headers = columns.map(number => {
    const {influence, visitorRequirements} = marketColumns[number]
    const anyVisitor = visitorRequirements.length === 1 && visitorRequirements[0].length === Object.keys(visitors).length
    const requirement = anyVisitor ? 'любой посетитель' : visitorRequirements.map(group => {
      const options = group.map(type => visitors[type].toLowerCase()).join(' или ')
      return group.length > 1 ? `(${options})` : options
    }).join(' и ')
    return {
      number, anyVisitor, influence: `+${influence}`, label: `Колонка ${number}. В вестибюле: ${requirement}. Награда: +${influence} к влиянию.`,
      groups: visitorRequirements.map((group, index) => ({
        key: group.join(''), needsPlus: index > 0,
        alternatives: group.map((type, optionIndex) => ({type, label: visitors[type], needsSlash: optionIndex > 0})),
      })),
    }
  })
  const assistantAt = (cellId?: string) => projection.value?.internationalMarket.marketAssistants.find(item => item.cellId === cellId)
  return {columns: headers, reputation: catalog.genreOrder.map(genre => ({
    id: genre, label: genres[genre], icon: genreIcons[genre], cells: columns.map(column => {
      const cell = projection.value?.internationalMarket.marketReputationCells.find(item => item.column === column && item.genre === genre)
      const cellId = catalog.marketReputationCells.find(item => item.column === column && item.genre === genre)?.id
      const assistant = assistantAt(cellId)
      return {column, id: cellId, token: reputationDetails(cell?.tokenId ?? ''),
        assistant: assistant && labelByPlayer.value.get(assistant.playerId), assistantSeat: assistant && seatByPlayer.value.get(assistant.playerId)}
    }),
  })), bids: ([1, 3, 6] as const).map(bid => ({
    bid, label: `Ставка ${bid}`, cells: columns.map(column => {
      const cell = catalog.marketBidCells.find(item => item.column === column && item.bid === bid)
      const assistant = assistantAt(cell?.id)
      return {column, id: cell?.id, reward: cell && rewardText[cell.reward], icon: cell && rewardIcons[cell.reward],
        assistant: assistant && labelByPlayer.value.get(assistant.playerId), assistantSeat: assistant && seatByPlayer.value.get(assistant.playerId)}
    }),
  }))}
})
const marketLeadership = computed(() => {
  const standings = calculateMarketLeadership(props.game.players, projection.value?.internationalMarket.marketAssistants ?? [])
  const columns = market.value.columns.map(({number}) => number)
  const payout = (playerId: string, coins: number) => ({
    playerId, coins, seat: seatByPlayer.value.get(playerId),
    label: `${labelByPlayer.value.get(playerId)} · ${coinLabel(coins)}`,
  })
  const lastPlace = Math.max(Math.min(3, props.game.players.length), ...standings.map(item => item.place))
  return {
    columns: columns.map(number => ({number, label: `Колонка ${number}`})),
    rows: Array.from({length: lastPlace}, (_, index) => {
      const place = index + 1
      return {place, label: `${place}-е место`, cells: columns.map(column => {
        const players = standings.filter(item => item.column === column && item.place === place)
          .map(item => payout(item.playerId, item.coinsAwarded))
        return {column, players, empty: players.length === 0}
      })}
    }),
    totals: props.game.players.map(({id}) => payout(id, standings.filter(item => item.playerId === id)
      .reduce((sum, item) => sum + item.coinsAwarded, 0))),
  }
})
const marketChoiceAction = computed(() => activeField.value?.id === 'cell' &&
  ['claimReputationToken', 'placeAuctionBid'].includes(interaction.value?.selectedAction ?? '')
  ? interaction.value?.selectedAction : undefined)
const marketChoiceIds = computed(() => marketChoiceAction.value ? activeField.value?.options.map(option => option.value) ?? [] : [])
const promotionLevels = new Map(catalog.promotionTokens.map(token => [token.level, token]))
const promotionRewardIcons: Record<string, readonly string[]> = {
  'TICKET-ANY': ['hire-ticket'],
  INFLUENCE: ['resource-influence'],
  'TICKET-DIFF2': ['hire-ticket', 'hire-ticket'],
  COINS: ['resource-coins'],
  'VISITOR-ANY': ['visitor'],
}
const supply = computed(() => Array.from(promotionLevels.values(), ({level, influenceCost, reward}) => {
  const count = projection.value?.promotionSupply.tokenIdsByLevel[level].length ?? 0
  return {
    id: `promotion-${level}`, level, influenceCost, count, icons: promotionRewardIcons[reward],
    reward: rewardText[reward], stock: count ? `В запасе · ${count}` : 'Нет в запасе',
  }
}))
const influencePlayers = computed(() => (projection.value?.players ?? []).map(player => ({
  id: player.id, seat: seatByPlayer.value.get(player.id), influence: player.influence,
  label: `${labelByPlayer.value.get(player.id)} · ${player.influence}`,
})))
const influenceTrack = computed(() => Array.from({length: 36}, (_, value) => {
  const coins = calculateFinalInfluenceCoins(value)
  return {value, current: resources.value?.influence === value, milestone: value % 5 === 0,
    players: influencePlayers.value.filter(player => player.influence === value),
    coins: value === 0 || coins !== calculateFinalInfluenceCoins(value - 1) ? coins : null}
}))
const tabletChoice = computed(() => Boolean(activeField.value && ['order-slot', 'management-order-slot',
  'reputation-order-slot', 'reward-slot', 'board-cell', 'reputation-cell', 'assistant', 'reward-assistant', 'leave-assistant'].includes(activeField.value.id)))
const tabletOptions = computed(() => tabletChoice.value ? activeField.value?.options ?? [] : [])
const hasTabletOptions = computed(() => tabletOptions.value.length > 0)
const tabletField = computed(() => ownTabletOpen.value && hasTabletOptions.value ? activeField.value : undefined)
const choosingStartingReputationCell = computed(() =>
  consequence.value === 'reputation' && activeField.value?.id === 'reputation-cell' && hasTabletOptions.value)
const ticketChoice = computed(() => Boolean(activeField.value && /(^|-)(ticket-[12]|order-color|replace-[BRW])$/.test(activeField.value.id)))
const ticketPreviewColors = computed(() => new Set(ticketChoice.value
  ? activeField.value?.options.map(option => option.value).filter(value => Object.hasOwn(ticketColors, value))
  : []))
const boardTargets = computed(() => {
  const field = activeField.value
  const targets = new Map<string, {value: string, label: string, description?: string}>()
  if (!field) return targets
  const visitorIds = new Set([...plazaVisitors.value, ...galleryRows.value.flatMap(item => [...item.visitors, ...(item.vestibule ?? [])])]
    .map(item => item.id))
  for (const option of field.options) {
    const {value} = option
    if (tabletChoice.value || (ticketChoice.value && Object.hasOwn(ticketColors, value)) ||
      ['location', 'action', 'ejection-location-action', 'cell'].includes(field.id) ||
      (field.id.endsWith('order-id') && orders.value.some(item => item.id === value)) ||
      ((field.id === 'artist' || field.id.endsWith('fame-artist')) && projection.value?.artistMarket.slots.some(item => item.artistId === value)) ||
      (field.id.includes('visitor') && visitorIds.has(value))) targets.set(value, option)
  }
  if (field.id === 'sale') {
    for (const work of ownGallery.value?.artworks ?? []) {
      const options = field.options.filter(option => option.value.endsWith('/' + work.artworkId))
      if (options.length === 1) targets.set(work.artworkId, options[0]!)
    }
  }
  return targets
})
const artistChoiceDescriptions = computed(() => new Map(
  [...boardTargets.value].flatMap(([id, option]) => option.description
    ? [[id, {id: `artist-choice-${id}`, text: option.description}] as const] : []),
))
const artistChoiceDescription = (id: string) => artistChoiceDescriptions.value.get(id)
const choosingArtworkArtist = computed(() =>
  activeField.value?.id === 'artist' && interaction.value?.selectedAction === 'artworkPurchase')
const artworkPurchaseChoices = computed(() => {
  const choices = new Map<string, {value: string, label: string}[]>()
  if (!choosingArtworkArtist.value) return choices
  for (const row of artistRows.value) {
    if (!row.artwork) continue
    const options = row.artists?.flatMap(artist => {
      const option = boardTargets.value.get(artist.artistId)
      return option ? [{value: option.value, label: artist.title}] : []
    })
    if (options?.length) choices.set(row.artwork.artwork.id, options)
  }
  return choices
})
const bankTickets = computed(() => (['W', 'B', 'R'] as const).map(color => ({
  color, label: ticketColors[color], count: projection.value?.ticketOffice.ticketsByColor[color],
  choice: ticketChoice.value ? boardTargets.value.get(color)?.label : undefined,
})))
const cardDetails = computed(() => {
  const cards = new Map<string, {title: string, lines: string[], genre?: keyof typeof genres, orderId?: string}>()
  for (const order of orders.value) {
    if (order.id) cards.set(order.id, {title: order.label, lines: [], orderId: order.id})
  }
  for (const row of artistRows.value) {
    for (const artist of row.artists ?? []) {
      cards.set(artist.artistId, {title: artist.title, lines: []})
    }
    if (row.artwork) {
      const lines = [
        row.ticketReward && `Билеты · ${row.ticketReward}`,
        `На площадь · ${row.artwork.visitors.map(item => visitors[item.type]).join(', ') || 'Нет посетителей'}`,
        row.definition && `Базовая известность · ${row.definition.fameGain === 'X' ? 'Не растёт' : row.definition.fameGain}`,
      ].filter((line): line is string => Boolean(line))
      cards.set(row.artwork.artwork.id, {title: `${row.artworkTitle} · ${row.label}`, lines, genre: row.id})
    }
  }
  for (const item of supply.value) {
    cards.set(item.id, {title: `Реклама · уровень ${item.level}`,
      lines: [`Награда · ${item.reward}`, `Цена · ${item.influenceCost} влияния`, `В запасе · ${item.count}`]})
  }
  for (const location of locations.value) {
    const token = location.reputation
    if (token) cards.set(token.id, {title: token.name, lines: [token.hint]})
  }
  for (const row of market.value.reputation) {
    for (const cell of row.cells) {
      if (!cell.id || (!cell.token && !cell.assistant)) continue
      const lines = [cell.token?.hint, cell.assistant && `Помощник · ${cell.assistant}`]
        .filter((line): line is string => Boolean(line))
      cards.set(cell.id, {title: cell.token?.name ?? `${row.label} · колонка ${cell.column}`, lines})
    }
  }
  for (const row of market.value.bids) {
    for (const cell of row.cells) {
      if (!cell.id) continue
      const lines = [cell.reward && `Награда · ${cell.reward}`, cell.assistant && `Помощник · ${cell.assistant}`]
        .filter((line): line is string => Boolean(line))
      cards.set(cell.id, {title: `${row.label} · колонка ${cell.column}`, lines})
    }
  }
  return cards
})
const inspectedCard = computed(() => panel.value === 'card' ? cardDetails.value.get(selectedCardId.value) : undefined)
const inspectedArtworkChoices = computed(() => artworkPurchaseChoices.value.get(selectedCardId.value) ?? [])
const inspectedArtworkRow = computed(() => artistRows.value.find(item => item.artwork?.artwork.id === selectedCardId.value))
const inspectedArtworkFacts = computed(() => {
  const row = inspectedArtworkRow.value
  if (!row?.artwork) return []
  return [
    {icon: genreIcons[row.id], label: 'Жанр', value: row.label},
    ...(row.definition ? [{icon: 'star', label: 'Базовая известность', value: row.definition.fameGain === 'X' ? 'Не растёт' : String(row.definition.fameGain)}] : []),
  ]
})
const inspectedArtist = computed(() => inspectedCard.value
  ? artistRows.value.flatMap(row => row.artists ?? []).find(artist => artist.artistId === selectedCardId.value) : undefined)
const actionLabel = computed(() => locations.value.flatMap(location => locationActions[location.id])
  .find(action => action.value === interaction.value?.selectedAction)?.label)
const dialogTitle = computed(() => showJournal.value ? 'Подтверждённый журнал' :
  inspectedCard.value?.title ?? (actionLocation.value ? `Выберите действие · ${actionLocation.value.name}` : undefined) ?? actionLabel.value ?? turnTitle.value)
const purchaseOptions = computed(() => new Map(interaction.value?.artworkPurchasePreviews
  .map(preview => [preview.artistId, preview] as const)))
const selectedPurchase = computed(() => purchaseOptions.value.get(interaction.value?.selectedArtist ?? ''))
const confirmedJournal = computed(() => [...props.journal].reverse().map(entry => ({
  version: entry.stateVersion,
  events: entry.events.map((event, index) => ({key: `${entry.stateVersion}/${index}`, label: journalLabel(event)})),
})))
function chooseOnBoard(id: string) {
  const option = boardTargets.value.get(id)
  if (!option || !activeField.value || props.locked) return
  interaction.value?.changeField(activeField.value.id, option.value)
  if (!tablet.value?.open) openPanel('turn')
}

function openPanel(value: typeof panel.value) {
  panel.value = value
  if (actionDialog.value && !actionDialog.value.open) actionDialog.value.showModal()
}

watch([() => props.game.orderReveal, consequence, scoringGame], ([reveal, nextConsequence, scoring], previous) => {
  if (tablet.value?.open) return
  if ((reveal && canDraft.value && reveal !== previous?.[0]) ||
    (nextConsequence && nextConsequence !== previous?.[1]) || (scoring && !previous?.[2])) openPanel('turn')
}, {flush: 'post'})

watch(actionDialog, (dialog) => {
  if (dialog && (consequence.value || scoringGame.value || (props.game.orderReveal && canDraft.value))) openPanel('turn')
}, {flush: 'post'})

async function openTablet(playerId = props.profileId) {
  const dialog = tablet.value
  if (!dialog || !projection.value?.playerBoards.some(item => item.playerId === playerId)) return
  tabletPlayerId.value = playerId
  if (!dialog.open) dialog.showModal()
  tabletOpen.value = true
  await nextTick()
  if (!dialog.open) return
  const firstReputationCell = isOwnTablet.value && choosingStartingReputationCell.value
    ? dialog.querySelector<HTMLButtonElement>('.reputation-cell[data-playable="true"]')
    : null
  const focusTarget = firstReputationCell ?? tabletChoiceHeading.value
  focusTarget?.focus()
}

watch(choosingStartingReputationCell, (choosing) => {
  if (choosing) void openTablet()
}, {flush: 'post'})

function dismissTablet(event: MouseEvent) {
  const dialog = tablet.value
  if (!dialog?.open) return
  const {left, top, right, bottom} = dialog.getBoundingClientRect()
  if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) dialog.close()
}

async function chooseOnTablet(value: string) {
  const field = tabletField.value
  if (!tablet.value?.open || !field) return
  if (value === '' && !field.required) interaction.value?.changeField(field.id, value)
  else chooseOnBoard(value)
  await nextTick()
  if (!tablet.value?.open) return
  if (hasTabletOptions.value) tabletChoiceHeading.value?.focus()
  else {
    tablet.value.close()
    openPanel('turn')
  }
}

function chooseMode(value: string) {
  if (!modes.value.some(item => item.value === value && !item.disabled)) return
  panel.value = 'turn'
  interaction.value?.selectMode(value)
}

function chooseManagementOnBoard() {
  if (!canChooseManagement.value) return
  chooseMode('management')
  openPanel('turn')
}

function inspectCard(id: string) {
  if (boardTargets.value.has(id)) {
    chooseOnBoard(id)
    return
  }
  showCardDetails(id)
}

function inspectArtwork(id: string) {
  const options = artworkPurchaseChoices.value.get(id)
  if (options?.length === 1) {
    chooseOnBoard(options[0]!.value)
    return
  }
  showCardDetails(id)
}

function showCardDetails(id: string) {
  selectedCardId.value = id
  openPanel('card')
}

function confirm(command: PlayingAction, version: number) {
  if (!canDraft.value || props.locked) return
  actionDialog.value?.close()
  emit('confirmTurn', command, version)
}

function confirmConsequence(command: ConsequenceAction) {
  if (props.locked) return
  actionDialog.value?.close()
  emit('confirmTurn', command, props.game.stateVersion)
}

function chooseLocation(id: StartingLocationId) {
  if (isSetup.value) {
    if (startingLocations.value.includes(id)) {
      panel.value = 'turn'
      emit('chooseStartingLocation', id)
    }
    return
  }
  if (canStartFromLocation.value && draftPanel.value?.destinations.some(item => item.id === id && !item.disabled)) {
    draftPanel.value.selectMode('location')
  }
  chooseOnBoard(id)
}
</script>

<template>
  <section v-if="projection" class="game-table" aria-label="Игровой стол" :data-setup="isSetup">
    <div class="game-table-top">
      <header class="game-table-header">
        <strong>Г / ГАЛЕРИСТ</strong>
        <span class="game-participants">Игроков: {{ game.players.length }}</span>
        <nav aria-label="Игровой экран">
          <button type="button" aria-haspopup="dialog" aria-controls="game-action" @click="openPanel('journal')">Журнал</button>
          <slot name="navigation" />
        </nav>
      </header>
      <div class="game-turn-header">
        <div class="game-status">
          <h2>{{ heading }}</h2>
          <div class="game-status-items">
            <span class="round-badge"><BoardIcon name="star" />{{ phaseLabel }} · Раунд {{ projection.round }}</span>
            <template v-if="resources">
              <span class="resource" aria-label="Монеты"><BoardIcon name="resource-coins" /><span><small>Монеты</small><b>{{ coinLabel(resources.coins) }}</b></span></span>
              <span class="resource" aria-label="Влияние"><BoardIcon name="resource-influence" /><span><small>Влияние</small><b>{{ resources.influence }}</b></span></span>
              <span class="resources" aria-label="Билеты">
                <span v-for="(label, color) in ticketColors" :key="color" class="ticket" :data-color="color" :title="label" :aria-label="`${label}: ${resources.ticketsByColor[color]}`"><BoardIcon name="hire-ticket" /><b>{{ resources.ticketsByColor[color] }}</b></span>
              </span>
            </template>
            <span v-if="game.turnClock && clockPlayer" class="turn-clock"><BoardIcon name="clock" /><GameTurnClock :deadline-at="game.turnClock.deadlineAt" :player-name="clockPlayer.name" /></span>
            <div class="game-status-actions">
              <button type="button" aria-haspopup="dialog" aria-controls="player-tablet" :aria-expanded="ownTabletOpen" @click="openTablet()">Мой планшет</button>
              <button type="button" aria-haspopup="dialog" aria-controls="game-action" :class="{'scoring-launch': scoringGame}" :data-playable="turnNeedsAction" @click="openPanel('turn')">{{ turnButtonLabel }}</button>
            </div>
          </div>
        </div>
      </div>
      <p class="network-status" role="status">{{ networkStatus }} · версия {{ game.stateVersion }}</p>
      <slot name="feedback" />
    </div>
    <div v-if="isSetup" class="setup-callout" :data-actionable="hasStartingChoice" role="status">
      <BoardIcon name="gallerist" />
      <div><strong>{{ startingPromptTitle }}</strong><slot name="setup-banner" /></div>
    </div>
    <div class="game-board">
        <section class="museum" aria-label="Локации, галереи и вестибюли">
          <div class="location-grid">
          <div v-for="item in locationRows" :key="item.id" class="location" :data-location="item.id" :data-selected="item.selected">
            <button
              v-if="!isSetup" type="button" class="location-name" :aria-label="item.title" :title="item.reason" :aria-describedby="item.descriptionId"
              :data-playable="item.playable" :disabled="!item.playable" @click="chooseLocation(item.id)">
              <strong>{{ item.name }}</strong><small v-if="item.actionLabel">{{ item.actionLabel }}</small>
            </button>
            <strong v-else class="location-heading">{{ item.name }}</strong>
            <span class="location-pieces">
              <span v-for="occupant in item.occupants" :key="occupant.id" class="occupant" :data-seat="occupant.seat" :title="occupant.label">
                <BoardIcon name="gallerist" />
              </span>
              <span v-if="item.assistant" class="assistant" :data-seat="item.assistantSeat" :title="item.assistant"><BoardIcon name="assistant-meeple" /></span>
            </span>
            <button
              v-if="isSetup && item.playable" type="button" class="gallerist-placement"
              :aria-label="`Поставить галериста: ${item.title}`" :aria-describedby="item.descriptionId"
              @click="chooseLocation(item.id)">
              <BoardIcon name="gallerist" /><span>Поставить галериста</span>
            </button>
            <span class="location-actions">
              <button
                v-for="action in item.actions" :key="action.value" type="button" class="location-action-choice" :disabled="!action.available"
                :data-playable="action.available" :aria-pressed="action.selected" :aria-label="action.label" :title="action.label" @click="chooseOnBoard(action.value)">
                <BoardIcon :name="action.icon" /><span>{{ action.label }}</span>
              </button>
              <button
                v-if="item.reputation" type="button" class="location-token" :title="item.reputation.hint"
                :aria-label="item.reputation.name" @click="inspectCard(item.reputation.id)">
                <span :id="item.descriptionId"><ReputationTokenGraphic :id="item.reputation.id" /></span>
              </button>
            </span>
          </div>
          <button
            v-if="!isSetup" type="button" class="board-management-choice" aria-haspopup="dialog" aria-controls="game-action"
            :disabled="!canChooseManagement" :data-playable="canChooseManagement"
            @click="chooseManagementOnBoard">Управление</button>
          </div>
          <div class="gallery-grid">
          <article v-for="gallery in galleryRows" :key="gallery.id" class="gallery" :data-seat="gallery.seat">
            <div class="gallery-frame">
              <header class="gallery-heading">
                <h3 :title="gallery.label">{{ gallery.title }}</h3>
                <small>Гостей: {{ gallery.visitors.length }}</small>
                <button
                  v-if="gallery.tabletLabel" type="button" class="gallery-tablet" aria-haspopup="dialog"
                  aria-controls="player-tablet" :aria-label="gallery.tabletLabel" @click="openTablet(gallery.id)">Планшет</button>
              </header>
              <div class="gallery-room">
                <div class="artwork-tiles">
                  <template v-for="slot in gallery.displaySlots" :key="slot.index">
                    <template v-if="slot.artwork">
                    <button
                      v-if="boardTargets.has(slot.artwork.artworkId)" type="button" class="artwork-tile" data-playable="true"
                      :aria-label="boardTargets.get(slot.artwork.artworkId)?.label" :aria-describedby="slot.artwork.priceId"
                      :title="slot.artwork.title" @click="chooseOnBoard(slot.artwork.artworkId)">
                      <ArtworkImage :artwork-id="slot.artwork.artworkId" class="art artwork-preview" :data-genre="slot.artwork.genre" aria-hidden="true" />
                      <span class="artwork-tile-caption">
                        <span class="artwork-tile-author">{{ slot.artwork.author }}</span>
                        <span v-if="slot.artwork.categoryLabel" class="artwork-tile-category" :data-category="slot.artwork.category">{{ slot.artwork.categoryLabel }}</span>
                        <span class="artwork-tile-genre">{{ slot.artwork.genreLabel }}</span>
                        <span :id="slot.artwork.priceId" class="artwork-tile-price">{{ slot.artwork.price }}</span>
                      </span>
                    </button>
                    <span v-else class="artwork-tile" :title="slot.artwork.title">
                      <ArtworkImage :artwork-id="slot.artwork.artworkId" class="art artwork-preview" :data-genre="slot.artwork.genre" aria-hidden="true" />
                      <span class="artwork-tile-caption">
                        <span class="artwork-tile-author">{{ slot.artwork.author }}</span>
                        <span v-if="slot.artwork.categoryLabel" class="artwork-tile-category" :data-category="slot.artwork.category">{{ slot.artwork.categoryLabel }}</span>
                        <span class="artwork-tile-genre">{{ slot.artwork.genreLabel }}</span>
                        <span class="artwork-tile-price">{{ slot.artwork.price }}</span>
                      </span>
                    </span>
                    </template>
                    <span v-else class="artwork-tile artwork-placeholder" :data-masterpiece="slot.index === 3">
                      <img src="./assets/covered-artwork.svg" alt="" class="covered-artwork">
                      <span class="artwork-tile-caption">{{ slot.index === 3 ? 'Здесь скоро будет шедевр' : 'Здесь скоро что-то будет' }}</span>
                    </span>
                  </template>
                </div>
                <div class="visitor-row" aria-label="Посетители галереи">
                  <span v-if="gallery.galleristHome" class="occupant" :data-seat="gallery.seat" title="Галерист"><BoardIcon name="gallerist" /></span>
                  <BoardVisitor v-for="visitor in gallery.visitors" :key="visitor.id" :visitor="visitor" :choice="boardTargets.get(visitor.id)?.label" @choose="chooseOnBoard" />
                </div>
              </div>
            </div>
            <div class="vestibule">
              <small>Вестибюль</small>
              <div class="visitor-row">
                <BoardVisitor v-for="visitor in gallery.vestibule" :key="visitor.id" :visitor="visitor" :choice="boardTargets.get(visitor.id)?.label" @choose="chooseOnBoard" />
              </div>
            </div>
          </article>
          </div>
          <div class="plaza">
            <strong>Площадь</strong>
            <div class="visitor-row">
              <BoardVisitor v-for="visitor in plazaVisitors" :key="visitor.id" :visitor="visitor" :choice="boardTargets.get(visitor.id)?.label" @choose="chooseOnBoard" />
            </div>
          </div>
        </section>
        <details class="board-reference">
          <summary>Рынок, художники и ресурсы поля</summary>
        <section class="orders-bar" aria-label="Открытые заказы, касса и мешочек">
          <header class="orders-header">
            <h3 class="orders-heading">Открытые заказы</h3>
            <span class="order-deck"><BoardIcon name="order-action" /> Колода <b>{{ projection.orderMarket.remainingOrderCount }}</b></span>
          </header>
          <div class="open-orders">
            <div v-for="order in orders" :key="order.slot" class="order-slot">
              <button
                v-if="order.id" type="button" class="order-card" :title="order.label" :aria-label="order.label"
                :data-playable="boardTargets.has(order.id)" @click="inspectCard(order.id)">
                <span class="order-front"><BoardIcon :name="order.icon" /><strong class="order-genre">{{ order.genreLabel }}</strong></span>
                <span v-if="order.reward" class="order-reward"><BoardIcon :name="order.rewardIcon" />{{ order.reward }}</span>
              </button>
              <span v-else class="order-empty">Пусто</span>
              <button v-if="order.id" type="button" class="order-help" :aria-label="`Подробности: ${order.label}`" @click="showCardDetails(order.id)">?</button>
            </div>
          </div>
          <div class="orders-resources">
            <div class="ticket-bank resources">
              <h4>Касса</h4>
              <template v-for="ticket in bankTickets" :key="ticket.color">
                <button
                  v-if="ticket.choice" type="button" class="ticket" :data-color="ticket.color" :aria-label="ticket.choice" :title="ticket.choice"
                  data-playable="true" @click="chooseOnBoard(ticket.color)">
                  <BoardIcon name="hire-ticket" /><b>{{ ticket.count }}</b>
                </button>
                <span v-else class="ticket" :data-color="ticket.color" :title="ticket.label"><BoardIcon name="hire-ticket" /><b>{{ ticket.count }}</b></span>
              </template>
            </div>
            <div class="visitor-bag">
              <h4>Мешочек · {{ projection.visitorBag.visitorCount }}</h4>
              <span v-for="visitor in bagVisitors" :key="visitor.type" class="visitor-bag-count">
                <span class="market-visitor-icon" :data-color="visitor.type"><BoardIcon :name="visitorIcons[visitor.type]" /></span>
                {{ visitor.label }} {{ visitor.count }}
              </span>
            </div>
          </div>
        </section>
        <div class="game-field">
          <section class="market-surface market-board-surface">
            <h3>Международный рынок</h3>
            <small class="market-visitor-source">Посетители в вестибюле</small>
            <table>
              <thead><tr><td /><th v-for="column in market.columns" :key="column.number" scope="col" :aria-label="column.label" :title="column.label">
                <span v-if="column.anyVisitor" class="market-visitor-group" title="Любой посетитель">
                  <BoardIcon name="visitor" />?
                </span>
                <span v-else class="market-visitor-requirements">
                  <template v-for="group in column.groups" :key="group.key">
                    <span v-if="group.needsPlus">+</span>
                    <span class="market-visitor-group">
                      <template v-for="option in group.alternatives" :key="option.type">
                        <span v-if="option.needsSlash">/</span>
                        <span class="market-visitor-icon" :data-color="option.type" :title="option.label"><BoardIcon :name="visitorIcons[option.type]" /></span>
                      </template>
                    </span>
                  </template>
                </span>
                <span class="market-column-influence" title="Влияние за действие"><BoardIcon name="influence" />{{ column.influence }}</span>
              </th></tr></thead>
              <tbody>
                <tr v-for="row in market.reputation" :key="row.id">
                  <th scope="row" class="market-row-genre" :title="row.label" :aria-label="row.label"><BoardIcon :name="row.icon" /></th>
                  <td v-for="cell in row.cells" :key="cell.column" class="market-cell">
                    <button
                    v-if="cell.id && (cell.assistant || cell.token)" type="button" class="market-piece"
                      :data-playable="boardTargets.has(cell.id)" :aria-label="boardTargets.get(cell.id)?.label ?? cell.token?.name ?? cell.assistant"
                      :title="cell.token?.hint ?? cell.assistant" @click="inspectCard(cell.id)">
                      <BoardIcon v-if="cell.assistant" name="assistant-meeple" class="market-assistant" :data-seat="cell.assistantSeat" />
                      <span v-if="cell.assistant">{{ cell.assistant }}</span>
                      <ReputationTokenGraphic v-else-if="cell.token" :id="cell.token.id" />
                    </button>
                    <span v-else>—</span>
                  </td>
                </tr>
                <tr v-for="row in market.bids" :key="row.bid">
                  <th scope="row" :aria-label="row.label">
                    <span class="market-bid-cost"><BoardIcon name="resource-coins" />{{ row.bid }}</span>
                  </th>
                  <td v-for="cell in row.cells" :key="cell.column" class="market-cell" :title="cell.assistant ?? cell.reward">
                    <button
                    v-if="cell.id && cell.icon" type="button" class="market-bid" :data-playable="boardTargets.has(cell.id)"
                      :aria-label="boardTargets.get(cell.id)?.label ?? cell.assistant ?? cell.reward" @click="inspectCard(cell.id)">
                      <BoardIcon v-if="cell.assistant" name="assistant-meeple" class="market-assistant" :data-seat="cell.assistantSeat" />
                      <span v-if="cell.assistant">{{ cell.assistant }}</span>
                      <BoardIcon :name="cell.icon" />
                      <span>{{ cell.reward }}</span>
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
            <section class="market-leadership" aria-labelledby="market-leadership-heading">
              <h4 id="market-leadership-heading">Лидерство</h4>
              <table aria-labelledby="market-leadership-heading">
                <thead>
                  <tr>
                    <td />
                    <th v-for="column in marketLeadership.columns" :key="column.number" scope="col" :aria-label="column.label">{{ column.number }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in marketLeadership.rows" :key="row.place">
                    <th scope="row" :aria-label="row.label">{{ row.place }}-е</th>
                    <td v-for="cell in row.cells" :key="cell.column" class="market-standing-cell">
                      <span
                        v-for="player in cell.players" :key="player.playerId" class="market-payout"
                        role="img" :aria-label="player.label" :title="player.label">
                        <BoardIcon name="assistant-meeple" class="market-payout-player" :data-seat="player.seat" />
                        <span class="market-payout-coins"><BoardIcon name="resource-coins" />{{ player.coins }}</span>
                      </span>
                      <span v-if="cell.empty" aria-label="Место свободно">—</span>
                    </td>
                  </tr>
                </tbody>
              </table>
              <div class="market-standing-totals">
                <h5>Итого</h5>
                <span
                  v-for="player in marketLeadership.totals" :key="player.playerId" class="market-payout"
                  role="img" :aria-label="player.label" :title="player.label">
                  <BoardIcon name="assistant-meeple" class="market-payout-player" :data-seat="player.seat" />
                  <span class="market-payout-coins"><BoardIcon name="resource-coins" />{{ player.coins }}</span>
                </span>
              </div>
            </section>
          </section>
          <section class="artists-surface" aria-label="Художники и работы">
            <article v-for="row in artistRows" :key="row.id" class="artist-row">
              <h3><BoardIcon :name="row.icon" />{{ row.label }}</h3>
              <div class="artist-cards">
                <div v-for="artist in row.artists" :key="artist.artistId" class="artist-slot">
                  <button
                    type="button" class="artist-card" :data-category="artist.category" :aria-label="artist.title" :title="artist.title"
                    :aria-describedby="artistChoiceDescription(artist.artistId)?.id ?? artist.bonusDescriptionId"
                    :data-playable="boardTargets.has(artist.artistId)" @click="inspectCard(artist.artistId)">
                    <ArtistPreview :artist="artist" :bonus-description-id="artist.bonusDescriptionId" class="artist-card-preview">
                      <template #name>
                        <strong class="artist-name">{{ artist.name }}</strong>
                      </template>
                      <template #current>
                        <b v-if="artist.isOpen" :title="artist.status">Известность / покупка · {{ artist.fameAndPurchaseCost }}</b>
                        <b v-if="artist.isOpen">Реклама · {{ artist.promotionLevel }}</b>
                        <small v-else>{{ artist.status }}</small>
                      </template>
                    </ArtistPreview>
                    <small v-if="artistChoiceDescription(artist.artistId)" :id="artistChoiceDescription(artist.artistId)?.id">
                      {{ artistChoiceDescription(artist.artistId)?.text }}
                    </small>
                  </button>
                  <div class="signatures" aria-label="Доступные подписи">
                    <span v-for="signature in artist.signatures" :key="signature" :title="artist.name" :data-category="artist.category">✎</span>
                  </div>
                </div>
                <button
                  v-if="row.artwork" type="button" class="artwork-card" :title="row.artworkTitle"
                  :data-playable="artworkPurchaseChoices.has(row.artwork.artwork.id)" @click="inspectArtwork(row.artwork.artwork.id)">
                  <ArtworkImage :artwork-id="row.artwork.artwork.id" class="art art-cover" :data-genre="row.id">
                    <span class="visitor-row">
                      <BoardVisitor v-for="visitor in row.artwork.visitors" :key="visitor.id" :visitor="visitor" />
                    </span>
                  </ArtworkImage>
                  <span class="artwork-name">{{ row.artworkTitle }}</span>
                  <span v-if="row.definition" class="artwork-rewards">
                    <span v-if="row.ticketMarks" class="artwork-tickets" :title="row.ticketReward" :aria-label="row.ticketReward">
                      <span v-for="mark in row.ticketMarks" :key="mark" :data-mark="mark" class="ticket-mark" />
                    </span>
                    <span class="artwork-fame" title="Базовая известность"><BoardIcon name="star" />{{ row.definition.fameGain }}</span>
                  </span>
                </button>
                <span v-else class="artwork-empty">Нет работ</span>
              </div>
            </article>
          </section>
        </div>
        <section class="promotion-supply" aria-labelledby="promotion-supply-heading">
          <h3 id="promotion-supply-heading"><BoardIcon name="action-advertise-artist" />Жетоны рекламы</h3>
          <div class="promotion-tokens">
            <button v-for="item in supply" :key="item.id" type="button" class="promotion-token" @click="inspectCard(item.id)">
              <span class="promotion-token-heading">Уровень {{ item.level }}</span>
              <span class="promotion-reward">
                <span class="promotion-reward-icons">
                  <BoardIcon v-for="(icon, position) in item.icons" :key="position" :name="icon" />
                </span>
                {{ item.reward }}
              </span>
              <span class="promotion-token-footer">
                <span class="promotion-cost"><BoardIcon name="resource-influence" />{{ item.influenceCost }} влияния</span>
                <span>{{ item.stock }}</span>
              </span>
            </button>
          </div>
        </section>
        <section class="influence-scale" aria-labelledby="influence-scale-title">
          <h3 id="influence-scale-title">Шкала влияния</h3>
          <ul class="influence-players" aria-label="Влияние игроков">
            <li v-for="player in influencePlayers" :key="player.id">
              <span class="influence-marker" :data-seat="player.seat" aria-hidden="true"><BoardIcon name="gallerist" /></span>
              <span>{{ player.label }}</span>
            </li>
          </ul>
          <ol class="influence-track" aria-label="Деления шкалы влияния">
            <li v-for="item in influenceTrack" :key="item.value" :aria-current="item.current" :data-milestone="item.milestone">
              <span>{{ item.value }}</span>
              <small v-if="item.coins !== null" class="coin" title="Монеты при финальном подсчёте">
                <BoardIcon name="resource-coins" />{{ item.coins }}
              </small>
              <div v-if="item.players.length" class="influence-markers">
                <span
                  v-for="player in item.players" :key="player.id" class="influence-marker"
                  :data-seat="player.seat" role="img" :aria-label="player.label" :title="player.label">
                  <BoardIcon name="gallerist" />
                </span>
              </div>
            </li>
          </ol>
        </section>
        </details>
    </div>
      <dialog
        id="game-action" ref="actionDialog" class="game-dialog turn-panel" aria-labelledby="game-action-title"
        :data-action-location="actionLocation?.id" :data-closed-artist-choice="closedArtistChoice"
        :data-market-choice="Boolean(marketChoiceAction)" :data-ejection-choice="consequence === 'ejection'">
        <header class="game-dialog-heading">
          <h3 id="game-action-title">{{ dialogTitle }}</h3>
          <button type="button" class="dialog-button" autofocus @click="actionDialog?.close()">К полю</button>
        </header>
        <section v-show="showJournal" class="game-journal" aria-label="Подтверждённый журнал">
          <p v-if="!confirmedJournal.length">Записей пока нет.</p>
          <article v-for="entry in confirmedJournal" :key="entry.version">
            <h4>Версия {{ entry.version }}</h4>
            <ol><li v-for="event in entry.events" :key="event.key">{{ event.label }}</li></ol>
          </article>
        </section>
        <section v-if="inspectedCard" class="card-details" aria-label="Подробности">
          <ArtistPreview v-if="inspectedArtist" :artist="inspectedArtist" class="artist-detail-card" show-bonus-explanation>
            <template #name>
              <strong>{{ inspectedArtist.name }}</strong>
            </template>
            <template #current>
              <b>{{ inspectedArtist.status }}</b>
              <b>Реклама · {{ inspectedArtist.promotionLevel }}</b>
              <b>Доступно подписей · {{ inspectedArtist.signatures.length }}</b>
            </template>
          </ArtistPreview>
          <ArtworkImage v-if="inspectedCard.genre" :artwork-id="selectedCardId" fit="contain" class="art detail-art" :data-genre="inspectedCard.genre" role="img" :aria-label="inspectedCard.title" />
          <ul v-if="inspectedCard.genre" class="artwork-detail-facts">
            <li v-for="fact in inspectedArtworkFacts" :key="fact.label" :title="fact.label">
              <BoardIcon :name="fact.icon" /><span><small>{{ fact.label }}</small>{{ fact.value }}</span>
            </li>
            <li v-if="inspectedArtworkRow?.ticketReward" :title="inspectedArtworkRow.ticketReward">
              <BoardIcon name="ticket" /><span><small>Билеты</small><span class="artwork-tickets" :aria-label="inspectedArtworkRow.ticketReward">
                <span v-for="mark in inspectedArtworkRow.ticketMarks" :key="mark" :data-mark="mark" class="ticket-mark" />
              </span></span>
            </li>
            <li v-if="inspectedArtworkRow?.artwork" title="На площади">
              <BoardIcon name="place-plaza" /><span><small>На площади</small><span class="artwork-detail-visitors">
                <BoardVisitor v-for="visitor in inspectedArtworkRow.artwork.visitors" :key="visitor.id" :visitor="visitor" />
                <span v-if="!inspectedArtworkRow.artwork.visitors.length">Нет посетителей</span>
              </span></span>
            </li>
          </ul>
          <OrderRewardDetails v-if="inspectedCard.orderId" :order-id="inspectedCard.orderId" />
          <ul v-else-if="!inspectedArtist && !inspectedCard.genre"><li v-for="line in inspectedCard.lines" :key="line">{{ line }}</li></ul>
          <button
            v-for="choice in inspectedArtworkChoices" :key="choice.value" type="button" class="dialog-button" :disabled="locked"
            @click="chooseOnBoard(choice.value)">{{ choice.label }}</button>
          <button type="button" class="dialog-button" @click="openPanel('turn')">{{ returnToPanelLabel }}</button>
        </section>
        <div v-show="!showJournal && !inspectedCard" class="turn-panel-body" :data-purchase="Boolean(selectedPurchase)">
          <p v-if="actionLocation" class="location-action-instruction">Выберите одно из двух действий локации.</p>
          <div v-if="actionLocation" class="location-action-modal-choices" role="group" aria-label="Действия локации">
            <button
              v-for="action in actionLocation.actions" :key="action.value" type="button"
              :data-playable="action.available" :disabled="!action.available" @click="chooseOnBoard(action.value)">
              <BoardIcon :name="action.icon" />
              <strong>{{ action.label }}</strong>
              <small v-if="!action.available">Сейчас недоступно</small>
            </button>
          </div>
          <div v-if="modes.length" class="game-modes" role="group" :aria-label="modeTitle">
            <button v-for="item in modes" :key="item.value" type="button" class="dialog-button" :aria-pressed="item.selected" :disabled="item.disabled" @click="chooseMode(item.value)">
              <BoardIcon v-if="consequence === 'ejection' && 'icon' in item && item.icon" :name="item.icon" />
              <strong>{{ item.label }}</strong>
            </button>
          </div>
          <div v-if="isSetup" class="setup-panel"><slot name="setup" /></div>
          <figure v-if="selectedPurchase" class="purchase-selection">
            <ArtworkImage :artwork-id="selectedPurchase.id" :data-genre="selectedPurchase.genre" class="purchase-art" aria-hidden="true" />
            <figcaption>{{ artworkLabel(selectedPurchase.id) }}</figcaption>
            <ArtworkPurchaseSummary :preview="selectedPurchase" />
          </figure>
          <section v-if="marketChoiceAction" class="market-surface market-choice-surface" aria-label="Выбор ячейки рынка">
            <h3>{{ marketChoiceAction === 'claimReputationToken' ? 'Выберите жетон репутации' : 'Выберите клетку ставки' }}</h3>
            <small class="market-visitor-source">Посетители в вестибюле</small>
            <table>
              <thead><tr><td /><th v-for="column in market.columns" :key="column.number" scope="col" :aria-label="column.label" :title="column.label">
                <span v-if="column.anyVisitor" class="market-visitor-group" title="Любой посетитель"><BoardIcon name="visitor" />?</span>
                <span v-else class="market-visitor-requirements">
                  <template v-for="group in column.groups" :key="group.key">
                    <span v-if="group.needsPlus">+</span>
                    <span class="market-visitor-group">
                      <template v-for="option in group.alternatives" :key="option.type">
                        <span v-if="option.needsSlash">/</span>
                        <span class="market-visitor-icon" :data-color="option.type" :title="option.label"><BoardIcon :name="visitorIcons[option.type]" /></span>
                      </template>
                    </span>
                  </template>
                </span>
                <span class="market-column-influence" title="Влияние за действие"><BoardIcon name="influence" />{{ column.influence }}</span>
              </th></tr></thead>
              <tbody v-if="marketChoiceAction === 'claimReputationToken'">
                <tr v-for="row in market.reputation" :key="row.id">
                  <th scope="row" class="market-row-genre" :title="row.label" :aria-label="row.label"><BoardIcon :name="row.icon" /></th>
                  <td v-for="cell in row.cells" :key="cell.column" class="market-cell">
                    <button
                      v-if="cell.id && (cell.assistant || cell.token)" type="button" class="market-piece"
                      :data-playable="boardTargets.has(cell.id)" :disabled="!boardTargets.has(cell.id)"
                      :aria-label="boardTargets.get(cell.id)?.label ?? cell.token?.name ?? cell.assistant"
                      :title="cell.token?.hint ?? cell.assistant" @click="chooseOnBoard(cell.id)">
                      <BoardIcon v-if="cell.assistant" name="assistant-meeple" class="market-assistant" :data-seat="cell.assistantSeat" />
                      <span v-if="cell.assistant">{{ cell.assistant }}</span>
                      <ReputationTokenGraphic v-else-if="cell.token" :id="cell.token.id" />
                    </button>
                    <span v-else>—</span>
                  </td>
                </tr>
              </tbody>
              <tbody v-else>
                <tr v-for="row in market.bids" :key="row.bid">
                  <th scope="row" :aria-label="row.label">
                    <span class="market-bid-cost"><BoardIcon name="resource-coins" />{{ row.bid }}</span>
                  </th>
                  <td v-for="cell in row.cells" :key="cell.column" class="market-cell" :title="cell.assistant ?? cell.reward">
                    <button
                      v-if="cell.id && cell.icon" type="button" class="market-bid"
                      :data-playable="boardTargets.has(cell.id)" :disabled="!boardTargets.has(cell.id)"
                      :aria-label="boardTargets.get(cell.id)?.label ?? cell.assistant ?? cell.reward" @click="chooseOnBoard(cell.id)">
                      <BoardIcon v-if="cell.assistant" name="assistant-meeple" class="market-assistant" :data-seat="cell.assistantSeat" />
                      <BoardIcon v-else :name="cell.icon" />
                      <span>{{ cell.assistant ?? cell.reward }}</span>
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </section>
          <TurnDraftPanel
            v-if="canDraft && board"
            :key="game.stateVersion"
            ref="draftPanel"
            :projection="projection"
            :board="board"
            :version="game.stateVersion"
            :market-columns="game.availableMarketColumns"
            :order-reveal="game.orderReveal"
            :player-names="labelByPlayer"
            :hide-action-field="true"
            :board-choices="marketChoiceIds"
            :locked="locked"
            @confirm="confirm"
          >
            <template #option-preview="{value}">
              <BoardIcon v-if="activeField?.id === 'location' && locationChoiceIcons[value]" :name="locationChoiceIcons[value]" />
              <BoardIcon v-if="activeField?.id === 'management-type' && value === 'visitors'" name="order-visitors" />
              <BoardIcon v-if="activeField?.id === 'management-type' && value === 'order'" name="order-action" />
              <BoardIcon v-if="activeField?.id === 'reward-assistant'" name="assistant-meeple" class="dialog-assistant-icon" />
              <span v-if="activeField?.id.endsWith('reward-visitor') && visitorById.get(value)" class="dialog-visitor-icon" :data-color="visitorById.get(value)!.type" aria-hidden="true"><BoardIcon :name="visitorIcons[visitorById.get(value)!.type]" /></span>
              <BoardIcon v-if="activeField?.id === 'leave-assistant'" name="assistant-meeple" class="dialog-assistant-icon" />
              <span v-if="ticketPreviewColors.has(value)" class="dialog-ticket-icon" :data-color="value" aria-hidden="true"><BoardIcon name="hire-ticket" /></span>
              <ArtistPreview
                v-if="artistOptionById.has(value)"
                :artist="artistOptionById.get(value)!"
                class="closed-artist-preview"
              />
              <ArtworkImage
                v-if="purchaseOptions.has(value)" :artwork-id="purchaseOptions.get(value)!.id"
                class="purchase-art" :data-genre="purchaseOptions.get(value)!.genre" aria-hidden="true" />
              <ArtworkPurchaseSummary v-if="purchaseOptions.has(value)" :preview="purchaseOptions.get(value)!" />
            </template>
          </TurnDraftPanel>
          <TurnConsequences
            v-else-if="consequence && board"
            :key="game.stateVersion"
            ref="consequencePanel"
            :mode="consequence"
            :projection="projection"
            :board="board"
            :market-columns="game.availableMarketColumns"
            :order-reveal="game.orderReveal"
            :player-names="labelByPlayer"
            :locked="locked"
            @confirm="confirmConsequence"
          >
            <template #option-preview="{value}">
              <span v-if="activeField?.id.endsWith('reward-visitor') && visitorById.get(value)" class="dialog-visitor-icon" :data-color="visitorById.get(value)!.type" aria-hidden="true"><BoardIcon :name="visitorIcons[visitorById.get(value)!.type]" /></span>
              <span v-if="ticketPreviewColors.has(value)" class="dialog-ticket-icon" :data-color="value" aria-hidden="true"><BoardIcon name="hire-ticket" /></span>
              <ArtworkImage
                v-if="purchaseOptions.has(value)" :artwork-id="purchaseOptions.get(value)!.id"
                class="purchase-art" :data-genre="purchaseOptions.get(value)!.genre" aria-hidden="true" />
              <ArtworkPurchaseSummary v-if="purchaseOptions.has(value)" :preview="purchaseOptions.get(value)!" />
            </template>
          </TurnConsequences>
          <FinalScoringPanel
            v-else-if="scoringGame"
            :key="game.stateVersion"
            :game="scoringGame"
            :journal="journal"
            :profile-id="profileId"
            :locked="locked"
            @confirm="confirmConsequence"
          />
          <p v-else-if="!isSetup" role="status">{{ panelStatus }}</p>
          <button v-if="isFinished" type="button" @click="emit('createGame')">Создать новую комнату</button>
          <details v-if="endConditions.length">
            <summary>Условия окончания партии</summary>
            <p>При выполнении двух условий игроки доигрывают текущий раунд и проводят финальный.</p>
            <ul><li v-for="condition in endConditions" :key="condition.id">{{ condition.label }} · {{ condition.status }}</li></ul>
          </details>
        </div>
      </dialog>
    <dialog
      id="player-tablet" ref="tablet" class="game-dialog player-tablet" :data-seat="viewedPlayerSeat"
      aria-labelledby="player-tablet-title" @click.self="dismissTablet" @close="tabletOpen = false">
      <header class="game-dialog-heading player-tablet-header">
        <h3 id="player-tablet-title">Личный планшет · <span>{{ viewedPlayerName }}</span></h3>
        <button type="button" class="dialog-button tablet-close" @click="tablet?.close()">Закрыть <span aria-hidden="true">×</span></button>
      </header>
      <p v-if="tabletField" ref="tabletChoiceHeading" class="tablet-step" role="status" tabindex="-1">
        {{ tabletField.label }}
        <button v-if="!tabletField.required" type="button" class="dialog-button" @click="chooseOnTablet('')">Пропустить шаг</button>
      </p>
      <PlayerTablet
        v-if="viewedBoard" :key="viewedPlayerId" :board="viewedBoard" :resources="viewedResources" :goals="tabletGoals" :field="tabletField"
        @choose="chooseOnTablet">
        <template #artwork="{artworkId, genre}"><ArtworkImage :artwork-id="artworkId" class="art tablet-art" :data-genre="genre" aria-hidden="true" /></template>
      </PlayerTablet>
    </dialog>
  </section>
</template>

<style scoped src="./assets/game-table.css"></style>

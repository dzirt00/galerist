import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {enableAutoUnmount, flushPromises, mount} from '@vue/test-utils'
import GameSession from '../app/GameSession.vue'
import {readGameView} from '../app/utils/lobby-validation'
import {artistLabel, artistName, artworkLabel} from '../app/utils/game-labels'

const transport = vi.hoisted(() => ({invoke: vi.fn(), broadcast: (_message: {payload: {stateVersion: number}}) => {}}))
vi.mock('nuxt/app', () => ({useNuxtApp: () => ({$supabase: {
  functions: {invoke: transport.invoke},
  channel: () => ({
    on(_type: string, _filter: unknown, handler: typeof transport.broadcast) {transport.broadcast = handler; return this},
    subscribe(handler: (status: string) => void) {handler('SUBSCRIBED'); return this},
  }),
  removeChannel: vi.fn(),
}})}))

const owner = '11111111-1111-4111-8111-111111111111'
const member = '22222222-2222-4222-8222-222222222222'
const gameId = '33333333-3333-4333-8333-333333333333'
const artistId = 'ART-D-BLUE-1'
const tickets = {B: 1, W: 1, R: 1}
const emptyOrder = {orderId: null, orderStatus: null, assistant: null}
const artist = {artistId, genre: 'D', category: 'blue', isOpen: false, fame: null, promotionLevel: 0}
const events = [{type: 'GalleristMoved', playerId: owner, locationId: 'LOC-ARTISTS_COLONY'}, {type: 'ArtistOpened', artistId}]

function response(viewer = owner, confirmed = false) {
  return {
    gameId, creatorId: owner, stateVersion: confirmed ? 4 : 3, turnSubmitted: confirmed,
    availableMarketColumns: [1, 3], journal: confirmed ? [{stateVersion: 4, events}] : [],
    projection: {
      phase: 'regular_play', round: 1, activePlayerId: owner,
      players: [owner, member].map((id, index) => ({
        id, name: index ? 'Борис' : 'Анна', kind: 'human', coins: 6, influence: 10, ticketsByColor: tickets,
      })),
      privateGoals: {goalsByPlayer: {[viewer]: {
        curatorGoal: {id: viewer === owner ? 'CURATOR-01' : 'CURATOR-02'},
        dealerGoal: {id: viewer === owner ? 'DEALER-01' : 'DEALER-02'},
      }}},
      playerBoards: [owner, member].map(playerId => ({
        playerId, galleristPosition: confirmed && playerId === owner ? 'LOC-ARTISTS_COLONY' : 'LOC-MEDIA_CENTER',
        gallery: {artworkSlots: [null, null, null, null], visitors: []},
        assistants: {assistantOfficeIds: ['assistant-1'], assistantHireQueueIds: ['assistant-2']},
        contract: confirmed && playerId === owner ? {artistId} : null,
        boardReputationTokens: {}, soldArtworkIds: [], boardOrders: {1: emptyOrder, 2: emptyOrder, 3: emptyOrder},
        orderRewardSides: {}, thirdPartitionReputationTokenId: 'REP-001',
      })),
      artistMarket: {slots: [confirmed ? {...artist, isOpen: true, fame: 1} : artist]},
      artistSetup: {slots: [{artistId, availableSignatureTokenIds: ['signature-1'],
        bonus: confirmed ? null : {id: 'bonus-1', reward: 'COINS'}}]},
      artworkMarket: {openArtworksByGenre: {D: null, A: null, S: null, P: null}},
      orderMarket: {visibleOrders: {1: 'ORDER-01', 2: null, 3: null, 4: null}, remainingOrderCount: 12},
      ticketOffice: {ticketsByColor: tickets},
      promotionSupply: {tokenIdsByLevel: {1: [], 2: [], 3: [], 4: [], 5: []}},
      internationalMarket: {marketAssistants: [], marketReputationCells: [], locationReputationTokens: []},
      assistantByLocation: {'LOC-ARTISTS_COLONY': null, 'LOC-MEDIA_CENTER': null,
        'LOC-SALES_OFFICE': null, 'LOC-INTERNATIONAL_MARKET': null},
      plazaVisitors: [], visitorBag: {visitorCount: 20, visitorCountsByType: {W: 6, B: 7, R: 7}}, vestibuleVisitors: [], availableArtworkSales: [], pendingEjectionOpportunity: null,
      pendingStartingReputation: false,
    },
  }
}

enableAutoUnmount(afterEach)
beforeEach(() => {
  transport.invoke.mockReset()
  vi.spyOn(HTMLDialogElement.prototype, 'showModal').mockImplementation(function (this: HTMLDialogElement) {this.open = true})
  vi.spyOn(HTMLDialogElement.prototype, 'close').mockImplementation(function (this: HTMLDialogElement) {this.open = false})
})
afterEach(() => vi.restoreAllMocks())

function mountSession(viewer = owner) {
  const view = readGameView(response(viewer), gameId, viewer)
  expect(view).not.toBeNull()
  return mount(GameSession, {props: {profileId: viewer, initialGame: view!}})
}

it('показывает публичные данные чужого планшета и личные цели только на своём', async () => {
  const initial = response()
  const data = {...initial, projection: {...initial.projection,
    players: initial.projection.players.map(player => player.id === member ? {...player, coins: 23} : player),
    playerBoards: initial.projection.playerBoards.map(board => board.playerId === member ? {
      ...board, boardReputationTokens: {'BOARD-REP-R1-L': 'REP-001'}, boardOrders: {...board.boardOrders,
        1: {orderId: 'ORDER-01', orderStatus: 'unfulfilled', assistant: 'guest-assistant'},
      },
    } : board),
  }}
  transport.invoke.mockResolvedValue({data, error: null})
  const view = mount(GameSession, {props: {profileId: owner, initialGame: readGameView(data, gameId, owner)!}})
  await flushPromises()
  await view.get('button[aria-label="Открыть планшет · Борис"]').trigger('click')
  const tablet = view.get('#player-tablet')
  expect(tablet.attributes('open')).toBeDefined()
  expect(tablet.get('h3').text()).toContain('Борис')
  expect(tablet.attributes('data-seat')).toBe('2')
  expect(tablet.get('.tablet-tickets [title="Монеты"]').text()).toBe('23')
  expect(tablet.get('.tablet-order').text()).toContain('Открыт')
  expect(tablet.find('.tablet-goals').exists()).toBe(false)
  expect(tablet.find('[data-playable="true"]').exists()).toBe(false)
  const reputation = tablet.get('[aria-label="Репутация"]')
  const token = reputation.get('button[title="Влияние"]')
  await token.trigger('click')
  expect(token.attributes('aria-expanded')).toBe('true')
  expect(reputation.get('.tablet-reputation-description').text()).toContain('За каждые полные 3 очка влияния')
  await token.trigger('click')
  expect(reputation.find('.tablet-reputation-description').exists()).toBe(false)

  await tablet.get('.tablet-close').trigger('click')
  await view.get('.game-status button[aria-controls="player-tablet"]').trigger('click')
  expect(tablet.get('h3').text()).toContain('Анна')
  expect(tablet.attributes('data-seat')).toBe('1')
  expect(tablet.get('.tablet-tickets [title="Монеты"]').text()).toBe('6')
  expect(tablet.find('.tablet-goals').exists()).toBe(true)
})

it('открывает выбор действия с поля и сохраняет черновик, когда игрок возвращается к полю', async () => {
  const view = mountSession()
  await flushPromises()
  const dialog = view.get<HTMLDialogElement>('#game-action')
  const location = view.get('button[aria-label="Сообщество художников"]')
  expect(dialog.element.open).toBe(false)
  expect(location.attributes('disabled')).toBeUndefined()
  await location.trigger('click')
  expect(dialog.element.open).toBe(true)
  expect(dialog.attributes('data-action-location')).toBe('LOC-ARTISTS_COLONY')
  expect(dialog.get('.location-action-instruction').text()).toContain('Выберите одно из двух действий')
  expect(dialog.findAll('.location-action-modal-choices button')).toHaveLength(2)
  expect(dialog.findAll('.location-action-modal-choices button[data-playable="true"]')).toHaveLength(1)
  await dialog.get('.location-action-modal-choices button[data-playable="true"]').trigger('click')
  expect(dialog.get('h3').text()).toBe('Открыть художника')
  await dialog.findAll('button').find(button => button.text() === 'К полю')!.trigger('click')
  expect(dialog.element.open).toBe(false)
  const reopen = view.get('.game-status button[aria-controls="game-action"]')
  expect(reopen.text()).toBe('Открыть ход')
  expect(reopen.attributes('data-playable')).toBe('true')
  await reopen.trigger('click')
  expect(dialog.element.open).toBe(true)
  expect(dialog.get('h3').text()).toBe('Открыть художника')
})

it('показывает влияние каждого игрока и все фишки при равном влиянии', () => {
  const data = response()
  const third = '44444444-4444-4444-8444-444444444444'
  data.projection.players.push({...data.projection.players[0]!, id: third, name: 'Вера', influence: 35})
  data.projection.playerBoards.push({...data.projection.playerBoards[0]!, playerId: third})
  const view = mount(GameSession, {props: {profileId: owner, initialGame: readGameView(data, gameId, owner)!}})
  expect(view.get('[aria-label="Влияние игроков"]').findAll('li').map(item => item.text()))
    .toEqual(['Анна · 10', 'Борис · 10', 'Вера · 35'])
  const divisions = view.get('.influence-track').findAll('li')
  expect(divisions[10]!.findAll('.influence-marker').map(marker => marker.attributes('aria-label')))
    .toEqual(['Анна · 10', 'Борис · 10'])
  expect(divisions[35]!.get('.influence-marker').attributes('aria-label')).toBe('Вера · 35')
})

it.each([2, 3])('показывает требования и влияние колонок рынка для %i игроков', playerCount => {
  const data = response()
  if (playerCount === 3) {
    const third = '44444444-4444-4444-8444-444444444444'
    data.projection.players.push({...data.projection.players[0]!, id: third, name: 'Вера'})
    data.projection.playerBoards.push({...data.projection.playerBoards[0]!, playerId: third})
  }
  const initialGame = readGameView(data, gameId, owner)
  expect(initialGame).not.toBeNull()
  const wrapper = mount(GameSession, {props: {profileId: owner, initialGame: initialGame!}})
  const headers = wrapper.get('.market-surface > table').findAll('th[scope="col"]')
  expect(headers.map(header => header.get('.market-column-influence').text())).toEqual(playerCount === 2 ? ['+3', '+1'] : ['+3', '+2', '+1'])
  expect(headers[0]!.get('[title="Любой посетитель"] svg').exists()).toBe(true)
  if (playerCount === 3) {
    expect(headers[1]!.attributes('aria-label')).toContain('инвестор и знаменитость')
    expect(headers[1]!.findAll('.market-visitor-icon').map(icon => icon.attributes('data-color'))).toEqual(['B', 'R'])
  }
  expect(headers.at(-1)!.attributes('aria-label')).toContain('коллекционер и (инвестор или знаменитость)')
  expect(headers.at(-1)!.findAll('.market-visitor-icon').map(icon => icon.attributes('data-color'))).toEqual(['W', 'B', 'R'])
  expect(wrapper.findAll('.market-bid').every(cell => cell.find('svg').exists() && cell.text().length > 0)).toBe(true)
})

it.each([
  ['COINS', 'Монеты', '2 монеты за каждого инвестора'],
  ['INFLUENCE', 'Влияние', '2 влияния за каждую знаменитость'],
  ['FAME-C', 'Известность', '1 известность за каждого коллекционера'],
  ['TICKET-DIFF2', '2 разных билета', 'два билета разных цветов'],
  ['VISITOR-ANY', '1 посетитель', 'посетителя на выбор с площади'],
])('показывает бонус открытия %s на карточке и объясняет его в подробностях', async (reward, label, explanation) => {
  const initial = response()
  const data = {...initial, projection: {...initial.projection, artistSetup: {
    slots: initial.projection.artistSetup.slots.map(slot => ({...slot, bonus: {id: 'bonus-1', reward}})),
  }}}
  transport.invoke.mockResolvedValue({data, error: null})
  const view = mount(GameSession, {props: {profileId: owner, initialGame: readGameView(data, gameId, owner)!}})
  await flushPromises()
  const card = view.get('button.artist-card')
  expect(card.text()).toContain('Синий')
  expect(card.text()).toContain('Рост известности · цена продажи')
  expect(card.get('.artist-opening-bonus svg').exists()).toBe(true)
  expect(card.get('.artist-opening-bonus').text()).toContain('Бонус ·')
  if (reward === 'COINS' || reward === 'INFLUENCE') {
    expect(card.get('.artist-opening-bonus').text()).toContain('+0')
  } else {
    expect(card.get('.artist-opening-bonus').text()).toContain(label)
  }
  await card.trigger('click')
  expect(view.get('.artist-detail-card').text()).toContain(card.get('.artist-name').text())
  expect(view.get('.artist-detail-card').text()).toContain(`Бонус · ${label}`)
  expect(view.get('.artist-detail-card').text()).toContain('Первая покупка · 1 монета')
  expect(view.get('.artist-detail-card').text()).toContain('Доступно подписей')
  expect(view.get('[aria-label="Подробности"]').text()).toContain(explanation)
})

it('показывает фактический прирост влияния от бонуса художника до предела шкалы', async () => {
  const initial = response()
  const data = {...initial, projection: {...initial.projection,
    players: initial.projection.players.map(player => player.id === owner ? {...player, influence: 34} : player),
    playerBoards: initial.projection.playerBoards.map(item => item.playerId === owner
      ? {...item, gallery: {...item.gallery, visitors: [{id: 'visitor-r', type: 'R'}]}} : item),
    artistSetup: {slots: initial.projection.artistSetup.slots.map(slot => ({...slot, bonus: {id: 'bonus-2', reward: 'INFLUENCE'}}))},
  }}
  transport.invoke.mockResolvedValue({data, error: null})
  const view = mount(GameSession, {props: {profileId: owner, initialGame: readGameView(data, gameId, owner)!}})
  await flushPromises()
  expect(view.get('.artist-opening-bonus').text()).toContain('Бонус ·')
  expect(view.get('.artist-opening-bonus').text()).toContain('+1')
  await view.findAll('button').find(item => item.text() === 'Основное действие')!.trigger('click')
  await view.get('button[aria-label="Сообщество художников"][data-playable="true"]').trigger('click')
  await view.get('button[aria-label="Открыть художника"][data-playable="true"]').trigger('click')
  await view.findAll('button').find(item => item.text() === 'Пропустить шаг')!.trigger('click')
  expect(view.get('.closed-artist-preview__bonus').text()).toContain('+1')
  await view.get('button.artist-card[data-playable="true"]').trigger('click')
  await view.get('form').trigger('submit')
  expect(view.get('.artist-resource-confirmation').attributes('aria-label')).toContain('было 34, получите 1, станет 35')
})

it('передаёт уже сохранённый ход автоматически при открытии партии и не отправляет команду повторно', async () => {
  const saved = response(owner, true)
  const handedOff = {...saved, stateVersion: 5, turnSubmitted: false, projection: {...saved.projection, activePlayerId: member}}
  let latest = saved
  transport.invoke.mockImplementation(async (endpoint: string) => {
    if (endpoint === 'submit-action') latest = handedOff
    return {data: latest, error: null}
  })
  const view = mount(GameSession, {props: {profileId: owner, initialGame: readGameView(saved, gameId, owner)!}})
  await flushPromises()
  expect(transport.invoke).toHaveBeenCalledWith('submit-action', {body: expect.objectContaining({
    stateVersion: 4, actions: [{type: 'advanceTurn'}],
  })})
  expect(view.text()).toContain('Ход игрока Борис')
  transport.broadcast({payload: {stateVersion: 6}})
  await flushPromises()
  expect(transport.invoke.mock.calls.filter(([endpoint]) => endpoint === 'submit-action')).toHaveLength(1)
})

it('показывает повтор передачи после отказа сервера и даёт продолжить без повторного подтверждения хода', async () => {
  const saved = response(owner, true)
  const handedOff = {...saved, stateVersion: 5, turnSubmitted: false, projection: {...saved.projection, activePlayerId: member}}
  let latest = saved
  let reject = true
  transport.invoke.mockImplementation(async (endpoint: string) => {
    if (endpoint === 'submit-action') {
      if (reject) return {data: null, error: {context: Response.json({error: 'Передача пока недоступна.'}, {status: 409})}}
      latest = handedOff
    }
    return {data: latest, error: null}
  })
  const view = mount(GameSession, {props: {profileId: owner, initialGame: readGameView(saved, gameId, owner)!}})
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toBe('Передача пока недоступна.')
  expect(transport.invoke.mock.calls.filter(([endpoint]) => endpoint === 'submit-action')).toHaveLength(1)
  reject = false
  await view.findAll('button').find(button => button.text() === 'Повторить передачу хода')!.trigger('click')
  await flushPromises()
  expect(view.text()).toContain('Ход игрока Борис')
  expect(transport.invoke.mock.calls.filter(([endpoint]) => endpoint === 'submit-action')).toHaveLength(2)
})

it('не передаёт ход второй раз, если в журнале этой версии уже есть завершение хода', async () => {
  const saved = response(member, true)
  const data = {...saved, projection: {...saved.projection, activePlayerId: member}, journal: [
    {stateVersion: saved.stateVersion, events: [{type: 'TurnEnded'}, {type: 'TurnStarted'}]},
  ]}
  transport.invoke.mockResolvedValue({data, error: null})
  const view = mount(GameSession, {props: {profileId: member, initialGame: readGameView(data, gameId, member)!}})
  await flushPromises()
  expect(view.text()).toContain('Ваш ход, Борис')
  expect(transport.invoke.mock.calls.some(([endpoint]) => endpoint === 'submit-action')).toBe(false)
})

it('показывает стартовое поле, жетоны и условия награды и подсвечивает свободные локации только выбирающему', async () => {
  const setupView = (viewer: string) => {
    const data = response(viewer)
    return {...data, projection: {...data.projection, phase: 'setup', activePlayerId: null,
      setupStage: 'choosing_starting_locations', currentStartingLocationPlayerId: owner,
      availableStartingLocationIds: ['LOC-ARTISTS_COLONY', 'LOC-SALES_OFFICE'],
      internationalMarket: {...data.projection.internationalMarket, locationReputationTokens: [
        {locationId: 'LOC-ARTISTS_COLONY', tokenId: 'REP-001'},
        {locationId: 'LOC-SALES_OFFICE', tokenId: 'REP-015'},
      ]},
    }}
  }
  const chooser = setupView(owner)
  transport.invoke.mockResolvedValue({data: chooser, error: null})
  const view = mount(GameSession, {props: {profileId: owner, initialGame: readGameView(chooser, gameId, owner)!}})
  await flushPromises()
  expect(view.find('[aria-label="Игровой стол"]').exists()).toBe(true)
  expect(view.get('.setup-callout').text()).toContain('Поставьте галериста')
  expect(view.get('.setup-callout').text()).toContain('Нажмите на одну из свободных стартовых локаций')
  expect(view.findAll('.gallery[data-seat="1"] .artwork-placeholder')).toHaveLength(4)
  expect(view.get('.gallery[data-seat="1"] .artwork-placeholder[data-masterpiece="true"]').text()).toContain('Здесь скоро будет шедевр')
  const colony = view.get('[data-location="LOC-ARTISTS_COLONY"]')
  const target = colony.get('button[aria-label="Поставить галериста: Сообщество художников"]')
  expect(target.text()).toContain('Поставить галериста')
  expect(colony.get('.location-token .reputation-infographic').exists()).toBe(true)
  expect(colony.get('.location-token').text()).not.toContain('За каждые')
  expect(view.find('[data-location="LOC-MEDIA_CENTER"] .gallerist-placement').exists()).toBe(false)
  await colony.get('.location-token').trigger('click')
  expect(view.get('[aria-label="Подробности"]').text()).toContain('За каждые полные 3 очка влияния')
  expect(transport.invoke.mock.calls.some(([endpoint]) => endpoint === 'submit-action')).toBe(false)
  transport.invoke.mockResolvedValueOnce({data: {...chooser, stateVersion: 4, projection: {
    ...chooser.projection, currentStartingLocationPlayerId: member, availableStartingLocationIds: ['LOC-SALES_OFFICE'],
  }}, error: null})
  await target.trigger('click')
  await flushPromises()
  expect(transport.invoke).toHaveBeenCalledWith('submit-action', {body: expect.objectContaining({stateVersion: 3,
    actions: [{type: 'chooseStartingLocation', locationId: 'LOC-ARTISTS_COLONY'}],
  })})

  const waiting = setupView(member)
  transport.invoke.mockResolvedValue({data: waiting, error: null})
  const observer = mount(GameSession, {props: {profileId: member, initialGame: readGameView(waiting, gameId, member)!}})
  await flushPromises()
  expect(observer.findAll('.gallerist-placement')).toHaveLength(0)
  expect(observer.get('.setup-callout').text()).toContain('Ожидаем выбор')
  expect(observer.get('[data-location="LOC-SALES_OFFICE"] .location-token').text()).toContain('Фотографии')
})

it('показывает стартовую репутацию её владельцу, затем передаёт управление выдворенному игроку', async () => {
  const pending = {
    pendingStartingReputation: true,
    pendingEjectionOpportunity: {playerId: member, locationId: 'LOC-SALES_OFFICE'},
  }
  const liveView = (viewer: string, version: number, reputation: boolean, ejection: boolean) => {
    const data = response(viewer, true)
    return {...data, stateVersion: version, turnSubmitted: reputation || ejection,
      turnClock: {playerId: reputation ? owner : member, deadlineAt: Date.now() + 180_000},
      projection: {...data.projection, ...pending, activePlayerId: ejection || reputation ? owner : member, pendingStartingReputation: reputation,
        pendingEjectionOpportunity: ejection ? pending.pendingEjectionOpportunity : null,
        playerBoards: data.projection.playerBoards.map(board => ({...board,
          reputationTokenArtworkIds: reputation && board.playerId === owner ? {'REP-001': 'artwork'} : null,
        })),
      }}
  }
  let viewer = owner
  let version = 3
  let reputation = false
  let ejection = false
  transport.invoke.mockImplementation(async (endpoint: string, options: {body?: {actions: {type: string}[]}}) => {
    if (endpoint === 'submit-action') {
      const action = options.body?.actions[0]?.type
      if (action === 'resolveStartingReputation') reputation = false
      if (action === 'declineEjectionOpportunity') ejection = false
      version++
    }
    return {data: liveView(viewer, version, reputation, ejection), error: null}
  })
  const host = mount(GameSession, {props: {profileId: owner, initialGame: readGameView(liveView(owner, 3, false, false), gameId, owner)!}})
  await flushPromises()
  const hostBroadcast = transport.broadcast
  const tablet = host.get('#player-tablet')
  expect(tablet.attributes('open')).toBeUndefined()
  version = 4
  reputation = true
  ejection = true
  hostBroadcast({payload: {stateVersion: 4}})
  await flushPromises()
  viewer = member
  const guest = mount(GameSession, {props: {profileId: member, initialGame: readGameView(liveView(member, 4, true, true), gameId, member)!}})
  await flushPromises()
  const guestBroadcast = transport.broadcast
  expect(guest.find('form').exists()).toBe(false)
  expect(guest.get('#player-tablet').attributes('open')).toBeUndefined()
  expect(host.get('[aria-label="Таймер хода"]').text()).toContain('Анна')
  viewer = owner
  expect(host.find('.player-summary').exists()).toBe(false)
  expect(tablet.attributes('open')).toBeDefined()
  expect(tablet.get('.tablet-step').text()).toContain('Выберите клетку для стартового жетона репутации')
  expect(tablet.get('.tablet-reputation').findAll('button[data-playable="true"]').length).toBeGreaterThan(0)
  expect(tablet.get('.reputation-token').text()).toContain('За каждые полные 3 очка влияния')
  expect(tablet.get('.reputation-token').text()).toContain('1 монета')
  await tablet.get('.reputation-cell[data-value="BOARD-REP-R2-L"]').trigger('click')
  await flushPromises()
  expect(tablet.attributes('open')).toBeUndefined()
  await host.get('form[aria-label="Стартовая репутация"]').trigger('submit')
  await flushPromises()
  expect(transport.invoke).toHaveBeenCalledWith('submit-action', {body: expect.objectContaining({stateVersion: 4, actions: [
    {type: 'resolveStartingReputation', request: expect.objectContaining({boardCellId: 'BOARD-REP-R2-L'})},
  ]})})
  expect(host.find('form').exists()).toBe(false)
  expect(host.get('[aria-label="Таймер хода"]').text()).toContain('Борис')
  viewer = member
  guestBroadcast({payload: {stateVersion: 5}})
  await flushPromises()
  await guest.findAll('button').find(button => button.text() === 'Пропустить действие выдворения')!.trigger('click')
  await flushPromises()
  expect(transport.invoke).toHaveBeenCalledWith('submit-action', {body: expect.objectContaining({stateVersion: 5,
    actions: [{type: 'declineEjectionOpportunity'}],
  })})
  viewer = owner
  hostBroadcast({payload: {stateVersion: 6}})
  await flushPromises()
  expect(guest.findAll('button').some(button => button.text() === 'Передать ход')).toBe(false)
  expect(host.text()).toContain('Ход игрока Борис')
  expect(guest.text()).toContain('Ваш ход, Борис')
  expect(transport.invoke.mock.calls.filter(([name]) => name === 'submit-action')).toHaveLength(2)
})

it('запрашивает выбор аукциона только у нужного игрока и показывает всех победителей без команд', async () => {
  const data = response(member)
  const auction = {...data, finalAuctionChoice: {playerId: member, artworks: [
    {id: 'WORK-P-01', genre: 'P', coins: 7}, {id: 'WORK-A-01', genre: 'A', coins: 0},
  ]},
    projection: {...data.projection, phase: 'final_scoring', activePlayerId: null, finalScoringStage: 'auction'}}
  const finish = {...data,
    projection: {...auction.projection, phase: 'finished', finalScoringStage: 'complete', winnerIds: [owner, member]},
  }
  transport.invoke.mockResolvedValue({data: auction, error: null})
  const observerData = {...auction, projection: {...auction.projection, privateGoals: response(owner).projection.privateGoals}}
  const observer = mount(GameSession, {props: {profileId: owner, initialGame: readGameView(observerData, gameId, owner)!}})
  expect(observer.text()).toContain('Работу выбирает Борис')
  expect(observer.find('form').exists()).toBe(false)
  const participant = mount(GameSession, {props: {profileId: member, initialGame: readGameView(auction, gameId, member)!}})
  await flushPromises()
  expect(participant.get('fieldset').text()).toContain('«Тень на стене»Фотография · 7 монет')
  expect(participant.get('fieldset').text()).toContain('«Красная линия»Живопись · 0 монет')
  expect(participant.findAll('.auction-preview').map(preview => preview.attributes('style')?.match(/WORK-[ASPD]-\d+\.jpg/)?.[0]))
    .toEqual(['WORK-P-01.jpg', 'WORK-A-01.jpg'])
  await participant.get('input[value="WORK-P-01"]').setValue(true)
  await participant.get('#auction-goal').setValue('dealer')
  await participant.get('form').trigger('submit')
  expect(transport.invoke).toHaveBeenCalledWith('submit-action', {body: expect.objectContaining({actions: [
    {type: 'advanceFinalScoring', choice: {playerId: member, artworkId: 'WORK-P-01', goalType: 'dealer'}},
  ]})})
  const results = mount(GameSession, {props: {profileId: member, initialGame: readGameView(finish, gameId, member)!}})
  expect(results.get('[aria-label="Итоги партии"]').text()).toContain('Победители разделили первое место')
  expect(participant.findAll('button').some(button => button.text() === 'Создать новую комнату')).toBe(false)
  await results.findAll('button').find(button => button.text() === 'Создать новую комнату')!.trigger('click')
  expect(results.emitted('createGame')).toEqual([[]])
  expect(results.get('[aria-label="Итоги партии"]').findAll('li').map(item => item.text())).toEqual([
    'Победитель · Анна · 6 монет', 'Победитель · Борис · 6 монет',
  ])
  expect(results.find('form').exists()).toBe(false)
})

it('показывает фактические начисления по всем этапам и итог каждого игрока', () => {
  const data = response(member)
  const journal = [
    {stateVersion: 10, events: [
      {type: 'CoinsReceived', playerId: owner, coinsReceived: 6},
      {type: 'FinalScoringStarted'},
    ]},
    {stateVersion: 11, events: [
      {type: 'MarketLeadershipScored', playerId: owner, column: 1, coinsAwarded: 6},
      {type: 'MarketLeadershipScored', playerId: owner, column: 3, coinsAwarded: 10},
    ]},
    {stateVersion: 12, events: [{type: 'ReputationTokensScored', playerId: member, coinsAwarded: 4}]},
    {stateVersion: 13, events: [{type: 'ExhibitionScored', playerId: owner, coinsAwarded: 8}]},
    {stateVersion: 14, events: [
      {type: 'ExceptionalArtworkAwarded', playerId: member, artworkId: 'WORK-P-01', goalType: 'dealer'},
      {type: 'CoinsReceived', playerId: member, coinsReceived: 7},
      {type: 'AuctionResolved', playerIds: [member]},
    ]},
    {stateVersion: 15, events: [{type: 'CuratorCardScored', playerId: owner, coinsAwarded: 5}]},
    {stateVersion: 16, events: [{type: 'DealerCardScored', playerId: member, coinsAwarded: 3}]},
    {stateVersion: 17, events: [{type: 'InfluenceScored', playerId: owner, coinsAwarded: 2}]},
    {stateVersion: 18, events: [{type: 'FinalScoringCompleted', winnerIds: [owner]}]},
  ]
  const finish = {...data, stateVersion: 18, journal,
    projection: {...data.projection, phase: 'finished', activePlayerId: null, winnerIds: [owner],
      players: data.projection.players.map(player => ({...player, coins: player.id === owner ? 37 : 20})),
    },
  }
  const results = mount(GameSession, {props: {profileId: member, initialGame: readGameView(finish, gameId, member)!}})
  const table = results.get('table[aria-label="Начисления по этапам"]')
  expect(table.get('thead').text()).toContain('АннаПобедитель')
  expect(table.findAll('tbody tr, tfoot tr').map(row => row.findAll('th, td').map(cell => cell.text()))).toEqual([
    ['До финального подсчёта', '6 монет', '6 монет'],
    ['Лидерство на международном рынке', '16 монет', '0 монет'],
    ['Жетоны репутации', '0 монет', '4 монеты'],
    ['Выставленные работы', '8 монет', '0 монет'],
    ['Аукцион', '0 монет', '7 монет'],
    ['Цели куратора', '5 монет', '0 монет'],
    ['Цели дилера', '0 монет', '3 монеты'],
    ['Итоговое влияние', '2 монеты', '0 монет'],
    ['Всего', '37 монет', '20 монет'],
  ])
})

it.each([
  ['ending_current_round', 'Завершение раунда'],
  ['final_round', 'Финальный раунд'],
])('сохраняет доступ к ходу в фазе %s и показывает подтверждённые условия конца', (phase, label) => {
  const initial = response(owner)
  const data = {...initial, projection: {...initial.projection, phase, round: 2,
    ticketOfficeEmptyReached: true, visitorBagEmptyReached: true, twoSuperstarsReached: false,
  }}
  transport.invoke.mockResolvedValue({data, error: null})
  const player = mount(GameSession, {props: {profileId: owner, initialGame: readGameView(data, gameId, owner)!}})
  expect(player.text()).toContain(`${label} · Раунд 2`)
  expect(player.text()).toContain('Касса билетов опустела · Достигнуто')
  expect(player.text()).toContain('Два художника стали суперзвёздами · В ожидании')
  expect(player.find('form.turn-draft').exists()).toBe(true)
})

it('показывает личный планшет, оставляет черновик локальным и синхронизирует подтверждённый журнал', async () => {
  let viewer = owner
  let confirmed = false
  const withHandoff = (viewerId: string) => {
    const data = response(viewerId, true)
    return {...data, turnSubmitted: false, projection: {...data.projection, activePlayerId: member}}
  }
  transport.invoke.mockImplementation(async (endpoint: string) => {
    if (endpoint === 'submit-action') {
      confirmed = true
      return {data: withHandoff(owner), error: null}
    }
    return {data: confirmed ? withHandoff(viewer) : response(viewer), error: null}
  })
  const active = mountSession()
  await flushPromises()
  const activeBroadcast = transport.broadcast
  viewer = member
  const observer = mountSession(member)
  await flushPromises()
  const observerBroadcast = transport.broadcast
  viewer = owner
  const button = (label: string) => active.findAll('button').find(item => item.text() === label)!
  expect(active.text()).toContain('Ваш ход, Анна')
  expect(observer.text()).toContain('Ход игрока Анна')
  expect(observer.get('[aria-label="Куратор"]').text()).toContain('Скульптуры ×2')
  expect(observer.get('[aria-label="Куратор"]').text()).not.toContain('Фотографии ×2')
  expect(active.get('[aria-label="Куратор"]').text()).toContain('Фотографии ×2')
  expect(active.get('[aria-label="Арт-дилер"]').text()).toContain('Скульптуры ×2')
  expect(observer.find('form').exists()).toBe(false)
  const calls = transport.invoke.mock.calls.length
  expect(active.get<HTMLDialogElement>('#game-action').element.open).toBe(false)
  expect(active.find('select').exists()).toBe(false)
  await button('Основное действие').trigger('click')
  expect(active.get('button[aria-label="Медиацентр"]').attributes('disabled')).toBeDefined()
  await active.get('button[aria-label="Сообщество художников"][data-playable="true"]').trigger('click')
  await active.get('button[aria-label="Открыть художника"][data-playable="true"]').trigger('click')
  expect(active.get('[data-choice="leave-assistant"] legend').text()).toContain('Медиацентр')
  expect(active.get('[data-choice="leave-assistant"] .turn-choice-option .dialog-assistant-icon').exists()).toBe(true)
  await button('Пропустить шаг').trigger('click')
  expect(active.get('#game-action').attributes('data-closed-artist-choice')).toBe('true')
  expect(active.get('[data-choice="artist"] .closed-artist-preview .board-icon').exists()).toBe(true)
  expect(active.get('[data-choice="artist"] .closed-artist-preview').text()).toContain('Лайки на старте · 0')
  expect(active.get('[data-choice="artist"] .closed-artist-preview').text()).toContain('Первая покупка · 1 монета')
  expect(active.get('[data-choice="artist"] .closed-artist-preview__progress').text()).toContain('от 2')
  expect(active.get('[data-choice="artist"] .closed-artist-preview__progress').text()).toContain('5')
  expect(active.get('button.artist-card[data-playable="true"]').text()).toContain('Эмиль Валь')
  expect(active.get('button.artist-card[data-playable="true"] .artist-opening-bonus').text()).toContain('+0')
  expect(active.get('button.artist-card[data-playable="true"] .artist-opening-bonus svg').exists()).toBe(true)
  await active.get('button.artist-card[data-playable="true"]').trigger('click')
  await active.get('button[aria-label="Цифровая работа · Влияние"]').trigger('click')
  const details = active.get('[aria-label="Подробности"]')
  expect(details.text()).toContain('Лицевая награда · Влияние')
  expect(details.text()).toContain('2 влияния за каждую знаменитость в вашей галерее + 1 влияние за каждого коллекционера')
  expect(details.text()).toContain('2 монеты за каждого инвестора в вашей галерее + 1 монета за каждого коллекционера')
  await button('Вернуться к ходу').trigger('click')
  expect(button('Подтвердить ход').attributes('disabled')).toBeUndefined()
  await button('Отменить шаг').trigger('click')
  expect(button('Подтвердить ход').attributes('disabled')).toBeDefined()
  await active.get('button.artist-card[data-playable="true"]').trigger('click')
  await active.get('form').trigger('submit')
  expect(active.get('.artist-resource-confirmation').attributes('aria-label')).toContain('было 6, получите 0, станет 6')
  expect(active.get('.artist-resource-confirmation').findAll('svg')).toHaveLength(2)
  await button('Вернуться к черновику').trigger('click')
  expect(transport.invoke).toHaveBeenCalledTimes(calls)
  await active.get('form').trigger('submit')
  await button('Отправить ход').trigger('click')
  await flushPromises()
  expect(transport.invoke).toHaveBeenCalledWith('submit-action', {body: expect.objectContaining({
    gameId, stateVersion: 3, clientTurnId: expect.any(String),
    actions: [expect.objectContaining({type: 'perform_turn', playerId: owner,
      movement: expect.objectContaining({locationId: 'LOC-ARTISTS_COLONY'}),
      locationAction: expect.objectContaining({openArtist: expect.objectContaining({artistId})})})],
  })})
  expect(active.text()).toContain('Ход игрока Борис')
  expect(active.get('button.artist-card').text()).not.toContain('Бонус')
  expect(active.findAll('button').some(item => item.text() === 'Передать ход')).toBe(false)
  expect(active.find('form').exists()).toBe(false)
  viewer = member
  observerBroadcast({payload: {stateVersion: 4}})
  await flushPromises()
  await observer.findAll('button').find(item => item.text() === 'Журнал')!.trigger('click')
  expect(observer.get('.game-journal').text()).toContain('Художник открыт')
  expect(observer.text()).toContain('версия 4')
  viewer = owner
  activeBroadcast({payload: {stateVersion: 4}})
  await flushPromises()
})

it('показывает формулу выбранной стороны выполненного заказа в планшете', async () => {
  const initial = response()
  const data = {...initial, projection: {...initial.projection, playerBoards: initial.projection.playerBoards.map(board => {
    if (board.playerId !== owner) return board
    return {...board, boardOrders: {...board.boardOrders,
      1: {orderId: 'ORDER-05', orderStatus: 'completed', assistant: 'assistant-1'},
    }, orderRewardSides: {1: 'coins'}}
  })}}
  transport.invoke.mockResolvedValue({data, error: null})
  const view = mount(GameSession, {props: {profileId: owner, initialGame: readGameView(data, gameId, owner)!}})
  await flushPromises()
  await view.get('.game-status button[aria-controls="player-tablet"]').trigger('click')
  expect(view.get('.tablet-order').text()).toContain('Картина · Инвестор или знаменитость')
  expect(view.get('.tablet-order').text()).not.toContain('За размещение')
  const details = view.get('.tablet-order-description')
  expect(details.get('.order-rewards__genre use').attributes('href')).toContain('#order-painting')
  expect(details.get('.order-rewards__meaning use').attributes('href')).toContain('#order-coins')
  expect(details.text()).toContain('Награда оборота')
  expect(details.text()).toContain('2 монеты за каждого инвестора в вашей галерее + 1 монета за каждого коллекционера')
  expect(details.text()).toContain('Награда этой стороны уже получена')
  expect(details.text()).not.toContain('2 влияния')
})

it('показывает жанры заказов и проданных работ, а также цены выставленных работ', async () => {
  const initial = response()
  const data = {...initial, projection: {...initial.projection,
    orderMarket: {...initial.projection.orderMarket, visibleOrders: {1: 'ORDER-05', 2: 'ORDER-08', 3: null, 4: null}},
    playerBoards: initial.projection.playerBoards.map(board => board.playerId !== owner ? board : {
      ...board,
      soldArtworkIds: ['WORK-P-01', 'WORK-D-01'],
      gallery: {...board.gallery, artworkSlots: [
        {artworkId: 'WORK-A-01', artistId: 'ART-A-RED-7', saleValue: 5, isMasterpiece: false},
        {artworkId: 'WORK-S-01', artistId: 'ART-S-BLUE-3', saleValue: 8, isMasterpiece: false},
        {artworkId: 'WORK-P-02', artistId: 'ART-P-BLUE-1', saleValue: 6, isMasterpiece: false},
        {artworkId: 'WORK-D-02', artistId: 'ART-D-BLUE-1', saleValue: 7, isMasterpiece: false},
      ]},
    }),
  }}
  transport.invoke.mockResolvedValue({data, error: null})
  const view = mount(GameSession, {props: {profileId: owner, initialGame: readGameView(data, gameId, owner)!}})
  await flushPromises()
  const genres = ['Картина', 'Скульптура']
  expect(view.findAll('.order-card .order-genre').map(genre => genre.text())).toEqual(genres)
  expect(view.findAll('.gallery-room .artwork-tile-genre').map(label => label.text()))
    .toEqual([...genres, 'Фотография', 'Цифровая работа'])
  const plaque = view.get('.gallery-room .artwork-tile-caption')
  expect(plaque.text()).toContain('Нора Берг')
  expect(plaque.get('.artwork-tile-category[data-category="red"]').text()).toBe('Красный')
  expect(view.get('.gallery-room .artwork-tile-category[data-category="blue"]').text()).toBe('Синий')
  expect(view.findAll('.gallery-room .artwork-preview').map(preview => preview.attributes('data-genre')))
    .toEqual(['A', 'S', 'P', 'D'])
  expect(view.findAll('.gallery-room .artwork-preview').map(preview => preview.attributes('style')?.match(/WORK-[ASPD]-\d+\.jpg/)?.[0]))
    .toEqual(['WORK-A-01.jpg', 'WORK-S-01.jpg', 'WORK-P-02.jpg', 'WORK-D-02.jpg'])
  const prices = ['5 монет', '8 монет', '6 монет', '7 монет']
  expect(view.findAll('.gallery-room .artwork-tile-price').map(label => label.text())).toEqual(prices)
  await view.get('.game-status button[aria-controls="player-tablet"]').trigger('click')
  expect(view.get('.tablet-gallery').text()).toContain('«Красная линия»Картина')
  expect(view.get('.tablet-gallery .tablet-art').attributes('style')).toContain('WORK-A-01.jpg')
  const tabletPlaque = view.get('.tablet-artwork-plaque')
  expect(tabletPlaque.text()).toContain('Нора Берг')
  expect(tabletPlaque.get('.artwork-tile-category[data-category="red"]').text()).toBe('Красный')
  expect(view.get('.tablet-gallery').text()).toContain('«Фигура в тени»Скульптура')
  expect(view.findAll('.tablet-gallery .tablet-artwork-price').map(label => label.text()))
    .toEqual(prices.map(price => `Цена продажи · ${price}`))
  expect(view.findAll('[aria-label="Проданные работы"] li').map(item => item.text()))
    .toEqual(['«Тень на стене»Фотография', '«Сигналы в ночи»Цифровое искусство'])
})

it('требует выбрать тип посетителя из мешочка перед подтверждением хода', async () => {
  const initial = response()
  const data = {...initial, projection: {...initial.projection,
    visitorBag: {visitorCount: 13, visitorCountsByType: {W: 6, B: 0, R: 7}},
    plazaVisitors: [{id: 'plaza-investor', type: 'B'}],
    playerBoards: initial.projection.playerBoards.map(board => board.playerId === owner ? {
      ...board, boardOrders: {...board.boardOrders,
        1: {orderId: 'ORDER-06', orderStatus: 'unfulfilled', assistant: null},
      },
    } : board),
  }}
  transport.invoke.mockResolvedValue({data, error: null})
  const view = mount(GameSession, {props: {profileId: owner, initialGame: readGameView(data, gameId, owner)!}})
  await flushPromises()
  const button = (label: string) => view.findAll('button').find(item => item.text() === label)!
  await button('Основное действие').trigger('click')
  await view.get('button[aria-label="Сообщество художников"][data-playable="true"]').trigger('click')
  expect(view.get('[data-location="LOC-ARTISTS_COLONY"] .location-action-choice[aria-label="Открыть художника"]').text()).toContain('Открыть художника')
  await view.get('button[aria-label="Открыть художника"][data-playable="true"]').trigger('click')
  await button('Пропустить шаг').trigger('click')
  await view.get('button.artist-card[data-playable="true"]').trigger('click')
  await view.get('.location-grid .board-management-choice[data-playable="true"]').trigger('click')
  await button('Получить награду заказа').trigger('click')
  const rewardOrder = view.get('[aria-label="Выбор карты заказа"] .tablet-choice-card[data-value="1"]')
  expect(rewardOrder.text()).toContain('Посетитель из мешочка')
  expect(rewardOrder.text()).toContain('Переместите из мешочка в свою галерею')
  expect(rewardOrder.get('.order-rewards__genre use').attributes('href')).toContain('#order-photo')
  await rewardOrder.trigger('click')
  await view.get('[data-choice="reward-assistant"] button[data-value="assistant-1"]').trigger('click')

  const choice = view.get('[data-choice="management-reward-visitor-type"]')
  expect(choice.get('legend').text()).toBe('Выберите посетителя из мешочка')
  expect(choice.findAll('button').map(option => option.attributes('aria-label'))).toEqual(['Знаменитость', 'Коллекционер'])
  expect(choice.findAll('.choice-visitor-icon .board-icon')).toHaveLength(2)
  expect(button('Подтвердить ход').attributes('disabled')).toBeDefined()
  expect(transport.invoke.mock.calls.some(([endpoint]) => endpoint === 'submit-action')).toBe(false)
  await choice.get('button[data-value="R"]').trigger('click')
  await view.get('.turn-draft').trigger('submit')
  expect(view.get('.turn-confirmation').text()).toContain('Из мешочка в галерею · Знаменитость')
  await button('Отправить ход').trigger('click')
  expect(transport.invoke).toHaveBeenCalledWith('submit-action', {body: expect.objectContaining({
    actions: [expect.objectContaining({management: expect.objectContaining({command: {
      category: 'management_action',
      orderCardReward: expect.objectContaining({orderSlot: 1, choices: expect.objectContaining({visitorType: 'R'})}),
    }})})],
  })})
})

it('показывает новые карты только после подтверждения раскрытия и позволяет выбрать их после восстановления', async () => {
  const initial = response()
  const revealed = {...initial, stateVersion: 4, orderReveal: {allowsManagement: true}, projection: {
    ...initial.projection, orderMarket: {...initial.projection.orderMarket,
      visibleOrders: {...initial.projection.orderMarket.visibleOrders, 1: 'ORDER-02'}},
  }}
  const settledView = response(owner, true)
  const settled = {...settledView, stateVersion: 5, turnSubmitted: false, projection: {...settledView.projection, activePlayerId: member}}
  let latest: unknown = initial
  transport.invoke.mockImplementation(async (endpoint: string, request?: {body: {actions: {type: string}[]}}) => {
    if (endpoint === 'submit-action') {
      latest = request?.body.actions[0]?.type === 'revealOrders' ? revealed : settled
    }
    return {data: latest, error: null}
  })
  const wrapper = mountSession()
  const button = (label: string) => wrapper.findAll('button').find(item => item.text() === label)!
  await flushPromises()
  await button('Основное действие').trigger('click')
  await wrapper.get('button[aria-label="Отдел продаж"][data-playable="true"]').trigger('click')
  await wrapper.get('button[aria-label="Получить заказ"][data-playable="true"]').trigger('click')
  await button('Пропустить шаг').trigger('click')
  expect(wrapper.get('.order-selection__grid').text()).toContain('Лицевая награда')
  expect(wrapper.get('.order-selection__grid .order-rewards__genre use').attributes('href')).toContain('#order-digital')
  await wrapper.get('[data-order-action="refresh"]').trigger('click')
  await wrapper.get('form').trigger('submit')
  expect(wrapper.find('button[aria-label="Фотография · Новый заказ"]').exists()).toBe(false)
  expect(transport.invoke.mock.calls.filter(([endpoint]) => endpoint === 'submit-action')).toHaveLength(0)
  await button('Открыть карты').trigger('click')
  await flushPromises()
  const revealedCard = wrapper.get('button[aria-label="Фотография · Новый заказ"]')
  expect(revealedCard.get('.order-genre').text()).toBe('Фотография')
  expect(revealedCard.get('.order-reward').text()).toBe('Новый заказ')
  expect(revealedCard.findAll('svg')).toHaveLength(2)
  expect(revealedCard.attributes('title')).toBe('Фотография · Новый заказ')
  const ordersBar = wrapper.get('[aria-label="Открытые заказы, касса и мешочек"]')
  expect(ordersBar.text()).not.toContain('ORDER-')
  expect(ordersBar.text()).toContain('Мешочек · 20')
  expect(ordersBar.text()).toContain('Коллекционер 6')
  expect(ordersBar.text()).toContain('Инвестор 7')
  expect(ordersBar.text()).toContain('Знаменитость 7')
  expect(wrapper.text()).toContain('Новые заказы открыты')
  expect(wrapper.findAll('button').some(item => item.text() === 'Открыть новые заказы')).toBe(false)
  expect(wrapper.find('[data-order-action="decline"]').exists()).toBe(true)
  expect(wrapper.get('.order-selection__grid').text()).toContain('Фотография')
  wrapper.unmount()

  const restored = mount(GameSession, {props: {
    profileId: owner, initialGame: readGameView(revealed, gameId, owner)!,
  }})
  await flushPromises()
  await restored.get('button[aria-label="Выбрать заказ · Фотография · Новый заказ"]').trigger('click')
  expect(restored.findAll('[data-choice$="order-slot"] .turn-choice-option').map(button => button.text()))
    .toEqual(['1 · Коричневый билет', '2 · Розовый билет', '3 · Билет любого цвета'])
  await restored.get('.game-status button[aria-controls="player-tablet"]').trigger('click')
  const cells = restored.findAll('#player-tablet .tablet-order')
  const placementIcons = cells.map(cell => cell.get('.tablet-order-placement'))
  expect(placementIcons.map(icon => icon.attributes('data-color'))).toEqual(['B', 'R', 'any'])
  expect(placementIcons.map(icon => icon.attributes('title')))
    .toEqual(['За размещение · Коричневый билет', 'За размещение · Розовый билет', 'За размещение · Билет любого цвета'])
  expect(placementIcons.map(icon => icon.text())).toEqual(['Коричневый билет', 'Розовый билет', 'Билет любого цвета'])
  expect(placementIcons.every(icon => icon.get('use').attributes('href')?.endsWith('#hire-ticket'))).toBe(true)
  expect(restored.findAll('.tablet-queue .tablet-reward-icon[data-color]').map(icon => [icon.attributes('data-color'), icon.attributes('title')]))
    .toEqual([['B', 'Награда за наём · Коричневый билет'], ['R', 'Награда за наём · Розовый билет'], ['any', 'Награда за наём · Билет любого цвета']])
  await cells[0]!.trigger('click')
  await restored.get('form').trigger('submit')
  await restored.findAll('button').find(item => item.text() === 'Отправить ход')!.trigger('click')
  await flushPromises()
  expect(transport.invoke).toHaveBeenCalledWith('submit-action', {body: expect.objectContaining({
    stateVersion: 4,
    actions: [expect.objectContaining({type: 'finishOrderReveal',
      orderAction: expect.objectContaining({typeAction: 'ACCEPT_ORDER', orderId: 'ORDER-02', orderSlot: 1})})],
  })})
  expect(restored.text()).toContain('Ход игрока Борис')
})

it('после раскрытия заказов выбирает оставленного помощника с локации', async () => {
  const initial = response()
  const revealed = {...initial, stateVersion: 4, orderReveal: {allowsManagement: true, movement: {assistantId: 'assistant-1'}},
    projection: {...initial.projection, playerBoards: initial.projection.playerBoards.map(board => board.playerId === owner
      ? {...board, boardOrders: {...board.boardOrders, 1: {orderId: 'ORDER-16', orderStatus: 'unfulfilled', assistant: null}}}
      : board)},
  }
  transport.invoke.mockResolvedValue({data: revealed, error: null})
  const view = mount(GameSession, {props: {profileId: owner, initialGame: readGameView(revealed, gameId, owner)!}})
  await flushPromises()
  const button = (label: string) => view.findAll('button').find(item => item.text() === label)!
  await view.get('[data-order-action="decline"]').trigger('click')
  await button('Управление').trigger('click')
  await button('После действия локации').trigger('click')
  await button('Получить награду заказа').trigger('click')
  await view.get('[aria-label="Выбор карты заказа"] .tablet-choice-card[data-value="1"]').trigger('click')
  const assistant = view.get('[data-choice="reward-assistant"] button[data-value="assistant-1"]')
  expect(assistant.text()).toBe('Ассистент с локации «Медиацентр»')
  expect(assistant.find('.dialog-assistant-icon').exists()).toBe(true)
  await assistant.trigger('click')
  await view.get('[data-choice="management-reward-visitor-type"] button[data-value="B"]').trigger('click')
  await view.get('form').trigger('submit')
  await button('Отправить ход').trigger('click')
  expect(transport.invoke).toHaveBeenCalledWith('submit-action', {body: expect.objectContaining({actions: [
    expect.objectContaining({type: 'finishOrderReveal', management: expect.objectContaining({command: {
      category: 'management_action',
      orderCardReward: expect.objectContaining({assistantId: 'assistant-1', assistantSource: 'location'}),
    }})}),
  ]})})
})

it.each([
  {genre: 'D', purchaseType: 'contract', sharedWork: false},
  {genre: 'P', purchaseType: 'regular', sharedWork: false},
  {genre: 'D', purchaseType: 'contract', sharedWork: true},
  {genre: 'D', purchaseType: 'regular', sharedWork: true},
])('предлагает покупку $purchaseType при действующем контракте (общая работа: $sharedWork)', async ({genre, purchaseType, sharedWork}) => {
  const initial = response()
  const otherArtistId = sharedWork ? 'ART-D-BLUE-4' : 'ART-P-BLUE-1'
  const projected = {...initial, projection: {
    ...initial.projection,
    playerBoards: initial.projection.playerBoards.map(board => board.playerId === owner ? {...board, contract: {artistId}} : board),
    artistMarket: {slots: [
      {...artist, isOpen: true, fame: 1},
      {...artist, artistId: otherArtistId, genre: sharedWork ? 'D' : 'P', isOpen: true, fame: 4},
    ]},
    artistSetup: {slots: [
      {artistId, availableSignatureTokenIds: [], bonus: null},
      {artistId: otherArtistId, availableSignatureTokenIds: ['signature-2'], bonus: null},
    ]},
    artworkMarket: {openArtworksByGenre: {...initial.projection.artworkMarket.openArtworksByGenre,
      D: {artwork: {id: 'WORK-D-05'}, visitors: []},
      P: {artwork: {id: 'WORK-P-01'}, visitors: []},
    }},
  }}
  transport.invoke.mockResolvedValue({data: projected, error: null})
  const view = mount(GameSession, {props: {profileId: owner, initialGame: readGameView(projected, gameId, owner)!}})
  await flushPromises()
  const button = (label: string) => view.findAll('button').find(item => item.text() === label)!
  await button('Основное действие').trigger('click')
  await view.get('button[aria-label="Сообщество художников"][data-playable="true"]').trigger('click')
  await view.get('button[aria-label="Купить работу"][data-playable="true"]').trigger('click')
  await button('Пропустить шаг').trigger('click')
  const purchaseOptions = view.get('[data-choice="artist"]').findAll('button')
  expect(purchaseOptions.map(option => option.attributes('data-value'))).toEqual([artistId, otherArtistId])
  expect(purchaseOptions[0]!.text()).toContain(`По контракту · ${artistLabel(artistId)}`)
  expect(purchaseOptions[1]!.text()).toContain(`Обычная покупка · ${artistLabel(otherArtistId)}`)
  const works = view.findAll('button.artwork-card[data-playable="true"]')
  expect(works.map(work => work.get('[data-genre]').attributes('data-genre')).sort()).toEqual(sharedWork ? ['D'] : ['D', 'P'])
  if (!sharedWork && purchaseType === 'regular') await purchaseOptions[1]!.trigger('click')
  else await works.find(work => work.find(`[data-genre="${genre}"]`).exists())!.trigger('click')
  if (sharedWork) {
    const artists = view.get('.card-details').findAll('button').filter(choice => choice.text() !== 'Вернуться к ходу')
    expect(artists.map(choice => choice.text())).toEqual([artistLabel(artistId), artistLabel(otherArtistId)])
    const chosenArtist = purchaseType === 'contract' ? artistId : otherArtistId
    await artists.find(choice => choice.text() === artistLabel(chosenArtist))!.trigger('click')
  }
  expect(view.get('[data-choice="purchase-type"]').findAll('button').map(option => option.attributes('data-value')))
    .toEqual([purchaseType])
})

it('разрешает выбрать посетителя с покупаемой работы только после действия локации', async () => {
  const initial = response()
  const projected = {...initial, availableMarketColumns: [], projection: {
    ...initial.projection, artistMarket: {slots: [{...artist, isOpen: true, fame: 1}]},
    artworkMarket: {openArtworksByGenre: {...initial.projection.artworkMarket.openArtworksByGenre,
      D: {artwork: {id: 'WORK-D-05'}, visitors: [{id: 'visitor-work', type: 'B'}]}}},
  }}
  transport.invoke.mockResolvedValue({data: projected, error: null})
  const active = mount(GameSession, {props: {profileId: owner, initialGame: readGameView(projected, gameId, owner)!}})
  await flushPromises()
  const button = (label: string) => active.findAll('button').find(item => item.text() === label)!
  await button('Основное действие').trigger('click')
  expect(active.get('button[aria-label="Международный рынок"]').attributes('data-playable')).toBe('false')
  await active.get('button[aria-label="Сообщество художников"][data-playable="true"]').trigger('click')
  expect(active.get('button[aria-label="Открыть художника"]').attributes('disabled')).toBeDefined()
  await active.get('button[aria-label="Купить работу"][data-playable="true"]').trigger('click')
  await button('Пропустить шаг').trigger('click')
  const work = active.get('button.artwork-card[data-playable="true"]')
  expect(work.text()).toContain('Тихая геометрия')
  const purchaseOption = active.get('#game-action[open] [data-choice="artist"]')
  expect(purchaseOption.text()).toContain('Тихая геометрия')
  expect(purchaseOption.text()).toContain('Инвестор×1')
  expect(purchaseOption.text()).toContain('1 → 1+0')
  await work.trigger('click')
  await active.get('[data-choice="purchase-type"] button[data-value="regular"]').trigger('click')
  expect(active.get('#game-action[open] [data-choice="target-influence"]').text()).toContain('Цена покупки')
  expect(active.find('[data-choice="target-influence"] button[data-value="10"]').exists()).toBe(false)
  expect(active.find('[data-choice="target-influence"] button[data-value="9"]').exists()).toBe(false)
  await active.get('[data-choice="target-influence"] button[data-value=""]').trigger('click')
  await button('Управление').trigger('click')
  expect(button('До действия локации').attributes('disabled')).toBeDefined()
  expect(active.find('button[data-visitor="visitor-work"]').exists()).toBe(false)
  await button('После действия локации').trigger('click')
  await button('Переместить посетителей').trigger('click')
  expect(active.get('.visitor-mini-zone[data-zone="own-vestibule"]').text()).toContain('Ваш вестибюль')
  expect(active.get(`.visitor-mini-zone[data-zone="${member}"]`).text()).toContain('Вестибюль · Борис')
  const move = active.get('.visitor-mini-zone[data-zone="plaza"] button[data-visitor="visitor-work"]')
  expect(move.get('use').attributes('href')).toContain('#investor')
  await move.trigger('click')
  expect(active.find('.visitor-mini-zone[data-zone="plaza"] button[data-visitor="visitor-work"]').exists()).toBe(false)
  expect(active.get('.visitor-mini-zone[data-zone="own-vestibule"] button[data-visitor="visitor-work"]').exists()).toBe(true)
  expect(active.find('.plaza button[data-visitor="visitor-work"]').exists()).toBe(false)
  expect(active.find('.vestibule button[data-visitor="visitor-work"]').exists()).toBe(true)
  await active.get('form').trigger('submit')
  await button('Отправить ход').trigger('click')
  expect(transport.invoke).toHaveBeenCalledWith('submit-action', {body: expect.objectContaining({
    actions: [expect.objectContaining({type: 'perform_turn', management: {
      timing: 'after_location', command: {
        category: 'management_action', visitorMovementSteps: [{visitorId: 'visitor-work', destination: 'vestibule'}],
      },
    }})],
  })})
})

it('показывает контрактную цену и уточняет билеты и известность по мере выбора покупки', async () => {
  const initial = response()
  const data = {...initial, projection: {...initial.projection,
    artistMarket: {slots: [{...artist, isOpen: true, fame: 4}]},
    playerBoards: initial.projection.playerBoards.map(board => board.playerId === owner ? {
      ...board, contract: {artistId}, gallery: {...board.gallery, visitors: [{id: 'collector', type: 'W'}]},
    } : board),
    artworkMarket: {openArtworksByGenre: {...initial.projection.artworkMarket.openArtworksByGenre,
      D: {artwork: {id: 'WORK-D-04'}, visitors: [{id: 'celebrity', type: 'R'}]}}},
    ticketOffice: {ticketsByColor: {B: 1, W: 1, R: 0}},
    ticketDiscard: {B: 0, W: 0, R: 1},
  }}
  const view = mount(GameSession, {props: {profileId: owner, initialGame: readGameView(data, gameId, owner)!}})
  await flushPromises()
  await view.get('button[aria-label="Сообщество художников"][data-playable="true"]').trigger('click')
  const dialog = view.get('#game-action[open]')
  await dialog.get('.location-action-modal-choices button[data-playable="true"]').trigger('click')
  await dialog.get('[data-choice="leave-assistant"] button[data-value=""]').trigger('click')
  const option = dialog.get(`[data-choice="artist"] button[data-value="${artistId}"]`)
  expect(option.text()).toContain('1контракт')
  expect(option.text()).toContain('Розовый билет и ещё один на выбор')
  expect(option.text()).toContain('Знаменитость×1')
  expect(option.text()).toContain('4 → 6+2')
  await option.trigger('click')
  const summary = dialog.get('.purchase-selection .purchase-summary')
  await dialog.get('[data-choice="purchase-type"] button[data-value="contract"]').trigger('click')
  await dialog.get('[data-choice="target-influence"] button[data-value=""]').trigger('click')
  await dialog.get('[data-choice="fame-influence"] button[data-value="5"]').trigger('click')
  expect(summary.text()).toContain('4 → 7+3')
  expect(summary.text()).toContain('продажа')
  expect(summary.find('.purchase-author strong').text()).toBe(artistName(artistId))
  expect(dialog.get('[data-choice="ticket-1"] button[data-value="W"] .dialog-ticket-icon').attributes('data-color')).toBe('W')
  expect(dialog.get('[data-choice="ticket-1"] button[data-value="W"] .dialog-ticket-icon use').attributes('href')).toContain('#hire-ticket')
  expect(dialog.get('[data-choice="ticket-1"] button[data-value="W"]').attributes('aria-label')).toContain('Белый')
  expect(dialog.get('[data-choice="ticket-1"] button[data-value="W"]').text()).toBe('')
  await dialog.get('[data-choice="ticket-1"] button[data-value="W"]').trigger('click')
  await dialog.get('[data-choice="replace-R"] button[data-value="B"]').trigger('click')
  expect(summary.text()).toContain('Розовый×1')
  expect(summary.text()).toContain('Белый×1')
  expect(summary.text()).not.toContain('Коричневый×1')
})

it('позволяет назначить на новый заказ помощника с заменённой карты при пустом офисе', async () => {
  const initial = response()
  const data = {...initial, projection: {...initial.projection,
    playerBoards: initial.projection.playerBoards.map(board => board.playerId === owner ? {
      ...board, assistants: {...board.assistants, assistantOfficeIds: []},
      boardOrders: {...board.boardOrders, 1: {orderId: 'ORDER-03', orderStatus: 'completed', assistant: 'assistant-1'}},
    } : board),
  }}
  transport.invoke.mockResolvedValue({data, error: null})
  const view = mount(GameSession, {props: {profileId: owner, initialGame: readGameView(data, gameId, owner)!}})
  await flushPromises()
  const button = (label: string) => view.findAll('button').find(item => item.text() === label)!
  await button('Основное действие').trigger('click')
  await view.get('button[aria-label="Отдел продаж"][data-playable="true"]').trigger('click')
  await view.get('button[aria-label="Получить заказ"][data-playable="true"]').trigger('click')
  await view.get('.order-selection__card').trigger('click')
  await view.get('.turn-choice-option[data-value="1"]').trigger('click')
  await button('Управление').trigger('click')
  await button('После действия локации').trigger('click')
  await button('Получить награду заказа').trigger('click')
  await view.get('[aria-label="Выбор карты заказа"] .tablet-choice-card[data-value="1"]').trigger('click')
  const assistant = view.get('[data-choice="reward-assistant"] button[data-value="assistant-1"]')
  expect(assistant.text()).toBe('Ассистент · офис')
  await assistant.trigger('click')
  await view.get('.turn-draft').trigger('submit')
  await button('Отправить ход').trigger('click')
  expect(transport.invoke).toHaveBeenCalledWith('submit-action', {body: expect.objectContaining({
    actions: [expect.objectContaining({type: 'perform_turn', management: {
      timing: 'after_location', command: {
        category: 'management_action',
        orderCardReward: expect.objectContaining({orderSlot: 1, assistantId: 'assistant-1', assistantSource: 'office'}),
      },
    }})],
  })})
})

it('подсвечивает только получение заказа, если нечего продать, и скрывает отказ до раскрытия', async () => {
  const view = mountSession()
  transport.invoke.mockResolvedValue({data: response(), error: null})
  await flushPromises()
  await view.findAll('button').find(item => item.text() === 'Основное действие')!.trigger('click')
  await view.get('button[aria-label="Отдел продаж"][data-playable="true"]').trigger('click')
  expect(view.get('button[aria-label="Продать работу"]').attributes('disabled')).toBeDefined()
  expect(view.get('button[aria-label="Получить заказ"]').attributes('data-playable')).toBe('true')
  await view.get('button[aria-label="Получить заказ"]').trigger('click')
  await view.findAll('button').find(item => item.text() === 'Пропустить шаг')!.trigger('click')
  expect(view.find('[data-order-action="decline"]').exists()).toBe(false)
  expect(view.find('[data-order-action="refresh"]').exists()).toBe(true)
})

it('подсвечивает международный рынок после перемещения посетителя в свой вестибюль до действия локации', async () => {
  const initial = response()
  const data = {...initial, availableMarketColumns: [], projection: {...initial.projection,
    plazaVisitors: [{id: 'visitor-plaza', type: 'B'}],
  }}
  transport.invoke.mockResolvedValue({data, error: null})
  const view = mount(GameSession, {props: {profileId: owner, initialGame: readGameView(data, gameId, owner)!}})
  await flushPromises()
  const button = (label: string) => view.findAll('button').find(item => item.text() === label)!
  const market = () => view.get('button[aria-label="Международный рынок"]')
  await button('Основное действие').trigger('click')
  expect(market().attributes('data-playable')).toBe('false')
  await button('Управление').trigger('click')
  await button('Переместить посетителей').trigger('click')
  await view.get('.plaza button[data-visitor="visitor-plaza"]').trigger('click')
  await button('Закончить перемещение посетителей').trigger('click')
  expect(market().attributes('data-playable')).toBe('true')
  await market().trigger('click')
  expect(view.get('button[aria-label="Сделать ставку"]').attributes('data-playable')).toBe('true')
  expect(view.get('button[aria-label="Получить жетон репутации"]').attributes('disabled')).toBeDefined()
})

it('перемещает мипла между подписанными областями мини-поля по клику', async () => {
  const initial = response()
  const data = {...initial, projection: {...initial.projection,
    players: initial.projection.players.map(player => player.id === owner
      ? {...player, ticketsByColor: {...player.ticketsByColor, B: 3}} : player),
    vestibuleVisitors: [{playerId: member, vestibuleVisitor: {id: 'visitor-boris', type: 'B'}}],
  }}
  transport.invoke.mockResolvedValue({data, error: null})
  const view = mount(GameSession, {props: {profileId: owner, initialGame: readGameView(data, gameId, owner)!}})
  await flushPromises()
  const button = (label: string) => view.findAll('button').find(item => item.text() === label)!
  await button('Управление').trigger('click')
  await button('Переместить посетителей').trigger('click')
  const rival = view.get(`.visitor-mini-zone[data-zone="${member}"]`)
  expect(rival.text()).toContain('Вестибюль · Борис')
  await rival.get('button[data-visitor="visitor-boris"]').trigger('click')
  await view.get('.visitor-mini-zone[data-zone="plaza"] button[data-visitor="visitor-boris"]').trigger('click')
  await view.get('.visitor-mini-zone[data-zone="own-vestibule"] button[data-visitor="visitor-boris"]').trigger('click')
  expect(view.get('.visitor-mini-zone[data-zone="gallery"] [aria-label="Инвестор"]').exists()).toBe(true)
  expect(view.find('.visitor-mini-zone[data-zone="gallery"] button[data-visitor="visitor-boris"]').exists()).toBe(false)
})

it('при нехватке монет для покупки требует допустимую конвертацию влияния', async () => {
  const initial = response()
  const data = {...initial, projection: {...initial.projection,
    players: initial.projection.players.map(player => player.id === owner ? {...player, coins: 0, influence: 5} : player),
    artistMarket: {slots: [{...artist, isOpen: true, fame: 3}]},
    artworkMarket: {openArtworksByGenre: {...initial.projection.artworkMarket.openArtworksByGenre,
      D: {artwork: {id: 'WORK-D-05'}, visitors: []}}},
  }}
  transport.invoke.mockResolvedValue({data, error: null})
  const view = mount(GameSession, {props: {profileId: owner, initialGame: readGameView(data, gameId, owner)!}})
  await flushPromises()
  const button = (label: string) => view.findAll('button').find(item => item.text() === label)!
  await button('Основное действие').trigger('click')
  await view.get('button[aria-label="Сообщество художников"][data-playable="true"]').trigger('click')
  await view.get('button[aria-label="Купить работу"][data-playable="true"]').trigger('click')
  await button('Пропустить шаг').trigger('click')
  await view.get('button.artwork-card[data-playable="true"]').trigger('click')
  await view.get('[data-choice="purchase-type"] button[data-value="regular"]').trigger('click')
  expect(view.findAll('[data-choice="target-influence"] button').map(item => item.attributes('data-value'))).toEqual(['0'])
  expect(view.get('[data-choice="target-influence"] button[data-value="0"]').text()).toBe('0 · +3')
  expect(button('Подтвердить ход').attributes('disabled')).toBeDefined()
  await view.get('[data-choice="target-influence"] button[data-value="0"]').trigger('click')
  expect(button('Подтвердить ход').attributes('disabled')).toBeUndefined()
})

it.each([false, true])('показывает стоимость найма, бонус и остаток монет (выдворение: %s)', async ejection => {
  const playerId = ejection ? member : owner
  const initial = response(playerId, ejection)
  const data = {...initial, projection: {...initial.projection,
    pendingEjectionOpportunity: ejection ? {playerId, locationId: 'LOC-MEDIA_CENTER'} : null,
    players: initial.projection.players.map(player => player.id === playerId
      ? {...player, coins: 7, influence: ejection ? 20 : 15} : player),
    playerBoards: initial.projection.playerBoards.map(board => board.playerId === playerId ? {
      ...board, galleristPosition: 'LOC-SALES_OFFICE',
      gallery: {...board.gallery, visitors: [{id: 'investor', type: 'B'}]},
      assistants: {...board.assistants, assistantHireQueueIds: ['assistant-2', 'assistant-3']},
    } : board),
  }}
  transport.invoke.mockResolvedValue({data, error: null})
  const view = mount(GameSession, {props: {profileId: playerId, initialGame: readGameView(data, gameId, playerId)!}})
  await flushPromises()
  const button = (label: string) => view.findAll('button').find(item => item.text() === label)!
  if (ejection) {
    await button('Выполнить действие локации за влияние').trigger('click')
    await button('Нанять помощников').trigger('click')
  } else {
    await button('Основное действие').trigger('click')
    await view.get('button[aria-label="Медиацентр"][data-playable="true"]').trigger('click')
    await view.get('button[aria-label="Нанять помощников"][data-playable="true"]').trigger('click')
    await button('Пропустить шаг').trigger('click')
  }
  const count = view.get('[data-choice="count"]')
  const one = count.get('button[data-value="1"]')
  const two = count.get('button[data-value="2"]')
  expect(one.attributes('aria-label')).toBe('Помощники: 1')
  expect(one.text()).toContain('Стоимость5')
  expect(one.text()).toContain('Останется2')
  expect(two.text()).toContain('Стоимость11')
  expect(two.text()).toContain('Бонус+2')
  expect(two.text()).toContain('Останется2–3')
  expect(two.text()).toContain('Доплата влиянием')
  if (ejection) expect(two.text()).toContain('Выдворение −5 → 15')
  expect(two.attributes('aria-description')).toContain('Останется при доплате влиянием · 2–3 монеты')
  await two.trigger('click')
  const payment = view.get('[data-choice="target-influence"]')
  expect(payment.get('button[data-value="0"]').text()).toContain('Останется · 3 монеты')
  expect(payment.get('button[data-value="1"]').text()).toContain('Останется · 2 монеты')
})

it.each([false, true])('показывает стоимость рекламы, награду, цену продажи и свои работы (выдворение: %s)', async ejection => {
  const playerId = ejection ? member : owner
  const initial = response(playerId, ejection)
  const data = {...initial, projection: {...initial.projection,
    pendingEjectionOpportunity: ejection ? {playerId, locationId: 'LOC-MEDIA_CENTER'} : null,
    players: initial.projection.players.map(player => player.id === playerId ? {...player, influence: ejection ? 20 : 15} : player),
    playerBoards: initial.projection.playerBoards.map(board => board.playerId === playerId
      ? {...board, galleristPosition: 'LOC-SALES_OFFICE', gallery: {
        artworkSlots: [{artworkId: 'WORK-D-02', artistId, saleValue: 17, isMasterpiece: false}, null, null, null],
        visitors: [{id: 'celebrity', type: 'R'}],
      }} : board),
    artistMarket: {slots: [{...artist, isOpen: true, fame: 16, promotionLevel: 1}]},
    promotionSupply: {tokenIdsByLevel: {...initial.projection.promotionSupply.tokenIdsByLevel, 2: ['PROMOTION-2-1']}},
  }}
  transport.invoke.mockResolvedValue({data, error: null})
  const view = mount(GameSession, {props: {profileId: playerId, initialGame: readGameView(data, gameId, playerId)!}})
  await flushPromises()
  const button = (label: string) => view.findAll('button').find(item => item.text() === label)!
  if (ejection) {
    await button('Выполнить действие локации за влияние').trigger('click')
    await button('Рекламировать художника').trigger('click')
  } else {
    await button('Основное действие').trigger('click')
    await view.get('button[aria-label="Медиацентр"][data-playable="true"]').trigger('click')
    await view.get('button[aria-label="Рекламировать художника"][data-playable="true"]').trigger('click')
    await button('Пропустить шаг').trigger('click')
  }
  const card = view.get('button.artist-card[data-playable="true"]')
  expect(card.text()).toContain(ejection ? 'Расход влияния 7 (5 за действие при выдворении + 2 за рекламу) → отметка 13' : 'Расход влияния 2 → отметка 13')
  expect(card.text()).toContain('Бонус · +2 влияния (на шкале 15)')
  expect(card.text()).toContain('Цена продажи после рекламы · 17 монет')
  expect(card.text()).toContain(`Работы в вашей галерее · ${artworkLabel('WORK-D-02')}`)
  const promotion = view.get('[data-choice="artist"] button[data-value="ART-D-BLUE-1"]')
  expect(promotion.text()).toContain('Уровень рекламы 1 → 2')
  expect(promotion.text()).toContain('16 → 17')
  const ownedArtwork = promotion.get('.promotion-card-work')
  expect(ownedArtwork.get('.promotion-card-work-image').attributes('style')).toContain('WORK-D-02.jpg')
  expect(ownedArtwork.text()).toContain(artworkLabel('WORK-D-02'))
  expect(ownedArtwork.text()).toContain('Цена после рекламы 17 монет')
  expect(promotion.text()).toContain('+2 влияния (на шкале 15)')
  if (ejection) expect(promotion.text()).toContain('5 за выдворение + 2 за рекламу')
  await promotion.trigger('click')
  const payment = view.get('[data-choice="target-influence"]')
  expect(payment.get('p').text()).toContain('16 → 17 (+1) · цена продажи 17 монет')
  expect(payment.findAll('button.turn-choice-option').map(option => option.text())).toEqual([
    '0 · Расход влияния 15 · известность 16 → 19 (+3) · цена продажи 20 монет · Суперзвезда: +5 монет',
    '5 · Расход влияния 10 · известность 16 → 19 (+3) · цена продажи 20 монет · Суперзвезда: +5 монет',
    '10 · Расход влияния 5 · известность 16 → 18 (+2) · цена продажи 17 монет',
  ])
})

it.each([false, true])('учитывает проданную работу и предлагает свободные клетки для жетона рынка (%s)', async ownsToken => {
  const initial = response()
  const data = {...initial, availableMarketColumns: [1], projection: {...initial.projection,
    vestibuleVisitors: [{playerId: owner, vestibuleVisitor: {id: 'vestibule-investor', type: 'B'}}],
    internationalMarket: {...initial.projection.internationalMarket, marketReputationCells: [
      {cellId: 'MARKET-REP-C1-D', tokenId: 'REP-017', column: 1, genre: 'D'},
    ]},
    playerBoards: initial.projection.playerBoards.map(board => board.playerId === owner ? {
      ...board, soldArtworkIds: ['WORK-D-05'],
      boardReputationTokens: ownsToken ? {'BOARD-REP-R2-L': 'REP-003'} : {},
    } : board),
  }}
  transport.invoke.mockResolvedValue({data, error: null})
  const view = mount(GameSession, {props: {profileId: owner, initialGame: readGameView(data, gameId, owner)!}})
  await flushPromises()
  await view.findAll('button').find(button => button.text() === 'Основное действие')!.trigger('click')
  await view.get('button[aria-label="Международный рынок"][data-playable="true"]').trigger('click')
  const action = view.get('button[aria-label="Получить жетон репутации"]')
  expect(action.attributes('data-playable')).toBe('true')
  await action.trigger('click')
  await view.findAll('button').find(button => button.text() === 'Пропустить шаг')!.trigger('click')
  expect(view.get('.market-choice-surface h3').text()).toBe('Выберите жетон репутации')
  expect(view.find('[data-choice="cell"] .turn-choice-option').exists()).toBe(false)
  const token = view.get('.market-choice-surface .market-piece[data-playable="true"]')
  expect(token.find('svg').exists()).toBe(true)
  expect(token.text()).toContain('Цифровые работы')
  await token.trigger('click')
  const reputationChoice = view.get('[aria-label="Выбор клетки репутации"] .tablet-choice-card[data-value="BOARD-REP-R3-L"]')
  expect(reputationChoice.text()).toContain('Влияние')
  expect(reputationChoice.text()).toContain('2 влияния за каждую знаменитость')
  expect(view.find('[aria-label="Выбор клетки репутации"] .tablet-choice-card[data-value="BOARD-REP-R2-L"]').exists()).toBe(!ownsToken)
  expect(view.find('[aria-label="Выбор клетки репутации"] .tablet-choice-card[data-value="BOARD-REP-R3-L"]').exists()).toBe(true)
})

it('показывает клетки ставок с иконками в модалке выбора рынка', async () => {
  const initial = response()
  const data = {...initial, availableMarketColumns: [1], projection: {...initial.projection,
    vestibuleVisitors: [{playerId: owner, vestibuleVisitor: {id: 'vestibule-investor', type: 'B'}}],
  }}
  transport.invoke.mockResolvedValue({data, error: null})
  const view = mount(GameSession, {props: {profileId: owner, initialGame: readGameView(data, gameId, owner)!}})
  await flushPromises()
  await view.findAll('button').find(button => button.text() === 'Основное действие')!.trigger('click')
  await view.get('button[aria-label="Международный рынок"][data-playable="true"]').trigger('click')
  await view.get('button[aria-label="Сделать ставку"][data-playable="true"]').trigger('click')
  await view.findAll('button').find(button => button.text() === 'Пропустить шаг')!.trigger('click')
  expect(view.get('.market-choice-surface h3').text()).toBe('Выберите клетку ставки')
  expect(view.find('[data-choice="cell"] .turn-choice-option').exists()).toBe(false)
  const bid = view.get('.market-choice-surface .market-bid[data-playable="true"]')
  expect(bid.find('svg').exists()).toBe(true)
  await bid.trigger('click')
  expect(view.find('.market-choice-surface').exists()).toBe(false)
})

it('автоматически пропускает выдворение без доступных действий', async () => {
  const initial = response(member, true)
  const data = {...initial, projection: {...initial.projection,
    players: initial.projection.players.map(player => player.id === member
      ? {...player, influence: 1, ticketsByColor: {B: 0, R: 0, W: 0}} : player),
    artistMarket: {slots: [{...artist, isOpen: true, fame: 1}]},
    promotionSupply: {tokenIdsByLevel: {1: ['PROMOTION-1-1'], 2: [], 3: [], 4: [], 5: []}},
    playerBoards: initial.projection.playerBoards.map(board => board.playerId === member
      ? {...board, assistants: {...board.assistants, assistantHireQueueIds: []}} : board),
    pendingEjectionOpportunity: {playerId: member, locationId: 'LOC-MEDIA_CENTER'},
    plazaVisitors: [{id: 'visitor-plaza', type: 'B'}],
  }}
  const settled = {...data, stateVersion: data.stateVersion + 1,
    projection: {...data.projection, pendingEjectionOpportunity: null}}
  let current: typeof data | typeof settled = data
  transport.invoke.mockImplementation(async (endpoint: string) => {
    if (endpoint === 'submit-action') current = settled
    return {data: current, error: null}
  })
  const view = mount(GameSession, {props: {profileId: member, initialGame: readGameView(data, gameId, member)!}})
  await flushPromises()
  const labels = view.findAll('button').map(item => item.text())
  expect(labels).not.toContain('Выполнить действие локации за влияние')
  expect(labels).not.toContain('Переместить посетителей')
  expect(labels).not.toContain('Получить награду заказа')
  expect(labels).not.toContain('Пропустить действие выдворения')
  expect(transport.invoke).toHaveBeenCalledWith('submit-action', {body: expect.objectContaining({
    stateVersion: data.stateVersion, actions: [{type: 'declineEjectionOpportunity'}],
  })})
  expect(transport.invoke.mock.calls.filter(([endpoint]) => endpoint === 'submit-action')).toHaveLength(1)
})

it('показывает выдворенному игроку действия его локации и принимает перемещение с поля', async () => {
  const initial = response(member, true)
  const data = {...initial, projection: {...initial.projection,
    pendingEjectionOpportunity: {playerId: member, locationId: 'LOC-SALES_OFFICE'},
    plazaVisitors: [{id: 'visitor-plaza', type: 'B'}],
  }}
  transport.invoke.mockResolvedValue({data, error: null})
  const view = mount(GameSession, {props: {profileId: member, initialGame: readGameView(data, gameId, member)!}})
  await flushPromises()
  const button = (label: string) => view.findAll('button').find(item => item.text() === label)!
  expect(view.find('[aria-label="Выбор действия"]').exists()).toBe(false)
  const dialog = view.get<HTMLDialogElement>('#game-action')
  await dialog.get('.dialog-button').trigger('click')
  expect(dialog.element.open).toBe(false)
  const reopen = view.get('.game-status button[aria-controls="game-action"]')
  expect(reopen.text()).toBe('Выдворение')
  expect(reopen.attributes('data-playable')).toBe('true')
  await reopen.trigger('click')
  expect(dialog.element.open).toBe(true)
  await button('Выполнить действие локации за влияние').trigger('click')
  expect(view.get('button[aria-label="Получить заказ"]').attributes('data-playable')).toBe('true')
  expect(view.get('button[aria-label="Открыть художника"]').attributes('disabled')).toBeDefined()
  await button('Переместить посетителей').trigger('click')
  expect(view.get(`.visitor-mini-zone[data-zone="${owner}"]`).text()).toContain('Вестибюль · Анна')
  await view.get('.visitor-mini-zone[data-zone="plaza"] button[data-visitor="visitor-plaza"]').trigger('click')
  expect(view.get('.visitor-mini-zone[data-zone="own-vestibule"] [aria-label="Инвестор"]').exists()).toBe(true)
  expect(view.find('button[data-visitor="visitor-plaza"]').exists()).toBe(false)
  expect(view.find('.vestibule .visitor[data-color="B"]').exists()).toBe(true)
  await view.get('form[aria-label="Выдворение · Отдел продаж"]').trigger('submit')
  expect(transport.invoke).toHaveBeenCalledWith('submit-action', {body: expect.objectContaining({
    actions: [{type: 'applyEjectionVisitorMovement', steps: [{visitorId: 'visitor-plaza', destination: 'vestibule'}]}],
  })})
})

it('показывает карты заказов при действии выдворения в отделе продаж', async () => {
  const initial = response(member, true)
  const data = {...initial, projection: {...initial.projection,
    pendingEjectionOpportunity: {playerId: member, locationId: 'LOC-SALES_OFFICE'},
  }}
  transport.invoke.mockResolvedValue({data, error: null})
  const view = mount(GameSession, {props: {profileId: member, initialGame: readGameView(data, gameId, member)!}})
  await flushPromises()
  const button = (label: string) => view.findAll('button').find(item => item.text() === label)!
  await button('Выполнить действие локации за влияние').trigger('click')
  await view.get('button[aria-label="Получить заказ"]').trigger('click')
  const order = view.get('[aria-label="Выбор открытого заказа"] .consequence-order-card')
  expect(order.text()).toContain('Цифровая работа')
  expect(order.text()).toContain('2 влияния за каждую знаменитость')
  expect(view.get('[data-order-action="refresh"]').exists()).toBe(true)
  await order.trigger('click')
  expect(view.get('[data-choice="order-slot"]').exists()).toBe(true)
})

it('показывает полную карту для награды заказа при выдворении', async () => {
  const initial = response(member, true)
  const data = {...initial, projection: {...initial.projection,
    pendingEjectionOpportunity: {playerId: member, locationId: 'LOC-MEDIA_CENTER'},
    playerBoards: initial.projection.playerBoards.map(board => board.playerId === member ? {
      ...board, boardOrders: {...board.boardOrders,
        1: {orderId: 'ORDER-03', orderStatus: 'unfulfilled', assistant: null}},
    } : board),
  }}
  transport.invoke.mockResolvedValue({data, error: null})
  const view = mount(GameSession, {props: {profileId: member, initialGame: readGameView(data, gameId, member)!}})
  await flushPromises()
  await view.findAll('button').find(item => item.text() === 'Получить награду заказа')!.trigger('click')
  const order = view.get('[aria-label="Выбор карты заказа"] .consequence-order-card[data-value="1"]')
  expect(order.text()).toContain('Фотография')
  expect(order.text()).toContain('2 монеты за каждого инвестора')
  await order.trigger('click')
  expect(view.get('[data-choice="reward-assistant"]').exists()).toBe(true)
})

it('останавливает ход у обоих клиентов, разрешает голос только участнику и показывает серверную отмену', async () => {
  const timeoutId = '44444444-4444-4444-8444-444444444444'
  let viewer = owner
  let cancelled = false
  const serverMessage = 'Участники проголосовали за отмену партии.'
  transport.invoke.mockImplementation(async (_endpoint: string, options: {body?: unknown}) => {
    if (options.body) {
      expect(options.body).toEqual({gameId, timeoutId, decision: 'cancel'})
      expect(viewer).toBe(member)
      cancelled = true
    }
    if (cancelled) return {error: {context: Response.json({
      error: serverMessage, code: 'GAME_CANCELLED', gameId,
    }, {status: 410})}}
    return {data: {...response(viewer), turnClock: {playerId: owner, deadlineAt: Date.now() - 1000},
      turnTimeout: {id: timeoutId, playerId: owner, mode: 'vote', canVote: viewer === member,
        eligibleCount: 1, cancelVotes: 0, replaceVotes: 0, vote: null}}}
  })
  const waiting = mountSession()
  await flushPromises()
  const notifyWaiting = transport.broadcast
  expect(waiting.get('dialog[aria-labelledby="turn-timeout-title"][open]').text()).toContain('Время хода истекло')
  expect(waiting.get('dialog[aria-labelledby="turn-timeout-title"][open] button').attributes()).toHaveProperty('disabled')
  viewer = member
  const voting = mountSession(member)
  await flushPromises()
  expect(voting.get('dialog[aria-labelledby="turn-timeout-title"][open] button').attributes()).not.toHaveProperty('disabled')
  await voting.get('dialog[aria-labelledby="turn-timeout-title"][open] button').trigger('click')
  await flushPromises()
  expect(voting.emitted('cancelled')?.[0]).toEqual([serverMessage])
  notifyWaiting({payload: {stateVersion: 4}})
  await flushPromises()
  expect(waiting.emitted('cancelled')?.[0]).toEqual([serverMessage])
})

it('держит модальное окно открытым до подтверждённого возобновления хода', async () => {
  const timeoutId = '44444444-4444-4444-8444-444444444444'
  let resumed = false
  transport.invoke.mockImplementation(async (_endpoint: string, options: {body?: unknown}) => {
    if (options.body) {
      expect(options.body).toEqual({gameId, timeoutId, decision: 'resume'})
      resumed = true
    }
    return {data: {...response(),
      turnClock: {playerId: owner, deadlineAt: Date.now() + (resumed ? 60_000 : -1_000)},
      turnTimeout: resumed ? undefined : {id: timeoutId, playerId: owner, mode: 'resume',
        canVote: false, eligibleCount: 0, cancelVotes: 0, replaceVotes: 0, vote: null}}}
  })
  const view = mountSession()
  await flushPromises()
  const dialog = view.get<HTMLDialogElement>('dialog[aria-labelledby="turn-timeout-title"]')
  expect(dialog.element.open).toBe(true)
  const cancel = new Event('cancel', {cancelable: true})
  expect(dialog.element.dispatchEvent(cancel)).toBe(false)
  expect(dialog.element.open).toBe(true)
  await dialog.get('button').trigger('click')
  await flushPromises()
  expect(dialog.element.open).toBe(false)
})

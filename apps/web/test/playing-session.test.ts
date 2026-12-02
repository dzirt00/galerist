import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {enableAutoUnmount, flushPromises, mount} from '@vue/test-utils'
import GameSession from '../app/GameSession.vue'
import {readGameView} from '../app/utils/lobby-validation'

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
      plazaVisitors: [], visitorBag: {visitorCount: 20}, vestibuleVisitors: [], availableArtworkSales: [], pendingEjectionOpportunity: null,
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

it('показывает стартовую репутацию её владельцу, затем передаёт управление выдворенному игроку', async () => {
  const pending = {
    pendingStartingReputation: true,
    pendingEjectionOpportunity: {playerId: member, locationId: 'LOC-SALES_OFFICE'},
  }
  const liveView = (viewer: string, version: number, reputation: boolean, ejection: boolean) => {
    const data = response(viewer, true)
    return {...data, stateVersion: version,
      turnClock: {playerId: reputation || !ejection ? owner : member, deadlineAt: Date.now() + 180_000},
      projection: {...data.projection, ...pending, pendingStartingReputation: reputation,
        pendingEjectionOpportunity: ejection ? pending.pendingEjectionOpportunity : null,
        playerBoards: data.projection.playerBoards.map(board => ({...board,
          reputationTokenArtworkIds: reputation && board.playerId === owner ? {'REP-001': 'artwork'} : null,
        })),
      }}
  }
  let viewer = owner
  let version = 4
  let reputation = true
  let ejection = true
  transport.invoke.mockImplementation(async (endpoint: string, options: {body?: {actions: {type: string}[]}}) => {
    if (endpoint === 'submit-action') {
      const action = options.body?.actions[0]?.type
      if (action === 'resolveStartingReputation') reputation = false
      if (action === 'declineEjectionOpportunity') ejection = false
      version++
    }
    return {data: liveView(viewer, version, reputation, ejection), error: null}
  })
  const host = mount(GameSession, {props: {profileId: owner, initialGame: readGameView(liveView(owner, 4, true, true), gameId, owner)!}})
  await flushPromises()
  const hostBroadcast = transport.broadcast
  viewer = member
  const guest = mount(GameSession, {props: {profileId: member, initialGame: readGameView(liveView(member, 4, true, true), gameId, member)!}})
  await flushPromises()
  const guestBroadcast = transport.broadcast
  expect(guest.find('form').exists()).toBe(false)
  expect(host.get('[aria-label="Таймер хода"]').text()).toContain('Анна')
  viewer = owner
  const toggle = host.get('.player-summary button[aria-haspopup="dialog"]')
  expect(toggle.attributes('data-playable')).toBe('true')
  const cellLabel = host.get('[data-tablet-choice="BOARD-REP-R2-L"]').text()
  await toggle.trigger('click')
  const tablet = host.get('#player-tablet')
  expect(tablet.attributes('open')).toBeDefined()
  expect(tablet.get('.reputation-token').text()).toContain('За каждые полные 3 очка влияния')
  expect(tablet.get('.reputation-token').text()).toContain('1 монета')
  await tablet.findAll('button[data-playable="true"]').find(button => button.attributes('aria-label') === cellLabel)!.trigger('click')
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
  await host.findAll('button').find(button => button.text() === 'Передать ход')!.trigger('click')
  await flushPromises()
  expect(transport.invoke).toHaveBeenCalledWith('submit-action', {body: expect.objectContaining({stateVersion: 6,
    actions: [{type: 'advanceTurn'}],
  })})
})

it('запрашивает выбор аукциона только у нужного игрока и показывает всех победителей без команд', async () => {
  const data = response(member)
  const auction = {...data, finalAuctionChoice: {playerId: member, artworks: [{id: 'masterpiece', genre: 'P'}]},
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
  await participant.get('#auction-artwork').setValue('masterpiece')
  await participant.get('#auction-goal').setValue('dealer')
  await participant.get('form').trigger('submit')
  expect(transport.invoke).toHaveBeenCalledWith('submit-action', {body: expect.objectContaining({actions: [
    {type: 'advanceFinalScoring', choice: {playerId: member, artworkId: 'masterpiece', goalType: 'dealer'}},
  ]})})
  const results = mount(GameSession, {props: {profileId: member, initialGame: readGameView(finish, gameId, member)!}})
  expect(results.get('[aria-label="Итоги партии"]').text()).toContain('Победители разделили первое место')
  expect(results.get('[aria-label="Итоги партии"]').findAll('li').map(item => item.text())).toEqual([
    'Победитель · Анна · 6 монет', 'Победитель · Борис · 6 монет',
  ])
  expect(results.find('form').exists()).toBe(false)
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
  transport.invoke.mockImplementation(async (endpoint: string) => {
    if (endpoint === 'submit-action') {
      confirmed = true
      return {data: response(owner, true), error: null}
    }
    return {data: response(viewer, confirmed), error: null}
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
  expect(active.find('[data-playable="true"]').exists()).toBe(false)
  expect(active.find('select').exists()).toBe(false)
  await button('Основное действие').trigger('click')
  expect(active.get('button[aria-label="Медиацентр"]').attributes('disabled')).toBeDefined()
  await active.get('button[aria-label="Сообщество художников"][data-playable="true"]').trigger('click')
  await active.get('button[aria-label="Открыть художника"][data-playable="true"]').trigger('click')
  await button('Пропустить шаг').trigger('click')
  expect(active.get('button.artist-card[data-playable="true"]').text()).toContain('Эмиль Валь')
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
  expect(active.text()).toContain('Ход подтверждён')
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
  await view.get('.tablet-toggle').trigger('click')
  expect(view.get('.tablet-order').text()).toContain('Картина · Инвестор или знаменитость')
  await view.get('button[aria-label="Награды заказа 1"]').trigger('click')
  const details = view.get('.tablet-order-description')
  expect(details.text()).toContain('Награда оборота')
  expect(details.text()).toContain('2 монеты за каждого инвестора в вашей галерее + 1 монета за каждого коллекционера')
  expect(details.text()).toContain('Награда этой стороны уже получена')
  expect(details.text()).not.toContain('2 влияния')
})

it('показывает новые карты только после подтверждения раскрытия и позволяет выбрать их после восстановления', async () => {
  const initial = response()
  const revealed = {...initial, stateVersion: 4, orderReveal: {allowsManagement: true}, projection: {
    ...initial.projection, orderMarket: {...initial.projection.orderMarket,
      visibleOrders: {...initial.projection.orderMarket.visibleOrders, 1: 'ORDER-02'}},
  }}
  const settled = {...response(owner, true), stateVersion: 5}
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
  await wrapper.get('[data-choice="order-mode"] button[data-value="REFRESH"]').trigger('click')
  await wrapper.get('form').trigger('submit')
  expect(wrapper.find('button[aria-label="Фотография · Новый заказ"]').exists()).toBe(false)
  expect(transport.invoke.mock.calls.filter(([endpoint]) => endpoint === 'submit-action')).toHaveLength(0)
  await button('Открыть карты').trigger('click')
  await flushPromises()
  const revealedCard = wrapper.get('button[aria-label="Фотография · Новый заказ"]')
  expect(revealedCard.text()).toBe('')
  expect(revealedCard.findAll('svg')).toHaveLength(2)
  expect(revealedCard.attributes('title')).toBe('Фотография · Новый заказ')
  expect(wrapper.get('[aria-label="Открытые заказы и касса"]').text()).not.toContain('ORDER-')
  expect(wrapper.text()).toContain('Новые заказы открыты')
  expect(wrapper.findAll('button').some(item => item.text() === 'Открыть новые заказы')).toBe(false)
  wrapper.unmount()

  const restored = mount(GameSession, {props: {
    profileId: owner, initialGame: readGameView(revealed, gameId, owner)!,
  }})
  await flushPromises()
  await restored.get('[data-choice="order-mode"] button[data-value="ACCEPT_ORDER"]').trigger('click')
  await restored.get('button[aria-label="Фотография · Новый заказ"][data-playable="true"]').trigger('click')
  await restored.get('[data-tablet-choice="1"]').trigger('click')
  await restored.get('[data-choice="replace-B"] button[data-value=""]').trigger('click')
  await restored.get('form').trigger('submit')
  await restored.findAll('button').find(item => item.text() === 'Отправить ход')!.trigger('click')
  await flushPromises()
  expect(transport.invoke).toHaveBeenCalledWith('submit-action', {body: expect.objectContaining({
    stateVersion: 4,
    actions: [expect.objectContaining({type: 'finishOrderReveal',
      orderAction: expect.objectContaining({typeAction: 'ACCEPT_ORDER', orderId: 'ORDER-02', orderSlot: 1})})],
  })})
  expect(restored.text()).toContain('Ход подтверждён')
})

it('разрешает выбрать посетителя с покупаемой работы только после действия локации', async () => {
  const initial = response()
  const projected = {...initial, projection: {
    ...initial.projection, artistMarket: {slots: [{...artist, isOpen: true, fame: 1}]},
    artworkMarket: {openArtworksByGenre: {...initial.projection.artworkMarket.openArtworksByGenre,
      D: {artwork: {id: 'WORK-D-05'}, visitors: [{id: 'visitor-work', type: 'B'}]}}},
  }}
  transport.invoke.mockResolvedValue({data: projected, error: null})
  const active = mount(GameSession, {props: {profileId: owner, initialGame: readGameView(projected, gameId, owner)!}})
  await flushPromises()
  const button = (label: string) => active.findAll('button').find(item => item.text() === label)!
  await button('Основное действие').trigger('click')
  await active.get('button[aria-label="Сообщество художников"][data-playable="true"]').trigger('click')
  await active.get('button[aria-label="Купить работу"][data-playable="true"]').trigger('click')
  await button('Пропустить шаг').trigger('click')
  const work = active.get('button.artwork-card[data-playable="true"]')
  expect(work.text()).toContain('Тихая геометрия')
  await work.trigger('click')
  await active.get('[data-choice="purchase-type"] button[data-value="regular"]').trigger('click')
  for (const id of ['target-influence', 'replace-B', 'replace-R', 'replace-W']) {
    await active.get(`[data-choice="${id}"] button[data-value=""]`).trigger('click')
  }
  await button('Управление').trigger('click')
  await button('До действия локации').trigger('click')
  await button('Переместить посетителей').trigger('click')
  expect(active.find('button[data-visitor="visitor-work"]').exists()).toBe(false)
  await button('После действия локации').trigger('click')
  await button('Переместить посетителей').trigger('click')
  await active.get('.plaza button[data-visitor="visitor-work"]').trigger('click')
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
  await button('Выполнить действие локации за влияние').trigger('click')
  expect(view.get('button[aria-label="Получить заказ"]').attributes('data-playable')).toBe('true')
  expect(view.get('button[aria-label="Открыть художника"]').attributes('disabled')).toBeDefined()
  await button('Переместить посетителей').trigger('click')
  await view.get('.plaza button[data-visitor="visitor-plaza"]').trigger('click')
  expect(view.find('button[data-visitor="visitor-plaza"]').exists()).toBe(false)
  expect(view.find('.vestibule .visitor[data-color="B"]').exists()).toBe(true)
  await view.get('form[aria-label="Выдворение · Отдел продаж"]').trigger('submit')
  expect(transport.invoke).toHaveBeenCalledWith('submit-action', {body: expect.objectContaining({
    actions: [{type: 'applyEjectionVisitorMovement', steps: [{visitorId: 'visitor-plaza', destination: 'vestibule'}]}],
  })})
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
  expect(waiting.get('[role="dialog"]').text()).toContain('Время хода истекло')
  expect(waiting.get('[role="dialog"] button').attributes()).toHaveProperty('disabled')
  viewer = member
  const voting = mountSession(member)
  await flushPromises()
  expect(voting.get('[role="dialog"] button').attributes()).not.toHaveProperty('disabled')
  await voting.get('[role="dialog"] button').trigger('click')
  await flushPromises()
  expect(voting.emitted('cancelled')?.[0]).toEqual([serverMessage])
  notifyWaiting({payload: {stateVersion: 4}})
  await flushPromises()
  expect(waiting.emitted('cancelled')?.[0]).toEqual([serverMessage])
})

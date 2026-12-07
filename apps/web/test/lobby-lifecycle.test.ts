import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {enableAutoUnmount, flushPromises, mount} from '@vue/test-utils'
import App from '../app/pages/index.vue'

const fixture = vi.hoisted(() => ({
  mountUser: '',
  gameId: '33333333-3333-4333-8333-333333333333',
  owner: '11111111-1111-4111-8111-111111111111',
  member: '22222222-2222-4222-8222-222222222222',
  clients: new Map<string, {
    broadcast: (message?: {payload: {stateVersion: number}}) => void,
    status: (status: string) => void, invoke: ReturnType<typeof vi.fn>, remove: ReturnType<typeof vi.fn>,
  }>(),
}))
const room = {id: fixture.gameId, display_name: 'анна', seat_count: 4, occupiedSeatCount: 2,
  hasPassword: false, turnDurationMinutes: 5}
const roster = {gameId: fixture.gameId, creator_id: fixture.owner, seat_count: 4, turnDurationMinutes: 5,
  players: [
    {user_id: fixture.owner, display_name: 'анна', isReady: true, is_bot: false, seat_id: fixture.owner},
    {user_id: fixture.member, display_name: 'борис', isReady: true, is_bot: false, seat_id: fixture.member},
  ],
}
vi.mock('../app/composable/auth', async () => {
  const {ref} = await import('vue')
  return {useProfile: () => ({
    profile: ref({id: fixture.mountUser, display_name: 'участник'}),
    isLoadingProfile: ref(false), hasProfileError: ref(false), profileMessage: ref(''), loadProfile: vi.fn(),
    isSigningOut: ref(false), signOut: vi.fn(),
  })}
})
vi.mock('nuxt/app', () => ({useNuxtApp: () => {
  const client = fixture.clients.get(fixture.mountUser)!
  return {$supabase: {
    functions: {invoke: client.invoke},
    channel: () => ({on(_type: string, _filter: unknown, handler: typeof client.broadcast) {
      client.broadcast = handler
      return this
    }, subscribe(handler: typeof client.status) {
      client.status = handler
      return this
    }}),
    removeChannel: client.remove,
  }}
}}))

enableAutoUnmount(afterEach)
beforeEach(() => {
  sessionStorage.clear()
  window.history.replaceState(null, '', '/')
  fixture.clients.clear()
  for (const id of [fixture.owner, fixture.member]) {
    const invoke = vi.fn(async (endpoint: string) => ({
      data: endpoint.startsWith('get-games') ? room : endpoint === 'get-game-players' ? roster : [],
      error: null,
    }))
    fixture.clients.set(id, {broadcast: () => {}, status: () => {}, invoke, remove: vi.fn()})
  }
})
async function mountMember(id: string) {
  fixture.mountUser = id
  const wrapper = mount(App)
  await flushPromises()
  const client = fixture.clients.get(id)!
  client.broadcast()
  await flushPromises()
  return {wrapper, ...client}
}

function failure(code: string, error: string) {
  return {data: null, error: {context: Response.json({code, error, gameId: fixture.gameId}, {status: 409})}}
}
function setup(viewer: string) {
  return {data: {gameId: fixture.gameId, creatorId: fixture.owner, stateVersion: 0, projection: {
    phase: 'setup',
    players: roster.players.map(player => ({id: player.user_id, name: player.display_name, kind: 'human'})),
    currentStartingLocationPlayerId: fixture.member,
    setupStage: 'choosing_starting_locations',
    availableStartingLocationIds: ['LOC-ARTISTS_COLONY', 'LOC-MEDIA_CENTER'],
    activePlayerId: null,
    privateGoals: {goalsByPlayer: {[viewer]: {
      curatorGoal: {id: viewer === fixture.owner ? 'CURATOR-01' : 'CURATOR-02'},
      dealerGoal: {id: viewer === fixture.owner ? 'DEALER-01' : 'DEALER-02'},
    }}},
  }}, error: null}
}

it('старт с двумя участниками при вместимости четыре переводит оба клиента к их целям', async () => {
  const owner = await mountMember(fixture.owner)
  const member = await mountMember(fixture.member)
  const start = owner.wrapper.findAll('button').find(button => button.text() === 'Запустить партию')!
  expect(member.wrapper.text()).not.toContain('Запустить партию')
  expect(start.attributes('disabled')).toBeUndefined()
  owner.invoke.mockResolvedValueOnce(setup(fixture.owner))
  member.invoke.mockResolvedValueOnce(failure('GAME_STARTED', 'Партия запущена.'))
    .mockResolvedValueOnce(setup(fixture.member))
  await start.trigger('click')
  member.broadcast()
  await flushPromises()
  expect(owner.invoke).toHaveBeenLastCalledWith('start-game', {body: {gameId: fixture.gameId}})
  expect(member.invoke).toHaveBeenLastCalledWith('start-game?gameId=' + fixture.gameId, {method: 'GET'})
  for (const client of [owner, member]) {
    expect(client.wrapper.find('[aria-label="Лобби"]').exists()).toBe(false)
    expect(client.wrapper.find('[aria-label="Подготовка партии"]').exists()).toBe(true)
    expect(client.remove).toHaveBeenCalledOnce()
  }
  expect(owner.wrapper.get('[aria-label="Куратор"]').text()).toContain('Фотографии ×2')
  expect(owner.wrapper.get('[aria-label="Куратор"]').text()).not.toContain('Скульптуры ×2')
  expect(member.wrapper.get('[aria-label="Куратор"]').text()).toContain('Скульптуры ×2')
  expect(member.wrapper.get('[aria-label="Куратор"]').text()).not.toContain('Фотографии ×2')
})

it('после закрытия комнаты обе сессии видят список и объяснение сервера', async () => {
  const owner = await mountMember(fixture.owner)
  const member = await mountMember(fixture.member)
  for (const client of [owner, member]) {
    client.invoke.mockResolvedValueOnce(failure('LOBBY_EXPIRED', 'Прошёл час ожидания.'))
    client.broadcast()
  }
  await flushPromises()
  for (const client of [owner, member]) {
    expect(client.wrapper.text()).toContain('Прошёл час ожидания.')
    expect(client.wrapper.text()).toContain('Создать комнату')
    expect(client.wrapper.find('[aria-label="Лобби"]').exists()).toBe(false)
    expect(client.remove).toHaveBeenCalledOnce()
  }
})

it('объясняет отказ запуска и оставляет состав комнаты', async () => {
  const owner = await mountMember(fixture.owner)
  owner.invoke.mockResolvedValueOnce(failure('ROSTER_CHANGED', 'Состав изменился.'))
  await owner.wrapper.findAll('button').find(button => button.text() === 'Запустить партию')!.trigger('click')
  await flushPromises()
  expect(owner.wrapper.find('[aria-label="Лобби"]').exists()).toBe(true)
  expect(owner.wrapper.get('[role="alert"]').text()).toBe('Состав изменился.')
  expect(owner.remove).not.toHaveBeenCalled()
})

it('два участника выбирают локации, партия запускается автоматически и восстанавливается после F5', async () => {
  const locations = ['LOC-ARTISTS_COLONY', 'LOC-MEDIA_CENTER']
  let version = 0
  let phase = 'setup'
  let chooser: string | null = fixture.member
  let remaining = locations
  const saved = new Map<string, {data: unknown, error: null}>()
  const view = (viewer: string) => {
    const data = setup(viewer).data
    return {data: {...data, stateVersion: version, projection: {...data.projection, phase,
      currentStartingLocationPlayerId: chooser, availableStartingLocationIds: remaining,
      setupStage: chooser ? 'choosing_starting_locations' : 'complete',
      activePlayerId: phase === 'regular_play' ? fixture.owner : null,
    }}, error: null}
  }
  const requests: string[] = []
  for (const viewer of [fixture.owner, fixture.member]) {
    fixture.clients.get(viewer)!.invoke.mockImplementation(async (endpoint, options) => {
      if (endpoint.startsWith('get-games')) return {data: null, error: null}
      if (endpoint.startsWith('start-game')) return view(viewer)
      expect(endpoint).toBe('submit-action')
      const {clientTurnId, stateVersion, actions: [action]} = options.body
      requests.push(clientTurnId)
      const replay = saved.get(clientTurnId)
      if (replay) return replay
      expect(stateVersion).toBe(version)
      version++
      if (action.type === 'startGame') {
        expect(viewer).toBe(fixture.owner)
        expect(chooser).toBeNull()
        phase = 'regular_play'
      } else {
        expect(viewer).toBe(chooser)
        remaining = remaining.filter(id => id !== action.locationId)
        chooser = chooser === fixture.member ? fixture.owner : null
      }
      const result = view(viewer)
      saved.set(clientTurnId, result)
      if (version === 1) throw new Error('Response lost after commit')
      return result
    })
  }
  const owner = await mountMember(fixture.owner)
  const member = await mountMember(fixture.member)
  const click = async (client: typeof owner, text: string) => {
    await client.wrapper.findAll('button').find(button => button.text() === text)!.trigger('click')
    await flushPromises()
  }
  const signal = async (user: string, stateVersion: number) => {
    fixture.clients.get(user)!.broadcast({payload: {stateVersion}})
    await flushPromises()
  }

  expect(owner.wrapper.findAll('button').find(button => button.text() === 'Медиацентр')?.attributes('disabled')).toBe('')
  await click(member, 'Медиацентр')
  expect(member.wrapper.text()).toContain('Повторить отправку')
  await click(member, 'Повторить отправку')
  expect(requests[0]).toBe(requests[1])
  expect(member.wrapper.text()).toContain('Версия партии 1')
  await signal(fixture.owner, 1)
  expect(owner.wrapper.text()).toContain('Версия партии 1')
  expect(owner.wrapper.text()).not.toContain('Медиацентр')
  await click(owner, 'Сообщество художников')
  expect(owner.wrapper.text()).not.toContain('Начать обычную игру')
  expect(owner.wrapper.text()).toContain('Активный игрок: анна')
  expect(member.wrapper.text()).toContain('Версия партии 1')
  await signal(fixture.member, 3)
  await signal(fixture.owner, 3)
  expect(requests).toHaveLength(4)
  expect(member.wrapper.text()).toContain('Версия партии 3')
  expect(member.wrapper.text()).toContain('Активный игрок: анна')
  expect(member.wrapper.get('[aria-label="Куратор"]').text()).not.toContain('Фотографии ×2')

  version = 4
  fixture.clients.get(fixture.member)!.status('SUBSCRIBED')
  await flushPromises()
  expect(member.wrapper.text()).toContain('Версия партии 4')

  member.wrapper.unmount()
  const restored = await mountMember(fixture.member)
  expect(restored.wrapper.text()).toContain('Версия партии 4')
  expect(restored.wrapper.text()).toContain('Активный игрок: анна')
  expect(restored.wrapper.get('[aria-label="Куратор"]').text()).toContain('Скульптуры ×2')
  expect(restored.wrapper.text()).not.toContain('Лобби')
  expect(saved.size).toBe(3)

  phase = 'finished'
  version = 5
  restored.wrapper.unmount()
  window.history.replaceState(null, '', `/?gameId=${fixture.gameId}`)
  fixture.mountUser = fixture.member
  const finished = mount(App)
  await flushPromises()
  expect(finished.get('[aria-label="Партия завершена"]').text()).toContain('Версия партии 5')
  expect(finished.get('[aria-label="Партия завершена"]').findAll('button').map(button => button.text()))
    .toEqual(['Создать новую комнату'])
})

it('разблокирует выбор локации игрока после автоматического выбора бота', async () => {
  const botId = '77777777-7777-4777-8777-777777777777'
  const base = setup(fixture.owner).data
  let version = 0
  let refreshAfterBot = false
  const view = () => ({data: {...base, stateVersion: version, projection: {...base.projection,
    currentStartingLocationPlayerId: version === 0 ? botId : version === 1 ? fixture.owner : null,
    setupStage: version < 2 ? 'choosing_starting_locations' : 'complete',
    phase: version < 3 ? 'setup' : 'regular_play',
    activePlayerId: version < 3 ? null : fixture.owner,
    availableStartingLocationIds: ['LOC-ARTISTS_COLONY', 'LOC-MEDIA_CENTER'].slice(version),
    players: [base.projection.players[0], {id: botId, name: 'Бот', kind: 'bot'}],
  }}, error: null})
  const client = fixture.clients.get(fixture.owner)!
  client.invoke.mockImplementation(async (endpoint, options) => {
    if (endpoint.startsWith('get-games')) return {data: null, error: null}
    if (endpoint.startsWith('start-game')) {
      if (options.method === 'GET' && refreshAfterBot) version = Math.max(version, 1)
      return view()
    }
    expect(endpoint).toBe('submit-action')
    expect(options.body.stateVersion).toBe(version)
    expect(options.body.actions).toEqual(version === 1
      ? [{type: 'chooseStartingLocation', locationId: 'LOC-MEDIA_CENTER'}] : [{type: 'startGame'}])
    version++
    return view()
  })
  const {wrapper} = await mountMember(fixture.owner)
  const button = (label: string) => wrapper.findAll('button').find(item => item.text() === label)!
  expect(button('Медиацентр').attributes('disabled')).toBe('')
  expect(button('Назначить локацию боту')).toBeUndefined()
  expect(wrapper.text()).toContain('Сервер назначает боту стартовую локацию.')
  refreshAfterBot = true
  client.status('SUBSCRIBED')
  await flushPromises()
  expect(wrapper.text()).toContain('Ваш выбор')
  expect(button('Медиацентр').attributes('disabled')).toBeUndefined()
  await button('Медиацентр').trigger('click')
  await flushPromises()
  expect(wrapper.text()).toContain('Активный игрок: анна')
})

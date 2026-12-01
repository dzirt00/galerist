import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {enableAutoUnmount, flushPromises, mount} from '@vue/test-utils'
import App from '../app/app.vue'

const fixture = vi.hoisted(() => ({
  mountUser: '',
  gameId: '33333333-3333-4333-8333-333333333333',
  owner: '11111111-1111-4111-8111-111111111111',
  member: '22222222-2222-4222-8222-222222222222',
  clients: new Map<string, {broadcast: () => void, invoke: ReturnType<typeof vi.fn>, remove: ReturnType<typeof vi.fn>}>(),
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
    channel: () => ({on(_type: string, _filter: unknown, handler: () => void) {
      client.broadcast = handler
      return this
    }, subscribe() {return this}}),
    removeChannel: client.remove,
  }}
}}))

enableAutoUnmount(afterEach)
beforeEach(() => {
  sessionStorage.clear()
  fixture.clients.clear()
  for (const id of [fixture.owner, fixture.member]) {
    const invoke = vi.fn(async (endpoint: string) => ({
      data: endpoint.startsWith('get-games') ? room : endpoint === 'get-game-players' ? roster : [],
      error: null,
    }))
    fixture.clients.set(id, {broadcast: () => {}, invoke, remove: vi.fn()})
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
function setup(viewer: string, target: string) {
  return {data: {gameId: fixture.gameId, projection: {
    phase: 'setup',
    players: roster.players.map(player => ({id: player.user_id, name: player.display_name, kind: 'human'})),
    currentStartingLocationPlayerId: fixture.member,
    privateGoals: {goalsByPlayer: {[viewer]: {curatorGoal: {id: target}, dealerGoal: {id: 'dealer'}}}},
  }}, error: null}
}

it('старт с двумя участниками при вместимости четыре переводит оба клиента к их целям', async () => {
  const owner = await mountMember(fixture.owner)
  const member = await mountMember(fixture.member)
  const start = owner.wrapper.findAll('button').find(button => button.text() === 'Запустить партию')!
  expect(member.wrapper.text()).not.toContain('Запустить партию')
  expect(start.attributes('disabled')).toBeUndefined()
  owner.invoke.mockResolvedValueOnce(setup(fixture.owner, 'цель анны'))
  member.invoke.mockResolvedValueOnce(failure('GAME_STARTED', 'Партия запущена.'))
    .mockResolvedValueOnce(setup(fixture.member, 'цель бориса'))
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
  expect(owner.wrapper.text()).toContain('цель анны')
  expect(owner.wrapper.text()).not.toContain('цель бориса')
  expect(member.wrapper.text()).toContain('цель бориса')
  expect(member.wrapper.text()).not.toContain('цель анны')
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

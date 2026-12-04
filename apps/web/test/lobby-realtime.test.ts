import {withoutLobbyRestore} from './helpers/without-lobby-restore'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {enableAutoUnmount, flushPromises, mount} from '@vue/test-utils'
import GameLobby from '../app/GameLobby.vue'
import App from '../app/pages/index.vue'

const api = vi.hoisted(() => ({invoke: vi.fn(), channel: vi.fn(), removeChannel: vi.fn()}))
vi.mock('nuxt/app', () => ({useNuxtApp: () => ({$supabase: {
  functions: {invoke: withoutLobbyRestore(api.invoke)}, channel: api.channel, removeChannel: api.removeChannel,
}})}))
vi.mock('../app/composable/auth', async () => {
  const {ref} = await import('vue')
  return {useProfile: () => ({
    profile: ref({id: '11111111-1111-4111-8111-111111111111'}),
    isLoadingProfile: ref(false), hasProfileError: ref(false), profileMessage: ref(''), loadProfile: vi.fn(),
  })}
})
enableAutoUnmount(afterEach)

const room = {display_name: 'anna', id: '11111111-1111-4111-8111-111111111111', seat_count: 3,
  occupiedSeatCount: 2, hasPassword: false, turnDurationMinutes: 3}
const user = room.id
const newUser = '33333333-3333-4333-8333-333333333333'
const roster = (isReady: boolean) => ({data: {gameId: room.id, creator_id: room.id, seat_count: 3, turnDurationMinutes: 3,
  players: [{display_name: 'boris', user_id: user, isReady, is_bot: false, seat_id: user}]}, error: null})
type Connection = {
  topic: string
  options: unknown
  event: string
  receive: () => void
  status: (value: string) => void
  on: ReturnType<typeof vi.fn>
  subscribe: ReturnType<typeof vi.fn>
}
let connections: Connection[]

function deferred() {
  let resolve!: (value: unknown) => void
  const promise = new Promise((done) => { resolve = done })
  return {promise, resolve}
}
const reads = () => api.invoke.mock.calls.filter(([name]) => name === 'get-game-players')
const rows = (wrapper: ReturnType<typeof mount>) => wrapper.findAll('p')
  .filter((row) => row.find('span').exists()).map((row) => row.findAll('span').slice(0, 2).map(span => span.text()).join(''))

beforeEach(() => {
  vi.resetAllMocks()
  connections = []
  api.removeChannel.mockResolvedValue('ok')
  api.channel.mockImplementation((topic, options) => {
    const connection = {topic, options} as Connection
    connection.on = vi.fn((type, filter, handler) => {
      expect(type).toBe('broadcast')
      connection.event = filter.event
      connection.receive = handler
      return connection
    })
    connection.subscribe = vi.fn((handler) => {
      connection.status = handler
      return connection
    })
    connections.push(connection)
    return connection
  })
  api.invoke.mockImplementation(async (name, options) => {
    if (name === 'game-list') return {data: [room, {...room, id: 'other-room'}], error: null}
    if (name === 'join-game') return {data: {...room, id: options.body.gameId}, error: null}
    if (name === 'get-game-players') return roster(false)
    if (name === 'ready-to-game') return {data: {isReady: options.body.isReady}, error: null}
    if (name === 'change-settings-game') return {data: {seat_count: 3, turnDurationMinutes: 3}, error: null}
    throw new Error('Unexpected endpoint')
  })
})

describe('WEB-004: уведомление Realtime → подтверждённый состав', () => {
  it('обновляет сохранённые настройки после ответа, сохраняя личный выбор формы', async () => {
    const wrapper = mount(App)
    await flushPromises()
    await wrapper.findAll('form')[0]!.trigger('submit')
    await flushPromises()
    connections[0]!.status('SUBSCRIBED')
    await flushPromises()
    const lobby = wrapper.get('[aria-label="Лобби"]')
    await wrapper.get('#lobby-seat-count').setValue('2')
    await wrapper.get('#lobby-turn-duration').setValue('7')
    const pending = deferred()
    api.invoke.mockReturnValueOnce(pending.promise)
    connections[0]!.receive()
    await flushPromises()
    expect(lobby.text()).toContain('Всего мест: 3')
    expect(lobby.text()).toContain('Количество минут на ход игрока 3')
    pending.resolve({data: {...roster(false).data, seat_count: 4, turnDurationMinutes: 5}, error: null})
    await flushPromises()
    expect(lobby.text()).toContain('Всего мест: 4')
    expect(lobby.text()).toContain('Количество минут на ход игрока 5')
    expect(lobby.text()).toContain('Свободно: 3')
    expect((wrapper.get('#lobby-seat-count').element as HTMLSelectElement).value).toBe('2')
    expect((wrapper.get('#lobby-turn-duration').element as HTMLSelectElement).value).toBe('7')
  })

  it.each(['error', 'wrong-room', 'capacity', 'duration', 'missing'])('сохраняет настройки при %s и принимает ручной повтор', async kind => {
    const wrapper = mount(App)
    await flushPromises()
    await wrapper.findAll('form')[0]!.trigger('submit')
    await flushPromises()
    const updated = {...roster(false).data, seat_count: 4, turnDurationMinutes: 5}
    const data = kind === 'wrong-room' ? {...updated, gameId: 'other'}
      : kind === 'capacity' ? {...updated, seat_count: 1}
      : kind === 'duration' ? {...updated, turnDurationMinutes: 11}
      : kind === 'missing' ? {gameId: room.id, players: updated.players} : updated
    api.invoke.mockResolvedValueOnce({data, error: kind === 'error' ? new Error('network') : null})
    connections[0]!.receive()
    await flushPromises()
    const lobby = wrapper.get('[aria-label="Лобби"]')
    expect(lobby.text()).toContain('Всего мест: 3')
    expect(lobby.text()).toContain('Количество минут на ход игрока 3')
    expect(wrapper.find('[role="alert"]').exists()).toBe(true)
    api.invoke.mockResolvedValueOnce({data: updated, error: null})
    await lobby.findAll('button').find(button => button.text() === 'Обновить')!.trigger('click')
    await flushPromises()
    expect(lobby.text()).toContain('Всего мест: 4')
    expect(lobby.text()).toContain('Количество минут на ход игрока 5')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('не применяет настройки из ответа после размонтирования', async () => {
    const onChangeData = vi.fn()
    const wrapper = mount(GameLobby, {props: {joinedGame: room, profileId: room.id}, attrs: {onChangeData}})
    const pending = deferred()
    api.invoke.mockReturnValueOnce(pending.promise)
    connections[0]!.receive()
    wrapper.unmount()
    pending.resolve({data: {...roster(false).data, seat_count: 4, turnDurationMinutes: 5}, error: null})
    await flushPromises()
    expect(onChangeData).not.toHaveBeenCalled()
  })

  it('подписывается на приватную комнату и читает состав только после подключения', async () => {
    const wrapper = mount(GameLobby, {props: {joinedGame: room, profileId: room.id}})
    expect(api.channel).toHaveBeenCalledWith(`lobby:${room.id}`, {config: {private: true}})
    expect(connections[0]!.event).toBe('data is changed')
    expect(reads()).toHaveLength(0)
    connections[0]!.status('SUBSCRIBED')
    await flushPromises()
    expect(reads()).toEqual([['get-game-players', {body: {gameId: room.id}}]])
    expect(rows(wrapper)).toEqual([`borisне готов`])
    expect(wrapper.emitted('busyChange')?.at(-1)).toEqual([false])
  })

  it('по сигналам показывает подтверждение и снятие готовности другого участника', async () => {
    const wrapper = mount(GameLobby, {props: {joinedGame: room, profileId: room.id}})
    connections[0]!.status('SUBSCRIBED')
    await flushPromises()
    api.invoke.mockResolvedValueOnce(roster(true))
    connections[0]!.receive()
    await flushPromises()
    expect(rows(wrapper)).toEqual([`borisготов`])
    connections[0]!.receive()
    await flushPromises()
    expect(rows(wrapper)).toEqual([`borisне готов`])
    expect(reads()).toHaveLength(3)
  })

  it('объединяет сигналы во время чтения в один запрос после текущего', async () => {
    const wrapper = mount(GameLobby, {props: {joinedGame: room, profileId: room.id}})
    const pending = deferred()
    api.invoke.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(roster(true))
    connections[0]!.status('SUBSCRIBED')
    connections[0]!.receive()
    connections[0]!.receive()
    expect(reads()).toHaveLength(1)
    pending.resolve(roster(false))
    await flushPromises()
    expect(reads()).toHaveLength(2)
    expect(rows(wrapper)).toEqual([`borisготов`])
  })

  it.each(['ready', 'settings'])('откладывает сигнал до завершения %s', async (operation) => {
    const wrapper = mount(GameLobby, {attachTo: document.body, props: {joinedGame: room, profileId: room.id}})
    connections[0]!.status('SUBSCRIBED')
    await flushPromises()
    api.invoke.mockClear()
    const pending = deferred()
    api.invoke.mockReturnValueOnce(pending.promise)
    const buttons = wrapper.findAll('button')
    await buttons.find(button => operation === 'ready'
      ? ['Подтвердить готовность', 'Снять готовность'].includes(button.text())
      : button.text() === 'Изменить')!.trigger('click')
    connections[0]!.receive()
    connections[0]!.receive()
    expect(reads()).toHaveLength(0)
    pending.resolve({data: operation === 'ready' ? {isReady: true}
      : {seat_count: 3, turnDurationMinutes: 3}, error: null})
    await flushPromises()
    expect(reads()).toHaveLength(1)
    expect(wrapper.emitted('busyChange')?.at(-1)).toEqual([false])
  })

  it.each(['CHANNEL_ERROR', 'TIMED_OUT'])('показывает %s и позволяет ручное чтение', async (status) => {
    const wrapper = mount(GameLobby, {props: {joinedGame: room, profileId: room.id}})
    connections[0]!.status(status)
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toContain('Не удалось подключить')
    await wrapper.findAll('button').find(button => button.text() === 'Обновить')!.trigger('click')
    await flushPromises()
    expect(rows(wrapper)).toEqual([`borisне готов`])
  })

  it('отклоняет состав другой комнаты и позволяет повтор по сигналу', async () => {
    const wrapper = mount(GameLobby, {props: {joinedGame: room, profileId: room.id}})
    api.invoke.mockResolvedValueOnce({data: {...roster(true).data, gameId: 'other'}, error: null})
    connections[0]!.status('SUBSCRIBED')
    await flushPromises()
    expect(rows(wrapper)).toEqual([])
    expect(wrapper.find('[role="alert"]').exists()).toBe(true)
    connections[0]!.receive()
    await flushPromises()
    expect(rows(wrapper)).toEqual([`borisне готов`])
  })

  it('после закрытия удаляет канал, игнорирует старые сигналы и не запускает отложенный запрос', async () => {
    const onBusyChange = vi.fn()
    const wrapper = mount(GameLobby, {props: {joinedGame: room, profileId: room.id}, attrs: {onBusyChange}})
    const pending = deferred()
    api.invoke.mockReturnValueOnce(pending.promise)
    connections[0]!.status('SUBSCRIBED')
    connections[0]!.receive()
    wrapper.unmount()
    expect(api.removeChannel).toHaveBeenCalledWith(connections[0])
    const busy = onBusyChange.mock.calls.length
    connections[0]!.receive()
    connections[0]!.status('CHANNEL_ERROR')
    connections[0]!.status('SUBSCRIBED')
    pending.resolve(roster(true))
    await flushPromises()
    expect(reads()).toHaveLength(1)
    expect(onBusyChange).toHaveBeenCalledTimes(busy)
  })

  it('без комнаты не создаёт подписку', () => {
    mount(GameLobby, {props: {joinedGame: null, profileId: room.id}})
    expect(api.channel).not.toHaveBeenCalled()
  })

  it('после входа участника обновляет состав и счётчики отдельного лобби', async () => {
    const wrapper = mount(App)
    await flushPromises()
    await wrapper.findAll('form')[0]!.trigger('submit')
    await flushPromises()
    connections[0]!.status('SUBSCRIBED')
    await flushPromises()
    const lobby = wrapper.get('[aria-label="Лобби"]')
    expect(lobby.text()).toContain('Занято: 1')
    expect(wrapper.find('article').exists()).toBe(false)
    const pending = deferred()
    api.invoke.mockReturnValueOnce(pending.promise)
    connections[0]!.receive()
    await flushPromises()
    expect(lobby.text()).toContain('Занято: 1')
    pending.resolve({data: {gameId: room.id, creator_id: room.id, seat_count: 3, turnDurationMinutes: 3, players: [
      {display_name: 'boris', user_id: user, isReady: false, is_bot: false, seat_id: user}, {display_name: 'charlie', user_id: newUser, isReady: false, is_bot: false, seat_id: newUser},
    ]}, error: null})
    await flushPromises()
    expect(lobby.text()).toContain('Занято: 2')
    expect(lobby.text()).toContain('Свободно: 1')
    expect(lobby.text()).toContain('Всего мест: 3')
    expect(lobby.text()).toContain('charlie')
    // Readiness notification still uses the same roster path and does not add seats.
    api.invoke.mockResolvedValueOnce({data: {gameId: room.id, creator_id: room.id, seat_count: 3, turnDurationMinutes: 3, players: [
      {display_name: 'boris', user_id: user, isReady: true, is_bot: false, seat_id: user}, {display_name: 'charlie', user_id: newUser, isReady: false, is_bot: false, seat_id: newUser},
    ]}, error: null})
    connections[0]!.receive()
    await flushPromises()
    expect(rows(wrapper)[0]).toBe(`borisготов`)
    expect(lobby.text()).toContain('Занято: 2')
  })

  it.each(['error', 'wrong-room'])('не меняет занятость по %s, повтор обновляет лобби', async (kind) => {
    const wrapper = mount(App)
    await flushPromises()
    await wrapper.findAll('form')[0]!.trigger('submit')
    await flushPromises()
    connections[0]!.status('SUBSCRIBED')
    await flushPromises()
    api.invoke.mockResolvedValueOnce(kind === 'error'
      ? {data: null, error: new Error('network')}
      : {data: {gameId: 'other-room', players: []}, error: null})
    connections[0]!.receive()
    await flushPromises()
    expect(wrapper.get('[aria-label="Лобби"]').text()).toContain('Занято: 1')
    expect(wrapper.find('[role="alert"]').exists()).toBe(true)
    api.invoke.mockResolvedValueOnce({data: {gameId: room.id, creator_id: room.id, seat_count: 3, turnDurationMinutes: 3, players: [
      {display_name: 'boris', user_id: user, isReady: false, is_bot: false, seat_id: user}, {display_name: 'charlie', user_id: newUser, isReady: false, is_bot: false, seat_id: newUser},
    ]}, error: null})
    connections[0]!.receive()
    await flushPromises()
    expect(wrapper.get('[aria-label="Лобби"]').text()).toContain('Занято: 2')
    expect(wrapper.find('article').exists()).toBe(false)
  })
})

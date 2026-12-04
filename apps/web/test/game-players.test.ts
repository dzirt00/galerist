import {withoutLobbyRestore} from './helpers/without-lobby-restore'
import {passiveRealtime} from './helpers/passive-realtime.js'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {enableAutoUnmount, flushPromises, mount} from '@vue/test-utils'
import App from '../app/pages/index.vue'

const api = vi.hoisted(() => ({invoke: vi.fn()}))
vi.mock('nuxt/app', () => ({
  useNuxtApp: () => ({$supabase: {...passiveRealtime,functions: {invoke: withoutLobbyRestore(api.invoke)}}}),
}))
vi.mock('../app/composable/auth', async () => {
  const {ref} = await import('vue')
  return {useProfile: () => ({
    profile: ref({id: '33333333-3333-4333-8333-333333333333'}),
    isLoadingProfile: ref(false), hasProfileError: ref(false), profileMessage: ref(''), loadProfile: vi.fn(),
  })}
})
enableAutoUnmount(afterEach)

const room = {display_name: 'anna', id: '11111111-1111-4111-8111-111111111111',
  seat_count: 3, occupiedSeatCount: 2, hasPassword: false, turnDurationMinutes: 3}
const otherRoom = {...room, id: '22222222-2222-4222-8222-222222222222'}
const firstUser = '33333333-3333-4333-8333-333333333333'
const secondUser = '44444444-4444-4444-8444-444444444444'
const players = [{display_name: 'anna', user_id: firstUser, isReady: true, is_bot: false, seat_id: firstUser},
  {display_name: 'boris', user_id: secondUser, isReady: false, is_bot: false, seat_id: secondUser}]
const roster = {gameId: room.id, creator_id: room.id, seat_count: 3, turnDurationMinutes: 3, players}
const lobbySelector = '[aria-label="Лобби"]'
type View = ReturnType<typeof mount>
const refreshButton = (wrapper: View) => wrapper.get(lobbySelector).findAll('button').find(button => ['Обновить', 'Загружаем состав…'].includes(button.text()))!
const readyButton = (wrapper: View) => wrapper.get(lobbySelector).get('button')
const playerRows = (wrapper: View) => wrapper.get(lobbySelector).findAll('p').filter((row) => row.find('span').exists())

beforeEach(() => {
  vi.resetAllMocks()
  api.invoke.mockImplementation(async (name, options) => {
    if (name === 'game-list') return {data: [room, otherRoom], error: null}
    if (name === 'join-game') return {data: {...room, id: options.body.gameId}, error: null}
    if (name === 'get-game-players') return {data: {...roster, gameId: options.body.gameId}, error: null}
    if (name === 'ready-to-game') return {data: {isReady: options.body.isReady}, error: null}
    throw new Error('Unexpected function ' + name)
  })
})

async function openLobby(index = 0) {
  const wrapper = mount(App)
  await flushPromises()
  await wrapper.findAll('form')[index]!.trigger('submit')
  await flushPromises()
  return wrapper
}

describe('WEB-004: чтение состава лобби', () => {
  it.each([undefined, null, '', ' ', 42])('WEB-009: отклоняет имя участника %s, затем читает состав повторно', async display_name => {
    const wrapper = await openLobby()
    api.invoke.mockResolvedValueOnce({data: {...roster,
      players: [{...players[0], display_name}]}, error: null})
    await refreshButton(wrapper).trigger('click')
    await flushPromises()
    expect(playerRows(wrapper)).toHaveLength(0)
    expect(wrapper.find('[role="alert"]').exists()).toBe(true)
    await refreshButton(wrapper).trigger('click')
    await flushPromises()
    expect(playerRows(wrapper).map(row => row.findAll('span')[0]!.text())).toEqual(['anna', 'boris'])
    expect(wrapper.get(lobbySelector).text()).not.toContain(firstUser)
    expect(wrapper.get(lobbySelector).text()).not.toContain(secondUser)
  })
  it('загружает состав выбранной комнаты по кнопке и показывает готовность каждого', async () => {
    const wrapper = await openLobby()
    expect(playerRows(wrapper)).toHaveLength(0)
    expect(api.invoke.mock.calls.some(([name]) => name === 'get-game-players')).toBe(false)
    await refreshButton(wrapper).trigger('click')
    await flushPromises()
    expect(api.invoke).toHaveBeenLastCalledWith('get-game-players', {body: {gameId: room.id}})
    expect(playerRows(wrapper)[0]!.findAll('span').slice(0, 2).map(span => span.text()).join(' ')).toMatch(/^anna\s*готов$/)
    expect(playerRows(wrapper)[1]!.findAll('span').slice(0, 2).map(span => span.text()).join(' ')).toMatch(/^boris\s*не готов$/)
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('при новом чтении заменяет состав и сохранённые готовности', async () => {
    const wrapper = await openLobby()
    await refreshButton(wrapper).trigger('click')
    await flushPromises()
    api.invoke.mockResolvedValueOnce({data: {...roster,
      players: [{...players[0], isReady: false}]}, error: null})
    await refreshButton(wrapper).trigger('click')
    await flushPromises()
    expect(playerRows(wrapper)).toHaveLength(1)
    expect(playerRows(wrapper)[0]!.findAll('span').slice(0, 2).map(span => span.text()).join(' ')).toMatch(/^anna\s*не готов$/)
    expect(wrapper.get(lobbySelector).text()).not.toContain(secondUser)
  })

  it('скрывает прежний состав до ответа и блокирует повтор, готовность и смену комнаты', async () => {
    const wrapper = await openLobby()
    await refreshButton(wrapper).trigger('click')
    await flushPromises()
    let resolve!: (value: unknown) => void
    api.invoke.mockReturnValueOnce(new Promise((done) => { resolve = done }))
    await refreshButton(wrapper).trigger('click')
    expect(playerRows(wrapper)).toHaveLength(0)
    expect(refreshButton(wrapper).text()).toBe('Загружаем состав…')
    expect(refreshButton(wrapper).attributes('disabled')).toBeDefined()
    expect(readyButton(wrapper).attributes('disabled')).toBeDefined()
    expect(readyButton(wrapper).text()).not.toBe('Сохраняем…')
    expect(wrapper.find('article').exists()).toBe(false)
    const callCount = api.invoke.mock.calls.length
    await refreshButton(wrapper).trigger('click')
    await readyButton(wrapper).trigger('click')
    expect(api.invoke).toHaveBeenCalledTimes(callCount)
    resolve({data: roster, error: null})
    await flushPromises()
    expect(playerRows(wrapper)).toHaveLength(2)
    expect(refreshButton(wrapper).attributes('disabled')).toBeUndefined()
    expect(readyButton(wrapper).attributes('disabled')).toBeUndefined()
    expect(wrapper.find('article').exists()).toBe(false)
  })

  it('блокирует чтение во время сохранения готовности', async () => {
    const wrapper = await openLobby()
    let resolve!: (value: unknown) => void
    api.invoke.mockReturnValueOnce(new Promise((done) => { resolve = done }))
    await readyButton(wrapper).trigger('click')
    expect(refreshButton(wrapper).attributes('disabled')).toBeDefined()
    const callCount = api.invoke.mock.calls.length
    await refreshButton(wrapper).trigger('click')
    expect(api.invoke).toHaveBeenCalledTimes(callCount)
    resolve({data: {isReady: true}, error: null})
    await flushPromises()
    expect(refreshButton(wrapper).attributes('disabled')).toBeUndefined()
  })

  it.each(['response', 'exception'])('после отказа %s скрывает прежний состав и позволяет повтор', async (kind) => {
    const wrapper = await openLobby()
    await refreshButton(wrapper).trigger('click')
    await flushPromises()
    if (kind === 'response') api.invoke.mockResolvedValueOnce({data: roster, error: new Error('Private diagnostic')})
    else api.invoke.mockRejectedValueOnce(new Error('Private diagnostic'))
    await refreshButton(wrapper).trigger('click')
    await flushPromises()
    expect(playerRows(wrapper)).toHaveLength(0)
    expect(wrapper.find('[role="alert"]').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('Private diagnostic')
    expect(refreshButton(wrapper).attributes('disabled')).toBeUndefined()
    await refreshButton(wrapper).trigger('click')
    await flushPromises()
    expect(playerRows(wrapper)).toHaveLength(2)
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it.each([null, [], true, {}, {players}, {...roster, gameId: otherRoom.id},
    {...roster, players: null}, {...roster, players: [null]},
    {...roster, players: [7]}, {...roster, players: [[]]},
    {...roster, players: [{display_name: 'boris', user_id: '', isReady: true}]},
    {...roster, players: [{display_name: 'anna', user_id: firstUser, isReady: 'true'}]},
    {...roster, players: [players[0], {user_id: secondUser}]}])(
    'отклоняет неверный DTO целиком: %j', async (data) => {
      const wrapper = await openLobby()
      await refreshButton(wrapper).trigger('click')
      await flushPromises()
      api.invoke.mockResolvedValueOnce({data, error: null})
      await refreshButton(wrapper).trigger('click')
      await flushPromises()
      expect(playerRows(wrapper)).toHaveLength(0)
      expect(wrapper.find('[role="alert"]').exists()).toBe(true)
      expect(refreshButton(wrapper).attributes('disabled')).toBeUndefined()
      await refreshButton(wrapper).trigger('click')
      await flushPromises()
      expect(playerRows(wrapper)).toHaveLength(2)
    },
  )

  it('после нового открытия читает состав выбранной комнаты', async () => {
    const previous = await openLobby()
    await refreshButton(previous).trigger('click')
    await flushPromises()
    previous.unmount()
    const wrapper = await openLobby(1)
    expect(wrapper.get(lobbySelector).text()).toContain(otherRoom.display_name)
    expect(playerRows(wrapper)).toHaveLength(0)
    await refreshButton(wrapper).trigger('click')
    await flushPromises()
    expect(api.invoke).toHaveBeenLastCalledWith('get-game-players', {body: {gameId: otherRoom.id}})
    expect(playerRows(wrapper)).toHaveLength(2)
  })
})

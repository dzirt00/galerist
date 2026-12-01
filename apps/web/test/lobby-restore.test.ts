import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {enableAutoUnmount, flushPromises, mount} from '@vue/test-utils'
import {ref, type Ref} from 'vue'
import App from '../app/app.vue'
import {passiveRealtime} from './helpers/passive-realtime'

type Profile = {id: string, display_name: string}
const api = vi.hoisted(() => ({
  invoke: vi.fn(),
  profile: null as unknown as Ref<Profile | null>,
}))

vi.mock('nuxt/app', () => ({
  useNuxtApp: () => ({$supabase: {...passiveRealtime, functions: {invoke: api.invoke}}}),
}))
vi.mock(import('../app/composable/auth'), async (importOriginal) => {
  const {ref} = await import('vue')
  return {...await importOriginal(), useProfile: () => ({
    profile: api.profile,
    isLoadingProfile: ref(false), hasProfileError: ref(false), profileMessage: ref(''), loadProfile: vi.fn(),
  })}
})

enableAutoUnmount(afterEach)

const anna = {id: '11111111-1111-4111-8111-111111111111', display_name: 'Анна'}
const boris = {id: '22222222-2222-4222-8222-222222222222', display_name: 'Борис'}
const room = {
  id: '33333333-3333-4333-8333-333333333333', seat_count: 3, occupiedSeatCount: 2,
  turnDurationMinutes: 7, display_name: boris.display_name, hasPassword: true,
}
const roster = {
  gameId: room.id, creator_id: boris.id, seat_count: 3, turnDurationMinutes: 7,
  players: [anna, boris].map(user => ({
    user_id: user.id, seat_id: user.id, display_name: user.display_name, isReady: false, is_bot: false,
  })),
}
const lobbySelector = '[aria-label="Лобби"]'

beforeEach(() => {
  window.sessionStorage.clear()
  api.profile = ref(null)
  api.invoke.mockReset().mockImplementation(async (name: string) => {
    if (name.startsWith('get-games') || name === 'start-game') return {data: null, error: null}
    if (name === 'game-list') return {data: [], error: null}
    if (name === 'get-game-players') return {data: roster, error: null}
    throw new Error('Unexpected function ' + name)
  })
})

describe('WEB-015: восстановление лобби', () => {
  it.each([anna, boris])('восстанавливает лобби после загрузки профиля $display_name с текущими правами', async profile => {
    const view = mount(App)
    expect(api.invoke).not.toHaveBeenCalled()
    let finish!: (value: unknown) => void
    api.invoke.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    api.profile.value = profile
    await flushPromises()
    expect(api.invoke).toHaveBeenCalledExactlyOnceWith('get-games', {method: 'GET'})
    expect(view.text()).toContain('Проверяем открытое лобби')
    expect(view.text()).not.toContain('Создать комнату')

    finish({data: room, error: null})
    await flushPromises()
    const lobby = view.get(lobbySelector)
    expect(lobby.text()).toContain(boris.display_name)
    expect(api.invoke.mock.calls.some(([name]) => name === 'join-game' || name === 'game-list')).toBe(false)
    await lobby.findAll('button').find(button => button.text() === 'Обновить')!.trigger('click')
    await flushPromises()
    expect(lobby.find('[aria-label="Настройки лобби"]').exists()).toBe(profile.id === boris.id)
  })

  it('передаёт подсказку из вкладки и открывает список после подтверждённого отсутствия лобби', async () => {
    window.sessionStorage.setItem(`galerist:lobby:${anna.id}`, room.id)
    api.invoke.mockResolvedValueOnce({data: null, error: null})
    api.profile.value = anna
    const view = mount(App)
    await flushPromises()
    expect(api.invoke).toHaveBeenCalledWith(`get-games?gameId=${room.id}`, {method: 'GET'})
    expect(api.invoke).toHaveBeenCalledWith('game-list', {method: 'GET'})
    expect(view.text()).toContain('Создать комнату')
    expect(view.find(lobbySelector).exists()).toBe(false)
  })

  it.each([
    {result: {data: null, error: {context: Response.json({error: 'Попробуйте позже'}, {status: 500})}}, message: 'Попробуйте позже'},
    {result: {data: {}, error: null}, message: 'Некорректный ответ сервера'},
    {result: {data: undefined, error: null}, message: 'Некорректный ответ сервера'},
  ])('показывает ошибку «$message» и восстанавливает лобби после повтора', async ({result, message}) => {
    api.profile.value = anna
    api.invoke.mockResolvedValueOnce(result).mockResolvedValueOnce({data: room, error: null})
    const view = mount(App)
    await flushPromises()
    expect(view.get('[role="alert"]').text()).toBe(message)
    expect(view.text()).not.toContain('Создать комнату')
    await view.findAll('button').find(button => button.text() === 'Повторить проверку лобби')!.trigger('click')
    await flushPromises()
    expect(view.get(lobbySelector).text()).toContain(boris.display_name)
    expect(view.find('[role="alert"]').exists()).toBe(false)
  })

  it('игнорирует ошибку прежнего профиля после асинхронного чтения сообщения', async () => {
    let finish!: (value: unknown) => void
    const response = new Response(null, {status: 500})
    const read = vi.spyOn(response, 'json').mockReturnValue(new Promise(resolve => { finish = resolve }))
    api.invoke.mockResolvedValueOnce({data: null, error: {context: response}})
    api.profile.value = anna
    const view = mount(App)
    await flushPromises()
    expect(read).toHaveBeenCalled()
    api.profile.value = boris
    await flushPromises()
    finish({error: 'Устаревший ответ'})
    await flushPromises()
    expect(view.text()).toContain('Создать комнату')
    expect(view.text()).not.toContain('Устаревший ответ')
  })

  it('игнорирует успешный ответ прежнего профиля', async () => {
    let finish!: (value: unknown) => void
    api.invoke.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    api.profile.value = anna
    const view = mount(App)
    api.profile.value = boris
    await flushPromises()
    finish({data: room, error: null})
    await flushPromises()
    expect(view.text()).toContain('Создать комнату')
    expect(view.find(lobbySelector).exists()).toBe(false)
  })
})

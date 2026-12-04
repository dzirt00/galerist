import {withoutLobbyRestore} from './helpers/without-lobby-restore'
import {passiveRealtime} from './helpers/passive-realtime.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import App from '../app/pages/index.vue'
import SignInForm from '../app/SignInForm.vue'

const api = vi.hoisted(() => ({
  getSession: vi.fn(),
  signInAnonymously: vi.fn(),
  signOut: vi.fn(),
  onAuthStateChange: vi.fn(),
  unsubscribe: vi.fn(),
  removeChannel: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  maybeSingle: vi.fn(),
  invoke: vi.fn(),
}))

vi.mock('nuxt/app', () => ({
  useNuxtApp: () => ({
    $supabase: {...passiveRealtime,
      removeChannel: api.removeChannel,
      auth: {getSession: api.getSession, signInAnonymously: api.signInAnonymously,
        signOut: api.signOut, onAuthStateChange: api.onAuthStateChange},
      from: api.from,
      functions: {invoke: withoutLobbyRestore(api.invoke)},
    },
  }),
}))

enableAutoUnmount(afterEach)

const userId = '11111111-1111-4111-8111-111111111111'
const otherId = '22222222-2222-4222-8222-222222222222'
const ownProfile = {id: userId, created_at: '2026-10-19T00:00:00Z', display_name: 'анна'}
const signedIn = { data: { session: { user: { id: userId } } }, error: null }
const signedOut = { data: { session: null }, error: null }

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

beforeEach(() => {
  vi.resetAllMocks()
  api.invoke.mockResolvedValue({data: [], error: null})
  window.history.replaceState(null, '', '/')
  api.getSession.mockResolvedValue(signedOut)
  api.signInAnonymously.mockResolvedValue(signedIn)
  api.signOut.mockResolvedValue({error: null})
  api.onAuthStateChange.mockReturnValue({data: {subscription: {unsubscribe: api.unsubscribe}}})
  api.removeChannel.mockResolvedValue('ok')
  api.from.mockReturnValue({ select: api.select })
  api.select.mockReturnValue({ eq: api.eq })
  api.eq.mockReturnValue({ maybeSingle: api.maybeSingle })
  api.maybeSingle.mockResolvedValue({ data: ownProfile, error: null })
})

describe('Вход по имени', () => {
  it.each(['   ', 'я'.repeat(31)])('не отправляет недопустимое имя %j', async (name) => {
    const wrapper = mount(SignInForm)
    await wrapper.get('input#displayName').setValue(name)
    await wrapper.get('form').trigger('submit')
    expect(api.signInAnonymously).not.toHaveBeenCalled()
    expect(wrapper.get('[role="status"]').text()).toContain('Введите имя')
  })

  it('игнорирует успешный ответ после размонтирования формы', async () => {
    const request = deferred<typeof signedIn>()
    api.signInAnonymously.mockReturnValueOnce(request.promise)
    const wrapper = mount(SignInForm)
    await wrapper.get('input#displayName').setValue('Анна')
    await wrapper.get('form').trigger('submit')
    wrapper.unmount()
    request.resolve(signedIn)
    await flushPromises()
    expect(wrapper.emitted('signedIn')).toBeUndefined()
  })
})


describe('WEB-001: вход и собственный профиль', () => {
  it.each(['', '   ', null, 42, undefined])('отклоняет профиль с некорректным именем %j', async (name) => {
    api.getSession.mockResolvedValue(signedIn)
    api.maybeSingle.mockResolvedValue({data: {...ownProfile, display_name: name}, error: null})
    const wrapper = mount(App)
    await flushPromises()
    expect(wrapper.text()).toContain('Некорректный ответ сервера')
    expect(wrapper.find('section').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Профиль загружен')
  })
  it('без сессии показывает форму и не запрашивает профили', async () => {
    const wrapper = mount(App)
    await flushPromises()

    expect(wrapper.find('input#displayName').exists()).toBe(true)
    expect(wrapper.find('input[type="email"]').exists()).toBe(false)
    expect(wrapper.get('input').attributes('required')).toBeDefined()
    expect(api.getSession).toHaveBeenCalledTimes(1)
    expect(api.from).not.toHaveBeenCalled()
    expect(wrapper.find('section').exists()).toBe(false)
    expect(wrapper.find('input[type="number"]').exists()).toBe(false)
  })

  it('входит по имени и сразу открывает игровые комнаты', async () => {
    const request = deferred<typeof signedIn>()
    api.signInAnonymously.mockReturnValueOnce(request.promise)
    const wrapper = mount(App)
    await flushPromises()
    await wrapper.get('input#displayName').setValue('  Анна  ')
    await wrapper.get('form').trigger('submit')

    expect(api.signInAnonymously).toHaveBeenCalledWith({options: {data: {display_name: 'Анна'}}})
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeDefined()
    await wrapper.get('form').trigger('submit')
    expect(api.signInAnonymously).toHaveBeenCalledTimes(1)

    api.getSession.mockResolvedValue(signedIn)
    api.invoke.mockResolvedValue({data: null, error: null})
    request.resolve(signedIn)
    await flushPromises()
    expect(wrapper.text()).toContain(ownProfile.display_name)
    expect(wrapper.text()).toContain('Создать комнату')
    expect(wrapper.find('input#displayName').exists()).toBe(false)
  })

  it.each(['response', 'exception'])('при ошибке входа (%s) разрешает новую попытку', async (kind) => {
    if (kind === 'response') {
      api.signInAnonymously.mockResolvedValueOnce({error: {message: 'Вход отклонён'}})
    } else {
      api.signInAnonymously.mockRejectedValueOnce(new Error('offline'))
    }
    const wrapper = mount(App)
    await flushPromises()
    await wrapper.get('input#displayName').setValue('Анна')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('[role="status"]').text()).toContain(kind === 'response' ? 'Вход отклонён' : 'Не удалось войти')
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeUndefined()

    api.getSession.mockResolvedValue(signedIn)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.text()).toContain(ownProfile.display_name)
  })


  it('показывает загрузку, затем профиль из сохранённой сессии; повторное открытие восстанавливает его', async () => {
    const request = deferred<typeof signedIn>()
    api.getSession.mockReturnValueOnce(request.promise).mockResolvedValue(signedIn)
    const wrapper = mount(App)
    await flushPromises()
    expect(wrapper.text()).toContain('Загружаем профиль…')
    expect(wrapper.find('form').exists()).toBe(false)

    request.resolve(signedIn)
    await flushPromises()
    expect(api.from).toHaveBeenCalledWith('profiles')
    expect(api.select).toHaveBeenCalledWith('id, created_at, display_name')
    expect(api.eq).toHaveBeenCalledWith('id', userId)
    expect(wrapper.get('section').text()).toContain('Мой профиль')
    expect(wrapper.get('section').text()).toContain(ownProfile.display_name)
    expect(wrapper.get('section').text()).not.toContain(userId)
    expect(wrapper.text()).not.toContain(otherId)
    expect(wrapper.find('input[type="email"]').exists()).toBe(false)
    expect(wrapper.find('input[type="number"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Загружаем профиль…')
    wrapper.unmount()

    const reopened = mount(App)
    await flushPromises()
    expect(reopened.get('section').text()).toContain(ownProfile.display_name)
    expect(api.signInAnonymously).not.toHaveBeenCalled()
  })

  it.each(['session', 'query', 'missing', 'exception'])(
    'при ошибке (%s) показывает повтор без формы и загружает профиль без повторного входа',
    async (kind) => {
      api.getSession.mockResolvedValue(signedIn)
      if (kind === 'session') {
        api.getSession.mockResolvedValueOnce({ data: { session: null }, error: { message: 'test' } })
      } else if (kind === 'query') {
        api.maybeSingle.mockResolvedValueOnce({ data: null, error: { message: 'test' } })
      } else if (kind === 'missing') {
        api.maybeSingle.mockResolvedValueOnce({ data: null, error: null })
      } else {
        api.maybeSingle.mockRejectedValueOnce(new Error('offline'))
      }
      const wrapper = mount(App)
      await flushPromises()
      expect(wrapper.find('form').exists()).toBe(false)
      expect(wrapper.find('section').exists()).toBe(false)
      const previousMessage = wrapper.get('[role="status"]').text()
      expect(previousMessage).not.toContain('Профиль загружен')
      expect(wrapper.get('button').text()).toBe('Повторить загрузку')

      const request = deferred<{ data: typeof ownProfile; error: null }>()
      api.maybeSingle.mockReturnValueOnce(request.promise)
      await wrapper.get('button').trigger('click')
      await flushPromises()
      expect(wrapper.text()).toContain('Загружаем профиль…')
      expect(wrapper.text()).not.toContain(previousMessage)
      expect(wrapper.find('button').exists()).toBe(false)

      request.resolve({ data: ownProfile, error: null })
      await flushPromises()
      expect(wrapper.get('section').text()).toContain(ownProfile.display_name)
      expect(wrapper.findAll('button').some((button) => button.text() === 'Повторить загрузку')).toBe(false)
      expect(wrapper.find('input[type="email"]').exists()).toBe(false)
      expect(wrapper.find('input[type="number"]').exists()).toBe(false)
      expect(api.signInAnonymously).not.toHaveBeenCalled()
    },
  )

})

it('ошибка выхода из аккаунта сохраняет лобби, подтверждённый выход закрывает подписку', async () => {
  const gameId = '33333333-3333-4333-8333-333333333333'
  api.getSession.mockResolvedValue(signedIn)
  const wrapper = mount(App)
  await flushPromises()
  await wrapper.findAll('button').find(button => button.text() === 'Создать комнату')!.trigger('click')
  await wrapper.get('#countPlayers').setValue('2')
  api.invoke.mockResolvedValueOnce({data: {id: gameId, creator_id: userId, seat_count: 2, hasPassword: false,
    occupiedSeats: [{user_id: userId}], turnDurationMinutes: 3, display_name: 'анна'}, error: null})
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(wrapper.find('[aria-label="Лобби"]').exists()).toBe(true)
  const signOut = wrapper.findAll('button').find(button => button.text() === 'Выйти из аккаунта')!
  expect(wrapper.text()).toContain('Выйти из комнаты')
  api.signOut.mockResolvedValueOnce({error: {message: 'Сервер отклонил выход'}})
  await signOut.trigger('click')
  await flushPromises()
  expect(wrapper.text()).toContain('Сервер отклонил выход')
  expect(wrapper.find('[aria-label="Лобби"]').exists()).toBe(true)
  await signOut.trigger('click')
  await flushPromises()
  expect(api.signOut).toHaveBeenLastCalledWith({scope: 'local'})
  expect(api.invoke.mock.calls.some(([endpoint]) => endpoint === 'leave-game')).toBe(false)
  expect(wrapper.find('[aria-label="Лобби"]').exists()).toBe(false)
  expect(wrapper.findComponent(SignInForm).exists()).toBe(true)
  expect(api.removeChannel).toHaveBeenCalled()
  wrapper.unmount()
  expect(api.unsubscribe).toHaveBeenCalledOnce()
})

it('событие выхода инвалидирует ответ незавершённого запроса профиля', async () => {
  api.getSession.mockResolvedValue(signedIn)
  const query = deferred<{data: typeof ownProfile, error: null}>()
  api.maybeSingle.mockReturnValueOnce(query.promise)
  const wrapper = mount(App)
  await flushPromises()
  api.onAuthStateChange.mock.calls[0]![0]('SIGNED_OUT')
  query.resolve({data: ownProfile, error: null})
  await flushPromises()
  expect(wrapper.text()).not.toContain('Мой профиль')
  expect(wrapper.findComponent(SignInForm).exists()).toBe(true)
})

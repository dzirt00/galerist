<script lang="ts" setup>
import {useNuxtApp} from 'nuxt/app'
import {computed, onMounted, onUnmounted, shallowRef, ref, watch} from 'vue'
import SignInForm from '../SignInForm.vue'
import {useProfile} from '../composable/auth'
import CreateGameForm from '../CreateGameForm.vue'
import GameList from '../GameList.vue'
import type {GameListItem} from '../types/lobby'
import GameLobby from '../GameLobby.vue'
import GameSession from '../GameSession.vue'
import {getFunctionError, getFunctionErrorMessage, isGameEndedError} from '../utils/api-errors'
import {isGameListItem, readGameView, type GameView} from '../utils/lobby-validation'
import {isUUID} from '../utils/validation'

interface ChangeData {
  seat_count: number
  turnDurationMinutes: number
}

const createdGame = shallowRef<GameListItem | null>(null)
const gameSession = shallowRef<GameView | null>(null)
const lobbyMessage = ref('')
const isCreateFormOpen = ref(false)
const lobbyRestore = ref<'idle' | 'loading' | 'done' | 'error'>('idle')
const lobbyRestoreMessage = ref('')
const hasMounted = ref(false)
const restoreFallback = 'Не удалось восстановить лобби. Попробуйте ещё раз.'
const {$supabase} = useNuxtApp()
let restoreRequest = 0

const {
  profile,
  isLoadingProfile,
  hasProfileError,
  profileMessage,
  loadProfile,
  isSigningOut,
  signOut,
} = useProfile()
const isCheckingProfile = computed(() => !hasMounted.value || isLoadingProfile.value)
const showSignIn = computed(() => !profile.value && !isCheckingProfile.value && !hasProfileError.value)
const isRestoringLobby = computed(() => lobbyRestore.value === 'loading')
const canRetryLobbyRestore = computed(() => lobbyRestore.value === 'error')
const showLobbyListActions = computed(() => lobbyRestore.value === 'done' &&
  createdGame.value === null && gameSession.value === null)
const showCreateGame = computed(() => showLobbyListActions.value && isCreateFormOpen.value)
const showCreateButton = computed(() => showLobbyListActions.value && !isCreateFormOpen.value)
const profileInitial = computed(() => Array.from(profile.value?.display_name?.trim() ?? '')[0]?.toLocaleUpperCase('ru') ?? '')
const showAccountScene = computed(() => gameSession.value === null)
const isGuest = computed(() => profile.value === null)
const statusMessage = computed(() => profile.value && profileMessage.value === 'Профиль загружен' ? '' : profileMessage.value)

const openCreateForm = () => {
  if (showCreateButton.value) isCreateFormOpen.value = true
}
const closeCreateForm = () => {
  isCreateFormOpen.value = false
}
const clearProfileMessage = () => {
  profileMessage.value = ''
}
const openLobby = (game: GameListItem) => {
  lobbyMessage.value = ''
  createdGame.value = game
  isCreateFormOpen.value = false
  if (profile.value) rememberLobby(profile.value.id, game.id)
}
const closeLobby = (message?: string) => {
  lobbyMessage.value = message ?? ''
  createdGame.value = null
  if (profile.value) rememberLobby(profile.value.id, null)
}
const openGameSession = (view: GameView) => {
  if (createdGame.value?.id !== view.gameId) return
  closeLobby()
  gameSession.value = view
}
const closeGameSession = (message: string) => {
  gameSession.value = null
  lobbyMessage.value = message
  const url = new URL(window.location.href)
  url.searchParams.delete('gameId')
  window.history.replaceState(window.history.state, '', url)
}
const createGameAfterFinish = () => {
  closeGameSession('')
  openCreateForm()
}
const editState = (changeData: ChangeData) => {
  if (createdGame.value === null) return
  createdGame.value = {...createdGame.value, ...changeData}
}
const updateOccupiedSeatCount = (value: number) => {
  if (createdGame.value === null) return
  createdGame.value = {...createdGame.value, occupiedSeatCount: value}
}

function rememberLobby(profileId: string, gameId: string | null) {
  const key = `galerist:lobby:${profileId}`
  try {
    if (gameId === null) window.sessionStorage.removeItem(key)
    else window.sessionStorage.setItem(key, gameId)
  } catch {
    // The server can find a lobby when storage is unavailable.
  }
}

function getLobbyHint(profileId: string) {
  try {
    return window.sessionStorage.getItem(`galerist:lobby:${profileId}`)
  } catch {
    return null
  }
}

const restoreLobby = async () => {
  const profileId = profile.value?.id
  if (!profileId || createdGame.value || isRestoringLobby.value) return
  const request = ++restoreRequest
  const isCurrent = () => request === restoreRequest && profile.value?.id === profileId && createdGame.value === null
  const hint = getLobbyHint(profileId)
  const endpoint = isUUID(hint) ? `get-games?gameId=${hint}` : 'get-games'
  const linkedId = new URLSearchParams(window.location.search).get('gameId')
  const linkedGameId = isUUID(linkedId) ? linkedId.toLowerCase() : null
  lobbyRestoreMessage.value = ''
  lobbyRestore.value = 'loading'

  try {
    if (linkedGameId === null) {
      const {data, error} = await $supabase.functions.invoke(endpoint, {method: 'GET'})
      if (!isCurrent()) return
      if (error) {
        const message = await getFunctionErrorMessage(error, restoreFallback)
        if (!isCurrent()) return
        lobbyRestoreMessage.value = message
        lobbyRestore.value = 'error'
        return
      }
      if (data !== null) {
        if (!isGameListItem(data) || data.occupiedSeatCount < 1) {
          lobbyRestoreMessage.value = 'Некорректный ответ сервера'
          lobbyRestore.value = 'error'
          return
        }
        openLobby(data)
        lobbyRestore.value = 'done'
        return
      }
    }

    const gameEndpoint = linkedGameId === null ? 'start-game' : `start-game?gameId=${linkedGameId}`
    const result = await $supabase.functions.invoke(gameEndpoint, {method: 'GET'})
    if (!isCurrent()) return
    if (result.error) {
      const failure = await getFunctionError(result.error, 'Не удалось восстановить партию. Попробуйте ещё раз.')
      if (!isCurrent()) return
      if (isGameEndedError(failure)) {
        closeGameSession(failure.message)
        lobbyRestore.value = 'done'
        return
      }
      lobbyRestoreMessage.value = failure.message
      lobbyRestore.value = 'error'
      return
    }
    const view = readGameView(result.data, linkedGameId, profileId)
    if (result.data !== null && view === null) {
      lobbyRestoreMessage.value = 'Некорректный ответ сервера'
      lobbyRestore.value = 'error'
      return
    }

    rememberLobby(profileId, null)
    gameSession.value = view
    lobbyRestore.value = 'done'
  } catch {
    if (!isCurrent()) return
    lobbyRestore.value = 'error'
    lobbyRestoreMessage.value = restoreFallback
  }
}

onMounted(() => {
  hasMounted.value = true
  watch(() => profile.value?.id, (profileId) => {
    restoreRequest++
    createdGame.value = null
    gameSession.value = null
    lobbyMessage.value = ''
    isCreateFormOpen.value = false
    lobbyRestoreMessage.value = ''
    lobbyRestore.value = 'idle'
    if (profileId) void restoreLobby()
  }, {immediate: true})
})
onUnmounted(() => { restoreRequest++ })
</script>

<template>
  <div class="account-shell">
    <header v-if="showAccountScene" class="account-topbar" :class="{'account-topbar--guest': isGuest}">
      <div class="account-brand">
        <span class="account-brand__mark" aria-hidden="true"><span>Г</span></span>
        <strong>Галерист</strong>
        <NuxtLink class="account-rules" to="/rules">Правила игры</NuxtLink>
      </div>
      <section v-if="profile" class="account-profile" aria-label="Мой профиль">
        <span class="account-profile__avatar" aria-hidden="true">{{ profileInitial }}</span>
        <div class="account-profile__name">
          <span>Мой профиль</span>
          <strong>{{ profile.display_name }}</strong>
        </div>
      </section>
      <button v-if="profile" class="account-button account-signout" type="button" :disabled="isSigningOut" @click="signOut">
        Выйти из аккаунта
      </button>
    </header>

    <main v-if="showAccountScene" class="account-scene">
      <div v-if="isGuest" class="account-card account-card--auth">
        <div v-if="isCheckingProfile" class="account-state">
          <h1>Личный кабинет</h1>
          <p role="status"><span class="account-spinner" aria-hidden="true" /> Загружаем профиль…</p>
        </div>
        <div v-else-if="hasProfileError" class="account-state">
          <h1>Не удалось открыть кабинет</h1>
          <p role="status">{{ statusMessage }}</p>
          <button class="account-button--primary" type="button" @click="loadProfile">Повторить загрузку</button>
        </div>
        <template v-else>
          <p v-if="statusMessage" class="account-auth-message" role="status">{{ statusMessage }}</p>
          <SignInForm v-if="showSignIn" @submit="clearProfileMessage" />
        </template>
      </div>
      <div v-else-if="profile" class="account-card">
        <p v-if="lobbyMessage" class="account-notice" role="status">{{ lobbyMessage }}</p>
        <p v-if="statusMessage" class="account-notice" role="status">{{ statusMessage }}</p>
        <header v-if="showLobbyListActions" class="account-card__intro">
          <p class="account-kicker">Личный кабинет</p>
          <h1>Игровые комнаты</h1>
          <button v-if="showCreateButton" class="account-button account-button--primary" type="button" @click="openCreateForm">
            Создать комнату
          </button>
        </header>
        <section v-if="showCreateGame" class="account-create" aria-labelledby="create-room-title">
          <h2 id="create-room-title">Новая комната</h2>
          <CreateGameForm
            @game-created="openLobby"
            @lobby-returned="openLobby"
            @cancel="closeCreateForm"
          />
        </section>
        <GameList
          v-if="showLobbyListActions"
          @lobby-returned="openLobby"
          @game-joined="openLobby"
        />
        <GameLobby
          v-if="createdGame"
          :key="createdGame.id"
          :profile-id="profile.id"
          :joined-game="createdGame"
          @change-data="editState"
          @occupied-seat-count-change="updateOccupiedSeatCount"
          @leave-room="closeLobby"
          @game-started="openGameSession"
        />
        <div v-if="isRestoringLobby" class="account-state">
          <h1>Игровые комнаты</h1>
          <p role="status"><span class="account-spinner" aria-hidden="true" /> Проверяем открытое лобби…</p>
        </div>
        <div v-if="canRetryLobbyRestore" class="account-state">
          <h1>Игровые комнаты</h1>
          <p role="alert">{{ lobbyRestoreMessage }}</p>
          <button class="account-button" type="button" @click="restoreLobby">Повторить проверку лобби</button>
        </div>
      </div>
    </main>
    <template v-else-if="profile">
      <p v-if="statusMessage" class="account-game-message" role="status">{{ statusMessage }}</p>
      <GameSession
        v-if="gameSession" :key="gameSession.gameId" :initial-game="gameSession" :profile-id="profile.id"
        @cancelled="closeGameSession" @create-game="createGameAfterFinish">
        <template #account>
          <button type="button" :disabled="isSigningOut" @click="signOut">Выйти из аккаунта</button>
        </template>
      </GameSession>
    </template>
  </div>
</template>

<style src="../assets/account.css"></style>

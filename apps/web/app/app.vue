<script lang="ts" setup>
import {useNuxtApp} from 'nuxt/app'
import {computed, onMounted, onUnmounted, shallowRef, ref, watch} from 'vue'
import SignInForm from './SignInForm.vue'
import {useProfile} from './composable/auth'
import CreateGameForm from './CreateGameForm.vue'
import GameList from './GameList.vue'
import type {GameListItem} from './types/lobby'
import GameLobby from './GameLobby.vue'
import {getFunctionErrorMessage} from './utils/api-errors'
import {isGameListItem, type SetupView} from './utils/lobby-validation'
import {isUUID} from './utils/validation'

interface ChangeData {
  seat_count: number
  turnDurationMinutes: number
}

const createdGame = shallowRef<GameListItem | null>(null)
const setup = shallowRef<SetupView | null>(null)
const lobbyMessage = ref('')
const isCreateFormOpen = ref(false)
const lobbyRestore = ref<'idle' | 'loading' | 'done' | 'error'>('idle')
const lobbyRestoreMessage = ref('')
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
const showSignIn = computed(() => !profile.value && !isLoadingProfile.value && !hasProfileError.value)
const isRestoringLobby = computed(() => lobbyRestore.value === 'loading')
const canRetryLobbyRestore = computed(() => lobbyRestore.value === 'error')
const showLobbyListActions = computed(() => lobbyRestore.value === 'done' &&
  createdGame.value === null && setup.value === null)
const showCreateGame = computed(() => showLobbyListActions.value && isCreateFormOpen.value)
const showCreateButton = computed(() => showLobbyListActions.value && !isCreateFormOpen.value)
const setupPlayer = computed(() => setup.value?.players.find(
  player => player.id === setup.value?.currentStartingLocationPlayerId,
))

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
const openSetup = (view: SetupView) => {
  if (createdGame.value?.id !== view.gameId) return
  closeLobby()
  setup.value = view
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
  lobbyRestoreMessage.value = ''
  lobbyRestore.value = 'loading'

  try {
    const {data, error} = await $supabase.functions.invoke(endpoint, {method: 'GET'})
    if (!isCurrent()) return

    if (error) {
      const message = await getFunctionErrorMessage(error, restoreFallback)
      if (!isCurrent()) return
      lobbyRestoreMessage.value = message
      lobbyRestore.value = 'error'
      return
    }

    if (data !== null && (!isGameListItem(data) || data.occupiedSeatCount < 1)) {
      lobbyRestoreMessage.value = 'Некорректный ответ сервера'
      lobbyRestore.value = 'error'
      return
    }

    if (data === null) rememberLobby(profileId, null)
    else openLobby(data)
    lobbyRestore.value = 'done'
  } catch {
    if (!isCurrent()) return
    lobbyRestore.value = 'error'
    lobbyRestoreMessage.value = restoreFallback
  }
}

onMounted(() => {
  watch(() => profile.value?.id, (profileId) => {
    restoreRequest++
    createdGame.value = null
    setup.value = null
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
  <SignInForm
    v-if="showSignIn"
    @submit="clearProfileMessage"
  />
  <p v-if="profileMessage" role="status">{{ profileMessage }}</p>

  <section v-if="profile">
    <h2>Мой профиль</h2>
    <p>{{ profile.display_name }}</p>
    <button type="button" :disabled="isSigningOut" @click="signOut">Выйти из аккаунта</button>
    <p v-if="lobbyMessage" role="status">{{ lobbyMessage }}</p>

    <CreateGameForm
      v-if="showCreateGame"
      @game-created="openLobby"
      @lobby-returned="openLobby"
      @cancel="closeCreateForm"
    />
    <button v-if="showCreateButton" type="button" @click="openCreateForm">Создать комнату</button>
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
      @game-started="openSetup"
    />
    <section v-if="setup" aria-label="Подготовка партии">
      <h2>Подготовка партии</h2>
      <ul aria-label="Участники партии">
        <li v-for="player in setup.players" :key="player.id">{{ player.name }}</li>
      </ul>
      <p v-if="setupPlayer">Выбирает стартовую локацию: {{ setupPlayer.name }}</p>
      <h3>Ваши цели</h3>
      <p>Куратор: {{ setup.goals.curatorGoal.id }}</p>
      <p>Дилер: {{ setup.goals.dealerGoal.id }}</p>
    </section>
  </section>
  <p v-if="isLoadingProfile">Загружаем профиль…</p>
  <button
    v-if="hasProfileError"
    type="button"
    :disabled="isLoadingProfile"
    @click="loadProfile()"
  >
    Повторить загрузку
  </button>
  <p v-if="isRestoringLobby" role="status">Проверяем открытое лобби…</p>
  <div v-if="canRetryLobbyRestore">
    <p role="alert">{{ lobbyRestoreMessage }}</p>
    <button type="button" @click="restoreLobby">Повторить проверку лобби</button>
  </div>
</template>

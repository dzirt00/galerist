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
import {isGameListItem} from './utils/lobby-validation'
import {isUUID} from './utils/validation'

interface ChangeData {
  seat_count: number
  turnDurationMinutes: number
}

const createdGame = shallowRef<GameListItem | null>(null)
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
} = useProfile()
const showSignIn = computed(() => !profile.value && !isLoadingProfile.value && !hasProfileError.value)
const isRestoringLobby = computed(() => lobbyRestore.value === 'loading')
const canRetryLobbyRestore = computed(() => lobbyRestore.value === 'error')
const showLobbyListActions = computed(() => lobbyRestore.value === 'done' && createdGame.value === null)
const showCreateGame = computed(() => showLobbyListActions.value && isCreateFormOpen.value)
const showCreateButton = computed(() => showLobbyListActions.value && !isCreateFormOpen.value)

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
  createdGame.value = game
  isCreateFormOpen.value = false
  if (profile.value) rememberLobby(profile.value.id, game.id)
}
const closeLobby = () => {
  createdGame.value = null
  if (profile.value) rememberLobby(profile.value.id, null)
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
    />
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

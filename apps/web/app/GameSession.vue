<script setup lang="ts">
import {useNuxtApp} from 'nuxt/app'
import {createPinia, storeToRefs} from 'pinia'
import {computed, onMounted, onUnmounted, ref, shallowRef} from 'vue'
import GameSessionFeedback from './GameSessionFeedback.vue'
import GameTable from './GameTable.vue'
import {useGameSessionStore} from './stores/game-session'
import type {PlayingAction} from './types/playing-action'
import {getFunctionError, getFunctionErrorMessage} from './utils/api-errors'
import {isStateVersion, readGameView, startingLocationLabels, type GameView, type StartingLocationId} from './utils/lobby-validation'
import {isRecord} from './utils/validation'

const props = defineProps<{initialGame: GameView, profileId: string}>()
const {$supabase} = useNuxtApp()
const store = useGameSessionStore(createPinia())
store.acceptView(props.initialGame)
const {game: storedGame, journal} = storeToRefs(store)
const game = computed(() => storedGame.value ?? props.initialGame)
const gameId = props.initialGame.gameId
const gameLink = `?gameId=${gameId}`
const refreshError = ref('')
const commandError = ref('')
const isSubmitting = ref(false)
const isReading = ref(false)
const isConnected = ref(false)
const readFallback = 'Не удалось обновить партию. Попробуйте ещё раз.'
const commandFallback = 'Не удалось подтвердить команду. Попробуйте ещё раз.'

type Action = {type: 'chooseStartingLocation', locationId: StartingLocationId} |
  {type: 'chooseBotStartingLocation'} | {type: 'startGame'} | PlayingAction
type Request = {gameId: string, clientTurnId: string, stateVersion: number, actions: [Action]}
const pendingRequest = shallowRef<Request | null>(null)

const isSetup = computed(() => game.value.phase === 'setup')
const isFinished = computed(() => game.value.phase === 'finished')
const title = computed(() => isSetup.value ? 'Подготовка партии' : isFinished.value ? 'Партия завершена' : 'Партия')
const chooser = computed(() => {
  const view = game.value
  return view.phase === 'setup' ? view.players.find(player => player.id === view.currentStartingLocationPlayerId) : undefined
})
const activePlayer = computed(() => game.value.players.find(player => player.id === game.value.activePlayerId))
const tableGame = computed(() => game.value.phase !== 'setup' && game.value.board ? game.value : null)
const networkStatus = computed(() => {
  if (isFinished.value) return 'Партия доступна для просмотра'
  if (isSubmitting.value) return 'Подтверждаем команду…'
  if (refreshError.value) return 'Состояние партии требует обновления.'
  if (isReading.value) return 'Обновляем партию…'
  return isConnected.value ? 'Синхронизация подключена' : 'Подключаем синхронизацию…'
})
const isSetupComplete = computed(() => game.value.phase === 'setup' && game.value.setupStage === 'complete')
const isOwner = computed(() => game.value.creatorId === props.profileId)
const canChoose = computed(() => chooser.value?.id === props.profileId)
const showStart = computed(() => isSetupComplete.value && isOwner.value)
const showBotChoice = computed(() => isOwner.value && chooser.value?.kind === 'bot')
const setupMessage = computed(() => {
  if (isSetupComplete.value) {
    return isOwner.value ? 'Все стартовые локации выбраны.' : 'Все стартовые локации выбраны. Создатель комнаты запустит игру.'
  }
  if (canChoose.value) return 'Ваш выбор. Нажмите на одну из свободных стартовых локаций.'
  if (showBotChoice.value) return 'Сейчас очередь бота. Нажмите кнопку под списком, чтобы сервер назначил ему локацию.'
  return chooser.value ? `Ожидаем выбор стартовой локации от игрока «${chooser.value.name}».` : ''
})
const canSubmit = computed(() => !isSubmitting.value && pendingRequest.value === null)
const canRetry = computed(() => pendingRequest.value !== null && !isSubmitting.value)
const canStart = computed(() => showStart.value && canSubmit.value)
const canSelectBotLocation = computed(() => showBotChoice.value && canSubmit.value)
const canSelectLocation = computed(() => canChoose.value && canSubmit.value)
const locationOptions = computed(() => game.value.phase === 'setup'
  ? game.value.availableStartingLocationIds.map(id => ({id, label: startingLocationLabels[id]}))
  : [])

let active = true
let refreshQueued = false
let timer: ReturnType<typeof setInterval> | undefined
let channel: ReturnType<typeof $supabase.channel> | undefined

async function refresh() {
  if (!active) return
  if (isReading.value) {
    refreshQueued = true
    return
  }
  isReading.value = true
  try {
    const {data, error} = await $supabase.functions.invoke(`start-game${gameLink}`, {method: 'GET'})
    if (!active) return
    if (error) {
      const message = await getFunctionErrorMessage(error, readFallback)
      if (active) refreshError.value = message
      return
    }
    const view = readGameView(data, gameId, props.profileId)
    if (!view) {
      refreshError.value = readFallback
      return
    }
    store.acceptView(view)
    refreshError.value = ''
  } catch {
    if (active) refreshError.value = readFallback
  } finally {
    isReading.value = false
    if (refreshQueued) {
      refreshQueued = false
      void refresh()
    }
  }
}

const chooseLocation = (locationId: StartingLocationId) => {
  if (canSelectLocation.value && locationOptions.value.some(option => option.id === locationId)) {
    submit({type: 'chooseStartingLocation', locationId})
  }
}
const startGame = () => {
  if (canStart.value) submit({type: 'startGame'})
}
const chooseBotLocation = () => {
  if (canSelectBotLocation.value) submit({type: 'chooseBotStartingLocation'})
}
const submitTurn = (command: PlayingAction, version: number) => {
  if (canSubmit.value && version === game.value.stateVersion) submit(command)
}
const retry = () => {
  if (canRetry.value && pendingRequest.value) void send(pendingRequest.value)
}

function submit(action: Action) {
  try {
    const request: Request = {gameId, clientTurnId: crypto.randomUUID(), stateVersion: game.value.stateVersion, actions: [action]}
    pendingRequest.value = request
    void send(request)
  } catch {
    commandError.value = commandFallback
  }
}

async function send(request: Request) {
  isSubmitting.value = true
  commandError.value = ''
  try {
    const {data, error} = await $supabase.functions.invoke('submit-action', {body: request})
    if (!active) return
    if (error) {
      const failure = await getFunctionError(error, commandFallback)
      if (!active) return
      commandError.value = failure.message
      if (failure.status !== undefined && failure.status < 500) pendingRequest.value = null
      if ((failure.code === 'VERSION_CONFLICT' || failure.code === 'TURN_REJECTED') && failure.gameId === gameId) {
        const view = readGameView(failure.game, gameId, props.profileId)
        if (view) store.acceptView(view)
      }
      if (failure.status !== undefined && failure.status < 500) void refresh()
      return
    }
    const view = readGameView(data, gameId, props.profileId)
    if (!view || view.stateVersion !== request.stateVersion + 1) {
      commandError.value = commandFallback
      return
    }
    store.acceptView(view)
    pendingRequest.value = null
    // A replay can return an earlier confirmed result after a lost response.
    void refresh()
  } catch {
    if (active) commandError.value = commandFallback
  } finally {
    if (active) isSubmitting.value = false
  }
}

function refreshWhenVisible() {
  if (document.visibilityState === 'visible') void refresh()
}

onMounted(() => {
  if (isFinished.value) return
  channel = $supabase.channel(`game:${gameId}`, {config: {private: true}})
    .on('broadcast', {event: 'game version changed'}, message => {
      const payload: unknown = message?.payload
      if (!isRecord(payload) || !isStateVersion(payload.stateVersion) || payload.stateVersion > game.value.stateVersion) {
        void refresh()
      }
    })
    .subscribe(status => {
      if (!active) return
      isConnected.value = status === 'SUBSCRIBED'
      if (status === 'SUBSCRIBED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') void refresh()
    })
  window.addEventListener('online', refresh)
  document.addEventListener('visibilitychange', refreshWhenVisible)
  timer = setInterval(() => { void refresh() }, 30_000)
})

onUnmounted(() => {
  active = false
  clearInterval(timer)
  window.removeEventListener('online', refresh)
  document.removeEventListener('visibilitychange', refreshWhenVisible)
  if (channel) void $supabase.removeChannel(channel)
})
</script>

<template>
  <section :aria-label="title">
    <GameTable
      v-if="tableGame"
      :key="tableGame.gameId"
      :game="tableGame"
      :profile-id="profileId"
      :journal="journal"
      :network-status="networkStatus"
      :locked="!canSubmit"
      @confirm-turn="submitTurn"
    >
      <template #feedback>
        <GameSessionFeedback :command-error="commandError" :refresh-error="refreshError" :can-retry="canRetry" @retry="retry" @refresh="refresh" />
      </template>
    </GameTable>
    <template v-else>
    <h2>{{ title }}</h2>
    <p>Версия партии {{ game.stateVersion }}</p>
    <ul aria-label="Участники партии">
      <li v-for="player in game.players" :key="player.id">{{ player.name }}</li>
    </ul>
    <section v-if="isSetup" class="starting-locations" aria-label="Выбор стартовых локаций">
      <h3>Стартовые локации</h3>
      <p v-if="chooser" role="status">Выбирает стартовую локацию: {{ chooser.name }}</p>
      <p>{{ setupMessage }}</p>
      <ul v-if="!isSetupComplete" aria-label="Свободные стартовые локации">
        <li v-for="location in locationOptions" :key="location.id">
          <button type="button" :disabled="!canSelectLocation" @click="chooseLocation(location.id)">{{ location.label }}</button>
        </li>
      </ul>
      <button v-if="showBotChoice" type="button" :disabled="!canSelectBotLocation" @click="chooseBotLocation">Назначить локацию боту</button>
      <button v-if="showStart" type="button" :disabled="!canStart" @click="startGame">Начать обычную игру</button>
    </section>
    <p v-if="activePlayer" role="status">Активный игрок: {{ activePlayer.name }}</p>
    <h3>Ваши цели</h3>
    <p>Куратор: {{ game.goals.curatorGoal.id }}</p>
    <p>Дилер: {{ game.goals.dealerGoal.id }}</p>
    <p v-if="isSubmitting" role="status">Подтверждаем команду…</p>
    <GameSessionFeedback :command-error="commandError" :refresh-error="refreshError" :can-retry="canRetry" @retry="retry" @refresh="refresh" />
    </template>
    <a :href="gameLink">Ссылка на партию</a>
  </section>
</template>

<style scoped>
.starting-locations {max-width:740px;padding:16px;border:1px solid #d5dacb;border-radius:8px;background:#f0ebdc;color:#283d34}
.starting-locations h3 {margin-top:0;font:24px Georgia,serif}
.starting-locations ul {display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:8px;list-style:none;padding:0}
.starting-locations button {padding:9px 12px;border:1px solid #647c6c;border-radius:5px;background:#fff9ed;font:inherit;color:inherit}
.starting-locations li button {width:100%;text-align:left}
.starting-locations > button {background:#315c51;color:#fff}
.starting-locations button:disabled {opacity:.65}
.starting-locations button:focus-visible {outline:2px solid #177d79;outline-offset:2px}
</style>

<script setup lang="ts">
import GoalCards from './GoalCards.vue'
import {useNuxtApp} from 'nuxt/app'
import {createPinia, storeToRefs} from 'pinia'
import {computed, onMounted, onUnmounted, ref, shallowRef, watch} from 'vue'
import GameSessionFeedback from './GameSessionFeedback.vue'
import GameTable from './GameTable.vue'
import {getEjectionLocationActionTargetInfluence} from '@galerist/game-engine'
import {turnChoices} from './utils/turn-choices'
import {useGameSessionStore} from './stores/game-session'
import type {PlayingAction} from './types/playing-action'
import {getFunctionError, isGameEndedError} from './utils/api-errors'
import {isStateVersion, readGameView, startingLocationLabels, type GameView, type StartingLocationId} from './utils/lobby-validation'
import {isRecord} from './utils/validation'

const emit = defineEmits<{cancelled: [message: string], createGame: []}>()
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
const isSendingTimeoutDecision = ref(false)
const readFallback = 'Не удалось обновить партию. Попробуйте ещё раз.'
const commandFallback = 'Не удалось подтвердить команду. Попробуйте ещё раз.'
const handoffFallback = 'Ход сохранён, но передать его не удалось. Попробуйте ещё раз.'

type Action = {type: 'chooseStartingLocation', locationId: StartingLocationId} |
  {type: 'startGame'} | PlayingAction
type Request = {gameId: string, clientTurnId: string, stateVersion: number, actions: [Action]}
const pendingRequest = shallowRef<Request | null>(null)
const attemptedHandoffVersion = ref<number>()

const isSetup = computed(() => game.value.phase === 'setup')
const isFinished = computed(() => game.value.phase === 'finished')
const title = computed(() => isSetup.value ? 'Подготовка партии' : isFinished.value ? 'Партия завершена' : 'Партия')
const chooser = computed(() => {
  const view = game.value
  return view.phase === 'setup' ? view.players.find(player => player.id === view.currentStartingLocationPlayerId) : undefined
})
const activePlayer = computed(() => game.value.players.find(player => player.id === game.value.activePlayerId))
const tableGame = computed(() => game.value.board ? game.value : null)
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
const setupMessage = computed(() => {
  if (isSetupComplete.value) {
    return 'Все стартовые локации выбраны. Ожидаем начала партии.'
  }
  if (canChoose.value) return 'Ваш выбор. Нажмите на одну из свободных стартовых локаций.'
  if (chooser.value?.kind === 'bot') return 'Сервер назначает боту стартовую локацию.'
  return chooser.value ? `Ожидаем выбор стартовой локации от игрока «${chooser.value.name}».` : ''
})
const canSubmit = computed(() => !isSubmitting.value && pendingRequest.value === null && !game.value.turnTimeout)
const canRetry = computed(() => pendingRequest.value !== null && !isSubmitting.value)
const canAdvanceSavedTurn = computed(() => {
  const view = game.value
  if (view.phase !== 'regular_play' && view.phase !== 'ending_current_round' && view.phase !== 'final_round') return false
  return canSubmit.value && Boolean(view.board) && view.activePlayerId === props.profileId && view.turnSubmitted &&
    !view.orderReveal && !view.board?.pendingStartingReputation && !view.board?.pendingEjectionOpportunity
})
const canAutoDeclineEjection = computed(() => {
  const view = game.value
  const projection = view.board
  const opportunity = projection?.pendingEjectionOpportunity
  if (!canSubmit.value || isReading.value || !view.turnSubmitted || !projection ||
    opportunity?.playerId !== props.profileId || projection.pendingStartingReputation || view.orderReveal) return false
  const board = projection.playerBoards.find(item => item.playerId === props.profileId)
  const player = projection.players.find(item => item.id === props.profileId)
  if (!board || !player) return false
  const influence = getEjectionLocationActionTargetInfluence(player.influence)
  const choices = turnChoices(projection, board, props.profileId, view.availableMarketColumns, undefined, influence)
  return choices.managementOptions({}).length === 0 &&
    (typeof influence !== 'number' || choices.availableLocationActions(opportunity.locationId, {}).length === 0)
})
const canRetryHandoff = computed(() => canAdvanceSavedTurn.value && attemptedHandoffVersion.value === game.value.stateVersion)
const canStart = computed(() => isSetupComplete.value && isOwner.value && canSubmit.value && !isReading.value)
const canSelectLocation = computed(() => canChoose.value && canSubmit.value)
const locationOptions = computed(() => game.value.phase === 'setup'
  ? game.value.availableStartingLocationIds.map(id => ({id, label: startingLocationLabels[id]}))
  : [])
const turnTimeout = computed(() => game.value.turnTimeout)
const timeoutDialog = ref<HTMLDialogElement | null>(null)
const timeoutPlayerName = computed(() => game.value.players.find(player => player.id === turnTimeout.value?.playerId)?.name)
const showResume = computed(() => turnTimeout.value?.mode === 'resume' && turnTimeout.value.playerId === props.profileId)
const canResume = computed(() => showResume.value && !isSendingTimeoutDecision.value)
const canVote = computed(() => turnTimeout.value?.canVote === true && !isSendingTimeoutDecision.value)
const votesNeeded = computed(() => Math.floor((turnTimeout.value?.eligibleCount ?? 0) / 2) + 1)
const showVoteCounts = computed(() => turnTimeout.value?.mode === 'vote')

let active = true
let refreshQueued = false
let attemptedEjectionDeclineVersion: number | undefined
let attemptedStartVersion: number | undefined
let timer: ReturnType<typeof setInterval> | undefined
let deadlineTimer: ReturnType<typeof setTimeout> | undefined
let channel: ReturnType<typeof $supabase.channel> | undefined

function createGame() {
  if (active && isFinished.value) emit('createGame')
}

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
      const failure = await getFunctionError(error, readFallback)
      if (!active) return
      if (failure.gameId === gameId && isGameEndedError(failure)) emit('cancelled', failure.message)
      else refreshError.value = failure.message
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
const submitTurn = (command: PlayingAction, version: number) => {
  if (canSubmit.value && version === game.value.stateVersion) submit(command)
}
const retry = () => {
  if (canRetry.value && pendingRequest.value) void send(pendingRequest.value)
}

function advanceSavedTurn() {
  if (!active || !canAdvanceSavedTurn.value) return
  attemptedHandoffVersion.value = game.value.stateVersion
  submit({type: 'advanceTurn'})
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

async function decideTimeout(decision: 'cancel' | 'replace' | 'resume') {
  const timeout = turnTimeout.value
  if (!timeout || !(decision === 'resume' ? canResume.value : canVote.value)) return
  isSendingTimeoutDecision.value = true
  commandError.value = ''
  try {
    const {error} = await $supabase.functions.invoke('start-game', {body: {gameId, timeoutId: timeout.id, decision}})
    if (!active) return
    if (error) {
      const failure = await getFunctionError(error, commandFallback)
      if (!active) return
      if (failure.gameId === gameId && isGameEndedError(failure)) emit('cancelled', failure.message)
      else commandError.value = failure.message
    }
    void refresh()
  } catch {
    if (active) commandError.value = commandFallback
  } finally {
    if (active) isSendingTimeoutDecision.value = false
  }
}

async function send(request: Request) {
  const fallback = request.actions[0].type === 'advanceTurn' ? handoffFallback : commandFallback
  isSubmitting.value = true
  commandError.value = ''
  try {
    const {data, error} = await $supabase.functions.invoke('submit-action', {body: request})
    if (!active) return
    if (error) {
      const failure = await getFunctionError(error, fallback)
      if (!active) return
      if (failure.gameId === gameId && isGameEndedError(failure)) {
        emit('cancelled', failure.message)
        return
      }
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
      commandError.value = fallback
      return
    }
    store.acceptView(view)
    pendingRequest.value = null
    // A replay can return an earlier confirmed result after a lost response.
    void refresh()
  } catch {
    if (active) commandError.value = fallback
  } finally {
    if (active) isSubmitting.value = false
  }
}

function refreshWhenVisible() {
  if (document.visibilityState === 'visible') void refresh()
}

function scheduleDeadlineCheck() {
  clearTimeout(deadlineTimer)
  const clock = game.value.turnClock
  if (!clock || turnTimeout.value) return
  const delay = clock.deadlineAt - Date.now()
  if (delay > 0) deadlineTimer = setTimeout(() => { void refresh() }, delay)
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
  scheduleDeadlineCheck()
  watch([() => game.value.stateVersion, canStart], ([version, ready]) => {
    if (!active || !ready || attemptedStartVersion === version) return
    attemptedStartVersion = version
    submit({type: 'startGame'})
  }, {immediate: true})
  watch([() => game.value.stateVersion, canAutoDeclineEjection], ([version, ready]) => {
    if (!active || !ready || attemptedEjectionDeclineVersion === version) return
    attemptedEjectionDeclineVersion = version
    submit({type: 'declineEjectionOpportunity'})
  }, {immediate: true})
  watch([() => game.value.stateVersion, canAdvanceSavedTurn, isReading], ([version, canAdvance, reading]) => {
    if (canAdvance && !reading && attemptedHandoffVersion.value !== version) advanceSavedTurn()
  }, {immediate: true})
})

watch(() => game.value.turnClock?.deadlineAt, scheduleDeadlineCheck)
watch([timeoutDialog, turnTimeout], ([dialog, timeout]) => {
  if (!dialog) return
  if (timeout && !dialog.open) dialog.showModal()
  if (!timeout && dialog.open) dialog.close()
}, {flush: 'post'})

onUnmounted(() => {
  active = false
  clearInterval(timer)
  clearTimeout(deadlineTimer)
  window.removeEventListener('online', refresh)
  document.removeEventListener('visibilitychange', refreshWhenVisible)
  if (channel) void $supabase.removeChannel(channel)
})
</script>

<template>
  <nav v-if="!tableGame" class="session-navigation" aria-label="Партия и аккаунт">
    <a href="/rules" target="_blank" rel="noopener" aria-label="Правила игры (новая вкладка)">Правила игры</a>
    <slot name="account" />
  </nav>
  <section :aria-label="title" :class="{'active-game-session': tableGame}">
    <dialog
      ref="timeoutDialog" class="turn-timeout-dialog" aria-labelledby="turn-timeout-title"
      aria-describedby="turn-timeout-description" @cancel.prevent
    >
      <template v-if="turnTimeout">
        <h2 id="turn-timeout-title">Время хода истекло</h2>
        <p id="turn-timeout-description">Ход игрока «{{ timeoutPlayerName }}» приостановлен.</p>
        <button v-if="showResume" type="button" :disabled="!canResume" @click="decideTimeout('resume')">Продолжить ход</button>
        <template v-if="showVoteCounts">
          <p>Голосующих сейчас {{ turnTimeout.eligibleCount }}. Для решения нужно голосов {{ votesNeeded }}.</p>
          <p>За отмену {{ turnTimeout.cancelVotes }}. За замену {{ turnTimeout.replaceVotes }}.</p>
          <button type="button" :disabled="!canVote" @click="decideTimeout('cancel')">Отменить партию</button>
          <button type="button" :disabled="!canVote" @click="decideTimeout('replace')">Заменить игрока ботом</button>
        </template>
        <GameSessionFeedback :command-error="commandError" :refresh-error="refreshError" :can-retry="false" @refresh="refresh" />
      </template>
    </dialog>
    <GameTable
      v-if="tableGame"
      :key="tableGame.gameId"
      :game="tableGame"
      :profile-id="profileId"
      :journal="journal"
      :network-status="networkStatus"
      :locked="!canSubmit"
      @confirm-turn="submitTurn"
      @create-game="createGame"
      @choose-starting-location="chooseLocation"
    >
      <template #navigation>
        <a href="/rules" target="_blank" rel="noopener" aria-label="Правила игры (новая вкладка)">Правила игры</a>
        <slot name="account" />
      </template>
      <template #feedback>
        <GameSessionFeedback :command-error="commandError" :refresh-error="refreshError" :can-retry="canRetry" @retry="retry" @refresh="refresh" />
        <button v-if="canRetryHandoff" type="button" @click="advanceSavedTurn">Повторить передачу хода</button>
      </template>
      <template #setup>
        <h3>Стартовая локация</h3>
        <p role="status">{{ setupMessage }}</p>
        <p>Поставив галериста, вы получите жетон репутации этой локации. Награда жетона начисляется при финальном подсчёте.</p>
      </template>
    </GameTable>
    <template v-else>
    <h2>{{ title }}</h2>
    <button v-if="isFinished" type="button" @click="createGame">Создать новую комнату</button>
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
    </section>
    <p v-if="activePlayer" role="status">Активный игрок: {{ activePlayer.name }}</p>
    <GoalCards :goals="game.goals" />
    <p v-if="isSubmitting" role="status">Подтверждаем команду…</p>
    <GameSessionFeedback :command-error="commandError" :refresh-error="refreshError" :can-retry="canRetry" @retry="retry" @refresh="refresh" />
    </template>
  </section>
</template>

<style scoped>
.session-navigation {display:flex;justify-content:space-between;padding:12px 16px;background:#f0ebdc}
.turn-timeout-dialog {
  box-sizing:border-box;
  width:min(440px, calc(100% - 32px));
  max-height:calc(100% - 32px);
  overflow:auto;
  padding:24px;
  border:1px solid #87978b;
  border-radius:12px;
  background:#fff9ed;
  color:#283d34;
  box-shadow:0 12px 40px #0005;
}
.turn-timeout-dialog::backdrop {background:#132a25b3}
.turn-timeout-dialog h2 {margin-top:0;font:700 26px Georgia,serif}
.turn-timeout-dialog button {
  margin:4px 8px 4px 0;
  padding:9px 12px;
  border:1px solid #274c42;
  border-radius:6px;
  background:#315c51;
  color:#fff;
  font:inherit;
  cursor:pointer;
}
.turn-timeout-dialog button:disabled {opacity:.65;cursor:default}
.turn-timeout-dialog button:focus-visible {outline:2px solid #177d79;outline-offset:2px}
@media (min-width:951px) {
  .active-game-session {display:flex;flex-direction:column;flex:1;min-height:0}
}
.starting-locations {max-width:740px;padding:16px;border:1px solid #d5dacb;border-radius:8px;background:#f0ebdc;color:#283d34}
.starting-locations h3 {margin-top:0;font:24px Georgia,serif}
.starting-locations ul {display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:8px;list-style:none;padding:0}
.starting-locations button {padding:9px 12px;border:1px solid #647c6c;border-radius:5px;background:#fff9ed;font:inherit;color:inherit}
.starting-locations li button {width:100%;text-align:left}
.starting-locations > button {background:#315c51;color:#fff}
.starting-locations button:disabled {opacity:.65}
.starting-locations button:focus-visible {outline:2px solid #177d79;outline-offset:2px}
</style>

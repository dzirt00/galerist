<script setup lang="ts">
import {computed, ref} from 'vue'
import {getEjectionLocationActionTargetInfluence, type VisitorMovementStep} from '@galerist/game-engine'
import TurnChoiceFields, {type ChoiceField} from './TurnChoiceFields.vue'
import {locationActions, turnChoices} from './utils/turn-choices'
import {locationLabel} from './utils/game-labels'
import type {PlayingProjection} from './utils/game-validation'
import type {ConsequenceAction} from './types/playing-action'

const props = defineProps<{
  mode: 'reputation' | 'ejection'
  projection: PlayingProjection
  board: PlayingProjection['playerBoards'][number]
  marketColumns: readonly number[]
  locked: boolean
  orderReveal?: {ejection?: boolean, slots?: {slot: 1 | 2 | 3, occupied: boolean}[]}
}>()
const emit = defineEmits<{confirm: [command: ConsequenceAction]}>()
const values = ref<Record<string, string>>({})
const visitorId = ref('')
const steps = ref<VisitorMovementStep[]>([])
const ejection = computed(() => props.mode === 'ejection' ? props.projection.pendingEjectionOpportunity : null)
const isRevealed = computed(() => props.orderReveal?.ejection === true)
const ejectionInfluence = computed(() => {
  if (!ejection.value) return undefined
  const player = props.projection.players.find(player => player.id === props.board.playerId)
  return getEjectionLocationActionTargetInfluence(player?.influence ?? 0)
})
const rules = computed(() => turnChoices(props.projection, props.board, props.board.playerId, props.marketColumns,
  isRevealed.value ? props.orderReveal : undefined, ejectionInfluence.value))
const canPay = computed(() => typeof ejectionInfluence.value === 'number')
const methods = computed(() => [
  {value: 'visitors', label: 'Переместить посетителей'},
  {value: 'order', label: 'Получить награду заказа'},
  ...(canPay.value ? [{value: 'location', label: 'Выполнить действие локации за влияние'}] : []),
])
const isMovingVisitors = computed(() => Boolean(ejection.value) && values.value['management-type'] === 'visitors')
const visitorOptions = computed(() => rules.value.movementVisitors(steps.value))
const selectedVisitor = computed(() => visitorOptions.value.find(option => option.value === visitorId.value))
const canAddStep = computed(() => !props.locked && isMovingVisitors.value && Boolean(selectedVisitor.value))
const canUndoStep = computed(() => !props.locked && steps.value.length > 0)
const stepRows = computed(() => steps.value.map(step => ({
  ...step, id: `${step.visitorId}/${step.destination}`,
  label: `${step.visitorId} → ${{plaza: 'площадь', vestibule: 'ваш вестибюль', gallery: 'ваша галерея'}[step.destination]}`,
})))
const actionOptions = computed(() => ejection.value ? locationActions[ejection.value.locationId] : [])
const fields = computed<ChoiceField[]>(() => {
  if (isRevealed.value) return rules.value.orderFields(values.value)
  if (props.mode === 'reputation') return rules.value.startingReputationFields(values.value)
  const method: ChoiceField = {id: 'management-type', label: 'Действие выдворения', required: true, options: methods.value}
  if (values.value['management-type'] === 'location') {
    const action = actionOptions.value.find(option => option.value === values.value['ejection-location-action'])
    return [method, {id: 'ejection-location-action', label: 'Действие локации', options: actionOptions.value, required: true},
      ...(action ? rules.value.actionFields(action.value, values.value) : [])]
  }
  return [method, ...rules.value.managementFields(values.value)]
})
const selections = computed(() => Object.fromEntries(fields.value.flatMap(field => {
  const value = values.value[field.id]
  return field.options.some(option => option.value === value) ? [[field.id, value]] : []
})))
const command = computed<ConsequenceAction | undefined>(() => {
  const selected = selections.value
  if (fields.value.some(field => field.required && !Object.hasOwn(selected, field.id))) return
  if (isRevealed.value) {
    const orderAction = rules.value.orderActions(selected)?.[0]
    return orderAction && {type: 'finishEjectionOrderReveal', orderAction}
  }
  if (props.mode === 'reputation') return {type: 'resolveStartingReputation', request: rules.value.startingReputationRequest(selected)}
  if (selected['management-type'] === 'location') {
    const action = rules.value.locationAction(selected['ejection-location-action'], selected)
    if (action) {
      const request = {type: 'applyEjectionLocationAction' as const, command: action}
      return action.receiveOrder?.orderActions?.[0]?.typeAction === 'REFRESH' ? {type: 'revealEjectionOrders', action: request} : request
    }
  }
  const management = rules.value.managementAction(selected, steps.value)
  if (management?.orderCardReward) {
    const request = {type: 'applyEjectionOrderReward' as const, command: management.orderCardReward}
    return request.command.choices?.orderActions?.[0]?.typeAction === 'REFRESH' ? {type: 'revealEjectionOrders', action: request} : request
  }
  if (management?.visitorMovementSteps) return {type: 'applyEjectionVisitorMovement', steps: management.visitorMovementSteps}
  return undefined
})
const canConfirm = computed(() => !props.locked && Boolean(command.value))
const showDecline = computed(() => Boolean(ejection.value) && !isRevealed.value)
const canDecline = computed(() => !props.locked && showDecline.value)
const title = computed(() => ejection.value ? `Выдворение · ${locationLabel(ejection.value.locationId)}` : 'Стартовая репутация')
const confirmLabel = computed(() => {
  if (command.value?.type === 'revealEjectionOrders') return 'Открыть новые заказы'
  if (isRevealed.value) return 'Подтвердить выбор заказа'
  return ejection.value ? 'Подтвердить действие' : 'Разрешить стартовую репутацию'
})
const willRemoveToken = computed(() => props.mode === 'reputation' && fields.value.length === 0)

function changeField(id: string, value: string) {
  if (!props.locked) values.value = {...values.value, [id]: value}
}
function addStep() {
  const visitor = selectedVisitor.value
  if (!canAddStep.value || !visitor) return
  steps.value = [...steps.value, {visitorId: visitor.value, destination: visitor.destination}]
  visitorId.value = ''
}
function undoStep() {
  if (canUndoStep.value) steps.value = steps.value.slice(0, -1)
}
function submit() {
  if (canConfirm.value && command.value) emit('confirm', command.value)
}
function decline() {
  if (canDecline.value) emit('confirm', {type: 'declineEjectionOpportunity'})
}
</script>

<template>
  <form :aria-label="title" @submit.prevent="submit">
    <h3>{{ title }}</h3>
    <p v-if="isRevealed">Новые заказы открыты. Выберите карту или откажитесь.</p>
    <p v-if="willRemoveToken">На планшете уже есть жетон репутации. Стартовый жетон будет удалён.</p>
    <TurnChoiceFields :fields="fields" :values="values" :disabled="locked" @change="changeField" />
    <div v-if="isMovingVisitors">
      <label for="ejection-visitor">Посетитель для перемещения</label>
      <select id="ejection-visitor" v-model="visitorId" :disabled="locked">
        <option value="">Выберите посетителя</option>
        <option v-for="visitor in visitorOptions" :key="visitor.value" :value="visitor.value">{{ visitor.label }}</option>
      </select>
      <button type="button" :disabled="!canAddStep" @click="addStep">Добавить перемещение</button>
      <ol><li v-for="step in stepRows" :key="step.id">{{ step.label }}</li></ol>
      <button type="button" :disabled="!canUndoStep" @click="undoStep">Убрать последнее перемещение</button>
    </div>
    <button type="submit" :disabled="!canConfirm">{{ confirmLabel }}</button>
    <button v-if="showDecline" type="button" :disabled="!canDecline" @click="decline">Пропустить действие выдворения</button>
  </form>
</template>

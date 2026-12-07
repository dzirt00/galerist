<script setup lang="ts">
import {computed, shallowRef, ref} from 'vue'
import {confirmTurnDraft, createTurnDraft, updateTurnDraft, type ManagementTiming,
  type StartingLocationId, type VisitorMovementStep} from '@galerist/game-engine'
import TurnChoiceFields, {type ChoiceField} from './TurnChoiceFields.vue'
import {turnChoices, turnChoicesAfterVisitorMovement} from './utils/turn-choices'
import {nextTurnChoice, selectedBagVisitor} from './utils/turn-interaction'
import {startingLocationLabels} from './utils/lobby-validation'
import type {OrderRevealView, PlayingProjection} from './utils/game-validation'
import type {PlayingAction} from './types/playing-action'

const props = defineProps<{
  projection: PlayingProjection
  board: PlayingProjection['playerBoards'][number]
  version: number
  marketColumns: readonly number[]
  locked: boolean
  boardChoices?: readonly string[]
  orderReveal?: OrderRevealView
}>()
const emit = defineEmits<{confirm: [command: PlayingAction, version: number]}>()
type Selection = {values: Record<string, string>, visitorSteps: readonly VisitorMovementStep[]}
const empty: Selection = {
  values: props.orderReveal ? {location: 'LOC-SALES_OFFICE', action: 'receiveOrder'} : {},
  visitorSteps: [],
}
const selection = shallowRef(empty)
type Mode = 'location' | 'management'
const initialMode = props.orderReveal ? 'location' : null
const mode = ref<Mode | null>(initialMode)
const history = shallowRef<{selection: Selection, mode: Mode | null}[]>([])
const dialog = ref<HTMLDialogElement>()
const values = computed(() => selection.value.values)
const selectedLocation = computed(() => values.value.location)
const isEditing = computed(() => !props.locked)
const managementRules = computed(() => turnChoices(props.projection, props.board, props.board.playerId, props.marketColumns, props.orderReveal))
const rules = computed(() => {
  if (values.value.timing !== 'before_location') return managementRules.value
  const steps = selection.value.visitorSteps
  if (values.value['management-type'] === 'visitors' && steps.length) {
    return turnChoicesAfterVisitorMovement(props.projection, props.board, steps) ?? managementRules.value
  }
  if (values.value['management-type'] === 'order') {
    const players = managementRules.value.playersAfterOrderIncome(values.value)
    if (players) return turnChoices({...props.projection, players}, props.board, props.board.playerId, props.marketColumns)
  }
  return managementRules.value
})
const locations = Object.entries(startingLocationLabels) as [StartingLocationId, string][]
const destinations = computed(() => locations.map(([id, label]) => {
  const selected = id === selectedLocation.value
  const choices = rules.value.availableLocationActions(id, selected ? values.value : {})
  return {id, value: id, label, selected, choices,
    disabled: !isEditing.value || (!props.orderReveal && id === props.board.galleristPosition) || choices.length === 0}
}))
const destination = computed(() => destinations.value.find(item => item.selected && !item.disabled))
const actions = computed(() => destination.value?.choices ?? [])
const action = computed(() => actions.value.find(item => item.value === values.value.action))
const actionFields = computed(() => action.value ? [...new Map(rules.value.actionFields(action.value.value, values.value)
  .map(item => [item.id, item])).values()] : [])
const locationValues = computed(() => collectValues([...movementField.value, ...actionFields.value]))
const locationCommand = computed(() => action.value ? rules.value.locationAction(action.value.value, {
  location: selectedLocation.value, timing: values.value.timing, 'management-type': values.value['management-type'],
  'reward-assistant': values.value['reward-assistant'], ...locationValues.value,
}) : undefined)
const precedingAction = computed(() => values.value.timing === 'after_location' ? locationCommand.value : undefined)
const movementField = computed<ChoiceField[]>(() => !props.orderReveal && destination.value && action.value &&
  props.board.galleristPosition in props.projection.assistantByLocation &&
  props.projection.assistantByLocation[props.board.galleristPosition as StartingLocationId] === null
  ? [{id: 'leave-assistant', label: 'Оставить помощника в прежней локации',
    ...rules.value.movementAssistantOptions(destination.value.id, action.value.value, values.value)}] : [])
const revealsLocationOrders = computed(() => !props.orderReveal && action.value?.value === 'receiveOrder' && values.value['order-mode'] === 'REFRESH')
const revealsRewardOrders = computed(() => Boolean(values.value.timing) && values.value['management-type'] === 'order' &&
  values.value['management-order-mode'] === 'REFRESH' &&
  managementRules.value.managementFields(values.value, precedingAction.value).some(item => item.id === 'management-order-mode'))
const isRevealing = computed(() => revealsLocationOrders.value || revealsRewardOrders.value)
const timingOptions = computed(() => [
  ...(!props.orderReveal ? [{value: 'before_location', label: 'До действия локации'}] : []),
  ...(!revealsLocationOrders.value && props.orderReveal?.allowsManagement !== false ? [{value: 'after_location', label: 'После действия локации'}] : []),
])
const timing = computed(() => timingOptions.value.find(item => item.value === values.value.timing))
const isMovingVisitors = computed(() => Boolean(timing.value) && values.value['management-type'] === 'visitors')
const typeField = computed<ChoiceField>(() => ({id: 'management-type', label: 'Действие управления', required: true,
  options: managementRules.value.managementOptions(values.value, precedingAction.value)}))
const managementFields = computed(() => timing.value ? [typeField.value, ...managementRules.value.managementFields(values.value, precedingAction.value)] : [])
const visitorOptions = computed(() => managementRules.value.movementVisitors(selection.value.visitorSteps, precedingAction.value))
const stepDescription = computed(() => selection.value.visitorSteps.map((step, index) => ({
  key: `${step.visitorId}/${step.destination}`,
  label: `${index + 1}. ${step.visitorId} → ${{plaza: 'площадь', vestibule: 'ваш вестибюль', gallery: 'ваша галерея'}[step.destination]}`,
})))
const primaryFields = computed<ChoiceField[]>(() => [
  ...(!props.orderReveal ? [
    {id: 'location', label: 'Куда пойти галеристом', required: true, options: destinations.value.filter(item => !item.disabled)},
    ...(destination.value ? [{id: 'action', label: 'Действие локации', required: true, options: actions.value}] : []),
  ] : []),
  ...(action.value ? [...movementField.value, ...actionFields.value] : []),
])
const primaryChoice = computed(() => nextTurnChoice(primaryFields.value, values.value))
const managementChoice = computed(() => nextTurnChoice(managementFields.value, values.value))
const awaitingMain = computed(() => mode.value === 'management' && timing.value?.value === 'after_location' && Boolean(primaryChoice.value))
const showVisitorChoice = computed(() => mode.value === 'management' && isMovingVisitors.value && !awaitingMain.value)
const visitorTargets = computed(() => showVisitorChoice.value ? visitorOptions.value : undefined)
const visitorSteps = computed(() => showVisitorChoice.value ? selection.value.visitorSteps : [])
const field = computed<ChoiceField | undefined>(() => {
  if (!isEditing.value || awaitingMain.value) return undefined
  if (mode.value === 'location') return primaryChoice.value
  if (mode.value !== 'management') return undefined
  if (managementChoice.value?.id === 'management-type') return managementChoice.value
  if (showVisitorChoice.value) return {id: 'visitor-step', label: 'Кого переместить', required: true, options: visitorOptions.value.filter(option => option.available)}
  return managementChoice.value
})
const timingButtons = computed(() => timingOptions.value.map(option => {
  const selected = timing.value?.value === option.value
  const after = option.value === 'after_location'
  const candidates = managementRules.value.managementOptions({...withoutManagement(values.value), timing: option.value},
    after ? locationCommand.value : undefined)
  return {...option, selected, disabled: !isEditing.value || (after && Boolean(primaryChoice.value)) || candidates.length === 0}
}))
const canPickManagement = computed(() => timingButtons.value.some(option => !option.disabled))
const canPickLocation = computed(() => isEditing.value && destinations.value.some(option => !option.disabled))
const modes = computed(() => [
  {value: 'location', label: 'Основное действие', selected: mode.value === 'location', disabled: !canPickLocation.value},
  {value: 'management', label: 'Управление', selected: mode.value === 'management', disabled: !canPickManagement.value},
])
const showManagement = computed(() => mode.value === 'management')
const showMovement = computed(() => mode.value === 'location' && !destination.value)
const showNoMode = computed(() => mode.value === null)
const reputationMessage = computed(() => {
  if (mode.value !== 'location' || props.orderReveal) return ''
  const market = destinations.value.find(item => item.id === 'LOC-INTERNATIONAL_MARKET')
  if (!market || (!market.selected && (!showMovement.value || !market.disabled))) return ''
  return rules.value.reputationUnavailableReason(market.selected ? values.value : {})
})
const canRemoveManagement = computed(() => Boolean(timing.value) && isEditing.value)
const canFinishMovement = computed(() => isEditing.value && showVisitorChoice.value && selection.value.visitorSteps.length > 0 && !invalidVisitorSteps.value)
const canUndo = computed(() => isEditing.value && history.value.length > 0)
const selectedValues = computed(() => ({...locationValues.value, ...collectValues(managementFields.value)}))
const invalidVisitorSteps = computed(() => isMovingVisitors.value && selection.value.visitorSteps.some((step, index, steps) =>
  !managementRules.value.movementVisitors(steps.slice(0, index), precedingAction.value)
    .some(option => option.available && option.value === step.visitorId && option.destination === step.destination)))
const canConfirm = computed(() => isEditing.value && Boolean(destination.value && action.value) &&
  !(revealsLocationOrders.value && revealsRewardOrders.value) &&
  !primaryChoice.value && !managementChoice.value &&
  (!isMovingVisitors.value || (!invalidVisitorSteps.value && selection.value.visitorSteps.length > 0)))
const summary = computed(() => {
  const movement = destination.value?.label
  const main = action.value?.label
  const management = typeField.value.options.find(item => item.value === values.value['management-type'])?.label
  const managementVisitor = selectedBagVisitor(managementFields.value, values.value)
  const locationVisitor = selectedBagVisitor(actionFields.value, values.value)
  return [
    movement && {id: 'move', label: `Перемещение → ${movement}`},
    timing.value?.value === 'before_location' && management && {id: 'management', label: management},
    timing.value?.value === 'before_location' && managementVisitor && {id: 'management-visitor', label: managementVisitor},
    main && {id: 'action', label: main},
    locationVisitor && {id: 'location-visitor', label: locationVisitor},
    timing.value?.value === 'after_location' && management && {id: 'management', label: management},
    timing.value?.value === 'after_location' && managementVisitor && {id: 'management-visitor', label: managementVisitor},
  ].filter(item => typeof item === 'object')
})
const confirmationButton = computed(() => isRevealing.value ? 'Открыть новые заказы' : 'Подтвердить ход')
const confirmationTitle = computed(() => isRevealing.value ? 'Открыть новые карты заказов?' : 'Подтвердить ход?')
const confirmationMessage = computed(() => isRevealing.value
  ? 'Новые карты станут видны всем участникам. Затем выберите карту или откажитесь. Открытые карты сохранятся при отказе.'
  : 'После проверки ход появится в общем журнале.')
const sendLabel = computed(() => isRevealing.value ? 'Открыть карты' : 'Отправить ход')

function collectValues(fields: readonly ChoiceField[]) {
  return Object.fromEntries(fields.flatMap(item => {
    const value = values.value[item.id]
    return value !== undefined && item.options.some(option => option.value === value) ? [[item.id, value]] : []
  }))
}

function replace(next: Selection, nextMode = mode.value) {
  history.value = [...history.value, {selection: selection.value, mode: mode.value}]
  selection.value = next
  mode.value = nextMode
}

function withoutManagement(fields: Record<string, string>) {
  return Object.fromEntries(Object.entries(fields).filter(([id]) =>
    id !== 'timing' && !id.startsWith('management-') && id !== 'reward-slot' && id !== 'reward-assistant'))
}

function changeField(id: string, value: string) {
  const current = field.value
  if (!current || current.id !== id || !((value === '' && !current.required) || current.options.some(option => option.value === value))) return
  if (id === 'visitor-step') {
    const visitor = visitorOptions.value.find(option => option.value === value)
    if (visitor) replace({...selection.value, visitorSteps: [...selection.value.visitorSteps, {visitorId: value, destination: visitor.destination}]})
    return
  }
  const next = {...values.value, [id]: value}
  if (id === 'order-mode' && value === 'REFRESH' && values.value.timing === 'after_location') {
    replace({values: withoutManagement(next), visitorSteps: []})
    return
  }
  replace({...selection.value, values: next})
}

function setTiming(value: string) {
  if (!timingButtons.value.some(option => option.value === value && !option.disabled) || values.value.timing === value) return
  replace({values: {...withoutManagement(values.value), timing: value}, visitorSteps: []}, 'management')
}

function selectMode(value: string) {
  if (!isEditing.value) return
  if (value === 'location' && canPickLocation.value) mode.value = 'location'
  if (value !== 'management' || !canPickManagement.value) return
  if (timingButtons.value.some(option => option.selected && !option.disabled)) mode.value = 'management'
  else {
    const preferred = primaryChoice.value ? 'before_location' : 'after_location'
    const available = timingButtons.value.filter(item => !item.disabled)
    const option = available.find(item => item.value === preferred) ?? available[0]
    if (option) setTiming(option.value)
  }
}

function removeManagement() {
  if (canRemoveManagement.value) replace({values: withoutManagement(values.value), visitorSteps: []}, 'location')
}

function undo() {
  if (!canUndo.value) return
  const previous = history.value.at(-1)
  if (!previous) return
  selection.value = previous.selection
  mode.value = previous.mode
  history.value = history.value.slice(0, -1)
}

function clear() {
  if (!canUndo.value) return
  selection.value = empty
  mode.value = initialMode
  history.value = []
}

function confirm() {
  if (!canConfirm.value || !destination.value || !action.value) return
  const actionCommand = locationCommand.value
  if (!actionCommand) return
  let draft = createTurnDraft(props.board.playerId)
  draft = updateTurnDraft(draft, {type: 'set_movement', movement: {
    category: 'movement', locationId: destination.value.id, assistantId: selectedValues.value['leave-assistant'] || undefined,
  }})
  draft = updateTurnDraft(draft, {type: 'set_location_action', locationAction: actionCommand})
  if (timing.value) {
    const managementAction = managementRules.value.managementAction({...selectedValues.value, location: destination.value.id},
      selection.value.visitorSteps, precedingAction.value)
    if (!managementAction) return
    draft = updateTurnDraft(draft, {type: 'set_management_action', timing: timing.value.value as ManagementTiming, managementAction})
  }
  const turn = confirmTurnDraft(draft)
  let command: PlayingAction = turn
  if (props.orderReveal) {
    const orderAction = turn.locationAction.receiveOrder?.orderActions?.[0]
    if (!orderAction) return
    command = {type: 'finishOrderReveal', orderAction, management: turn.management}
  } else if (isRevealing.value) {
    command = {type: 'revealOrders', turn, source: revealsRewardOrders.value ? 'management' : 'location'}
  }
  dialog.value?.close()
  emit('confirm', command, props.version)
}

function review() {
  if (canConfirm.value) dialog.value?.showModal()
}

const selectedAction = computed(() => action.value?.value)
const selectedArtist = computed(() => values.value.artist)
const artworkPurchasePreviews = computed(() => selectedAction.value === 'artworkPurchase'
  ? rules.value.artworkPurchasePreviews(values.value) : [])
defineExpose({selectedLocation, selectedAction, selectedArtist, artworkPurchasePreviews, destinations, field, modes, selectMode, changeField, visitorTargets, visitorSteps})
</script>

<template>
  <form class="turn-draft" @submit.prevent="review">
    <div class="turn-draft-body">
      <p v-if="showNoMode">Выберите, с какой части хода начать.</p>
      <p v-if="orderReveal">Новые заказы открыты. Выберите одну из новых карт или откажитесь.</p>
      <p v-if="showMovement">Ваш галерист может перейти в другую локацию на поле.</p>
      <p v-if="reputationMessage" role="status">{{ reputationMessage }}</p>
      <div v-if="showManagement" class="turn-buttons" aria-label="Когда выполнить управление">
        <button v-for="option in timingButtons" :key="option.value" type="button" class="dialog-button" :aria-pressed="option.selected" :disabled="option.disabled" @click="setTiming(option.value)">{{ option.label }}</button>
      </div>
      <p v-if="awaitingMain">Завершите основное действие, чтобы выбрать управление после него.</p>
      <TurnChoiceFields v-if="field" :key="field.id" :field="field" :board-choices="boardChoices" @change="changeField">
        <template #option-preview="{value}"><slot name="option-preview" :value="value" /></template>
      </TurnChoiceFields>
      <p v-if="revealsLocationOrders">Управление после выбора карты можно добавить после раскрытия.</p>
      <p v-if="invalidVisitorSteps" role="status">Один из шагов теперь недоступен. Отмените шаг или сбросьте черновик.</p>
      <ol v-if="stepDescription.length"><li v-for="step in stepDescription" :key="step.key">{{ step.label }}</li></ol>
      <button v-if="canFinishMovement" type="button" class="dialog-button" @click="selectMode('location')">Закончить перемещение посетителей</button>
      <ul v-if="summary.length" class="dialog-review" aria-label="Выбрано"><li v-for="item in summary" :key="item.id">{{ item.label }}</li></ul>
      <button v-if="canRemoveManagement" type="button" class="dialog-button" @click="removeManagement">Убрать управление</button>
    </div>
    <div class="turn-buttons">
      <button type="submit" class="dialog-button dialog-button--primary" :disabled="!canConfirm">{{ confirmationButton }}</button>
      <button type="button" class="dialog-button" :disabled="!canUndo" @click="undo">Отменить шаг</button>
      <button type="button" class="dialog-button" :disabled="!canUndo" @click="clear">Сбросить черновик</button>
    </div>
  </form>
  <dialog ref="dialog" class="game-dialog turn-confirmation" aria-labelledby="turn-confirmation-title">
    <h3 id="turn-confirmation-title" class="game-dialog-heading">{{ confirmationTitle }}</h3>
    <ol class="dialog-review"><li v-for="item in summary" :key="item.id">{{ item.label }}</li></ol>
    <p>{{ confirmationMessage }}</p>
    <div class="turn-buttons">
      <button type="button" class="dialog-button" @click="dialog?.close()">Вернуться к черновику</button>
      <button type="button" class="dialog-button dialog-button--primary" :disabled="!canConfirm" @click="confirm">{{ sendLabel }}</button>
    </div>
  </dialog>
</template>

<style scoped>
.turn-draft {display:flex;flex-direction:column;gap:14px;min-height:0}
.turn-draft-body {max-height:58dvh;overflow:auto;padding:2px 6px 6px 2px}
.turn-buttons {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
.turn-buttons button[type="submit"] {grid-column:1/-1}
</style>

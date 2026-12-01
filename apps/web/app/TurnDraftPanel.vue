<script setup lang="ts">
import {computed, shallowRef, ref} from 'vue'
import {confirmTurnDraft, createTurnDraft, updateTurnDraft, type ManagementTiming,
  type StartingLocationId, type VisitorMovementStep} from '@galerist/game-engine'
import TurnChoiceFields, {type ChoiceField} from './TurnChoiceFields.vue'
import {locationActions, turnChoices} from './utils/turn-choices'
import {startingLocationLabels} from './utils/lobby-validation'
import type {PlayingProjection} from './utils/game-validation'
import type {PlayingAction} from './types/playing-action'

const props = defineProps<{
  projection: PlayingProjection
  board: PlayingProjection['playerBoards'][number]
  version: number
  marketColumns: readonly number[]
  locked: boolean
  orderReveal?: {allowsManagement: boolean, slots?: {slot: 1 | 2 | 3, occupied: boolean}[]}
}>()
const emit = defineEmits<{confirm: [command: PlayingAction, version: number]}>()
type Selection = {values: Record<string, string>, visitorSteps: readonly VisitorMovementStep[]}
const empty: Selection = {
  values: props.orderReveal ? {location: 'LOC-SALES_OFFICE', action: 'receiveOrder'} : {},
  visitorSteps: [],
}
const selection = shallowRef(empty)
const history = shallowRef<Selection[]>([])
const dialog = ref<HTMLDialogElement>()
const visitorId = ref('')
const values = computed(() => selection.value.values)
const isEditing = computed(() => !props.locked)
const locations = Object.entries(startingLocationLabels) as [StartingLocationId, string][]
const destinations = computed(() => locations.map(([id, label]) => ({
  id, label, selected: id === values.value.location,
  reason: id === props.board.galleristPosition ? 'Ваш галерист уже в этой локации.' : '',
  disabled: !isEditing.value || id === props.board.galleristPosition,
})))
const destination = computed(() => destinations.value.find(item => item.selected && !item.disabled))
const actions = computed(() => destination.value ? locationActions[destination.value.id] : [])
const action = computed(() => actions.value.find(item => item.value === values.value.action))
const rules = computed(() => turnChoices(props.projection, props.board, props.board.playerId, props.marketColumns, props.orderReveal))
const actionFields = computed(() => action.value ? [...new Map(rules.value.actionFields(action.value.value, values.value)
  .map(item => [item.id, item])).values()] : [])
const locationValues = computed(() => collectValues([...movementField.value, ...actionFields.value]))
const locationCommand = computed(() => action.value ? rules.value.locationAction(action.value.value, locationValues.value) : undefined)
const precedingAction = computed(() => values.value.timing === 'after_location' ? locationCommand.value : undefined)
const movementField = computed<ChoiceField[]>(() => !props.orderReveal && props.board.galleristPosition in props.projection.assistantByLocation &&
  props.projection.assistantByLocation[props.board.galleristPosition as StartingLocationId] === null
  ? [{id: 'leave-assistant', label: 'Оставить помощника в прежней локации', options: rules.value.assistants}] : [])
const revealsLocationOrders = computed(() => !props.orderReveal && action.value?.value === 'receiveOrder' && values.value['order-mode'] === 'REFRESH')
const revealsRewardOrders = computed(() => Boolean(values.value.timing) && values.value['management-type'] === 'order' &&
  values.value['management-order-mode'] === 'REFRESH' &&
  rules.value.managementFields(values.value, precedingAction.value).some(item => item.id === 'management-order-mode'))
const isRevealing = computed(() => revealsLocationOrders.value || revealsRewardOrders.value)
const timingOptions = computed(() => [
  ...(!props.orderReveal ? [{value: 'before_location', label: 'До действия локации'}] : []),
  ...(!revealsLocationOrders.value && props.orderReveal?.allowsManagement !== false ? [{value: 'after_location', label: 'После действия локации'}] : []),
])
const timingFields = computed(() => timingOptions.value.length
  ? [{id: 'timing', label: 'Управление', options: timingOptions.value}] : [])
const typeField: ChoiceField = {id: 'management-type', label: 'Действие управления', required: true,
  options: [{value: 'visitors', label: 'Переместить посетителей'}, {value: 'order', label: 'Получить награду заказа'}]}
const timing = computed(() => timingOptions.value.find(item => item.value === values.value.timing))
const isMovingVisitors = computed(() => Boolean(timing.value) && values.value['management-type'] === 'visitors')
const managementFields = computed(() => timing.value ? [typeField, ...rules.value.managementFields(values.value, precedingAction.value)] : [])
const visitorOptions = computed(() => rules.value.movementVisitors(selection.value.visitorSteps, precedingAction.value))
const stepDescription = computed(() => selection.value.visitorSteps.map((step, index) => ({
  key: `${step.visitorId}/${step.destination}`,
  label: `${index + 1}. ${step.visitorId} → ${{plaza: 'площадь', vestibule: 'ваш вестибюль', gallery: 'ваша галерея'}[step.destination]}`,
})))
const selectedVisitor = computed(() => visitorOptions.value.find(item => item.value === visitorId.value))
const canAddStep = computed(() => isEditing.value && Boolean(selectedVisitor.value))
const canUndo = computed(() => isEditing.value && history.value.length > 0)
const selectedValues = computed(() => ({...locationValues.value, ...collectValues(managementFields.value)}))
const invalidVisitorSteps = computed(() => isMovingVisitors.value && selection.value.visitorSteps.some((step, index, steps) =>
  !rules.value.movementVisitors(steps.slice(0, index), precedingAction.value)
    .some(option => option.value === step.visitorId && option.destination === step.destination)))
const canConfirm = computed(() => isEditing.value && Boolean(destination.value && action.value) &&
  !(revealsLocationOrders.value && revealsRewardOrders.value) &&
  [...actionFields.value, ...managementFields.value].every(item => !item.required || Object.hasOwn(selectedValues.value, item.id)) &&
  (!isMovingVisitors.value || (!invalidVisitorSteps.value && selection.value.visitorSteps.length > 0)))
const summary = computed(() => {
  const movement = destination.value?.label
  const main = action.value?.label
  const management = typeField.options.find(item => item.value === values.value['management-type'])?.label
  return [
    movement && {id: 'move', label: `Перемещение → ${movement}`},
    timing.value?.value === 'before_location' && management && {id: 'management', label: management},
    main && {id: 'action', label: main},
    timing.value?.value === 'after_location' && management && {id: 'management', label: management},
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

function replace(next: Selection) {
  history.value = [...history.value, selection.value]
  selection.value = next
}

function changeField(id: string, value: string) {
  if (!isEditing.value) return
  if (id === 'location') {
    if (props.orderReveal) return
    if (!destinations.value.some(item => item.id === value && !item.disabled) || values.value.location === value) return
    replace({values: {location: value}, visitorSteps: []})
  } else {
    replace({...selection.value, values: {...values.value, [id]: value}})
  }
}

function undo() {
  if (!canUndo.value) return
  const previous = history.value.at(-1)
  if (!previous) return
  selection.value = previous
  history.value = history.value.slice(0, -1)
}

function clear() {
  if (!canUndo.value) return
  selection.value = empty
  history.value = []
}

function addVisitorStep() {
  const visitor = selectedVisitor.value
  if (!canAddStep.value || !visitor) return
  replace({...selection.value, visitorSteps: [...selection.value.visitorSteps, {visitorId: visitor.value, destination: visitor.destination}]})
  visitorId.value = ''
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
    const managementAction = rules.value.managementAction(selectedValues.value, selection.value.visitorSteps)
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

defineExpose({selectLocation: (id: StartingLocationId) => changeField('location', id)})
</script>

<template>
  <form class="turn-draft" @submit.prevent="review">
    <div class="turn-draft-body">
      <template v-if="!orderReveal">
      <h3>Перемещение галериста</h3>
      <ul class="turn-destinations">
        <li v-for="item in destinations" :key="item.id">
          <button type="button" class="turn-option" :disabled="item.disabled" :aria-pressed="item.selected" @click="changeField('location', item.id)">
            {{ item.label }}
          </button>
          <small v-if="item.reason">{{ item.reason }}</small>
        </li>
      </ul>
      <TurnChoiceFields :fields="movementField" :values="values" :disabled="locked" @change="changeField" />
      </template>
      <p v-else>Новые заказы открыты. Выберите одну из новых карт или откажитесь.</p>
      <div v-if="destination">
        <template v-if="!orderReveal">
        <h3>Действие локации</h3>
        <ul class="turn-destinations">
          <li v-for="item in actions" :key="item.value">
            <button type="button" class="turn-option" :disabled="locked" :aria-pressed="item.value === action?.value" @click="changeField('action', item.value)">
              {{ item.label }}
            </button>
          </li>
        </ul>
        </template>
        <TurnChoiceFields :fields="actionFields" :values="values" :disabled="locked" @change="changeField" />
        <p v-if="revealsLocationOrders">Управление после выбора карты можно добавить после раскрытия.</p>
        <TurnChoiceFields
          :fields="timingFields"
          :values="values" :disabled="locked" @change="changeField"
        />
        <TurnChoiceFields :fields="managementFields" :values="values" :disabled="locked" @change="changeField" />
        <div v-if="isMovingVisitors">
          <label for="visitor-step">Следующий посетитель</label>
          <select id="visitor-step" v-model="visitorId" :disabled="locked">
            <option value="">Выберите посетителя</option>
            <option v-for="item in visitorOptions" :key="item.value" :value="item.value">{{ item.label }}</option>
          </select>
          <button type="button" :disabled="!canAddStep" @click="addVisitorStep">Добавить перемещение</button>
          <p v-if="invalidVisitorSteps" role="status">Один из шагов теперь недоступен. Отмените шаг или сбросьте черновик.</p>
          <ol v-if="stepDescription.length">
            <li v-for="step in stepDescription" :key="step.key">{{ step.label }}</li>
          </ol>
        </div>
      </div>
    </div>
    <div class="turn-buttons">
      <button type="submit" class="turn-primary" :disabled="!canConfirm">{{ confirmationButton }}</button>
      <button type="button" :disabled="!canUndo" @click="undo">Отменить шаг</button>
      <button type="button" :disabled="!canUndo" @click="clear">Сбросить черновик</button>
    </div>
  </form>
  <dialog ref="dialog" class="turn-confirmation" aria-labelledby="turn-confirmation-title">
    <h3 id="turn-confirmation-title">{{ confirmationTitle }}</h3>
    <ol><li v-for="item in summary" :key="item.id">{{ item.label }}</li></ol>
    <p>{{ confirmationMessage }}</p>
    <div class="turn-buttons">
      <button type="button" @click="dialog?.close()">Вернуться к черновику</button>
      <button type="button" class="turn-primary" :disabled="!canConfirm" @click="confirm">{{ sendLabel }}</button>
    </div>
  </dialog>
</template>

<style scoped>
.turn-draft {display:flex;flex-direction:column;gap:14px;min-height:0}
.turn-draft-body {max-height:58dvh;overflow:auto;padding:2px 6px 6px 2px}
.turn-draft h3 {margin:10px 0 7px;font-size:15px}
.turn-destinations {display:grid;gap:6px;list-style:none;padding:0;margin:0 0 10px}
.turn-destinations small {display:block;margin:4px;color:#625444}
.turn-option {width:100%;text-align:left}
.turn-option[aria-pressed="true"] {background:#d3e6dc;border-color:#235e56}
.turn-buttons {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
.turn-buttons .turn-primary[type="submit"] {grid-column:1/-1}
button, select {border:1px solid #87978b;border-radius:4px;padding:8px;color:#263d34;background:#faf6ea;font:inherit}
button:disabled {opacity:.65}
.turn-primary {color:#fff;background:#355748}
.turn-confirmation {width:min(440px,90vw);border:1px solid #87978b;border-radius:8px;padding:22px;background:#f0ebdc;color:#36443b}
.turn-confirmation::backdrop {background:#1c362ca0}
</style>

<script setup lang="ts">
import {computed, ref} from 'vue'
import {getEjectionLocationActionTargetInfluence, getTurnDraftRewardOrders, type VisitorMovementStep} from '@galerist/game-engine'
import TurnChoiceFields, {type ChoiceField} from './TurnChoiceFields.vue'
import OrderRewardDetails from './OrderRewardDetails.vue'
import VisitorMovementBoard from './VisitorMovementBoard.vue'
import {nextTurnChoice, selectedBagVisitor} from './utils/turn-interaction'
import {turnChoices} from './utils/turn-choices'
import {locationLabel, orderLabel, visitors} from './utils/game-labels'
import type {PlayingProjection} from './utils/game-validation'
import type {ConsequenceAction} from './types/playing-action'

const props = defineProps<{
  mode: 'reputation' | 'ejection'
  projection: PlayingProjection
  board: PlayingProjection['playerBoards'][number]
  marketColumns: readonly number[]
  locked: boolean
  boardChoices?: readonly string[]
  orderReveal?: {ejection?: boolean, slots?: {slot: 1 | 2 | 3, occupied: boolean}[]}
  playerNames?: ReadonlyMap<string, string>
}>()
const emit = defineEmits<{confirm: [command: ConsequenceAction]}>()
const values = ref<Record<string, string>>({})
const history = ref<{values: Record<string, string>, steps: VisitorMovementStep[]}[]>([])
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
  ...rules.value.managementOptions({}),
  ...(canPay.value && actionOptions.value.length ? [{value: 'location', label: 'Выполнить действие локации за влияние'}] : []),
])
const isMovingVisitors = computed(() => Boolean(ejection.value) && values.value['management-type'] === 'visitors')
const visitorOptions = computed(() => rules.value.movementVisitors(steps.value))
const initialVisitorOptions = computed(() => rules.value.movementVisitors([]))
const visitorById = computed(() => new Map(initialVisitorOptions.value.map(option => [option.value, option.visitor] as const)))
const stepRows = computed(() => steps.value.map(step => ({
  ...step, id: `${step.visitorId}/${step.destination}`,
  label: `${visitorById.value.get(step.visitorId) ? visitors[visitorById.value.get(step.visitorId)!.type] : 'Посетитель'} → ${{plaza: 'площадь', vestibule: 'ваш вестибюль', gallery: 'ваша галерея'}[step.destination]}`,
})))
const actionOptions = computed(() => ejection.value ? rules.value.availableLocationActions(ejection.value.locationId, values.value) : [])
const fields = computed<ChoiceField[]>(() => {
  if (isRevealed.value) return rules.value.orderFields(values.value)
  if (props.mode === 'reputation') return rules.value.startingReputationFields(values.value)
  if (values.value['management-type'] === 'location') {
    const action = actionOptions.value.find(option => option.value === values.value['ejection-location-action'])
    return [{id: 'ejection-location-action', label: 'Действие локации', options: actionOptions.value, required: true},
      ...(action ? rules.value.actionFields(action.value, values.value) : [])]
  }
  return rules.value.managementFields(values.value)
})
const selectedLocation = computed(() => ejection.value?.locationId)
const modes = computed(() => ejection.value && !isRevealed.value ? methods.value.map(option => ({
  ...option, icon: option.value === 'visitors' ? 'order-visitors' : option.value === 'order' ? 'order-action' : 'resource-influence',
  selected: values.value['management-type'] === option.value, disabled: props.locked,
})) : [])
const visitorTargets = computed(() => isMovingVisitors.value ? visitorOptions.value : undefined)
const visitorSteps = computed(() => steps.value)
const field = computed<ChoiceField | undefined>(() => {
  if (props.locked) return undefined
  if (isMovingVisitors.value) return {id: 'visitor-step', label: 'Кого переместить', required: true, options: visitorOptions.value.filter(option => option.available)}
  return nextTurnChoice(fields.value, values.value)
})
const orderModeChoice = computed(() => field.value?.id === 'order-mode' ? field.value : undefined)
const canChooseOrder = computed(() => orderModeChoice.value?.options.some(option => option.value === 'ACCEPT_ORDER') ?? false)
const openOrders = computed(() => {
  if (!canChooseOrder.value) return []
  const allowed = new Set(rules.value.orderFields({...values.value, 'order-mode': 'ACCEPT_ORDER'})
    .find(item => item.id === 'order-id')?.options.map(item => item.value) ?? [])
  return Object.values(props.projection.orderMarket.visibleOrders)
    .filter((id): id is string => Boolean(id) && allowed.has(id))
    .map(id => ({id, label: orderLabel(id)}))
})
const canRefreshOrders = computed(() => orderModeChoice.value?.options.some(option => option.value === 'REFRESH') ?? false)
const canDeclineOrder = computed(() => orderModeChoice.value?.options.some(option => option.value === 'DECLINE') ?? false)
const rewardOrderCards = computed(() => {
  if (field.value?.id !== 'reward-slot') return []
  const orders = getTurnDraftRewardOrders(props.board.boardOrders)
  return field.value.options.flatMap(option => {
    const position = Number(option.value) as 1 | 2 | 3
    const order = orders[position]
    if (!order?.orderId) return []
    const side = props.board.orderRewardSides[position]
    return [{value: option.value, orderId: order.orderId, position, status: order.orderStatus,
      rewardSide: side === 'coins' || side === 'influence' ? side : undefined, hasAssistant: Boolean(order.assistant)}]
  })
})
const canUndo = computed(() => !props.locked && history.value.length > 0)
const needsMethod = computed(() => Boolean(ejection.value) && !isRevealed.value && !values.value['management-type'])
const selections = computed(() => Object.fromEntries(fields.value.flatMap(field => {
  const value = values.value[field.id]
  return field.options.some(option => option.value === value) ? [[field.id, value]] : []
})))
const command = computed<ConsequenceAction | undefined>(() => {
  const selected = selections.value
  if (nextTurnChoice(fields.value, values.value) || needsMethod.value) return
  if (ejection.value && !isRevealed.value && !methods.value.some(option => option.value === values.value['management-type'])) return
  if (isRevealed.value) {
    const orderAction = rules.value.orderActions(selected)?.[0]
    return orderAction && {type: 'finishEjectionOrderReveal', orderAction}
  }
  if (props.mode === 'reputation') return {type: 'resolveStartingReputation', request: rules.value.startingReputationRequest(selected)}
  if (values.value['management-type'] === 'location') {
    const action = rules.value.locationAction(selected['ejection-location-action'], selected)
    if (action) {
      const request = {type: 'applyEjectionLocationAction' as const, command: action}
      return action.receiveOrder?.orderActions?.[0]?.typeAction === 'REFRESH' ? {type: 'revealEjectionOrders', action: request} : request
    }
  }
  const management = rules.value.managementAction({...selected, 'management-type': values.value['management-type']}, steps.value)
  if (management?.orderCardReward) {
    const request = {type: 'applyEjectionOrderReward' as const, command: management.orderCardReward}
    return request.command.choices?.orderActions?.[0]?.typeAction === 'REFRESH' ? {type: 'revealEjectionOrders', action: request} : request
  }
  if (management?.visitorMovementSteps) return {type: 'applyEjectionVisitorMovement', steps: management.visitorMovementSteps}
  return undefined
})
const canConfirm = computed(() => !props.locked && Boolean(command.value))
const bagVisitor = computed(() => selectedBagVisitor(fields.value, values.value))
const showDecline = computed(() => Boolean(ejection.value) && !isRevealed.value)
const canDecline = computed(() => !props.locked && showDecline.value)
const title = computed(() => ejection.value ? `Выдворение · ${locationLabel(ejection.value.locationId)}` : 'Стартовая репутация')
const confirmLabel = computed(() => {
  if (command.value?.type === 'revealEjectionOrders') return 'Открыть новые заказы'
  if (isRevealed.value) return 'Подтвердить выбор заказа'
  return ejection.value ? 'Подтвердить действие' : 'Разрешить стартовую репутацию'
})
const willRemoveToken = computed(() => props.mode === 'reputation' && fields.value.length === 0)

function saveStep() {
  history.value = [...history.value, {values: values.value, steps: steps.value}]
}

function selectMode(value: string) {
  if (!modes.value.some(option => option.value === value && !option.disabled && !option.selected)) return
  saveStep()
  values.value = {'management-type': value}
  steps.value = []
}

function changeField(id: string, value: string) {
  const current = field.value
  if (!current || current.id !== id || !((value === '' && !current.required) || current.options.some(option => option.value === value))) return
  if (id === 'visitor-step') {
    const visitor = visitorOptions.value.find(option => option.value === value)
    if (!visitor) return
    saveStep()
    steps.value = [...steps.value, {visitorId: value, destination: visitor.destination}]
    return
  }
  saveStep()
  values.value = {...values.value, [id]: value}
}
function chooseOrder(id: string) {
  if (props.locked || !openOrders.value.some(order => order.id === id)) return
  saveStep()
  values.value = {...values.value, 'order-mode': 'ACCEPT_ORDER', 'order-id': id}
}

function undo() {
  const previous = history.value.at(-1)
  if (!canUndo.value || !previous) return
  values.value = previous.values
  steps.value = previous.steps
  history.value = history.value.slice(0, -1)
}

function submit() {
  if (canConfirm.value && command.value) emit('confirm', command.value)
}
function decline() {
  if (canDecline.value) emit('confirm', {type: 'declineEjectionOpportunity'})
}

const selectedAction = computed(() => values.value['ejection-location-action'])
const selectedArtist = computed(() => values.value.artist)
const artworkPurchasePreviews = computed(() => selectedAction.value === 'artworkPurchase'
  ? rules.value.artworkPurchasePreviews(values.value) : [])
defineExpose({selectedLocation, selectedAction, selectedArtist, artworkPurchasePreviews, field, modes, selectMode, changeField, visitorTargets, visitorSteps})
</script>

<template>
  <form class="consequence-form" :aria-label="title" @submit.prevent="submit">
    <div class="consequence-body">
      <h3>{{ title }}</h3>
      <p v-if="isRevealed">Новые заказы открыты. Выберите карту или откажитесь.</p>
      <p v-if="willRemoveToken">На планшете уже есть жетон репутации. Стартовый жетон будет удалён.</p>
      <p v-if="needsMethod">Выберите выделенное действие выше.</p>
      <VisitorMovementBoard
v-if="field?.id === 'visitor-step'" :projection="projection" :board="board"
        :options="visitorOptions" :initial-options="initialVisitorOptions" :steps="steps" :player-names="playerNames"
        @choose="changeField('visitor-step', $event)" />
      <section v-else-if="orderModeChoice" class="consequence-order-choices" aria-label="Выбор открытого заказа">
        <h4>Открытые заказы</h4>
        <div class="consequence-order-grid">
          <button
v-for="order in openOrders" :key="order.id" type="button" class="consequence-order-card"
            :aria-label="`Выбрать заказ · ${order.label}`" @click="chooseOrder(order.id)">
            <OrderRewardDetails :order-id="order.id" compact />
            <span class="consequence-order-action">Выбрать заказ</span>
          </button>
        </div>
        <div class="consequence-order-actions">
          <button
v-if="canRefreshOrders" type="button" class="dialog-button" data-order-action="refresh"
            @click="changeField('order-mode', 'REFRESH')">Обновить открытые заказы</button>
          <button
v-if="canDeclineOrder" type="button" class="dialog-button" data-order-action="decline"
            @click="changeField('order-mode', 'DECLINE')">Отказаться</button>
        </div>
      </section>
      <section v-else-if="field?.id === 'reward-slot'" class="consequence-order-choices" aria-label="Выбор карты заказа">
        <h4>Карта заказа</h4>
        <div class="consequence-order-grid">
          <button
v-for="order in rewardOrderCards" :key="order.value" type="button" class="consequence-order-card"
            :data-value="order.value" :aria-label="`Карта заказа ${order.position}`" @click="changeField('reward-slot', order.value)">
            <strong>Клетка {{ order.position }}</strong>
            <OrderRewardDetails :order-id="order.orderId" :status="order.status" :reward-side="order.rewardSide" :has-assistant="order.hasAssistant" />
            <span class="consequence-order-action">Выбрать карту</span>
          </button>
        </div>
      </section>
      <TurnChoiceFields v-else-if="field" :key="field.id" :field="field" :board-choices="boardChoices" @change="changeField">
        <template #option-preview="{value}"><slot name="option-preview" :value="value" /></template>
      </TurnChoiceFields>
      <p v-if="bagVisitor">{{ bagVisitor }}</p>
      <ol v-if="stepRows.length"><li v-for="step in stepRows" :key="step.id">{{ step.label }}</li></ol>
    </div>
    <div class="consequence-buttons">
      <button type="submit" class="dialog-button dialog-button--primary" :disabled="!canConfirm">{{ confirmLabel }}</button>
      <button v-if="canUndo" type="button" class="dialog-button" @click="undo">Отменить шаг</button>
      <button v-if="showDecline" type="button" class="dialog-button" :disabled="!canDecline" @click="decline">Пропустить действие выдворения</button>
    </div>
  </form>
</template>

<style scoped>
.consequence-form {display:flex;flex-direction:column;flex:1;gap:12px;min-height:0}
.consequence-body {flex:1;overflow:auto;padding:2px}
.consequence-body h3 {margin:0 0 8px;font:24px/1.1 Georgia,serif}
.consequence-buttons {display:grid;gap:7px}
.consequence-order-choices {display:grid;gap:10px;margin:10px 0}
.consequence-order-choices h4 {margin:0;font:700 1.18rem/1.15 Georgia,serif}
.consequence-order-grid {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:10px}
.consequence-order-card {display:grid;align-content:space-between;gap:9px;min-width:0;padding:9px;border:2px solid #a9895e;border-radius:12px;background:#f3e5cd;color:#382a20;text-align:left;cursor:pointer}
.consequence-order-card:hover {border-color:#31574b;background:#f7e5bf}
.consequence-order-card:focus-visible {outline:3px solid #0a789a;outline-offset:2px}
.consequence-order-action {display:block;padding:8px;border-radius:7px;background:#31574b;color:#fff7e7;text-align:center;font-weight:700}
.consequence-order-actions {display:flex;flex-wrap:wrap;gap:8px;padding-top:10px;border-top:1px solid #c7b89d}
</style>

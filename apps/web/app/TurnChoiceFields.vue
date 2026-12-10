<script setup lang="ts">
import {computed} from 'vue'
import BoardIcon from './BoardIcon.vue'

export interface ChoiceOption {
  value: string
  label: string
  description?: string
  influencePayment?: {remainingInfluence: number, coins: number}
  famePayment?: {remainingInfluence: number, outcome: string}
}

export interface ChoiceField {
  id: string
  label: string
  options: readonly ChoiceOption[]
  required?: boolean
  description?: string
  skipLabel?: string
}

const props = defineProps<{field: ChoiceField, disabled?: boolean, boardChoices?: readonly string[]}>()
const emit = defineEmits<{change: [id: string, value: string]}>()
const options = computed(() => props.field.options
  .filter(option => !props.boardChoices?.includes(option.value))
  .map(option => ({...option, assistantIcons: props.field.id === 'count'
    ? Array.from({length: Number(option.value)}, (_, index) => index)
    : [], accessibleLabel: ticketOnly.value || plazaVisitorChoice.value || option.influencePayment || option.famePayment
    ? option.label : undefined})))
const hasBoardChoices = computed(() => Boolean(props.boardChoices?.length))
const hasOptions = computed(() => Boolean(props.field.options.length))
const canSkip = computed(() => !props.field.required)
const skipLabel = computed(() => props.field.skipLabel ?? 'Пропустить шаг')
const ticketOnly = computed(() => /(^|-)(ticket-[12]|order-color|replace-[BRW])$/.test(props.field.id))
const plazaVisitorChoice = computed(() => /(^|-)reward-visitor$/.test(props.field.id))
const assistantCountChoice = computed(() => props.field.id === 'count')
</script>

<template>
  <fieldset class="turn-choice" :data-choice="field.id" :data-assistant-count="assistantCountChoice" :disabled="disabled">
    <legend>{{ field.label }}</legend>
    <p v-if="field.description">{{ field.description }}</p>
    <p v-if="hasBoardChoices">Нажмите на подсвеченный элемент поля.</p>
    <p v-if="!hasOptions">Сейчас нет доступных вариантов.</p>
    <button v-for="option in options" :key="option.value" type="button" class="dialog-button turn-choice-option" :data-value="option.value" :aria-label="option.accessibleLabel" :aria-description="option.accessibleLabel ? option.description : undefined" @click="emit('change', field.id, option.value)">
      <span v-if="assistantCountChoice" class="turn-choice-assistants" aria-hidden="true"><BoardIcon v-for="icon in option.assistantIcons" :key="icon" name="assistant-meeple" /></span>
      <slot name="option-preview" :value="option.value" />
      <span v-if="option.influencePayment" class="influence-payment" aria-hidden="true">
        <span>{{ option.influencePayment.remainingInfluence }}<BoardIcon name="resource-influence" /></span> ·
        <span>+{{ option.influencePayment.coins }}<BoardIcon name="resource-coins" /></span>
      </span>
      <span v-else-if="option.famePayment" class="influence-payment" aria-hidden="true">
        <span>{{ option.famePayment.remainingInfluence }}<BoardIcon name="resource-influence" /></span> ·
        <span>{{ option.famePayment.outcome }}</span>
      </span>
      <span v-else-if="!ticketOnly && !plazaVisitorChoice">{{ option.label }}</span>
      <small v-if="option.description" class="turn-choice-description">{{ option.description }}</small>
    </button>
    <button v-if="canSkip" type="button" class="dialog-button" data-value="" @click="emit('change', field.id, '')">{{ skipLabel }}</button>
  </fieldset>
</template>

<style scoped>
.turn-choice {display:grid;gap:6px;margin:10px 0;padding:0;border:0;min-width:0}
.turn-choice legend {font-weight:600;padding:0 0 5px}
.turn-choice p {margin:0}
.turn-choice button {text-align:left}
.turn-choice-description {display:block}
.influence-payment,.influence-payment > span {display:inline-flex;align-items:center;gap:4px}
.influence-payment {gap:12px;flex-wrap:wrap}
.influence-payment .board-icon {width:18px;height:18px}
.turn-choice[data-assistant-count="true"] {grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px}
.turn-choice[data-assistant-count="true"] legend,.turn-choice[data-assistant-count="true"] > p {grid-column:1/-1}
.turn-choice[data-assistant-count="true"] .turn-choice-option {display:grid;justify-items:center;align-content:center;gap:8px;min-height:108px;padding:12px;border:2px solid #a9895e;border-radius:10px;background:#fff4df;box-shadow:inset 0 0 0 2px #fffaf0,0 3px 6px #4e39183b;text-align:center;font-weight:700}
.turn-choice[data-assistant-count="true"] .turn-choice-option:hover {border-color:#31574b;background:#f7e5bf}
.turn-choice-assistants {display:flex;align-items:center;justify-content:center;gap:2px;min-height:39px;color:#31574b}
.turn-choice-assistants .board-icon {width:32px;height:36px}
</style>

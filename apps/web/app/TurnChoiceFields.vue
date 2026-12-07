<script setup lang="ts">
import {computed} from 'vue'

export interface ChoiceOption {
  value: string
  label: string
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
const options = computed(() => props.field.options.filter(option => !props.boardChoices?.includes(option.value)))
const hasBoardChoices = computed(() => Boolean(props.boardChoices?.length))
const hasOptions = computed(() => Boolean(props.field.options.length))
const canSkip = computed(() => !props.field.required)
const skipLabel = computed(() => props.field.skipLabel ?? 'Пропустить шаг')
</script>

<template>
  <fieldset class="turn-choice" :data-choice="field.id" :disabled="disabled">
    <legend>{{ field.label }}</legend>
    <p v-if="field.description">{{ field.description }}</p>
    <p v-if="hasBoardChoices">Нажмите на подсвеченный элемент поля.</p>
    <p v-if="!hasOptions">Сейчас нет доступных вариантов.</p>
    <button v-for="option in options" :key="option.value" type="button" class="dialog-button turn-choice-option" :data-value="option.value" @click="emit('change', field.id, option.value)">
      <slot name="option-preview" :value="option.value" /><span>{{ option.label }}</span>
    </button>
    <button v-if="canSkip" type="button" class="dialog-button" data-value="" @click="emit('change', field.id, '')">{{ skipLabel }}</button>
  </fieldset>
</template>

<style scoped>
.turn-choice {display:grid;gap:6px;margin:10px 0;padding:0;border:0;min-width:0}
.turn-choice legend {font-weight:600;padding:0 0 5px}
.turn-choice p {margin:0}
.turn-choice button {text-align:left}
</style>

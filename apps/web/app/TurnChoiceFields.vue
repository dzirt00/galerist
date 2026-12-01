<script setup lang="ts">
export interface ChoiceOption {
  value: string
  label: string
}

export interface ChoiceField {
  id: string
  label: string
  options: readonly ChoiceOption[]
  required?: boolean
}

defineProps<{fields: readonly ChoiceField[], values: Readonly<Record<string, string>>, disabled?: boolean}>()
const emit = defineEmits<{change: [id: string, value: string]}>()

function change(id: string, event: Event) {
  if (event.target instanceof HTMLSelectElement) emit('change', id, event.target.value)
}
</script>

<template>
  <div v-for="field in fields" :key="field.id" class="turn-choice">
    <label :for="field.id">{{ field.label }}</label>
    <select :id="field.id" :value="values[field.id] ?? ''" :required="field.required" :disabled="disabled" @change="change(field.id, $event)">
      <option value="">{{ field.required ? 'Выберите вариант' : 'Без выбора' }}</option>
      <option v-for="option in field.options" :key="option.value" :value="option.value">{{ option.label }}</option>
    </select>
    <small v-if="field.required && !field.options.length">В текущем состоянии нет доступных вариантов.</small>
  </div>
</template>

<style scoped>
.turn-choice {display:grid;gap:4px;margin:9px 0}
.turn-choice label {font-weight:600}
.turn-choice select {width:100%;padding:6px;border:1px solid #87978b;border-radius:4px;color:#263d34;background:#faf6ea;font:inherit}
</style>

import type {ChoiceField} from '../TurnChoiceFields.vue'

export function nextTurnChoice(fields: readonly ChoiceField[], values: Readonly<Record<string, string>>) {
  return fields.find(field => {
    const value = values[field.id]
    return (field.required || field.options.length > 0) &&
      !(!field.required && value === '') &&
      !field.options.some(option => option.value === value)
  })
}

import type {ChoiceField} from '../TurnChoiceFields.vue'

export function nextTurnChoice(fields: readonly ChoiceField[], values: Readonly<Record<string, string>>) {
  return fields.find(field => {
    const value = values[field.id]
    return (field.required || field.options.length > 0) &&
      !(!field.required && value === '') &&
      !field.options.some(option => option.value === value)
  })
}

export function selectedBagVisitor(fields: readonly ChoiceField[], values: Readonly<Record<string, string>>) {
  const field = fields.find(item => item.id.endsWith('reward-visitor-type'))
  const visitor = field?.options.find(option => option.value === values[field.id])
  return visitor ? `Из мешочка в галерею · ${visitor.label}` : undefined
}

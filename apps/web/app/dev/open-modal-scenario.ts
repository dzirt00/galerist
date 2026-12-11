import {nextTick} from 'vue'
import type {modalScenarios} from './modal-scenarios'

export async function openModalScenario(root: HTMLElement, scenario: typeof modalScenarios[number]) {
  for (const selector of scenario.steps ?? []) {
    const button = root.querySelector<HTMLButtonElement>(selector)
    if (!root.isConnected || !button || button.disabled) return false
    button.click()
    await nextTick()
  }
  return Boolean(root.querySelector(scenario.expected ?? 'dialog[open]'))
}

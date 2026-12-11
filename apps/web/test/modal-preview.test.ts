import {expect, it, vi} from 'vitest'
import {mount} from '@vue/test-utils'
import GameSession from '../app/GameSession.vue'
import {modalPreviewGame, modalScenarios} from '../app/dev/modal-scenarios'
import {openModalScenario} from '../app/dev/open-modal-scenario'

vi.mock('nuxt/app', () => ({useNuxtApp: () => ({})}))

const saleOutcomes: Record<string, string> = {
  artworkSale: 'Без помощника',
  'artwork-sale-assistant': 'Помощник с заказа №1 вернётся в офис',
  'artwork-sale-full-office': 'Офис заполнен. Помощник будет удалён из игры',
}

it.each(modalScenarios)('открывает сценарий $id без сервера', async scenario => {
  const show = vi.spyOn(HTMLDialogElement.prototype, 'showModal').mockImplementation(function (this: HTMLDialogElement) {this.open = true})
  const {game, profileId} = modalPreviewGame(scenario.id)
  const root = document.createElement('div')
  document.body.append(root)
  const view = mount(GameSession, {attachTo: root, props: {initialGame: game, profileId, preview: true}})
  try {
    await view.vm.$nextTick()
    expect(await openModalScenario(root, scenario)).toBe(true)
    if (scenario.id === 'results') {
      const table = view.get('table[aria-label="Начисления по этапам"]')
      expect(table.get('thead').text()).toContain('АннаПобедитель')
      expect(table.findAll('tbody tr, tfoot tr').map(row => row.findAll('th, td').map(cell => cell.text()))).toEqual([
        ['До финального подсчёта', '12 монет', '12 монет'],
        ['Лидерство на международном рынке', '0 монет', '0 монет'],
        ['Жетоны репутации', '0 монет', '4 монеты'],
        ['Выставленные работы', '8 монет', '0 монет'],
        ['Аукцион', '0 монет', '0 монет'],
        ['Цели куратора', '0 монет', '0 монет'],
        ['Цели дилера', '0 монет', '0 монет'],
        ['Итоговое влияние', '0 монет', '0 монет'],
        ['Всего', '20 монет', '16 монет'],
      ])
    }
    if (saleOutcomes[scenario.id]) {
      const option = view.get('[data-choice="sale"] button[data-value="ORDER-01/WORK-D-02"]')
      expect(option.get('.sale-card-artwork').attributes('style')).toContain('WORK-D-02.jpg')
      expect(option.text()).toContain('Заказ №1')
      expect(option.text()).toContain('+6')
      expect(option.text()).toContain(saleOutcomes[scenario.id])
      expect(option.attributes('aria-label')).toContain(saleOutcomes[scenario.id])
      const author = option.get('.sale-card-author')
      expect(author.attributes('id')).toBe(option.attributes('aria-describedby'))
      expect(author.text()).toContain('Синий')
      expect(author.text()).toMatch(/Известность\s+3/)
      expect(author.get('.artist-preview__progress-step').text()).toMatch(/от 5\s*8\s*Ещё 2/)
    }
  } finally {
    view.unmount()
    root.remove()
    show.mockRestore()
  }
})

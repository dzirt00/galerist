import {reputationTokenRewards} from '@galerist/game-engine'

const plural = new Intl.PluralRules('ru')
const coinForms = {one: 'монета', few: 'монеты', many: 'монет', other: 'монеты'}
const influenceForms = {one: 'влияние', few: 'влияния', many: 'влияния', other: 'влияния'}

export function coinLabel(count: number) {
  return `${count} ${coinForms[plural.select(count) as keyof typeof coinForms]}`
}

const reputationLabels = {
  'REP-001': ['Влияние', `За каждые полные ${reputationTokenRewards['REP-001'].influencePerUnit} очка влияния`],
  'REP-002': ['Коллекционеры', 'За каждого коллекционера в вашей галерее'],
  'REP-003': ['Знаменитости', 'За каждую знаменитость в вашей галерее'],
  'REP-004': ['Инвесторы', 'За каждого инвестора в вашей галерее'],
  'REP-005': ['Гости галереи', 'За каждого посетителя в вашей галерее'],
  'REP-006': ['Три типа гостей', 'За каждый полный набор из коллекционера, знаменитости и инвестора в вашей галерее'],
  'REP-007': ['Репутация', 'За каждый ваш жетон репутации, включая этот'],
  'REP-008': ['Помощники на аукционе', 'За каждого вашего помощника в аукционной части международного рынка'],
  'REP-009': ['Помощники в игре', 'За каждого вашего помощника в офисе, на заказе, в локации, на рынке или при выдворении'],
  'REP-010': ['Реклама художников', `За каждого художника с уровнем рекламы от ${reputationTokenRewards['REP-010'].minimumPromotionLevel}`],
  'REP-011': ['Приобретённые работы', 'За каждую вашу приобретённую работу, выставленную или проданную'],
  'REP-012': ['Проданные работы', 'За каждую вашу проданную работу'],
  'REP-013': ['Выставленные работы', 'За каждую выставленную работу в вашей галерее'],
  'REP-014': ['Разнообразие жанров', 'За каждый разный жанр среди ваших выставленных и проданных работ'],
  'REP-015': ['Фотографии', 'За каждую приобретённую фотографию, выставленную или проданную'],
  'REP-016': ['Картины', 'За каждую приобретённую картину, выставленную или проданную'],
  'REP-017': ['Цифровые работы', 'За каждую приобретённую цифровую работу, выставленную или проданную'],
  'REP-018': ['Скульптуры', 'За каждую приобретённую скульптуру, выставленную или проданную'],
  'REP-019': ['Известные художники', `За каждого открытого художника с известностью от ${reputationTokenRewards['REP-019'].minimumFame}`],
  'REP-020': ['Шедевры', 'За каждый выставленный шедевр в вашей галерее'],
} satisfies Record<keyof typeof reputationTokenRewards, readonly [string, string]>

export function reputationDetails(id: string) {
  if (!Object.hasOwn(reputationLabels, id)) return undefined
  const key = id as keyof typeof reputationLabels
  const [name, condition] = reputationLabels[key]
  const {coins, influence} = reputationTokenRewards[key]
  const award = coinLabel(coins) + (influence ? ` + ${influence} ${influenceForms[plural.select(influence) as keyof typeof influenceForms]}` : '')
  return {id, name, condition, award, coins, influence, hint: `Финальный подсчёт · ${award}. ${condition}.`}
}

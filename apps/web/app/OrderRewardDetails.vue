<script setup lang="ts">
import {computed} from 'vue'
import {setupComponentCatalog as catalog} from '@galerist/game-engine'
import BoardIcon from './BoardIcon.vue'
import {artworkGenreLabels, galleryIncomeText, rewardIcons, rewardText} from './utils/game-labels'

const props = defineProps<{
  orderId: string
  status?: 'unfulfilled' | 'completed' | null
  rewardSide?: 'coins' | 'influence'
  hasAssistant?: boolean
  compact?: boolean
}>()
const {coins, influence} = galleryIncomeText
const genreIcons = {D: 'order-digital', P: 'order-photo', S: 'order-sculpture', A: 'order-painting'} as const
const orderRewardIcons: Readonly<Record<string, string>> = {
  COINS: 'order-coins', INFLUENCE: 'order-influence', 'ORDER-ACTION': 'order-action',
  'HIRE-FREE': 'order-hire', 'VISITOR-BR': 'order-visitors', 'VISITOR-BAG': 'order-visitors',
}
const order = computed(() => catalog.orders.find(item => item.id === props.orderId))
const genre = computed(() => order.value && {
  icon: genreIcons[order.value.genre],
  label: artworkGenreLabels[order.value.genre],
})
const explanations: Record<string, string> = {
  COINS: coins,
  INFLUENCE: influence,
  'ORDER-ACTION': 'Выполните действие получения заказа. Можно взять открытую карту, обновить открытые заказы или отказаться.',
  'HIRE-FREE': 'Бесплатно наймите 1 помощника из начала очереди найма, если в очереди есть помощник и в офисе есть место.',
  'VISITOR-BR': 'Переместите в свою галерею 1 инвестора или знаменитость с площади. Если на площади нет ни одного из них, выберите один из этих типов среди доступных в мешочке.',
  'VISITOR-BAG': 'Переместите из мешочка в свою галерею 1 посетителя доступного типа на выбор. Для коллекционера нужно свободное место.',
}
const front = computed(() => {
  if (props.status === 'completed') return undefined
  const reward = order.value?.reward
  return reward && {label: rewardText[reward], icon: orderRewardIcons[reward] ?? rewardIcons[reward] ?? 'order-action', explanation: explanations[reward]}
})
const back = computed(() => [
  {id: 'coins', label: 'Монеты', icon: 'order-coins', explanation: coins},
  {id: 'influence', label: 'Влияние', icon: 'order-influence', explanation: influence},
].filter(item => props.status !== 'completed' || !props.rewardSide || props.rewardSide === item.id))
const backHeading = computed(() => props.status === 'completed' ? 'Награда оборота' : 'После выполнения заказа')
const showBackChoice = computed(() => props.status !== 'completed')
const showPlacement = computed(() => props.status === undefined)
const redemption = computed(() => props.hasAssistant
  ? 'Награда этой стороны уже получена. На карте стоит помощник.'
  : 'Чтобы получить награду, назначьте помощника на карту действием управления. Считаются посетители в галерее на момент получения награды.')
</script>

<template>
  <div class="order-rewards">
    <div v-if="genre" class="order-rewards__genre">
      <span class="order-rewards__symbol"><BoardIcon :name="genre.icon" /></span>
      <span><small>Заказ на произведение</small><strong>{{ genre.label }}</strong></span>
    </div>
    <section v-if="front" class="order-rewards__section">
      <h4>Лицевая награда · {{ front.label }}</h4>
      <div class="order-rewards__meaning">
        <span class="order-rewards__symbol"><BoardIcon :name="front.icon" /></span>
        <p><strong>{{ front.label }}</strong><span>{{ front.explanation }}</span></p>
      </div>
    </section>
    <section v-if="showPlacement && !compact">
      <h4>При взятии заказа</h4>
      <p>За размещение на свободной клетке планшета положен билет. Клетка 1 даёт коричневый, клетка 2 — розовый, клетка 3 — билет любого цвета. При замене выполненного заказа билет не выдаётся.</p>
    </section>
    <section v-if="!compact" class="order-rewards__section">
      <h4>{{ backHeading }}</h4>
      <ul><li v-for="item in back" :key="item.id" class="order-rewards__meaning">
        <span class="order-rewards__symbol"><BoardIcon :name="item.icon" /></span>
        <p><strong>{{ item.label }}</strong><span>{{ item.explanation }}</span></p>
      </li></ul>
      <p v-if="showBackChoice">Инвестор, возвращённый на площадь при продаже, определяет сторону монет, знаменитость — сторону влияния. При возврате коллекционера или продаже без возврата посетителя сторону выбираете вы.</p>
    </section>
    <small v-if="!compact" class="order-redemption">{{ redemption }}</small>
  </div>
</template>

<style scoped>
.order-rewards {display:grid;gap:10px;line-height:1.35;text-align:left;color:#382a20}
.order-rewards__genre,.order-rewards__section {padding:12px;border:1px solid #b39a79;border-radius:12px;background:#fff4df;box-shadow:inset 0 0 0 2px #fffaf0,0 2px 5px #4e391829}
.order-rewards__genre {display:flex;align-items:center;gap:12px;background:linear-gradient(110deg,#f3e5cd,#fff4df)}
.order-rewards__genre small,.order-rewards__genre strong {display:block}
.order-rewards__genre small {color:#765d45;font-size:.76em;text-transform:uppercase;letter-spacing:.08em}
.order-rewards__genre strong {font:700 1.2em/1.2 Georgia,serif}
.order-rewards h4 {margin:0 0 9px;color:#244b43;font:700 1.05em/1.2 Georgia,serif}
.order-rewards__meaning {display:flex;align-items:center;gap:11px}
.order-rewards__symbol {display:grid;place-items:center;flex:none;width:46px;height:46px;border:1px solid #a9895e;border-radius:9px;background:#f3e5cd;color:#653d39;box-shadow:inset 0 0 0 2px #fff8e8}
.order-rewards__symbol .board-icon {width:29px;height:29px}
.order-rewards__meaning p {display:grid;gap:3px;min-width:0}
.order-rewards__meaning strong {color:#382a20}
.order-rewards__meaning span:not(.order-rewards__symbol) {color:#594a3b}
.order-rewards p {margin:0}
.order-rewards ul {display:grid;gap:10px;margin:0;padding:0;list-style:none}
.order-rewards ul + p {margin-top:10px}
.order-redemption {padding:8px 10px;border-left:3px solid #31574b;color:#425b50;font-size:.88em}
</style>

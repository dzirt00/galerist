<script setup lang="ts">
import {computed} from 'vue'
import {setupComponentCatalog as catalog} from '@galerist/game-engine'
import {rewardText} from './utils/game-labels'

const props = defineProps<{
  orderId: string
  status?: 'unfulfilled' | 'completed' | null
  rewardSide?: 'coins' | 'influence'
  hasAssistant?: boolean
}>()
const coins = '2 монеты за каждого инвестора в вашей галерее + 1 монета за каждого коллекционера.'
const influence = '2 влияния за каждую знаменитость в вашей галерее + 1 влияние за каждого коллекционера.'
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
  const reward = catalog.orders.find(order => order.id === props.orderId)?.reward
  return reward && {label: rewardText[reward], explanation: explanations[reward]}
})
const back = computed(() => [
  {id: 'coins', label: 'Монеты', explanation: coins},
  {id: 'influence', label: 'Влияние', explanation: influence},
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
    <section v-if="front">
      <h4>Лицевая награда · {{ front.label }}</h4>
      <p>{{ front.explanation }}</p>
    </section>
    <section v-if="showPlacement">
      <h4>При взятии заказа</h4>
      <p>За размещение на свободной клетке планшета положен билет. Клетка 1 даёт коричневый, клетка 2 — розовый, клетка 3 — билет любого цвета. При замене выполненного заказа билет не выдаётся.</p>
    </section>
    <section>
      <h4>{{ backHeading }}</h4>
      <ul><li v-for="item in back" :key="item.id"><strong>{{ item.label }}.</strong> {{ item.explanation }}</li></ul>
      <p v-if="showBackChoice">Инвестор, возвращённый на площадь при продаже, определяет сторону монет, знаменитость — сторону влияния. При возврате коллекционера или продаже без возврата посетителя сторону выбираете вы.</p>
    </section>
    <small class="order-redemption">{{ redemption }}</small>
  </div>
</template>

<style scoped>
.order-rewards {display:grid;gap:8px;line-height:1.35;text-align:left}
.order-rewards section {padding:8px;border:1px solid #c1c6b3;border-radius:4px;background:#edf0df}
.order-rewards h4 {margin:0 0 4px;color:#31574b;font-size:inherit}
.order-rewards p {margin:0}
.order-rewards ul {display:grid;gap:4px;margin:0;padding:0;list-style:none}
.order-rewards ul + p {margin-top:5px}
.order-redemption {padding:4px;color:#425b50;font-size:.88em}
</style>

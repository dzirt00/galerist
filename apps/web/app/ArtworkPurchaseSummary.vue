<script setup lang="ts">
import {computed} from 'vue'
import BoardIcon from './BoardIcon.vue'
import {artworkTicketRewardLabels, ticketColors, visitorIcons, visitors} from './utils/game-labels'
import {coinLabel} from './utils/scoring-labels'
import type {turnChoices} from './utils/turn-choices'

type Preview = ReturnType<ReturnType<typeof turnChoices>['artworkPurchasePreviews']>[number]
const props = defineProps<{preview: Preview}>()
const colors = ['W', 'B', 'R'] as const
const price = computed(() => `${coinLabel(props.preview.cost)}${props.preview.purchaseType === 'contract' ? ' по контракту' : ''}`)
const salePrice = computed(() => coinLabel(props.preview.saleValue))
const gainedTickets = computed(() => colors.flatMap(color => {
  const count = props.preview.tickets?.[color] ?? 0
  return count ? [{color, label: ticketColors[color], count}] : []
}))
const ticketLabel = computed(() => props.preview.tickets && props.preview.ticketReward !== '—'
  ? 'Билеты недоступны'
  : artworkTicketRewardLabels[props.preview.ticketReward])
const plazaVisitors = computed(() => colors.flatMap(type => {
  const count = props.preview.visitors.filter(visitor => visitor.type === type).length
  return count ? [{type, label: visitors[type], icon: visitorIcons[type], count}] : []
}))
const fame = computed(() => {
  const {previousFame, fame} = props.preview
  return fame === previousFame ? `${fame} · без прироста` : `${previousFame} → ${fame} (+${fame - previousFame})`
})
</script>

<template>
  <span class="purchase-summary">
    <span><strong>Цена</strong><span>{{ price }}</span></span>
    <span>
      <strong>Билеты</strong>
      <span v-if="gainedTickets.length" class="purchase-rewards">
        <span v-for="ticket in gainedTickets" :key="ticket.color" class="purchase-reward">
          <BoardIcon name="ticket" :data-color="ticket.color" />{{ ticket.label }} ×{{ ticket.count }}
        </span>
      </span>
      <span v-else>{{ ticketLabel }}</span>
    </span>
    <span>
      <strong>На площадь</strong>
      <span v-if="plazaVisitors.length" class="purchase-rewards">
        <span v-for="visitor in plazaVisitors" :key="visitor.type" class="purchase-reward">
          <BoardIcon :name="visitor.icon" />{{ visitor.label }} ×{{ visitor.count }}
        </span>
      </span>
      <span v-else>Нет посетителей</span>
    </span>
    <span><strong>Известность</strong><span>{{ fame }}</span></span>
    <span><strong>Цена продажи</strong><span>{{ salePrice }}</span></span>
  </span>
</template>

<style scoped>
.purchase-summary { display: grid; gap: 4px; color: #402f21; font: 400 .875rem/1.25 Arial, sans-serif; text-align: left; }
.purchase-summary > span { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; }
.purchase-summary > span > strong { min-width: 6em; }
.purchase-rewards { display: inline-flex; flex-wrap: wrap; gap: 3px 8px; }
.purchase-reward { display: inline-flex; align-items: center; gap: 3px; }
.purchase-reward .board-icon { width: 17px; height: 17px; }
.purchase-reward [data-color="B"] { color: #80482d; }
.purchase-reward [data-color="R"] { color: #a33172; }
.purchase-reward [data-color="W"] { color: #74654d; }
</style>

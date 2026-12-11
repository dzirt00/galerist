<script setup lang="ts">
import {computed} from 'vue'
import BoardIcon from './BoardIcon.vue'
import {artworkTicketRewardLabels, ticketColors, visitorIcons, visitors} from './utils/game-labels'
import {coinLabel} from './utils/scoring-labels'
import type {turnChoices} from './utils/turn-choices'

type Preview = ReturnType<ReturnType<typeof turnChoices>['artworkPurchasePreviews']>[number]
const props = defineProps<{preview: Preview}>()
const colors = ['W', 'B', 'R'] as const
const purchasePriceTitle = computed(() => props.preview.purchaseType === 'contract' ? 'Цена покупки по контракту' : 'Цена покупки')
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
const fameGain = computed(() => props.preview.fame - props.preview.previousFame)
const fameTitle = computed(() => `Известность художника: ${props.preview.previousFame} → ${props.preview.fame}, прирост ${fameGain.value}`)
</script>

<template>
  <span class="purchase-summary">
    <span class="purchase-author" :data-category="preview.artistCategory">
      <BoardIcon name="artist-portrait" />
      <span><strong>{{ preview.artistName }}</strong><small>{{ preview.artistGenreLabel }} · {{ preview.artistCategoryLabel }}</small></span>
    </span>
    <span class="purchase-stats">
      <span :title="purchasePriceTitle" :aria-label="`${purchasePriceTitle}: ${coinLabel(preview.cost)}`"><BoardIcon name="resource-coins" /><b>{{ preview.cost }}</b><small v-if="preview.purchaseType === 'contract'">контракт</small></span>
      <span :title="fameTitle" :aria-label="fameTitle"><BoardIcon name="star" /><b>{{ preview.previousFame }} → {{ preview.fame }}</b><small>+{{ fameGain }}</small></span>
      <span :title="`Цена продажи картины: ${coinLabel(preview.saleValue)}`" :aria-label="`Цена продажи картины: ${coinLabel(preview.saleValue)}`"><BoardIcon name="hammer" /><b>{{ preview.saleValue }}</b><small>продажа</small></span>
    </span>
    <span class="purchase-detail">
      <strong><BoardIcon name="ticket" />Билеты</strong>
      <span v-if="gainedTickets.length" class="purchase-rewards">
        <span v-for="ticket in gainedTickets" :key="ticket.color" class="purchase-reward" :data-color="ticket.color">
          <BoardIcon name="hire-ticket" /><span class="sr-only">{{ ticket.label }} </span>×{{ ticket.count }}
        </span>
      </span>
      <span v-else>{{ ticketLabel }}</span>
    </span>
    <span class="purchase-detail">
      <strong><BoardIcon name="place-plaza" />Площадь</strong>
      <span v-if="plazaVisitors.length" class="purchase-rewards">
        <span v-for="visitor in plazaVisitors" :key="visitor.type" class="purchase-reward">
          <BoardIcon :name="visitor.icon" /><span class="sr-only">{{ visitor.label }} </span>×{{ visitor.count }}
        </span>
      </span>
      <span v-else>—</span>
    </span>
  </span>
</template>

<style scoped>
.purchase-summary { display: grid; gap: 8px; color: #402f21; font: 400 .875rem/1.25 Arial, sans-serif; text-align: left; }
.purchase-author { display: flex; align-items: center; gap: 7px; padding-bottom: 6px; border-bottom: 1px solid #d5bea0; }
.purchase-author > .board-icon { width: 28px; height: 28px; color: #285874; }
.purchase-author[data-category="red"] > .board-icon { color: #872c42; }
.purchase-author > span { display: grid; gap: 2px; }
.purchase-author small { color: #684e3b; }
.purchase-stats { display: flex; flex-wrap: wrap; gap: 6px 12px; }
.purchase-stats > span, .purchase-detail > strong { display: inline-flex; align-items: center; gap: 4px; }
.purchase-stats .board-icon, .purchase-detail > strong .board-icon { width: 18px; height: 18px; }
.purchase-stats small { color: #684e3b; }
.purchase-detail { display: flex; flex-wrap: wrap; align-items: center; gap: 3px 8px; }
.purchase-detail > strong { min-width: 7em; }
.purchase-rewards { display: inline-flex; flex-wrap: wrap; gap: 3px 8px; }
.purchase-reward { display: inline-flex; align-items: center; gap: 3px; }
.purchase-reward .board-icon { width: 17px; height: 17px; }
.purchase-reward[data-color] .board-icon { width: 30px; height: 24px; filter: drop-shadow(0 1px 1px #49372166); }
.purchase-reward[data-color="B"] .board-icon { color: #8c5638; }
.purchase-reward[data-color="R"] .board-icon { color: #a63e71; }
.purchase-reward[data-color="W"] .board-icon { color: #e2c99e; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
</style>

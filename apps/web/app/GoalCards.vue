<script setup lang="ts">
import {computed} from 'vue'
import {curatorGoals, dealerGoals} from '@galerist/game-engine'
import BoardIcon from './BoardIcon.vue'
import {coinLabel} from './utils/scoring-labels'
import type {GameView} from './utils/lobby-validation'

const props = defineProps<{goals: GameView['goals']}>()
const genreLabels = {A: 'Картины', D: 'Цифровые работы', S: 'Скульптуры', P: 'Фотографии'}
const cards = computed(() => [
  {
    id: 'curator', name: 'Куратор', icon: 'gallery', source: 'Соберите выставленные работы',
    payout: 'Каждая строка оплачивается один раз.',
    definition: curatorGoals.find(card => card.id === props.goals.curatorGoal.id),
  },
  {
    id: 'dealer', name: 'Арт-дилер', icon: 'sale', source: 'Соберите наборы проданных работ',
    payout: 'Оплачивается каждый отдельный полный набор.',
    definition: dealerGoals.find(card => card.id === props.goals.dealerGoal.id),
  },
].map(card => ({
  ...card,
  targets: card.definition?.rewardTiers.map((tier, index) => {
    const counts = new Map<string, number>()
    for (const genre of tier.requiredGenres) {
      const label = genreLabels[genre]
      counts.set(label, (counts.get(label) ?? 0) + 1)
    }
    return {id: index + 1, requirements: Array.from(counts, ([genre, count]) => `${genre} ×${count}`).join(' · '), award: coinLabel(tier.coins)}
  }) ?? [],
})))
</script>

<template>
  <section class="goal-cards" aria-label="Личные цели">
    <article v-for="card in cards" :key="card.id" :aria-label="card.name">
      <h4><BoardIcon :name="card.icon" /> {{ card.name }}</h4>
      <template v-if="card.definition">
        <p>{{ card.source }}</p>
        <ul><li v-for="target in card.targets" :key="target.id">
          <span>{{ target.requirements }}</span> <b>{{ target.award }}</b>
        </li></ul>
        <small>{{ card.payout }}</small>
      </template>
      <p v-else>Условия карты недоступны.</p>
    </article>
    <p class="goal-note">Работа учитывается один раз на каждой карте. Аукционную работу можно добавить к одной из двух карт.</p>
  </section>
</template>

<style scoped>
.goal-cards {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;min-width:0}
.goal-cards article {padding:9px 11px;border:1px solid #aeb39a;border-radius:6px;background:#eef0de;color:#304c40;min-width:0}
.goal-cards h4 {display:flex;align-items:center;gap:4px;margin:0;font:700 15px/1.1 Arial,sans-serif}
.goal-cards article p {margin:4px 0 6px;font-size:12px}
.goal-cards ul {display:grid;gap:2px;list-style:none;padding:0;margin:0 0 5px}
.goal-cards li {display:flex;justify-content:space-between;align-items:baseline;gap:7px;padding:3px 4px;border-bottom:1px solid #c9cdb6;font-size:11px}
.goal-cards li b {flex-shrink:0;color:#6b4634}
.goal-note {grid-column:1/-1;margin:0;font-size:11px}
@media(max-width:620px) {.goal-cards {grid-template-columns:minmax(0,1fr)}}
</style>

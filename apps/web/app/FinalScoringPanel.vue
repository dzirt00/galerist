<script setup lang="ts">
import {computed, ref} from 'vue'
import type {ConsequenceAction} from './types/playing-action'
import {artworkLabel, genres} from './utils/game-labels'
import type {GameView} from './utils/lobby-validation'

const props = defineProps<{game: Exclude<GameView, {phase: 'setup'}>, profileId: string, locked: boolean}>()
const emit = defineEmits<{confirm: [command: ConsequenceAction]}>()
const artworkId = ref('')
const goalType = ref('')
const stageLabels = {
  market_leadership: 'Лидерство на международном рынке', reputation: 'Жетоны репутации',
  exhibition: 'Выставленные работы', auction: 'Аукцион', curator: 'Цели куратора',
  dealer: 'Цели дилера', influence: 'Итоговое влияние', complete: 'Определение победителей',
}
const isFinished = computed(() => props.game.phase === 'finished')
const stageLabel = computed(() => props.game.finalScoringStage ? stageLabels[props.game.finalScoringStage] : '')
const auction = computed(() => props.game.finalAuctionChoice)
const chooser = computed(() => props.game.players.find(player => player.id === auction.value?.playerId))
const canChoose = computed(() => chooser.value?.id === props.profileId)
const artworkOptions = computed(() => auction.value?.artworks.map(artwork => ({
  id: artwork.id, label: `${artworkLabel(artwork.id)} · ${genres[artwork.genre]}`,
})) ?? [])
const choice = computed(() => {
  const goal = goalType.value
  if (!canChoose.value || (goal !== 'curator' && goal !== 'dealer') || !artworkOptions.value.some(option => option.id === artworkId.value)) return
  return {playerId: props.profileId, artworkId: artworkId.value, goalType: goal}
})
const canAdvance = computed(() => !props.locked && !isFinished.value && Boolean(stageLabel.value) && (!auction.value || Boolean(choice.value)))
const scores = computed(() => (props.game.board?.players ?? []).map(player => ({
  id: player.id, name: props.game.players.find(participant => participant.id === player.id)?.name,
  coins: player.coins, winner: props.game.winnerIds.includes(player.id),
})).sort((a, b) => Number(b.winner) - Number(a.winner) || b.coins - a.coins))
const resultsTitle = computed(() => props.game.winnerIds.length > 1 ? 'Победители разделили первое место' : 'Итоги партии')
const choiceLabel = computed(() => auction.value ? 'Подтвердить выбор работы' : 'Выполнить этап подсчёта')

function advance() {
  if (canAdvance.value) emit('confirm', {type: 'advanceFinalScoring', choice: choice.value})
}
</script>

<template>
  <section v-if="isFinished" aria-label="Итоги партии">
    <h3>{{ resultsTitle }}</h3>
    <ul>
      <li v-for="player in scores" :key="player.id">
        <strong v-if="player.winner">Победитель · </strong>{{ player.name }} · {{ player.coins }} монет
      </li>
    </ul>
  </section>
  <section v-else aria-label="Финальный подсчёт">
    <h3>{{ stageLabel }}</h3>
    <p v-if="chooser" role="status">Работу выбирает {{ chooser.name }}</p>
    <form v-if="!auction || canChoose" @submit.prevent="advance">
      <template v-if="auction">
        <label for="auction-artwork">Работа на аукционе</label>
        <select id="auction-artwork" v-model="artworkId" required :disabled="locked">
          <option value="">Выберите работу</option>
          <option v-for="artwork in artworkOptions" :key="artwork.id" :value="artwork.id">{{ artwork.label }}</option>
        </select>
        <label for="auction-goal">Карта целей</label>
        <select id="auction-goal" v-model="goalType" required :disabled="locked">
          <option value="">Выберите карту</option>
          <option value="curator">Куратор</option>
          <option value="dealer">Дилер</option>
        </select>
      </template>
      <button type="submit" :disabled="!canAdvance">{{ choiceLabel }}</button>
    </form>
  </section>
</template>

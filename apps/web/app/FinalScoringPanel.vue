<script setup lang="ts">
import {computed, ref} from 'vue'
import ArtworkImage from './ArtworkImage.vue'
import type {ConsequenceAction} from './types/playing-action'
import {artworkLabel, genres} from './utils/game-labels'
import {coinLabel} from './utils/scoring-labels'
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
  id: artwork.id, title: artworkLabel(artwork.id), genre: genres[artwork.genre], price: coinLabel(artwork.coins),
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
    <form v-if="!auction || canChoose" class="scoring-form" @submit.prevent="advance">
      <template v-if="auction">
        <fieldset class="auction-options" :disabled="locked">
          <legend>Работа на аукционе</legend>
          <label v-for="artwork in artworkOptions" :key="artwork.id" class="auction-option">
            <input v-model="artworkId" type="radio" name="auction-artwork" :value="artwork.id" required>
            <ArtworkImage :artwork-id="artwork.id" class="auction-preview" aria-hidden="true" />
            <span class="auction-option-details">
              <strong>{{ artwork.title }}</strong>
              <span>{{ artwork.genre }} · {{ artwork.price }}</span>
            </span>
          </label>
        </fieldset>
        <div class="auction-goal">
          <label for="auction-goal">Карта целей</label>
          <select id="auction-goal" v-model="goalType" required :disabled="locked">
            <option value="">Выберите карту</option>
            <option value="curator">Куратор</option>
            <option value="dealer">Дилер</option>
          </select>
        </div>
      </template>
      <button type="submit" class="dialog-button dialog-button--primary" :disabled="!canAdvance">{{ choiceLabel }}</button>
    </form>
  </section>
</template>

<style scoped>
.scoring-form, .auction-options, .auction-goal { display: grid; gap: 8px; }
.auction-options { min-inline-size: 0; margin: 0; padding: 8px; border: 1px solid currentColor; border-radius: 6px; }
.auction-option { display: flex; align-items: flex-start; gap: 8px; padding: 8px; border-radius: 4px; background: rgb(128 128 128 / 15%); }
.auction-preview { flex: 0 0 44px; aspect-ratio: 1; border: 1px solid #8a7355; border-radius: 3px; background-color: #e8e2d2; }
.auction-option-details { display: grid; gap: 2px; min-width: 0; overflow-wrap: anywhere; }
.auction-goal select, .scoring-form button { min-width: 0; }
.scoring-form button { white-space: normal; }
</style>

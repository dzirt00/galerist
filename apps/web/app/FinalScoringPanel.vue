<script setup lang="ts">
import {computed, ref} from 'vue'
import ArtworkImage from './ArtworkImage.vue'
import BoardIcon from './BoardIcon.vue'
import type {ConsequenceAction} from './types/playing-action'
import {artworkLabel, genres} from './utils/game-labels'
import {isAuctionArtworkAward, isCoinsReceived, isFinalScoringAward} from './utils/game-validation'
import {coinLabel} from './utils/scoring-labels'
import type {GameView} from './utils/lobby-validation'

const props = defineProps<{game: Exclude<GameView, {phase: 'setup'}>, journal: NonNullable<GameView['journal']>, profileId: string, locked: boolean}>()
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
const showScoringForm = computed(() => !isFinished.value && (!auction.value || canChoose.value))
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
const scoringStages = ['market_leadership', 'reputation', 'exhibition', 'auction', 'curator', 'dealer', 'influence', 'complete'] as const
const awardStages = {
  MarketLeadershipScored: 'market_leadership', ReputationTokensScored: 'reputation',
  ExhibitionScored: 'exhibition', CuratorCardScored: 'curator', DealerCardScored: 'dealer', InfluenceScored: 'influence',
} as const
const breakdown = computed(() => {
  const events = props.journal.flatMap(entry => entry.events)
  const start = events.findIndex(event => event.type === 'FinalScoringStarted')
  if (start < 0 || !scores.value.length) return null

  const currentStage = props.game.finalScoringStage ?? 'complete'
  const awards = events.slice(start + 1).flatMap((event, index) => {
    if (isFinalScoringAward(event)) {
      return [{stage: awardStages[event.type], playerId: event.playerId, coins: event.coinsAwarded}]
    }
    // У аукциона выплата записана следующим событием после выдачи работы.
    const payout = events[start + index + 2]
    if (isAuctionArtworkAward(event) && isCoinsReceived(payout) && event.playerId === payout.playerId) {
      return [{stage: 'auction' as const, playerId: event.playerId, coins: payout.coinsReceived}]
    }
    return []
  })
  const auctionUnderway = currentStage === 'auction' && awards.some(award => award.stage === 'auction')
  const stageCount = isFinished.value ? scoringStages.length - 1 : scoringStages.indexOf(currentStage) + Number(auctionUnderway)
  const stages = scoringStages.slice(0, stageCount)
  const rows = stages.map(stage => ({
    id: stage, label: stageLabels[stage], amounts: scores.value.map(player => ({
      id: player.id, label: coinLabel(awards.filter(award => award.stage === stage && award.playerId === player.id)
        .reduce((sum, award) => sum + award.coins, 0)),
    })),
  }))
  const opening = scores.value.map(player => ({
    id: player.id, label: coinLabel(player.coins - awards.filter(award => award.playerId === player.id)
      .reduce((sum, award) => sum + award.coins, 0)),
  }))
  return {
    opening,
    rows,
    totals: scores.value.map(player => ({id: player.id, label: coinLabel(player.coins)})),
  }
})
const resultsTitle = computed(() => props.game.winnerIds.length > 1 ? 'Победители разделили первое место' : 'Итоги партии')
const scoringPanelLabel = computed(() => isFinished.value ? 'Итоги партии' : 'Финальный подсчёт')
const totalLabel = computed(() => isFinished.value ? 'Всего' : 'Текущая сумма')
const choiceLabel = computed(() => auction.value ? 'Подтвердить выбор работы' : 'Выполнить этап подсчёта')

function advance() {
  if (canAdvance.value) emit('confirm', {type: 'advanceFinalScoring', choice: choice.value})
}
</script>

<template>
  <section class="scoring-panel" :aria-label="scoringPanelLabel">
    <h3 v-if="isFinished">{{ resultsTitle }}</h3>
    <h3 v-else>{{ stageLabel }}</h3>
    <div v-if="breakdown" class="scoring-breakdown">
      <table aria-label="Начисления по этапам">
        <thead>
          <tr>
            <th scope="col">Источник монет</th>
            <th v-for="player in scores" :key="player.id" scope="col">
              {{ player.name }}<small v-if="player.winner" class="scoring-winner">Победитель</small>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">До финального подсчёта</th>
            <td v-for="amount in breakdown.opening" :key="amount.id">{{ amount.label }}</td>
          </tr>
          <tr v-for="row in breakdown.rows" :key="row.id">
            <th scope="row">{{ row.label }}</th>
            <td v-for="amount in row.amounts" :key="amount.id">{{ amount.label }}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <th scope="row"><BoardIcon name="resource-coins" aria-hidden="true" />{{ totalLabel }}</th>
            <td v-for="amount in breakdown.totals" :key="amount.id">{{ amount.label }}</td>
          </tr>
        </tfoot>
      </table>
    </div>
    <ul v-else-if="isFinished" class="scoring-summary">
      <li v-for="player in scores" :key="player.id">
        <strong v-if="player.winner">Победитель · </strong>{{ player.name }} · {{ player.coins }} монет
      </li>
    </ul>
    <p v-if="chooser" class="auction-chooser" role="status">Работу выбирает {{ chooser.name }}</p>
    <form v-if="showScoringForm" class="scoring-form" @submit.prevent="advance">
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
      <button type="submit" class="dialog-button dialog-button--primary scoring-submit" :disabled="!canAdvance">{{ choiceLabel }}</button>
    </form>
  </section>
</template>

<style scoped>
.scoring-panel { display: grid; gap: 14px; min-width: 0; }
.scoring-panel h3 { margin: 0; color: var(--dialog-primary); font: 700 clamp(20px, 3vw, 27px)/1.2 Georgia, serif; }
.scoring-breakdown {
  overflow: auto;
  border: 1px solid var(--dialog-brass);
  border-radius: 10px;
  background: var(--dialog-paper);
  box-shadow: 0 2px 6px #69472924;
}
.scoring-breakdown table { width: 100%; border-collapse: collapse; font-size: .875rem; }
.scoring-breakdown th, .scoring-breakdown td { padding: 8px clamp(8px, 1.8vw, 16px); }
.scoring-breakdown thead { background: var(--dialog-primary); color: #fffaed; }
.scoring-breakdown thead th { text-align: right; overflow-wrap: anywhere; }
.scoring-breakdown thead th:first-child { text-align: left; }
.scoring-breakdown tbody tr + tr { border-top: 1px solid var(--dialog-seam); }
.scoring-breakdown tbody tr:nth-child(even) { background: #f7ecd6; }
.scoring-breakdown th[scope="row"] { text-align: left; }
.scoring-breakdown td { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.scoring-winner { display: block; color: #ffdfa0; }
.scoring-breakdown tfoot { border-top: 2px solid var(--dialog-brass); background: #efdbad; font-weight: 700; }
.scoring-breakdown tfoot .board-icon { width: 17px; height: 17px; margin-inline-end: 6px; vertical-align: text-bottom; }
.scoring-summary { margin: 0; padding: 12px 12px 12px 32px; border: 1px solid var(--dialog-seam); border-radius: 10px; background: var(--dialog-paper); }
.auction-chooser { margin: 0; font-weight: 700; }
.scoring-form, .auction-options, .auction-goal { display: grid; gap: 10px; }
.scoring-form {
  padding: clamp(10px, 2vw, 16px);
  border: 1px solid var(--dialog-seam);
  border-radius: 10px;
  background: #f7ecd6;
}
.auction-options { min-inline-size: 0; margin: 0; padding: 0; border: 0; }
.auction-options legend, .auction-goal label { margin-bottom: 4px; padding: 0; font-weight: 700; }
.auction-option {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px;
  border: 1px solid var(--dialog-seam);
  border-radius: 8px;
  background: var(--dialog-paper);
  cursor: pointer;
}
.auction-option:has(input:checked) { border-color: var(--dialog-primary); background: #e2eee3; box-shadow: inset 0 0 0 1px var(--dialog-primary); }
.auction-option:has(input:disabled) { cursor: default; }
.auction-option input { margin: 0; accent-color: var(--dialog-primary); }
.auction-preview { flex: 0 0 52px; aspect-ratio: 1; border: 2px solid var(--dialog-brass); border-radius: 4px; background-color: #e8e2d2; }
.auction-option-details { display: grid; gap: 2px; min-width: 0; overflow-wrap: anywhere; }
.auction-option-details > span { font-size: .875rem; }
.auction-goal { gap: 2px; }
.auction-goal select {
  min-width: 0;
  min-height: 44px;
  padding: 8px 12px;
  border: 1px solid var(--dialog-brass);
  border-radius: 7px;
  background: var(--dialog-paper);
  color: var(--dialog-ink);
  font: inherit;
}
.auction-goal select:focus-visible { outline: 2px solid var(--dialog-primary); outline-offset: 2px; }
.scoring-panel .scoring-submit { min-height: 44px; white-space: normal; }
</style>

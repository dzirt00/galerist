<script setup lang="ts">
import {computed} from 'vue'
import BoardIcon from './BoardIcon.vue'

const props = defineProps<{
  artist: {
    category: string
    categoryLabel: string
    genreLabel: string
    initialFame?: number
    initialPromotion?: number
    startingPurchaseCost?: string
    openingBonus?: {label: string, explanation: string}
    openingBonusIcon?: string
    openingBonusText?: string
    fameProgression: readonly {fame: number, saleValue: number}[]
  }
  bonusDescriptionId?: string
  showBonusExplanation?: boolean
  currentFame?: number
}>()

const bonusText = computed(() => props.showBonusExplanation ? props.artist.openingBonus?.label : props.artist.openingBonusText)
const bonusExplanation = computed(() => props.showBonusExplanation ? props.artist.openingBonus?.explanation : undefined)
const showsCurrentFame = computed(() => props.currentFame !== undefined)
const progress = computed(() => {
  const fame = props.currentFame
  return props.artist.fameProgression.flatMap(step => {
    if (fame === undefined) return [{...step, remaining: undefined}]
    return step.fame > fame ? [{...step, remaining: step.fame - fame}] : []
  })
})
const progressTitle = computed(() => showsCurrentFame.value ? 'Следующие пороги цены' : 'Рост известности · цена продажи')
const reachedFinalThreshold = computed(() => showsCurrentFame.value && !progress.value.length && props.artist.fameProgression.length > 0)
</script>

<template>
  <span class="artist-preview" :data-category="artist.category">
    <span class="artist-preview__heading">
      <BoardIcon name="artist-portrait" />
      <span class="artist-preview__identity">
        <slot name="name" />
        <small>{{ artist.genreLabel }} <span class="artist-preview__category">{{ artist.categoryLabel }}</span></small>
      </span>
    </span>
    <span class="artist-preview__details">
      <b v-if="showsCurrentFame">Известность <BoardIcon name="star" /> {{ currentFame }}</b>
      <b v-if="artist.initialFame !== undefined">Стартовая известность {{ artist.initialFame }}</b>
      <b v-if="artist.initialPromotion !== undefined">Лайки на старте · {{ artist.initialPromotion }}</b>
      <b v-if="artist.startingPurchaseCost">Первая покупка · {{ artist.startingPurchaseCost }}</b>
      <b
        v-if="artist.openingBonus"
        :id="bonusDescriptionId"
        :title="artist.openingBonus.explanation"
        class="closed-artist-preview__bonus"
        :class="{'artist-opening-bonus': bonusDescriptionId}"
      >
        <BoardIcon v-if="artist.openingBonusIcon" :name="artist.openingBonusIcon" />
        <span>Бонус · {{ bonusText }}</span>
      </b>
      <small v-if="bonusExplanation" class="artist-preview__explanation">{{ bonusExplanation }}</small>
      <slot name="current" />
    </span>
    <span v-if="reachedFinalThreshold" class="artist-preview__progress-title">Достигнут максимальный порог цены</span>
    <span v-else class="closed-artist-preview__progress">
      <span class="artist-preview__progress-title">{{ progressTitle }}</span>
      <span v-for="step in progress" :key="step.fame" class="artist-preview__progress-step">
        <span>от {{ step.fame }}</span><strong>{{ step.saleValue }}<BoardIcon v-if="showsCurrentFame" name="resource-coins" /></strong>
        <small v-if="step.remaining" class="artist-preview__remaining">Ещё {{ step.remaining }} <BoardIcon name="star" /></small>
      </span>
    </span>
  </span>
</template>

<style scoped>
.artist-preview {
  --artist-category-color: #285874;
  --artist-divider: #dbbea0;
  display: grid;
  align-content: start;
  gap: 6px;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  color: #38291e;
  text-align: left;
  overflow-wrap: anywhere;
  font: 12px/1.25 Arial, sans-serif;
}
.artist-preview[data-category="red"] { --artist-category-color: #872c42; }
.artist-preview__heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  padding-bottom: 5px;
  border-bottom: 1px solid var(--artist-divider);
}
.artist-preview__heading > .board-icon { width: 25px; height: 25px; color: var(--artist-category-color); }
.artist-preview__identity { display: grid; flex: 1 1 60px; gap: 2px; min-width: 0; }
.artist-preview__identity :slotted(strong) { font: 700 1.2em/1.15 Georgia, serif; }
.artist-preview__identity small { font-size: 1em; }
.artist-preview__category { color: var(--artist-category-color); font-weight: 700; }
.artist-preview__details { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 115px), 1fr)); align-items: start; gap: 3px 8px; }
.artist-preview__details b, .artist-preview__details :slotted(b) { font-weight: 600; }
.artist-preview__details small, .artist-preview__details :slotted(small) { font-size: 1em; }
.closed-artist-preview__bonus { display: inline-flex; grid-column: 1 / -1; flex-wrap: wrap; align-items: center; gap: 4px; color: #6c4a31; }
.closed-artist-preview__bonus .board-icon { width: 15px; height: 15px; }
.artist-preview__explanation { grid-column: 1 / -1; }
.closed-artist-preview__progress { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 3px; }
.artist-preview__progress-title { grid-column: 1 / -1; padding-block: 4px 2px; border-top: 1px solid var(--artist-divider); color: #6c4a31; font-weight: 700; }
.artist-preview__progress-step { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 4px; padding: 3px 4px; border-radius: 3px; background: #f5e8d1; font-variant-numeric: tabular-nums; }
.artist-preview__details .board-icon,.artist-preview__progress-step .board-icon { width: 13px; height: 13px; vertical-align: text-bottom; }
.artist-preview__progress-step strong { display: inline-flex; align-items: center; gap: 2px; }
.artist-preview__remaining { flex-basis: 100%; color: #60442f; }
.artist-card-preview { flex: 1; font-size: 11px; }
.artist-card-preview .closed-artist-preview__progress { grid-template-columns: repeat(auto-fit, minmax(min(100%, 34px), 1fr)); }
</style>

<script setup lang="ts">
import {computed} from 'vue'
import BoardIcon from './BoardIcon.vue'
import {reputationDetails} from './utils/scoring-labels'

const props = defineProps<{id: string}>()
const token = computed(() => reputationDetails(props.id))
const iconByToken: Record<string, string> = {
  'REP-001': 'influence', 'REP-002': 'collector', 'REP-003': 'celebrity', 'REP-004': 'investor',
  'REP-005': 'visitors', 'REP-006': 'visitor', 'REP-007': 'star', 'REP-008': 'assistant-meeple',
  'REP-009': 'assistant-meeple', 'REP-010': 'media', 'REP-011': 'painting', 'REP-012': 'sale',
  'REP-013': 'gallery', 'REP-014': 'painting', 'REP-015': 'photo', 'REP-016': 'painting',
  'REP-017': 'digital', 'REP-018': 'sculpture', 'REP-019': 'action-discover-artist', 'REP-020': 'star',
}
const icon = computed(() => iconByToken[props.id] ?? 'star')
</script>

<template>
  <span v-if="token" class="reputation-infographic" :aria-label="token.hint">
      <span class="reputation-infographic__subject"><BoardIcon :name="icon" /><b>{{ token.name }}</b></span>
      <span class="reputation-infographic__rewards">
        <span title="Монеты при финальном подсчёте"><BoardIcon name="resource-coins" /><b>{{ token.coins }}</b></span>
        <span v-if="token.influence" title="Влияние при финальном подсчёте"><BoardIcon name="resource-influence" /><b>{{ token.influence }}</b></span>
      </span>
  </span>
</template>

<style scoped>
.reputation-infographic { box-sizing: border-box; display: flex; flex-direction: column; justify-content: space-between; gap: 4px; width: 88px; aspect-ratio: 1; padding: 5px; border: 2px solid #6c4a31; border-radius: 9px; background: linear-gradient(140deg, #fff5df, #dfc79e); box-shadow: inset 0 0 0 2px #fff9e9, 0 2px 3px #4e39183b; color: #38291e; text-align: center; }
.reputation-infographic__subject { display: grid; justify-items: center; gap: 1px; min-height: 0; font: 800 10px/1.05 Arial, sans-serif; }
.reputation-infographic__subject .board-icon { width: 27px; height: 27px; color: #69402f; }
.reputation-infographic__subject b { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
.reputation-infographic__rewards { display: flex; justify-content: center; gap: 4px; }
.reputation-infographic__rewards > span { display: flex; align-items: center; gap: 2px; padding: 2px 3px; border: 1px solid #785324; border-radius: 5px; background: #f7e5b3; color: #594018; font: 800 13px/1 Arial, sans-serif; }
.reputation-infographic__rewards .board-icon { width: 13px; height: 13px; }
</style>

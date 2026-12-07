<script setup lang="ts">
import {computed} from 'vue'
import ReputationTokenGraphic from './ReputationTokenGraphic.vue'
import {reputationDetails} from './utils/scoring-labels'

const props = defineProps<{id: string}>()
const token = computed(() => reputationDetails(props.id))
</script>

<template>
  <details v-if="token" class="reputation-token">
    <summary :title="token.hint" :aria-label="`Подробнее: ${token.name}`"><ReputationTokenGraphic :id="id" /></summary>
    <p>{{ token.condition }}. {{ token.award }} при финальном подсчёте.</p>
  </details>
  <span v-else class="reputation-token">Жетон репутации</span>
</template>

<style scoped>
.reputation-token {max-width:100%;color:#453f2d;text-align:left;font-size:11px}
.reputation-token summary {display:block;cursor:pointer;list-style:none}
.reputation-token summary::-webkit-details-marker {display:none}
.reputation-token summary:focus-visible {outline:2px solid #0a789a;outline-offset:3px}
.reputation-token p {max-width:220px;margin:5px 0;padding:7px;border:1px solid #b3946b;border-radius:7px;background:#fff9eb;line-height:1.3}
</style>

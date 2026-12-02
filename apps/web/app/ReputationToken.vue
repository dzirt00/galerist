<script setup lang="ts">
import {computed} from 'vue'
import BoardIcon from './BoardIcon.vue'
import {reputationDetails} from './utils/scoring-labels'

const props = defineProps<{id: string}>()
const token = computed(() => reputationDetails(props.id))
</script>

<template>
  <details v-if="token" class="reputation-token">
    <summary :title="token.hint"><BoardIcon name="star" />{{ token.name }}</summary>
    <p><b>{{ token.award }}</b> при финальном подсчёте</p>
    <small>{{ token.condition }}.</small>
  </details>
  <span v-else class="reputation-token"><BoardIcon name="star" /> Жетон репутации</span>
</template>

<style scoped>
.reputation-token {max-width:100%;padding:3px 4px;border:1px solid #a09472;border-radius:4px;background:#f4ebcb;color:#453f2d;text-align:left;font-size:11px}
.reputation-token summary {cursor:pointer;font-weight:700}
.reputation-token .board-icon {width:15px;height:15px;vertical-align:middle}
.reputation-token p {margin:3px 0}
.reputation-token small {font-size:10px;overflow-wrap:anywhere}
</style>

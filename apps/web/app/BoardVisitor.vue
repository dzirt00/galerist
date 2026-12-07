<script setup lang="ts">
import {computed} from 'vue'
import BoardIcon from './BoardIcon.vue'
import {visitorIcons, visitors} from './utils/game-labels'

const props = defineProps<{visitor: {id: string, type: keyof typeof visitors}, choice?: string}>()
const emit = defineEmits<{choose: [id: string]}>()
const label = computed(() => props.choice ?? visitors[props.visitor.type])
const icon = computed(() => visitorIcons[props.visitor.type])
</script>

<template>
  <button v-if="choice" type="button" class="visitor visitor-choice" :data-color="visitor.type" :title="label" :aria-label="label" :data-visitor="visitor.id" @click="emit('choose', visitor.id)">
    <BoardIcon :name="icon" />
  </button>
  <span v-else class="visitor" :data-color="visitor.type" :title="label" role="img" :aria-label="label"><BoardIcon :name="icon" /></span>
</template>

<style scoped>
.visitor {display:inline-flex;align-items:center;justify-content:center;flex:none}
.visitor .board-icon {filter:drop-shadow(1px 2px 1px #39271e60)}
.visitor-choice {padding:0;border-radius:6px}
</style>

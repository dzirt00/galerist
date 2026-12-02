<script setup lang="ts">
import {computed} from 'vue'
import BoardIcon from './BoardIcon.vue'
import {visitors} from './utils/game-labels'

const props = defineProps<{visitor: {id: string, type: keyof typeof visitors}, choice?: string}>()
const emit = defineEmits<{choose: [id: string]}>()
const label = computed(() => props.choice ?? visitors[props.visitor.type])
</script>

<template>
  <button v-if="choice" type="button" class="visitor visitor-choice" :data-color="visitor.type" :title="label" :aria-label="label" :data-visitor="visitor.id" @click="emit('choose', visitor.id)">
    <BoardIcon name="visitor" />
  </button>
  <span v-else class="visitor" :data-color="visitor.type" :title="label"><BoardIcon name="visitor" /></span>
</template>

<style scoped>
.visitor[data-color="W"] {color:#f5efdc}
.visitor[data-color="B"] {color:#946040}
.visitor[data-color="R"] {color:#bd3d80}
.visitor-choice {display:inline-flex;padding:0;border-radius:4px}
</style>

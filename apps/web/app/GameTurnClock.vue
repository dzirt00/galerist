<script setup lang="ts">
import {computed, onMounted, onUnmounted, ref} from 'vue'

const props = defineProps<{deadlineAt: number, playerName: string}>()
const now = ref(Date.now())
let interval: ReturnType<typeof setInterval> | undefined
const timeLeft = computed(() => {
  const seconds = Math.max(0, Math.ceil((props.deadlineAt - now.value) / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
})
onMounted(() => {
  interval = setInterval(() => { now.value = Date.now() }, 1000)
})
onUnmounted(() => clearInterval(interval))
</script>

<template>
  <span aria-label="Таймер хода">{{ playerName }} · {{ timeLeft }}</span>
</template>

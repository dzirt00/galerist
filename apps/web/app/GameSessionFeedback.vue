<script setup lang="ts">
defineProps<{commandError: string, refreshError: string, canRetry: boolean}>()
const emit = defineEmits<{retry: [], refresh: []}>()
</script>

<template>
  <div v-if="commandError || refreshError || canRetry" class="game-feedback">
    <p v-if="commandError" role="alert">{{ commandError }}</p>
    <button v-if="canRetry" type="button" @click="emit('retry')">Повторить отправку</button>
    <p v-if="refreshError" role="alert">{{ refreshError }}</p>
    <button v-if="refreshError" type="button" @click="emit('refresh')">Обновить партию</button>
  </div>
</template>

<style scoped>
.game-feedback p {color:#852c20;margin:6px 0}
.game-feedback button {padding:7px;border:1px solid #87978b;border-radius:4px;background:#faf6ea;color:#263d34;font:inherit}
</style>

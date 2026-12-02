<script setup lang="ts">
import {computed} from 'vue'
import icons from './assets/board-icons.svg?no-inline'

const props = defineProps<{name: string}>()
const symbol = computed(() => `${icons}#${props.name}`)
</script>

<template>
  <svg class="board-icon" width="22" height="22" aria-hidden="true">
    <use :href="symbol" />
  </svg>
</template>

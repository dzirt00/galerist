<script setup lang="ts">
import {computed} from 'vue'

const props = defineProps<{artworkId: string, fit?: 'cover' | 'contain'}>()
const images = import.meta.glob<string>('./assets/artworks/*.jpg', {eager: true, import: 'default', query: '?url'})
const background = computed(() => {
  const image = images[`./assets/artworks/${props.artworkId}.jpg`]
  return image ? {
    backgroundImage: `url("${image}")`,
    backgroundPosition: 'center',
    backgroundSize: props.fit ?? 'cover',
    backgroundRepeat: 'no-repeat',
  } : undefined
})
</script>

<template>
  <span :style="background"><slot /></span>
</template>

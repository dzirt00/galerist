<script setup lang="ts">
import {useNuxtApp} from 'nuxt/app'
import {computed, onUnmounted, ref} from 'vue'
import {getSupabaseErrorMessage} from './utils/api-errors'

const emit = defineEmits<{signedIn: []}>()
const {$supabase} = useNuxtApp()
const displayName = ref('')
const isSubmitting = ref(false)
const signInMessage = ref('')
const submitLabel = computed(() => isSubmitting.value ? 'Входим…' : 'Войти в игру')
let active = true

async function signIn() {
  if (isSubmitting.value) return
  const name = displayName.value.trim()
  const nameLength = Array.from(name).length
  if (nameLength < 1 || nameLength > 30) {
    signInMessage.value = 'Введите имя от 1 до 30 символов.'
    return
  }

  const fallback = 'Не удалось войти. Попробуйте ещё раз.'
  signInMessage.value = ''
  isSubmitting.value = true
  try {
    const {data, error} = await $supabase.auth.signInAnonymously({options: {data: {display_name: name}}})
    if (!active) return
    if (error) signInMessage.value = getSupabaseErrorMessage(error, fallback)
    else if (data.session) emit('signedIn')
    else signInMessage.value = fallback
  } catch {
    if (active) signInMessage.value = fallback
  } finally {
    if (active) isSubmitting.value = false
  }
}

onUnmounted(() => { active = false })
</script>

<template>
  <header class="account-card__intro">
    <h1>Вход в игру</h1>
    <p class="account-notice">Введите имя, которое увидят другие игроки. Сессия сохраняется в этом браузере.</p>
  </header>
  <form class="account-auth-form" @submit.prevent="signIn">
    <div class="account-field">
      <label for="displayName">Имя игрока</label>
      <input id="displayName" v-model="displayName" type="text" autocomplete="nickname" required :disabled="isSubmitting">
    </div>
    <button class="account-button--primary" type="submit" :disabled="isSubmitting">{{ submitLabel }}</button>
  </form>
  <p v-if="signInMessage" class="account-auth-message" role="status">{{ signInMessage }}</p>
</template>

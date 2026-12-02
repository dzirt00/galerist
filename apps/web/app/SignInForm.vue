<script setup lang="ts">
import {useSignInLink} from './composable/auth'
import {computed} from 'vue'

const emit = defineEmits<{
  submit: []
}>()

const {
  isSubmitting,
  email,
  sendSignInLink,
  handlerSubmitting,
  signInMessage,
  displayName,
  isRegistration,
  authMode,
} = useSignInLink()

const submitSignInLink = async () => {
  if (isSubmitting.value) return
  emit('submit')
  await sendSignInLink()
}
const typeAuth = () => {
  if (isSubmitting.value) return
  if (authMode.value === 'signIn') {
    authMode.value = 'register'
  } else {
    authMode.value = 'signIn'
  }
}
const textAuthButton = computed(() => isRegistration.value ? 'Перейти ко входу' : 'Перейти к регистрации')
const authTitle = computed(() => isRegistration.value ? 'Регистрация' : 'Вход в кабинет')
</script>

<template>
  <header class="account-card__intro">
    <h1>{{ authTitle }}</h1>
    <p class="account-notice">Отправим ссылку для входа на вашу почту.</p>
  </header>
  <form class="account-auth-form" @submit.prevent="submitSignInLink">
    <div class="account-field">
      <label for="email">Email</label>
      <input
        id="email"
        v-model="email"
        type="email"
        autocomplete="email"
        required
        :disabled="isSubmitting"
      >
    </div>
    <div v-if="isRegistration" class="account-field">
      <label for="displayName">Никнейм пользователя</label>
      <input
        id="displayName"
        v-model.trim="displayName"
        type="text"
        autocomplete="nickname"
        minlength="1"
        maxlength="30"
        required
        :disabled="isSubmitting"
      >
    </div>
    <button class="account-button--primary" type="submit" :disabled="isSubmitting">{{ handlerSubmitting }}</button>
    <button class="account-auth-switch" type="button" :disabled="isSubmitting" @click="typeAuth">
      {{ textAuthButton }}
    </button>
  </form>
  <p v-if="signInMessage" class="account-auth-message" role="status">{{ signInMessage }}</p>
</template>

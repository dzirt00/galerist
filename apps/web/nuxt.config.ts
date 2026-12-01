export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: {enabled: true},
  modules: ['@nuxt/eslint'],
  build: {transpile: ['@galerist/game-engine']},
  runtimeConfig: {
    public: {
      supabaseUrl: '',
      supabasePublishableKey: '',
    }
  }
})

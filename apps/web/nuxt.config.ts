export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: {enabled: true},
  app: {
    head: {
      title: 'Галерист',
      meta: [{name: 'theme-color', content: '#244b43'}],
      style: [{innerHTML: 'html,body{margin:0;background:#244b43}'}],
    },
  },
  modules: ['@nuxt/eslint'],
  build: {transpile: ['@galerist/game-engine']},
  runtimeConfig: {
    public: {
      supabaseUrl: '',
      supabasePublishableKey: '',
    }
  }
})

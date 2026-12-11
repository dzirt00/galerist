import {fileURLToPath} from 'node:url'

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: {enabled: true},
  hooks: {
    'pages:extend'(pages) {
      if (process.env.NODE_ENV === 'development') {
        pages.push({name: 'dev-modals', path: '/dev/modals', file: fileURLToPath(new URL('./app/dev/ModalPreview.vue', import.meta.url))})
      }
    },
  },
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

import {createClient} from '@supabase/supabase-js'
import {defineNuxtPlugin, useRuntimeConfig} from 'nuxt/app'


export default defineNuxtPlugin(() => {
  const config = useRuntimeConfig()
  if (import.meta.dev && window.location.pathname.replace(/\/$/, '') === '/dev/modals' &&
    (!config.public.supabaseUrl || !config.public.supabasePublishableKey)) return
  const supabase = createClient(config.public.supabaseUrl, config.public.supabasePublishableKey)

  return {
    provide: {
      supabase: supabase
    }
  }
})



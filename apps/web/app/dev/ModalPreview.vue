<script setup lang="ts">
import {useRoute, useRouter} from 'nuxt/app'
import {computed, nextTick, onMounted, ref} from 'vue'
import GameSession from '../GameSession.vue'
import {modalPreviewGame, modalScenarios} from './modal-scenarios'
import {openModalScenario} from './open-modal-scenario'

const route = useRoute()
const router = useRouter()
const selected = ref(modalScenarios.find(item => item.id === route.query.scenario)?.id ?? 'turn')
const scene = computed(() => modalScenarios.find(item => item.id === selected.value) ?? modalScenarios[0]!)
const fixture = computed(() => modalPreviewGame(scene.value.id))
const table = ref<HTMLElement>()
const revision = ref(0)
const error = ref('')

async function openScenario() {
  const current = scene.value
  const attempt = ++revision.value
  error.value = ''
  await nextTick()
  if (!table.value || attempt !== revision.value) return
  const opened = await openModalScenario(table.value, current)
  if (attempt !== revision.value) return
  if (!opened) error.value = 'Не удалось открыть выбранное состояние. Игровое поле доступно ниже.'
}

async function selectScenario() {
  await router.replace({query: {scenario: selected.value}})
  await openScenario()
}

onMounted(() => {
  if (route.query.scenario === scene.value.id) void openScenario()
})
</script>

<template>
  <ClientOnly>
    <main class="modal-preview">
      <form class="preview-toolbar" @submit.prevent="selectScenario">
        <label for="preview-scenario">Сценарий модалки</label>
        <select id="preview-scenario" v-model="selected" @change="selectScenario">
          <option v-for="item in modalScenarios" :key="item.id" :value="item.id">{{ item.label }}</option>
        </select>
        <button type="submit">Открыть заново</button>
      </form>
      <p v-if="error" role="alert" class="preview-error">{{ error }}</p>
      <div :key="revision" ref="table" class="preview-table">
        <GameSession :initial-game="fixture.game" :profile-id="fixture.profileId" preview />
      </div>
    </main>
  </ClientOnly>
</template>

<style scoped>
.modal-preview {display:flex;flex-direction:column;min-height:100dvh}
.preview-toolbar {display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:10px 16px;background:#f0ebdc;color:#283d34}
.preview-toolbar select {max-width:100%}
.preview-toolbar button,.preview-toolbar select {padding:6px;font:inherit}
.preview-error {margin:0;padding:8px 16px;color:#52221d;background:#fce6e2}
.preview-table {display:flex;flex:1;flex-direction:column;min-height:0}
</style>

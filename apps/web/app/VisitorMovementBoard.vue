<script setup lang="ts">
import {computed} from 'vue'
import type {VisitorMovementStep} from '@galerist/game-engine'
import BoardIcon from './BoardIcon.vue'
import type {PlayingProjection} from './utils/game-validation'
import {visitorIcons, visitors} from './utils/game-labels'

type Visitor = PlayingProjection['plazaVisitors'][number]
type Option = {value: string, visitor: Visitor, position: 'other_vestibule' | 'plaza' | 'own_vestibule',
  destination: 'plaza' | 'vestibule' | 'gallery', available: boolean}
const props = defineProps<{
  projection: PlayingProjection
  board: PlayingProjection['playerBoards'][number]
  options: readonly Option[]
  initialOptions: readonly Option[]
  steps: readonly VisitorMovementStep[]
  playerNames?: ReadonlyMap<string, string>
}>()
const emit = defineEmits<{choose: [value: string]}>()

const visitorById = computed(() => new Map([
  ...props.initialOptions.map(option => [option.value, option.visitor] as const),
  ...props.board.gallery.visitors.map(visitor => [visitor.id, visitor] as const),
]))
const zones = computed(() => {
  const toPiece = (option: Option) => ({
    id: option.value, icon: visitorIcons[option.visitor.type], label: visitors[option.visitor.type], available: option.available,
  })
  const opponentZones = props.projection.playerBoards.filter(board => board.playerId !== props.board.playerId)
    .map(board => {
      const ids = new Set(props.projection.vestibuleVisitors.filter(item => item.playerId === board.playerId)
        .map(item => item.vestibuleVisitor.id))
      return {id: board.playerId, label: `Вестибюль · ${props.playerNames?.get(board.playerId) ?? 'Соперник'}`,
        icon: 'place-vestibule', pieces: props.options.filter(option =>
          option.position === 'other_vestibule' && ids.has(option.value)).map(toPiece)}
    })
  const plaza = {id: 'plaza', label: 'Площадь', icon: 'place-plaza',
    pieces: props.options.filter(option => option.position === 'plaza').map(toPiece)}
  const vestibule = {id: 'own-vestibule', label: 'Ваш вестибюль', icon: 'place-vestibule',
    pieces: props.options.filter(option => option.position === 'own_vestibule').map(toPiece)}
  const galleryVisitors = [...props.board.gallery.visitors,
    ...props.steps.filter(step => step.destination === 'gallery')
      .flatMap(step => { const visitor = visitorById.value.get(step.visitorId); return visitor ? [visitor] : [] })]
  const gallery = {id: 'gallery', label: 'Ваша галерея', icon: 'gallery',
    pieces: galleryVisitors.map(visitor => ({id: visitor.id, icon: visitorIcons[visitor.type],
      label: visitors[visitor.type], available: false}))}
  return [...opponentZones, plaza, vestibule, gallery]
})
</script>

<template>
  <section class="visitor-move-choices" aria-label="Перемещение посетителей">
    <h4>Переместить посетителей</h4>
    <p>Нажмите на доступного мипла. Он перейдёт в следующую область.</p>
    <div class="visitor-mini-board">
      <section v-for="zone in zones" :key="zone.id" class="visitor-mini-zone" :data-zone="zone.id" :aria-label="zone.label">
        <h5><BoardIcon :name="zone.icon" />{{ zone.label }}</h5>
        <div class="visitor-mini-zone__pieces">
          <template v-for="piece in zone.pieces" :key="piece.id">
            <button
v-if="piece.available" type="button" class="visitor-mini-piece" :data-visitor="piece.id"
              :aria-label="`${piece.label} · ${zone.label}`" @click="emit('choose', piece.id)"><BoardIcon :name="piece.icon" /></button>
            <span v-else class="visitor-mini-piece visitor-mini-piece--static" :title="piece.label" role="img" :aria-label="piece.label">
              <BoardIcon :name="piece.icon" />
            </span>
          </template>
          <small v-if="!zone.pieces.length">Пусто</small>
        </div>
      </section>
    </div>
  </section>
</template>

<style scoped>
.visitor-move-choices {display:grid;gap:9px;margin:10px 0}
.visitor-move-choices h4 {margin:0;font:700 1.18rem/1.15 Georgia,serif}
.visitor-move-choices p {margin:0}
.visitor-mini-board {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;padding:9px;border:2px solid #b39a79;border-radius:14px;background:#e8d6b7}
.visitor-mini-zone {min-width:0;min-height:100px;padding:9px;border:2px solid #ab8d65;border-radius:10px;background:#fff4df;box-shadow:inset 0 0 0 2px #fffaf0,0 2px 4px #4e391829}
.visitor-mini-zone[data-zone="plaza"] {background:#e5d6b9}
.visitor-mini-zone[data-zone="gallery"] {background:#e2eadf}
.visitor-mini-zone h5 {display:flex;align-items:center;gap:7px;margin:0 0 8px;color:#382a20;font:700 14px/1.2 Georgia,serif}
.visitor-mini-zone h5 .board-icon {width:22px;height:22px;color:#31574b}
.visitor-mini-zone__pieces {display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-height:42px}
.visitor-mini-zone__pieces > small {color:#766858}
.visitor-mini-piece {display:grid;place-items:center;width:39px;height:43px;padding:2px;border:2px solid #31574b;border-radius:8px;background:#f7e6bf;color:#31574b;cursor:pointer}
.visitor-mini-piece .board-icon {width:29px;height:33px}
.visitor-mini-piece:hover {background:#ffd447;transform:translateY(-2px)}
.visitor-mini-piece:focus-visible {outline:3px solid #0a789a;outline-offset:2px}
.visitor-mini-piece--static {border-color:#b9a789;background:#eee7d8;color:#796b5a;cursor:default}
@media (max-width:520px) {.visitor-mini-board {grid-template-columns:minmax(0,1fr)}}
</style>

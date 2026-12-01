<script setup lang="ts">
import {computed, ref} from 'vue'
import {setupComponentCatalog as catalog} from '@galerist/game-engine'
import TurnDraftPanel from './TurnDraftPanel.vue'
import TurnConsequences from './TurnConsequences.vue'
import FinalScoringPanel from './FinalScoringPanel.vue'
import GameTurnClock from './GameTurnClock.vue'
import {artistLabel, genres, journalLabel, locationLabel, orderLabel, ticketColors, visitors} from './utils/game-labels'
import {startingLocationLabels, type GameView, type StartingLocationId} from './utils/lobby-validation'
import type {ConsequenceAction, PlayingAction} from './types/playing-action'

const props = defineProps<{
  game: Exclude<GameView, {phase: 'setup'}>
  profileId: string
  journal: NonNullable<GameView['journal']>
  locked: boolean
  networkStatus: string
}>()
const emit = defineEmits<{confirmTurn: [command: PlayingAction, version: number]}>()
const tablet = ref<HTMLDialogElement>()
const showJournal = ref(false)
const projection = computed(() => props.game.board)
const board = computed(() => projection.value?.playerBoards.find(item => item.playerId === props.profileId))
const resources = computed(() => projection.value?.players.find(item => item.id === props.profileId))
const activePlayer = computed(() => props.game.players.find(item => item.id === props.game.activePlayerId))
const clockPlayer = computed(() => props.game.players.find(item => item.id === props.game.turnClock?.playerId))
const isPlaying = computed(() => ['regular_play', 'ending_current_round', 'final_round'].includes(props.game.phase))
const canDraft = computed(() => isPlaying.value && props.game.activePlayerId === props.profileId && !props.game.turnSubmitted &&
  !projection.value?.pendingEjectionOpportunity && !projection.value?.pendingStartingReputation)
const isReputationOwner = computed(() => Boolean(Object.keys(board.value?.reputationTokenArtworkIds ?? {}).length))
const consequence = computed(() => {
  if (!isPlaying.value || !props.game.turnSubmitted) return null
  if (projection.value?.pendingStartingReputation) return isReputationOwner.value ? 'reputation' : null
  return projection.value?.pendingEjectionOpportunity?.playerId === props.profileId ? 'ejection' : null
})
const showAdvance = computed(() => isPlaying.value && props.game.turnSubmitted && activePlayer.value?.id === props.profileId &&
  !projection.value?.pendingEjectionOpportunity && !projection.value?.pendingStartingReputation)
const canAdvance = computed(() => showAdvance.value && !props.locked)
const showScoring = computed(() => props.game.phase === 'final_scoring' || props.game.phase === 'finished')
const panelHeading = computed(() => showScoring.value || consequence.value ? '' : canDraft.value ? 'Черновик хода' : 'Состояние хода')
const endConditions = computed(() => {
  const conditions = props.game.endConditions
  return conditions ? [
    {id: 'tickets', label: 'Касса билетов опустела', reached: conditions.ticketOfficeEmptyReached},
    {id: 'visitors', label: 'Мешок посетителей опустел', reached: conditions.visitorBagEmptyReached},
    {id: 'superstars', label: 'Два художника стали суперзвёздами', reached: conditions.twoSuperstarsReached},
  ].map(item => ({...item, status: item.reached ? 'Достигнуто' : 'В ожидании'})) : []
})
const phaseLabels = {regular_play: 'Обычная игра', ending_current_round: 'Завершение раунда', final_round: 'Финальный раунд',
  final_scoring: 'Финальный подсчёт', finished: 'Партия завершена'}
const phaseLabel = computed(() => phaseLabels[props.game.phase])
const heading = computed(() => {
  if (!isPlaying.value) return phaseLabel.value
  if (props.game.turnSubmitted) return 'Ход подтверждён'
  if (activePlayer.value?.id === props.profileId) return `Ваш ход, ${activePlayer.value.name}`
  return activePlayer.value ? `Ход игрока ${activePlayer.value.name}` : phaseLabel.value
})
const panelStatus = computed(() => {
  if (props.game.orderReveal) return 'Новые заказы открыты. Игрок выбирает карту или отказывается от заказа.'
  if (projection.value?.pendingStartingReputation) return 'Ожидается разрешение стартовой репутации.'
  if (projection.value?.pendingEjectionOpportunity) return 'Ожидается действие выдворения.'
  if (props.game.turnSubmitted) return 'Ход сохранён. Ожидается передача хода.'
  return isPlaying.value ? 'Ожидаем подтверждения хода активным игроком.' : phaseLabel.value
})
const labelByPlayer = computed(() => new Map(props.game.players.map(item => [item.id, item.name])))
const galleryRows = computed(() => projection.value?.playerBoards.map(item => ({
  id: item.playerId, label: labelByPlayer.value.get(item.playerId),
  gallerist: locationLabel(item.galleristPosition),
  artworks: item.gallery.artworkSlots.filter(work => work !== null),
  visitors: item.gallery.visitors,
  vestibule: projection.value?.vestibuleVisitors.filter(visitor => visitor.playerId === item.playerId).map(visitor => visitor.vestibuleVisitor),
})) ?? [])
const locations = computed(() => catalog.startingLocationOrder.map(id => ({
  id, label: startingLocationLabels[id], occupants: projection.value?.playerBoards
    .filter(item => item.galleristPosition === id || item.galleristPosition === id + '_EJECT')
    .map(item => ({id: item.playerId, label: labelByPlayer.value.get(item.playerId)})),
  assistant: projection.value?.assistantByLocation[id],
  reputation: projection.value?.internationalMarket.locationReputationTokens.find(item => item.locationId === id)?.tokenId,
})))
const artistRows = computed(() => catalog.genreOrder.map(id => ({
  id, label: genres[id], artwork: projection.value?.artworkMarket.openArtworksByGenre[id],
  artists: projection.value?.artistMarket.slots.filter(item => item.genre === id).map(item => ({
    ...item, title: artistLabel(item.artistId), status: item.isOpen ? `Известность ${item.fame}` : 'Закрыт',
    signatures: projection.value?.artistSetup.slots.find(artist => artist.artistId === item.artistId)?.availableSignatureTokenIds.length,
  })),
})))
const orders = computed(() => Object.entries(projection.value?.orderMarket.visibleOrders ?? {}).map(([slot, id]) => ({
  slot, label: id ? orderLabel(id) : 'Пусто',
})))
const market = computed(() => {
  const rowLabels = {D: 'Цифровое', P: 'Фото', S: 'Скульптура', A: 'Живопись'}
  const columns = ([1, 2, 3] as const).filter(column => props.game.players.length > 2 || column !== 2)
  const rows = [
    ...catalog.genreOrder.map(genre => ({id: genre, label: rowLabels[genre], cellId: (column: number) => catalog.marketReputationCells
      .find(cell => cell.column === column && cell.genre === genre)?.id})),
    ...([1, 3, 6] as const).map(bid => ({id: String(bid), label: `Ставка ${bid}`, cellId: (column: number) => catalog.marketBidCells
      .find(cell => cell.column === column && cell.bid === bid)?.id})),
  ]
  return {columns, rows: rows.map(row => ({...row, cells: columns.map(column => {
    const cellId = row.cellId(column)
    const token = projection.value?.internationalMarket.marketReputationCells.find(item => item.cellId === cellId)
    const assistant = projection.value?.internationalMarket.marketAssistants.find(item => item.cellId === cellId)
    return {column, label: assistant ? labelByPlayer.value.get(assistant.playerId) : token?.tokenId ?? '—'}
  })}))}
})
const supply = computed(() => Object.entries(projection.value?.promotionSupply.tokenIdsByLevel ?? {}).map(([level, ids]) => ({level, count: ids.length})))
const boardOrders = computed(() => Object.entries(board.value?.boardOrders ?? {}).map(([slot, item]) => ({
  slot, label: item.orderId ? orderLabel(item.orderId) : 'Пустая клетка', assistant: item.assistant,
  status: item.orderStatus === 'completed' ? 'Выполнен' : item.orderStatus === 'unfulfilled' ? 'Открыт' : '',
  reward: board.value?.orderRewardSides[slot] === 'coins' ? 'Монеты' : board.value?.orderRewardSides[slot] === 'influence' ? 'Влияние' : '',
})))
const influenceTrack = computed(() => Array.from({length: 36}, (_, value) => ({value, current: resources.value?.influence === value})))
const confirmedJournal = computed(() => [...props.journal].reverse().map(entry => ({
  version: entry.stateVersion,
  events: entry.events.map((event, index) => ({key: `${entry.stateVersion}/${index}`, label: journalLabel(event)})),
})))
const draftPanel = ref<InstanceType<typeof TurnDraftPanel>>()

function chooseOnBoard(id: StartingLocationId) {
  if (canDraft.value && !props.locked && !props.game.orderReveal) {
    showJournal.value = false
    draftPanel.value?.selectLocation(id)
  }
}

function confirm(command: PlayingAction, version: number) {
  if (canDraft.value && !props.locked) emit('confirmTurn', command, version)
}

function confirmConsequence(command: ConsequenceAction) {
  if (!props.locked) emit('confirmTurn', command, props.game.stateVersion)
}

function advanceTurn() {
  if (canAdvance.value) confirmConsequence({type: 'advanceTurn'})
}
</script>

<template>
  <section v-if="projection" class="game-table" aria-label="Игровой стол">
    <header class="game-table-header">
      <strong>Г / ГАЛЕРИСТ</strong>
      <nav aria-label="Игровой экран">
        <button type="button" @click="tablet?.showModal()">Мой планшет</button>
        <button type="button" :aria-pressed="showJournal" @click="showJournal = !showJournal">Журнал</button>
      </nav>
    </header>
    <div class="game-status">
      <h2>{{ heading }}</h2>
      <span>{{ phaseLabel }} · Раунд {{ projection.round }}</span>
      <GameTurnClock v-if="game.turnClock && clockPlayer" :deadline-at="game.turnClock.deadlineAt" :player-name="clockPlayer.name" />
      <span v-if="resources" class="resources">
        {{ resources.coins }} монет · {{ resources.influence }} влияния
        <span v-for="(label, color) in ticketColors" :key="color" class="ticket" :data-color="color" :title="label">{{ resources.ticketsByColor[color] }}</span>
      </span>
    </div>
    <div class="game-workspace">
      <div class="game-board">
        <section class="orders-bar" aria-label="Открытые заказы и касса">
          <strong>Открытые заказы</strong>
          <span v-for="order in orders" :key="order.slot" class="order-card">{{ order.label }}</span>
          <span class="order-card">Колода {{ projection.orderMarket.remainingOrderCount }}</span>
          <span class="ticket-bank">Касса
            <span v-for="(label, color) in ticketColors" :key="color" class="ticket" :data-color="color" :title="label">{{ projection.ticketOffice.ticketsByColor[color] }}</span>
          </span>
        </section>
        <div class="game-field">
          <section class="market-surface">
            <h3>Международный рынок</h3>
            <table>
              <thead><tr><th scope="col">Ряд</th><th v-for="column in market.columns" :key="column" scope="col">{{ column }}</th></tr></thead>
              <tbody>
                <tr v-for="row in market.rows" :key="row.id">
                  <th scope="row">{{ row.label }}</th>
                  <td v-for="cell in row.cells" :key="cell.column">{{ cell.label }}</td>
                </tr>
              </tbody>
            </table>
          </section>
          <div class="museum">
            <div class="location-grid" aria-label="Локации">
              <button v-for="item in locations" :key="item.id" type="button" class="location" @click="chooseOnBoard(item.id)">
                <strong>{{ item.label }}</strong>
                <span v-for="occupant in item.occupants" :key="occupant.id" class="occupant">{{ occupant.label }}</span>
                <small v-if="item.assistant">Помощник · {{ labelByPlayer.get(item.assistant.playerId) }}</small>
                <small v-if="item.reputation">{{ item.reputation }}</small>
              </button>
            </div>
            <div class="galleries" aria-label="Галереи и вестибюли">
              <article v-for="gallery in galleryRows" :key="gallery.id" class="gallery">
                <h3>{{ gallery.label }}</h3>
                <div class="artwork-tiles">
                  <span v-for="work in gallery.artworks" :key="work.artworkId" class="artwork-tile">{{ work.artworkId }}</span>
                </div>
                <div class="visitor-row" aria-label="Посетители галереи">
                  <span v-for="visitor in gallery.visitors" :key="visitor.id" class="visitor" :data-color="visitor.type" :title="visitors[visitor.type]">{{ visitor.type }}</span>
                </div>
                <div class="vestibule visitor-row">
                  <span>Вестибюль</span><span v-for="visitor in gallery.vestibule" :key="visitor.id" class="visitor" :data-color="visitor.type" :title="visitors[visitor.type]">{{ visitor.type }}</span>
                </div>
              </article>
            </div>
            <div class="plaza visitor-row">
              <strong>Площадь</strong>
              <span v-for="visitor in projection.plazaVisitors" :key="visitor.id" class="visitor" :data-color="visitor.type" :title="visitors[visitor.type]">{{ visitor.type }}</span>
            </div>
          </div>
          <section class="artists-surface" aria-label="Художники и работы">
            <article v-for="row in artistRows" :key="row.id" class="artist-row">
              <h3>{{ row.label }}</h3>
              <div class="artist-cards">
                <div v-for="artist in row.artists" :key="artist.artistId" class="artist-card" :data-category="artist.category">
                  <strong :title="artist.title">{{ artist.artistId }}</strong><span>{{ artist.status }}</span>
                  <small>Реклама {{ artist.promotionLevel }} · подписи {{ artist.signatures }}</small>
                </div>
                <div v-if="row.artwork" class="artwork-card">
                  <strong>{{ row.artwork.artwork.id }}</strong>
                  <span>{{ row.artwork.visitors.length }} пос.</span>
                </div>
              </div>
            </article>
          </section>
        </div>
        <div class="promotion-supply" aria-label="Запас рекламы">
          <strong>Жетоны рекламы</strong>
          <span v-for="item in supply" :key="item.level"><b>{{ item.level }}</b> × {{ item.count }}</span>
        </div>
        <ol class="influence-track" aria-label="Шкала влияния">
          <li v-for="item in influenceTrack" :key="item.value" :aria-current="item.current">{{ item.value }}</li>
        </ol>
      </div>
      <aside class="turn-panel">
        <p class="network-status" role="status">{{ networkStatus }} · версия {{ game.stateVersion }}</p>
        <slot name="feedback" />
        <section v-show="showJournal" class="game-journal" aria-label="Подтверждённый журнал">
          <h3>Подтверждённый журнал</h3>
          <p v-if="!confirmedJournal.length">Записей пока нет.</p>
          <article v-for="entry in confirmedJournal" :key="entry.version">
            <h4>Версия {{ entry.version }}</h4>
            <ol><li v-for="event in entry.events" :key="event.key">{{ event.label }}</li></ol>
          </article>
        </section>
        <div v-show="!showJournal">
          <h3 v-if="panelHeading">{{ panelHeading }}</h3>
          <TurnDraftPanel
            v-if="canDraft && board"
            :key="game.stateVersion"
            ref="draftPanel"
            :projection="projection"
            :board="board"
            :version="game.stateVersion"
            :market-columns="game.availableMarketColumns"
            :order-reveal="game.orderReveal"
            :locked="locked"
            @confirm="confirm"
          />
          <TurnConsequences
            v-else-if="consequence && board"
            :key="game.stateVersion"
            :mode="consequence"
            :projection="projection"
            :board="board"
            :market-columns="game.availableMarketColumns"
            :order-reveal="game.orderReveal"
            :locked="locked"
            @confirm="confirmConsequence"
          />
          <FinalScoringPanel
            v-else-if="showScoring"
            :key="game.stateVersion"
            :game="game"
            :profile-id="profileId"
            :locked="locked"
            @confirm="confirmConsequence"
          />
          <button v-else-if="showAdvance" type="button" :disabled="!canAdvance" @click="advanceTurn">Передать ход</button>
          <p v-else role="status">{{ panelStatus }}</p>
          <details v-if="endConditions.length">
            <summary>Условия окончания партии</summary>
            <p>При выполнении двух условий игроки доигрывают текущий раунд и проводят финальный.</p>
            <ul><li v-for="condition in endConditions" :key="condition.id">{{ condition.label }} · {{ condition.status }}</li></ul>
          </details>
        </div>
      </aside>
    </div>
    <footer v-if="board" class="player-summary">
      <strong>Мой планшет</strong>
      <span>Помощники в офисе · {{ board.assistants.assistantOfficeIds.length }}</span>
      <span>Работы в галерее · {{ board.gallery.artworkSlots.filter(Boolean).length }}</span>
      <span>Продано работ · {{ board.soldArtworkIds.length }}</span>
      <button type="button" @click="tablet?.showModal()">Развернуть планшет</button>
    </footer>
    <dialog ref="tablet" class="player-tablet" aria-labelledby="player-tablet-title">
      <header><h3 id="player-tablet-title">Мой планшет</h3><button type="button" @click="tablet?.close()">Закрыть</button></header>
      <template v-if="board">
        <p>Галерист · {{ locationLabel(board.galleristPosition) }}</p>
        <p>Контракт · {{ board.contract ? artistLabel(board.contract.artistId) : 'Свободен' }}</p>
        <p>Офис · {{ board.assistants.assistantOfficeIds.length }} · Очередь найма · {{ board.assistants.assistantHireQueueIds.length }}</p>
        <h4>Заказы</h4>
        <ul><li v-for="order in boardOrders" :key="order.slot">
          {{ order.slot }} · {{ order.label }} <span v-if="order.status">· {{ order.status }}</span>
          <span v-if="order.reward">· {{ order.reward }}</span><span v-if="order.assistant"> · занят помощником</span>
        </li></ul>
        <h4>Ваши цели</h4>
        <p>Куратор · {{ game.goals.curatorGoal.id }}</p>
        <p>Дилер · {{ game.goals.dealerGoal.id }}</p>
      </template>
    </dialog>
  </section>
</template>

<style scoped>
.game-table {min-height:calc(100dvh - 60px);padding:10px;display:grid;gap:8px;color:#34443a;background:linear-gradient(90deg,#dbe0cfdb,#e3e3d5d9),url('../../../design/prototype-v1/museum-quarter-background.png') center/cover;font:14px Arial,sans-serif}
.game-table h2,.game-table h3,.game-table h4 {margin:0}
.game-table-header,.game-status,.player-summary,.orders-bar,.promotion-supply {display:flex;align-items:center;gap:10px;padding:8px 12px;border-radius:5px}
.game-table-header,.player-summary {background:#f0ecdf;justify-content:space-between}
.game-table-header nav,.resources,.ticket-bank,.visitor-row {display:flex;align-items:center;flex-wrap:wrap;gap:5px}
.game-status {background:#244b43;color:#fff4dc;justify-content:space-between}
.game-status h2 {font:25px Georgia,serif}
.game-workspace {display:grid;grid-template-columns:minmax(0,1fr) clamp(248px,20vw,316px);gap:10px}
.game-board {display:grid;gap:7px;min-width:0}
.orders-bar {flex-wrap:wrap;background:#b2c2ae}
.order-card {padding:6px;border-radius:4px;background:#eaddcc;font-size:12px}
.ticket-bank {margin-left:auto}
.game-field {display:grid;grid-template-columns:minmax(117px,19%) minmax(0,1fr) minmax(140px,26%);gap:7px}
.market-surface,.artist-row,.gallery,.location,.plaza {border:1px solid #e8eadb;border-radius:6px}
.market-surface {background:#a2b7a5;padding:7px;min-width:0}
.market-surface h3,.artist-row h3,.gallery h3 {font-size:13px;margin:0 0 6px}
.market-surface table {border-collapse:separate;border-spacing:2px;width:100%;font-size:11px;overflow-wrap:anywhere}
.market-surface td {background:#d7e0d1;text-align:center;padding:5px 2px}
.market-surface th {text-align:left;overflow-wrap:normal}
.artists-surface,.museum {display:grid;gap:6px;min-width:0}
.museum {align-content:space-evenly}
.location-grid,.galleries {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
.location {background:#eee7cf;padding:7px;display:grid;justify-items:start;text-align:left;overflow-wrap:anywhere}
.occupant {font-weight:600;color:#1b5962}
.galleries {padding:5px;background:#c9d0b570;border-radius:9px}
.gallery {background:#f2ecdc;padding:8px;min-width:0}
.artwork-tiles {display:flex;gap:4px;flex-wrap:wrap;min-height:28px}
.artwork-tile,.artwork-card {background:#ecdbc2;padding:4px;overflow-wrap:anywhere}
.visitor,.ticket {display:inline-flex;align-items:center;justify-content:center;min-width:19px;height:20px;padding:2px;color:#30251d;border:1px solid #745b4e;border-radius:4px;font-size:11px;font-weight:600}
.visitor {border-radius:50%}
[data-color=W] {background:#f5efdc}
[data-color=B] {background:#946040;color:#fff}
[data-color=R] {background:#bd3d80;color:#fff}
.vestibule,.plaza {background:#dedfc6;padding:4px;border-radius:8px;margin-top:3px}
.plaza {justify-content:center;margin-inline:8px}
.artist-row {background:#a4b9af;padding:6px;min-width:0}
.artist-cards {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;font-size:11px}
.artist-card,.artwork-card {display:grid;gap:3px;border-radius:4px;padding:4px;overflow-wrap:anywhere}
.artist-card[data-category=red] {background:#ecc9ce}
.artist-card[data-category=blue] {background:#c9e0e5}
.promotion-supply {justify-content:space-between;background:#e5e5d3}
.promotion-supply b {display:inline-block;background:#82455f;color:#fff;border-radius:4px;padding:4px}
.influence-track {display:grid;grid-template-columns:repeat(36,minmax(0,1fr));list-style:none;padding:0;gap:2px;margin:0}
.influence-track li {padding:3px 0;background:#ece9db;text-align:center;font-size:10px}
.influence-track li[aria-current=true] {background:#315c51;color:white}
.turn-panel,.player-tablet {background:#f0ebdc;border:1px solid #e8eadb;border-radius:6px;padding:12px;min-width:0}
.turn-panel h3 {font:23px Georgia,serif;margin:8px 0}
.network-status {margin:0;color:#455d50}
.game-journal {max-height:70dvh;overflow:auto}
.game-journal article {padding:6px 0;border-bottom:1px solid #d6dac7}
.game-journal ol {padding-left:22px}
.player-tablet {width:min(720px,90vw);max-height:90dvh;color:#34443a}
.player-tablet header {display:flex;justify-content:space-between}
.player-tablet::backdrop {background:#1c362ca0}
button {border:1px solid #87978b;border-radius:4px;padding:7px;color:inherit;background:#f7f2e6;font:inherit;cursor:pointer}
button:focus-visible {outline:2px solid #177d79;outline-offset:2px}
@media(max-width:1150px) {
  .game-field {grid-template-columns:minmax(115px,20%) minmax(0,1fr) minmax(126px,27%);}
  .orders-bar {gap:5px}
  .artist-cards {font-size:10px}
}
</style>

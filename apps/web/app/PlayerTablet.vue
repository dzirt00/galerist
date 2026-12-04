<script setup lang="ts">
import {computed, ref} from 'vue'
import {setupComponentCatalog as catalog} from '@galerist/game-engine'
import BoardIcon from './BoardIcon.vue'
import BoardVisitor from './BoardVisitor.vue'
import GoalCards from './GoalCards.vue'
import OrderRewardDetails from './OrderRewardDetails.vue'
import ReputationToken from './ReputationToken.vue'
import type {ChoiceField} from './TurnChoiceFields.vue'
import {artistLabel, artistName, artworkGenreLabels, artworkLabel, galleryIncomeText, genres, locationLabel, orderCardDisplay, rewardIcons, rewardText, ticketColors} from './utils/game-labels'
import {coinLabel} from './utils/scoring-labels'
import type {PlayingProjection} from './utils/game-validation'
import type {GameView} from './utils/lobby-validation'

const props = defineProps<{
  board: PlayingProjection['playerBoards'][number]
  resources?: PlayingProjection['players'][number]
  goals?: GameView['goals']
  field?: ChoiceField
}>()
const emit = defineEmits<{choose: [value: string]}>()
const expandedOrderSlot = ref<number>()
const optionByValue = computed(() => new Map(props.field?.options.map(option => [option.value, option])))
const artworkGenres = new Map(catalog.artworks.map(artwork => [artwork.id, artwork.genre]))
const rewardTicketColors: Readonly<Record<string, string>> = {'TICKET-B': 'B', 'TICKET-R': 'R', 'TICKET-ANY': 'any'}
const hireRewardDetails: Readonly<Record<string, string>> = {COINS: galleryIncomeText.coins, INFLUENCE: galleryIncomeText.influence}
const partitions = computed(() => Array.from({length: 4}, (_, index) => {
  const artwork = props.board.gallery.artworkSlots[index]
  const genre = artwork && artworkGenres.get(artwork.artworkId)
  const pendingToken = Object.entries(props.board.reputationTokenArtworkIds ?? {}).find(([, artworkId]) => artworkId === artwork?.artworkId)?.[0]
  return {number: index + 1, artwork, genre, genreLabel: genre && artworkGenreLabels[genre],
    title: artwork && artworkLabel(artwork.artworkId), artist: artwork && artistName(artwork.artistId),
    price: artwork && coinLabel(artwork.saleValue),
    token: pendingToken ?? (index === 2 ? props.board.thirdPartitionReputationTokenId : null)}
}))
const displayedPrices = computed(() => props.board.gallery.artworkSlots.filter(work => work !== null)
  .toSorted((left, right) => right.saleValue - left.saleValue)
  .map(work => ({...work, title: artworkLabel(work.artworkId)})))
const soldArtworks = computed(() => props.board.soldArtworkIds.map(id => {
  const genre = artworkGenres.get(id)
  return {id, title: artworkLabel(id), genreLabel: genre && genres[genre]}
}))
const officeIds = computed(() => props.board.assistants.assistantOfficeIds)
const office = computed(() => Array.from({length: 4}, (_, index) => {
  const assistant = officeIds.value[index]
  return {id: assistant ?? `vacancy-${index}`, assistant, occupied: Boolean(assistant), ...target(assistant)}
}))
const queue = computed(() => {
  const ids = props.board.assistants.assistantHireQueueIds
  const first = catalog.hireQueue.length - ids.length
  return catalog.hireQueue.map((cell, index) => {
    const assistant = ids[index - first]
    const reward = cell.reward
    const rewardLabel = reward ? hireRewardDetails[reward] ?? rewardText[reward] : 'Без награды'
    return {...cell, assistant, occupied: Boolean(assistant), costLabel: `Цена найма: ${cell.cost}`,
      rewardIcon: reward && rewardIcons[reward], ticketColor: reward ? rewardTicketColors[reward] : undefined,
      rewardHint: `Награда за наём · ${rewardLabel}`}
  })
})
const reputation = computed(() => catalog.boardReputationCells.map(cell => {
  const token = props.board.boardReputationTokens[cell.id]
  return {
    ...cell, token: typeof token === 'string' ? token : undefined, icon: rewardIcons[cell.reward], reward: rewardText[cell.reward],
    ...target(cell.id),
  }
}))
const orders = computed(() => catalog.boardOrderCells.map(cell => {
  const order = props.board.boardOrders[cell.position]
  const definition = order.orderId ? orderCardDisplay(order.orderId) : undefined
  const rewardSide = props.board.orderRewardSides[cell.position]
  const reward = rewardSide === 'coins' ? 'Монеты' : rewardSide === 'influence' ? 'Влияние' : definition && rewardText[definition.reward]
  return {
    ...cell, label: definition?.label ?? (order.orderId ? 'Заказ' : 'Свободно'),
    status: order.orderStatus === 'completed' ? 'Выполнен' : order.orderStatus === 'unfulfilled' ? 'Открыт' : '',
    orderId: order.orderId, orderStatus: order.orderStatus,
    rewardSide: rewardSide === 'coins' || rewardSide === 'influence' ? rewardSide : undefined,
    reward, placementReward: order.orderId === null ? {icon: rewardIcons[cell.reward], color: rewardTicketColors[cell.reward],
      hint: `За размещение · ${rewardText[cell.reward]}`} : undefined,
    assistant: order.assistant, hasAssistant: Boolean(order.assistant),
    expanded: expandedOrderSlot.value === cell.position, ...target(String(cell.position)),
  }
}))
const expandedOrder = computed(() => orders.value.find(order => order.expanded && order.orderId))
const otherAssistants = computed(() => (props.field?.options ?? []).filter(option =>
  !reputation.value.some(cell => cell.choice?.value === option.value) &&
  !orders.value.some(cell => cell.choice?.value === option.value) &&
  !office.value.some(cell => cell.choice?.value === option.value)))
const contract = computed(() => props.board.contract && artistLabel(props.board.contract.artistId))
const position = computed(() => locationLabel(props.board.galleristPosition))
const tickets = computed(() => (['R', 'B', 'W'] as const).map(color => ({
  color, label: ticketColors[color], count: props.resources?.ticketsByColor[color],
})))

function target(value: string | undefined) {
  const choice = value ? optionByValue.value.get(value) : undefined
  return {choice, playable: Boolean(choice), tag: choice ? 'button' : 'div', buttonType: choice ? 'button' : undefined}
}

function choose(value?: string) {
  if (value && optionByValue.value.has(value)) emit('choose', value)
}
function toggleOrderDetails(slot: number) {
  expandedOrderSlot.value = expandedOrderSlot.value === slot ? undefined : slot
}
</script>

<template>
  <div class="tablet-board">
    <section class="tablet-section tablet-queue" aria-label="Очередь найма">
      <h4>Очередь найма</h4>
      <ol>
        <li v-for="cell in queue" :key="cell.id" :data-occupied="cell.occupied" :title="cell.rewardHint">
          <BoardIcon name="staff" :title="cell.assistant" />
          <span class="tablet-cost" :title="cell.costLabel">{{ cell.cost }}</span>
          <span
            v-if="cell.rewardIcon" class="tablet-reward-icon" :data-color="cell.ticketColor"
            :title="cell.rewardHint" role="img" :aria-label="cell.rewardHint">
            <BoardIcon :name="cell.rewardIcon" />
          </span>
        </li>
      </ol>
    </section>

    <section class="tablet-section tablet-gallery" aria-label="Галерея">
      <h4>Выставленные работы</h4>
      <div class="tablet-walls">
        <article v-for="partition in partitions" :key="partition.number" class="tablet-wall">
          <span class="tablet-wall-number">{{ partition.number }}</span>
          <template v-if="partition.artwork">
            <slot name="artwork" :artwork-id="partition.artwork.artworkId" :genre="partition.genre" />
            <strong>{{ partition.title }}</strong>
            <small v-if="partition.genreLabel">{{ partition.genreLabel }}</small>
            <small class="tablet-artwork-price">Цена продажи · {{ partition.price }}</small>
            <small>{{ partition.artist }}</small>
          </template>
          <div v-else class="tablet-empty-frame" aria-label="Свободная перегородка"><BoardIcon name="painting" /></div>
          <ReputationToken v-if="partition.token" :id="partition.token" />
        </article>
      </div>
      <div class="tablet-guests" aria-label="Посетители галереи">
        <BoardVisitor v-for="visitor in board.gallery.visitors" :key="visitor.id" :visitor="visitor" />
        <span v-if="!board.gallery.visitors.length">Гостей пока нет</span>
      </div>
    </section>

    <section class="tablet-section tablet-office" aria-label="Офис">
      <h4>Офис</h4>
      <div class="tablet-office-grid">
        <component
          :is="cell.tag" v-for="cell in office" :key="cell.id" :type="cell.buttonType" :data-playable="cell.playable"
          :title="cell.assistant ?? 'Свободное место'" :aria-label="cell.choice?.label"
          class="tablet-cell tablet-office-seat" :data-occupied="cell.occupied" @click="choose(cell.choice?.value)">
          <BoardIcon name="staff" />
        </component>
      </div>
      <p>Помощников: {{ officeIds.length }} / 4</p>
      <p>Галерист · {{ position }}</p>
      <p v-if="contract">Контракт · {{ contract }}</p>
    </section>

    <section class="tablet-section tablet-prices" aria-label="Стоимость работ">
      <h4>Стоимость работ</h4>
      <ul v-if="displayedPrices.length">
        <li v-for="work in displayedPrices" :key="work.artworkId"><b class="tablet-cost">{{ work.saleValue }}</b><span>{{ work.title }}</span></li>
      </ul>
      <p v-else>Нет работ</p>
      <h4>Проданные работы · {{ soldArtworks.length }}</h4>
      <ul v-if="soldArtworks.length" aria-label="Проданные работы">
        <li v-for="work in soldArtworks" :key="work.id" class="tablet-sold-work">
          <strong>{{ work.title }}</strong>
          <span v-if="work.genreLabel">{{ work.genreLabel }}</span>
        </li>
      </ul>
      <p v-else>Продаж пока нет</p>
    </section>

    <section class="tablet-section tablet-reputation" aria-label="Репутация">
      <h4>Клетки репутации</h4>
      <div class="tablet-reputation-grid">
        <component
          :is="cell.tag" v-for="cell in reputation" :key="cell.id" :type="cell.buttonType" :data-playable="cell.playable"
          :title="cell.reward" :aria-label="cell.choice?.label" class="tablet-cell reputation-cell" @click="choose(cell.choice?.value)">
          <ReputationToken v-if="cell.token" :id="cell.token" />
          <template v-else><BoardIcon :name="cell.icon" /><small>{{ cell.reward }}</small></template>
        </component>
      </div>
    </section>

    <section class="tablet-section tablet-orders" aria-label="Заказы">
      <h4>Заказы</h4>
      <div class="tablet-order-grid">
        <div v-for="order in orders" :key="order.id" class="tablet-order-slot">
          <component
            :is="order.tag" :type="order.buttonType" :data-playable="order.playable"
            :aria-label="order.choice?.label" class="tablet-cell tablet-order" @click="choose(order.choice?.value)">
            <span class="tablet-wall-number">{{ order.position }}</span>
            <BoardIcon name="order" />
            <strong>{{ order.label }}</strong>
            <small v-if="order.status">{{ order.status }}</small>
            <span
              v-if="order.placementReward" class="tablet-reward-icon tablet-order-placement" :data-color="order.placementReward.color"
              :title="order.placementReward.hint" role="img" :aria-label="order.placementReward.hint">
              <BoardIcon :name="order.placementReward.icon" />
            </span>
            <small v-if="order.reward">{{ order.reward }}</small>
            <small v-if="order.assistant"><BoardIcon name="staff" /> Помощник</small>
          </component>
          <button
            v-if="order.orderId" type="button" class="tablet-order-help" :aria-expanded="order.expanded"
            :aria-label="`Награды заказа ${order.position}`" @click="toggleOrderDetails(order.position)">
            Награды
          </button>
        </div>
      </div>
      <OrderRewardDetails
        v-if="expandedOrder?.orderId" class="tablet-order-description" :order-id="expandedOrder.orderId"
        :status="expandedOrder.orderStatus" :reward-side="expandedOrder.rewardSide" :has-assistant="expandedOrder.hasAssistant" />
    </section>

    <section v-if="resources" class="tablet-section tablet-tickets" aria-label="Ресурсы">
      <h4>Билеты</h4>
      <div v-for="ticket in tickets" :key="ticket.color" class="tablet-ticket" :data-color="ticket.color" :title="ticket.label">
        <BoardIcon name="ticket" /><b>{{ ticket.count }}</b>
      </div>
      <div class="tablet-balances">
        <span title="Монеты"><BoardIcon name="money" />{{ resources.coins }}</span>
        <span title="Влияние"><BoardIcon name="influence" />{{ resources.influence }}</span>
      </div>
    </section>

    <section v-if="otherAssistants.length" class="tablet-section tablet-extra" aria-label="Помощники на поле">
      <h4>Помощники на поле</h4>
      <div class="tablet-extra-options">
        <button v-for="option in otherAssistants" :key="option.value" type="button" class="tablet-cell" data-playable="true" @click="choose(option.value)">
          <BoardIcon name="staff" /> {{ option.label }}
        </button>
      </div>
    </section>

    <GoalCards v-if="goals" class="tablet-goals" :goals="goals" />
  </div>
</template>

<style scoped src="./assets/player-tablet.css"></style>

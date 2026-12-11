<script setup lang="ts">
import {computed, useId} from 'vue'
import {setupComponentCatalog as catalog} from '@galerist/game-engine'
import ArtistPreview from './ArtistPreview.vue'
import ArtworkImage from './ArtworkImage.vue'
import BoardIcon from './BoardIcon.vue'
import {rewardIcons, rewardText, visitorIcons} from './utils/game-labels'

export interface ChoiceOption {
  value: string
  label: string
  description?: string
  influencePayment?: {remainingInfluence: number, coins: number}
  famePayment?: {remainingInfluence: number, outcome: string}
  sale?: {
    artworkId: string, artwork: string, coins: number, orderName: string, orderIcon: string,
    assistantOutcome: string, hasAssistant: boolean, removesAssistant: boolean
    author?: {
      name: string, category: string, categoryLabel: string, genreLabel: string, fame?: number, promotionLevel: number,
      fameProgression: readonly {fame: number, saleValue: number}[]
    }
  }
  hiring?: {
    cost: number, balance?: string, needsInfluence: boolean, coinReward: number,
    influenceReward: number, tickets: readonly string[], ejection?: string
  }
  promotion?: {
    name: string, genre: string, category: string, categoryLabel: string, level: string,
    spend: number, spendBreakdown?: string, remaining: number, fame: string, price: string, reward: string,
    rewardIcon?: string, works: readonly {artworkId: string, label: string}[]
  }
}

export interface ChoiceField {
  id: string
  label: string
  options: readonly ChoiceOption[]
  required?: boolean
  description?: string
  skipLabel?: string
}

const props = defineProps<{field: ChoiceField, disabled?: boolean, boardChoices?: readonly string[]}>()
const emit = defineEmits<{change: [id: string, value: string]}>()
const fieldId = useId()
const options = computed(() => props.field.options
  .filter(option => !props.boardChoices?.includes(option.value))
  .map(option => ({...option, assistantIcons: option.hiring
    ? Array.from({length: Number(option.value)}, (_, index) => index)
    : [], authorId: option.sale?.author ? `${fieldId}-${option.value}` : undefined,
    accessibleLabel: option.sale || option.hiring || ticketOnly.value || plazaVisitorChoice.value || visitorTypeChoice.value || option.influencePayment || option.famePayment
    ? option.label : undefined})))
const hasBoardChoices = computed(() => Boolean(props.boardChoices?.length))
const hasOptions = computed(() => Boolean(props.field.options.length))
const canSkip = computed(() => !props.field.required)
const skipLabel = computed(() => props.field.skipLabel ?? 'Пропустить шаг')
const ticketOnly = computed(() => /(^|-)(ticket-[12]|order-color|replace-[BRW])$/.test(props.field.id))
const plazaVisitorChoice = computed(() => /(^|-)reward-visitor$/.test(props.field.id))
const visitorTypeChoice = computed(() => props.field.id === 'management-reward-visitor-type')
const assistantCountChoice = computed(() => props.field.id === 'count')
const promotionChoice = computed(() => options.value.some(option => option.promotion))
const saleChoice = computed(() => options.value.some(option => option.sale))
const ejectionLocationChoice = computed(() => props.field.id === 'ejection-location-action')
const reputationCellChoice = computed(() => props.field.id === 'reputation-cell')
const reputationCells = new Map(catalog.boardReputationCells.map(cell => [cell.id, cell]))
function reputationReward(value: string) {
  return reputationCells.get(value)?.reward
}
function reputationIcon(value: string) {
  const reward = reputationReward(value)
  return reward === 'TICKET-DIFF2' ? 'hire-ticket' : reward === 'HIRE-FREE' ? 'assistant-meeple' : reward ? rewardIcons[reward] : undefined
}
function reputationLabel(value: string) {
  const reward = reputationReward(value)
  return reward ? rewardText[reward] : undefined
}
const ejectionActionIcons: Readonly<Record<string, string>> = {
  openArtist: 'action-discover-artist', artworkPurchase: 'action-buy-artwork',
  advertisingArtist: 'action-advertise-artist', hireAssistants: 'action-hire-assistants',
  claimReputationToken: 'action-claim-reputation', placeAuctionBid: 'action-auction-bid',
  receiveOrder: 'action-receive-order', artworkSale: 'action-sell-artwork',
}
</script>

<template>
  <fieldset class="turn-choice" :data-choice="field.id" :data-assistant-count="assistantCountChoice" :data-promotion="promotionChoice" :data-sale="saleChoice" :disabled="disabled">
    <legend><BoardIcon v-if="assistantCountChoice" name="action-hire-assistants" />{{ field.label }}</legend>
    <p v-if="field.description">{{ field.description }}</p>
    <p v-if="hasBoardChoices">Нажмите на подсвеченный элемент поля.</p>
    <p v-if="!hasOptions">Сейчас нет доступных вариантов.</p>
    <button v-for="option in options" :key="option.value" type="button" class="dialog-button turn-choice-option" :data-value="option.value" :aria-label="option.accessibleLabel" :aria-describedby="option.authorId" :aria-description="option.accessibleLabel ? option.description : undefined" @click="emit('change', field.id, option.value)">
      <slot name="option-preview" :value="option.value" />
      <span v-if="visitorTypeChoice && visitorIcons[option.value as keyof typeof visitorIcons]" class="choice-visitor-icon" :data-color="option.value" aria-hidden="true"><BoardIcon :name="visitorIcons[option.value as keyof typeof visitorIcons]" /></span>
      <span v-if="reputationCellChoice && reputationIcon(option.value)" class="choice-reputation-content">
        <span class="choice-reputation-medallion" :data-reward="reputationReward(option.value)" aria-hidden="true">
          <BoardIcon :name="reputationIcon(option.value)!" />
          <BoardIcon v-if="reputationReward(option.value) === 'TICKET-DIFF2'" :name="reputationIcon(option.value)!" />
        </span>
        <small class="choice-reputation-plaque">{{ reputationLabel(option.value) }}</small>
      </span>
      <BoardIcon v-if="ejectionLocationChoice && ejectionActionIcons[option.value]" :name="ejectionActionIcons[option.value]" class="ejection-action-icon" />
      <span v-if="option.sale" class="sale-card">
        <ArtworkImage :artwork-id="option.sale.artworkId" class="sale-card-artwork" />
        <span class="sale-card-body">
          <span class="sale-card-heading">
            <strong>{{ option.sale.artwork }}</strong>
            <span class="sale-card-coins"><BoardIcon name="resource-coins" /><b>+{{ option.sale.coins }}</b></span>
          </span>
          <span class="sale-card-order"><BoardIcon :name="option.sale.orderIcon" />{{ option.sale.orderName }}</span>
          <span class="sale-card-assistant" :data-occupied="option.sale.hasAssistant" :data-removed="option.sale.removesAssistant">
            <BoardIcon name="assistant-meeple" />{{ option.sale.assistantOutcome }}
          </span>
          <ArtistPreview v-if="option.sale.author" :id="option.authorId" :artist="option.sale.author" :current-fame="option.sale.author.fame" class="sale-card-author">
            <template #name><strong>{{ option.sale.author.name }}</strong></template>
            <template #current><b>Реклама {{ option.sale.author.promotionLevel }}</b></template>
          </ArtistPreview>
        </span>
      </span>
      <span v-else-if="option.hiring" class="hire-card" aria-hidden="true">
        <span class="hire-card-heading">
          <strong>{{ option.value }}</strong>
          <BoardIcon v-for="icon in option.assistantIcons" :key="icon" name="assistant-meeple" />
        </span>
        <span class="hire-card-stats">
          <span><small>Стоимость</small><b><BoardIcon name="resource-coins" />{{ option.hiring.cost }}</b></span>
          <span v-if="option.hiring.balance">
            <small>Останется</small><b><BoardIcon name="resource-coins" />{{ option.hiring.balance }}</b>
          </span>
        </span>
        <span v-if="option.hiring.needsInfluence" class="hire-card-detail">
          <BoardIcon name="resource-influence" />Доплата влиянием
        </span>
        <span v-if="option.hiring.ejection" class="hire-card-detail">
          <BoardIcon name="resource-influence" /><span>Выдворение <b>{{ option.hiring.ejection }}</b></span>
        </span>
        <span v-if="option.hiring.coinReward || option.hiring.influenceReward || option.hiring.tickets.length" class="hire-card-bonus">
          <small>Бонус</small>
          <span v-if="option.hiring.coinReward" class="hire-card-detail"><BoardIcon name="resource-coins" /><b>+{{ option.hiring.coinReward }}</b></span>
          <span v-if="option.hiring.influenceReward" class="hire-card-detail"><BoardIcon name="resource-influence" /><b>до +{{ option.hiring.influenceReward }}</b></span>
          <span v-for="ticket in option.hiring.tickets" :key="ticket" class="hire-card-detail"><BoardIcon name="ticket" />{{ ticket }}</span>
        </span>
      </span>
      <span v-else-if="option.promotion" class="promotion-card" :data-category="option.promotion.category">
        <span class="promotion-card-heading">
          <span class="promotion-card-portrait"><BoardIcon name="artist-portrait" /></span>
          <span class="promotion-card-identity">
            <strong>{{ option.promotion.name }}</strong>
            <small>{{ option.promotion.genre }} · {{ option.promotion.categoryLabel }}</small>
          </span>
        </span>
        <span class="promotion-card-level"><BoardIcon name="action-advertise-artist" />Уровень рекламы <b>{{ option.promotion.level }}</b></span>
        <span class="promotion-card-stats">
          <span>
            <small>Расход влияния</small>
            <b>{{ option.promotion.spend }}</b>
            <small v-if="option.promotion.spendBreakdown">{{ option.promotion.spendBreakdown }}</small>
            <small>Останется {{ option.promotion.remaining }}</small>
          </span>
          <span>
            <small>Известность</small>
            <b>{{ option.promotion.fame }}</b>
            <small v-if="!option.promotion.works.length" class="promotion-card-price">Цена продажи <strong>{{ option.promotion.price }}</strong></small>
          </span>
        </span>
        <span class="promotion-card-reward">
          <BoardIcon v-if="option.promotion.rewardIcon" :name="option.promotion.rewardIcon" />
          <span><small>Награда за рекламу</small><strong>{{ option.promotion.reward }}</strong></span>
        </span>
        <span v-for="work in option.promotion.works" :key="work.artworkId" class="promotion-card-work">
          <ArtworkImage :artwork-id="work.artworkId" class="promotion-card-work-image" aria-hidden="true" />
          <span class="promotion-card-work-caption">
            <small>В вашей галерее</small>
            <strong>{{ work.label }}</strong>
            <small>Цена после рекламы <b>{{ option.promotion.price }}</b></small>
          </span>
        </span>
      </span>
      <span v-else-if="option.influencePayment" class="influence-payment" aria-hidden="true">
        <span>{{ option.influencePayment.remainingInfluence }}<BoardIcon name="resource-influence" /></span> ·
        <span>+{{ option.influencePayment.coins }}<BoardIcon name="resource-coins" /></span>
      </span>
      <span v-else-if="option.famePayment" class="influence-payment" aria-hidden="true">
        <span>{{ option.famePayment.remainingInfluence }}<BoardIcon name="resource-influence" /></span> ·
        <span>{{ option.famePayment.outcome }}</span>
      </span>
      <span v-else-if="!ticketOnly && !plazaVisitorChoice && !visitorTypeChoice && !reputationCellChoice">{{ option.label }}</span>
      <small v-if="option.description && !option.promotion && !option.hiring" class="turn-choice-description">{{ option.description }}</small>
    </button>
    <button v-if="canSkip" type="button" class="dialog-button" data-value="" @click="emit('change', field.id, '')">{{ skipLabel }}</button>
  </fieldset>
</template>

<style scoped>
.turn-choice {display:grid;gap:6px;margin:10px 0;padding:0;border:0;min-width:0}
.turn-choice legend {font-weight:600;padding:0 0 5px}
.turn-choice p {margin:0}
.turn-choice button {text-align:left}
.turn-choice-description {display:block}
.choice-visitor-icon {display:inline-flex;align-items:center;justify-content:center}
.choice-visitor-icon .board-icon {width:38px;height:38px}
.ejection-action-icon {width:35px;height:35px}
.turn-choice[data-choice="reputation-cell"] {grid-template-columns:repeat(3,minmax(0,1fr));grid-auto-rows:1fr;gap:7px}
.turn-choice[data-choice="reputation-cell"] > :is(legend,p) {grid-column:1/-1}
.turn-choice[data-choice="reputation-cell"] .turn-choice-option {display:grid;justify-items:center;align-content:start;min-width:0;padding:7px;border:1px solid #296d5e;border-radius:7px;background:#e8f1e8;box-shadow:inset 0 0 0 1px #296d5e,0 1px 3px #25473933;color:#17473d;text-align:center;overflow-wrap:anywhere;font:inherit;cursor:pointer}
.turn-choice[data-choice="reputation-cell"] .turn-choice-option:hover {filter:brightness(1.08)}
.turn-choice[data-choice="reputation-cell"] .turn-choice-option:focus-visible {outline:2px solid #296d5e;outline-offset:3px}
.choice-reputation-content {display:grid;justify-items:center;grid-template-rows:38px 1fr;align-content:start;gap:7px;width:100%}
.choice-reputation-medallion {position:relative;display:grid;place-items:center;flex:none;width:38px;height:38px;border:1px solid #aa8251;border-radius:50%;background:linear-gradient(145deg,#fff4d8,#dfbc85);color:#70491e;box-shadow:inset 0 0 0 2px #fff3d4,0 2px 3px #714b2d42}
.choice-reputation-medallion .board-icon {width:23px;height:23px}
.choice-reputation-medallion[data-reward="INFLUENCE"],.choice-reputation-medallion[data-reward="HIRE-FREE"] {background:linear-gradient(145deg,#eff4dc,#c0d0b3);color:#245c51}
.choice-reputation-medallion[data-reward="VISITOR-ANY"] {color:#823954}
.choice-reputation-medallion[data-reward="TICKET-DIFF2"] {color:#9c6240}
.choice-reputation-medallion[data-reward="TICKET-DIFF2"] .board-icon {position:absolute;width:22px;height:18px;translate:-3px -3px;rotate:-12deg}
.choice-reputation-medallion[data-reward="TICKET-DIFF2"] .board-icon + .board-icon {color:#a63e71;translate:3px 3px;rotate:8deg}
.choice-reputation-plaque {box-sizing:border-box;display:grid;place-items:center;width:100%;min-height:3.2em;padding:4px 5px;border:1px solid #c8ab7d;border-radius:5px;background:linear-gradient(#fff9eb,#f3e4c7);color:#50391f;font:700 12px/1.2 Arial,sans-serif}
.influence-payment,.influence-payment > span {display:inline-flex;align-items:center;gap:4px}
.influence-payment {gap:12px;flex-wrap:wrap}
.influence-payment .board-icon {width:18px;height:18px}
.turn-choice[data-assistant-count="true"] {grid-template-columns:repeat(auto-fit,minmax(min(100%, 164px),1fr));gap:10px}
.turn-choice[data-assistant-count="true"] > p {grid-column:1/-1}
.turn-choice[data-assistant-count="true"] > legend {display:flex;align-items:center;gap:8px;padding-bottom:10px}
.turn-choice[data-assistant-count="true"] .turn-choice-option {
  display:block;
  min-width:0;
  padding:0;
  border:1px solid #9caa93;
  border-radius:12px;
  background:#fffaf0;
  color:#34291f;
  box-shadow:0 2px 6px #402b1e26;
  overflow:hidden;
}
.turn-choice[data-assistant-count="true"] .turn-choice-option:is(:hover, :focus-visible) {border-color:#31574b;background:#fffdf6}
.turn-choice[data-assistant-count="true"] .turn-choice-option:focus-visible {outline:2px solid #31574b;outline-offset:2px}
.hire-card {display:grid;align-content:start;gap:8px;height:100%;padding:10px;border-top:3px solid #31574b;box-sizing:border-box}
.hire-card-heading {display:flex;align-items:center;gap:2px;padding:6px;border-radius:7px;background:#e4ede3;color:#23483d}
.hire-card-heading strong {margin-inline:4px 6px;font:700 26px/1 Georgia,serif}
.hire-card-heading .board-icon {width:20px;height:24px}
.hire-card-stats {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px}
.hire-card-stats > span {display:grid;gap:3px;padding:5px;border-radius:6px;background:#f4ead6}
.hire-card small {font-size:11px;color:#604c39}
.hire-card b {font-variant-numeric:tabular-nums}
.hire-card-stats b,.hire-card-detail {display:flex;align-items:center;gap:4px}
.hire-card-detail {font-size:12px;line-height:1.25}
.hire-card-stats .board-icon,.hire-card-detail .board-icon {width:16px;height:16px;flex:none}
.hire-card-bonus {display:grid;gap:4px;padding-top:6px;border-top:1px solid #ddd0b6;color:#23483d}
.turn-choice[data-promotion="true"] {grid-template-columns:repeat(auto-fit,minmax(min(100%, 220px),1fr));gap:12px}
.turn-choice[data-promotion="true"] > :is(legend, p) {grid-column:1/-1}
.turn-choice[data-promotion="true"] > button.turn-choice-option {
  display:block;
  min-width:0;
  padding:0;
  border:1px solid #a68e6a;
  border-radius:12px;
  background:#fff8e9;
  color:#34291f;
  box-shadow:0 2px 6px #402b1e26;
  overflow:hidden;
}
.turn-choice[data-promotion="true"] > button.turn-choice-option:hover {border-color:#31574b;background:#fffcf2}
.promotion-card {
  --promotion-accent:#285874;
  --promotion-tint:#e4edf0;
  display:grid;
  align-content:start;
  gap:10px;
  height:100%;
  box-sizing:border-box;
  padding:14px;
  border-top:3px solid var(--promotion-accent);
  overflow-wrap:anywhere;
}
.promotion-card[data-category="red"] {--promotion-accent:#87354c;--promotion-tint:#f5e4e6}
.promotion-card-heading,.promotion-card-level,.promotion-card-reward {display:flex;align-items:center;gap:8px}
.promotion-card-portrait {display:grid;place-items:center;flex:none;width:38px;height:38px;border-radius:8px;background:var(--promotion-tint);color:var(--promotion-accent)}
.promotion-card-portrait .board-icon {width:24px;height:24px}
.promotion-card-identity,.promotion-card-reward > span {display:grid;gap:2px;min-width:0}
.promotion-card-identity strong {font:700 19px/1.12 Georgia,serif}
.promotion-card small {font-size:12px;color:#604c39}
.promotion-card-level {flex-wrap:wrap;font-size:13px;color:var(--promotion-accent)}
.promotion-card-level b,.promotion-card-stats b {font-variant-numeric:tabular-nums}
.promotion-card-level .board-icon,.promotion-card-reward > .board-icon {width:17px;height:17px;flex:none}
.promotion-card-stats {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
.promotion-card-stats > span {display:grid;align-content:start;gap:4px;padding:8px;background:#f3e8d5;border-radius:6px}
.promotion-card-stats b {font-size:15px}
.promotion-card-price strong {display:block}
.promotion-card-reward {padding:8px;background:var(--promotion-tint);border-radius:6px;color:var(--promotion-accent)}
.promotion-card-work {display:grid;grid-template-columns:minmax(0, 76px) minmax(0, 1fr);align-items:center;gap:10px;padding-top:10px;border-top:1px solid #d9c6a9}
.promotion-card-work-image {display:block;min-height:84px;border-radius:6px;background-color:#e4d7bf}
.promotion-card-work-caption {display:grid;gap:3px;line-height:1.2}
.promotion-card-work-caption b {display:block;margin-top:3px;color:#31574b;font-size:14px;font-variant-numeric:tabular-nums}
.turn-choice[data-sale="true"] {grid-template-columns:repeat(auto-fit,minmax(min(100%, 248px),1fr));gap:12px}
.turn-choice[data-sale="true"] > p {grid-column:1/-1}
.turn-choice[data-sale="true"] > .turn-choice-option {
  display:block;
  min-width:0;
  padding:0;
  overflow:hidden;
  border:1px solid #aa9270;
  border-radius:12px;
  background:#fffaf0;
  color:#34291f;
  box-shadow:0 2px 6px #402b1e26;
}
.turn-choice[data-sale="true"] > .turn-choice-option:is(:hover, :focus-visible) {border-color:#31574b;background:#fffcf6}
.turn-choice[data-sale="true"] > .turn-choice-option:focus-visible {outline:2px solid #31574b;outline-offset:2px}
.sale-card {display:grid;align-content:start;height:100%}
.sale-card-artwork {display:block;aspect-ratio:3/2;background:#e8ddc8}
.sale-card-body {display:grid;gap:8px;padding:12px}
.sale-card-heading {display:flex;justify-content:space-between;align-items:flex-start;gap:8px}
.sale-card-heading strong {font:700 19px/1.15 Georgia,serif;overflow-wrap:anywhere}
.sale-card-coins,.sale-card-order,.sale-card-assistant {display:flex;align-items:center;gap:6px}
.sale-card-coins {flex:none;padding:4px 7px;border-radius:6px;background:#efe1b6;color:#4f3813;font-size:17px;font-variant-numeric:tabular-nums}
.sale-card-order,.sale-card-assistant {font-size:12px;line-height:1.35}
.sale-card-order {color:#624a34}
.sale-card-assistant {padding:6px 8px;border-radius:6px;background:#eee7db;color:#645343}
.sale-card-assistant[data-occupied="true"] {background:#e2eee4;color:#24483d}
.sale-card-assistant[data-removed="true"] {background:#f5e1dc;color:#7a2d24}
.sale-card .board-icon {width:18px;height:18px;flex:none}
.sale-card-author {margin-top:3px;padding:8px;border:1px solid #d9c6ab;border-radius:8px;background:#fcf2e0}
</style>

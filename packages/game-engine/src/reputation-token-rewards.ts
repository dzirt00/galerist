import { deepFreeze } from './component-catalog.js'

/** Награда за одну учитываемую единицу по таблице 17.1. */
export const reputationTokenRewards = deepFreeze({
  'REP-001': { coins: 1, influence: 0, influencePerUnit: 3 },
  'REP-002': { coins: 3, influence: 1 },
  'REP-003': { coins: 2, influence: 1 },
  'REP-004': { coins: 2, influence: 1 },
  'REP-005': { coins: 1, influence: 0 },
  'REP-006': { coins: 4, influence: 0 },
  'REP-007': { coins: 2, influence: 1 },
  'REP-008': { coins: 3, influence: 1 },
  'REP-009': { coins: 1, influence: 1 },
  'REP-010': { coins: 2, influence: 0, minimumPromotionLevel: 4 },
  'REP-011': { coins: 2, influence: 0 },
  'REP-012': { coins: 3, influence: 1 },
  'REP-013': { coins: 3, influence: 1 },
  'REP-014': { coins: 2, influence: 1 },
  'REP-015': { coins: 3, influence: 1, genre: 'P' },
  'REP-016': { coins: 3, influence: 1, genre: 'A' },
  'REP-017': { coins: 3, influence: 1, genre: 'D' },
  'REP-018': { coins: 3, influence: 1, genre: 'S' },
  'REP-019': { coins: 2, influence: 1, minimumFame: 15 },
  'REP-020': { coins: 4, influence: 2 },
} as const)

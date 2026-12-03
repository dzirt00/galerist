const MAX_INFLUENCE = 35

const FAME_CHECKPOINTS: readonly number[] = Object.freeze([
  0, 5, 10, 15, 20, 25, 30, 35,
])

const FAME_CHECKPOINTS_SET = new Set(FAME_CHECKPOINTS)
const INVALID_INFLUENCE_SPEND_MESSAGE = 'Invalid influence spend'

export function getInfluenceFameTargets(influence: number) {
  return FAME_CHECKPOINTS.filter(target => target < influence)
}

/** Остаток влияния после оплаты действия локации при выдворении. */
export function getEjectionLocationActionTargetInfluence(influence: number): number | null {
  if (!Number.isSafeInteger(influence) || influence < 1 || influence > MAX_INFLUENCE) return null
  // Даже на отметке известности оплата переводит фишку на предыдущую отметку.
  return Math.floor((influence - 1) / 5) * 5
}

/** Считает дополнительную известность за пройденные отметки по INFLUENCE-003. */
export function calculateAdditionalFameFromInfluenceSpend(
  currentInfluence: number,
  targetInfluence: number,
): number {
  if (
    typeof currentInfluence !== 'number'
    || !Number.isInteger(currentInfluence)
    || currentInfluence < 0
    || currentInfluence > MAX_INFLUENCE
    || typeof targetInfluence !== 'number'
    || !Number.isInteger(targetInfluence)
    || targetInfluence < 0
    || targetInfluence > MAX_INFLUENCE
    || targetInfluence >= currentInfluence
    || !FAME_CHECKPOINTS_SET.has(targetInfluence)
  ) {
    throw new RangeError(INVALID_INFLUENCE_SPEND_MESSAGE)
  }
  // Текущая позиция не считается пройденной, а целевая отметка считается достигнутой.
  return FAME_CHECKPOINTS.filter(
    (checkpoint) => checkpoint < currentInfluence && checkpoint >= targetInfluence,
  ).length
}

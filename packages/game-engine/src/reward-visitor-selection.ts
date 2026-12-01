import type {VisitorInstance, VisitorType} from './component-catalog.js'

/** Резервный выбор по типу скрывает ID посетителей в мешочке. */
export function selectRewardVisitor(
  source: readonly VisitorInstance[],
  from: 'plaza' | 'visitorBag',
  choice: {readonly visitorId?: string, readonly visitorType?: VisitorType},
): VisitorInstance | undefined {
  if (choice.visitorType === undefined) return source.find(visitor => visitor.id === choice.visitorId)
  if (from !== 'visitorBag' || choice.visitorId !== undefined) return undefined
  return source.find(visitor => visitor.type === choice.visitorType)
}

import { canonicalize } from './canonical'
import type { DistributedEventType, UnsignedArgusEvent } from './types'
import type { RepositoryState } from '../storage/repository'

export const undoableEvents = new Set<DistributedEventType>([
  'INVENTORY_RECEIVED', 'ITEM_ISSUED', 'ITEM_RETURNED', 'INVENTORY_COUNT_SUBMITTED',
  'COUNT_CONTRIBUTED', 'COUNT_RECOUNTED', 'COUNT_CORRECTED', 'COUNT_SESSION_SUBMITTED',
  'COUNT_SESSION_RECONCILED', 'COUNT_SESSION_CANCELLED', 'TASK_COMPLETED', 'CADET_UPDATED',
])

/** Binds the authority's signature to this exact unit, actor, target, reason and position. */
export function undoAuthorization(event: UnsignedArgusEvent) {
  const { protocol, protocolVersion, eventVersion, organizationId, eventType, eventId, entityId, actorPublicIdentity, timestamp, clock, baseVersion, payload } = event
  return canonicalize({ purpose: 'ARGUS owner history undo', protocol, protocolVersion, eventVersion, organizationId,
    eventType, eventId, entityId, actorPublicIdentity, timestamp, clock, baseVersion, reason: payload.reason })
}

type Change = { stillCurrent: () => boolean; reverse: (eventId: string) => void }

/** Only rows actually changed by the selected event survive in the undo frame. */
function watchRows<T extends object>(rows: T[], key: keyof T) {
  const before = new Map(rows.map(row => [row[key], structuredClone(row)]))
  return (): Change[] => {
    const changes: Change[] = []
    for (const after of rows) {
      const original = before.get(after[key])
      const expected = canonicalize(after)
      if (original && canonicalize(original) === expected) continue
      const id = after[key]
      const locate = () => rows.findIndex(row => row[key] === id)
      changes.push({
        stillCurrent: () => { const row = rows[locate()]; return !!row && canonicalize(row) === expected },
        reverse: eventId => {
          const index = locate()
          if (!original) { rows.splice(index, 1); return }
          const restored = structuredClone(original)
          if ('version' in restored && 'version' in rows[index] && typeof rows[index].version === 'number') restored.version = rows[index].version + 1
          if ('appliedEventIds' in restored && Array.isArray(restored.appliedEventIds)) restored.appliedEventIds.push(eventId)
          rows[index] = restored
        },
      })
    }
    return changes
  }
}

export function captureUndo(state: RepositoryState) {
  const collect = [
    watchRows(state.inventory, 'entityId'), watchRows(state.cadets, 'cadetId'),
    watchRows(state.stillNeeded, 'requirementId'), watchRows(state.transactions, 'transactionId'),
    watchRows(state.countSessions, 'sessionId'), watchRows(state.calendar, 'calendarEventId'),
  ]
  return () => collect.flatMap(finish => finish())
}

export type UndoFrames = Map<string, ReturnType<ReturnType<typeof captureUndo>>>

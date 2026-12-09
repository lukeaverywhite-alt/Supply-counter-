import { workflowLabels } from '../tutorial/workflowLabels'
import { useId, useState } from 'react'
import { AlertTriangle, History } from 'lucide-react'
import type { CountSessionProjection, InventoryProjection } from '../../distributed/types'
import { LIFECYCLE_LABEL, LIFECYCLE_TONE, countLifecycle, countedRows, initials, lateWork, lateWorkText, relativeTime, signed, useNow } from './countModel'
import { plural } from '../../plural'

const differenceClass = (difference: number) => (difference === 0 ? 'count-diff zero' : difference > 0 ? 'count-diff up' : 'count-diff down')

function People({ participants, memberName }: { participants: string[]; memberName: (publicIdentity: string) => string }) {
  return (
    <div className="count-people">
      <small>PEOPLE COUNTING ({participants.length})</small>
      {participants.length ? (
        <ul aria-label="People counting">
          {participants.map(participant => {
            const name = memberName(participant)
            return (
              <li key={participant}>
                <span className="count-avatar" aria-hidden="true">
                  {initials(name)}
                </span>
                {name}
              </li>
            )
          })}
        </ul>
      ) : (
        <p>No one has added a count yet.</p>
      )}
    </div>
  )
}

/** Every size counted so far in the open session, with the live shared total next to official on-hand. */
export function SessionSummary({
  session,
  inventory,
  memberName,
  onSelect,
}: {
  session: CountSessionProjection
  inventory: InventoryProjection[]
  memberName: (publicIdentity: string) => string
  onSelect: (itemId: string) => void
}) {
  const headingId = useId()
  const rows = countedRows(session, inventory)
  return (
    <section className="table-card count-summary" aria-labelledby={headingId}>
      <div className="count-summary-head">
        <div>
          <small className="operational-label">Session summary</small>
          <h3 id={headingId}>Everything counted so far</h3>
        </div>
        <span className="status-badge">{plural(rows.length, 'size')}</span>
      </div>
      {rows.length ? (
        <div className="count-table-wrap">
          <table className="count-table">
            <thead>
              <tr>
                <th scope="col">Item · size</th>
                <th scope="col">Shared total</th>
                <th scope="col">On hand</th>
                <th scope="col">Difference</th>
                <th scope="col">Counters</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.itemId}>
                  <th scope="row">
                    <button type="button" className="count-row-link" onClick={() => onSelect(row.itemId)}>
                      {row.label}
                    </button>
                  </th>
                  <td>{row.total}</td>
                  <td>{row.onHand}</td>
                  <td className={differenceClass(row.difference)}>{signed(row.difference)}</td>
                  <td>{row.contributors}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="empty-state">
          <strong>Nothing counted yet</strong>
          <span>Pick an item above, tally what you see, then add it to the shared total.</span>
        </p>
      )}
      <People participants={session.participants} memberName={memberName} />
    </section>
  )
}

/** Result of the most recent finalized count, including anything that needs a second look. */
export function FinalizedSummary({
  session,
  inventory,
  memberName,
}: {
  session: CountSessionProjection
  inventory: InventoryProjection[]
  memberName: (publicIdentity: string) => string
}) {
  const now = useNow()
  const headingId = useId()
  const rows = countedRows(session, inventory).filter(row => row.itemId in session.totals)
  const labelFor = (itemId: string) => rows.find(row => row.itemId === itemId)?.label ?? 'Removed item'
  const moved = (session.movementWarnings ?? []).map(labelFor)
  const late = lateWorkText(lateWork(session))
  return (
    <section className="table-card count-summary count-finalized" aria-labelledby={headingId}>
      <div className="count-summary-head">
        <div>
          <small className="operational-label">Last finalized count</small>
          <h3 id={headingId}>{session.scope}</h3>
          <em className={`status-badge ${LIFECYCLE_TONE.RECONCILED}`}>{LIFECYCLE_LABEL.RECONCILED}</em>
          <p>
            Finalized{session.reconciledBy ? ` by ${memberName(session.reconciledBy)}` : ''}
            {session.reconciledAt ? ` · ${relativeTime(session.reconciledAt, now)}` : ''} · {plural(rows.length, 'size')} updated
          </p>
        </div>
      </div>
      {moved.length > 0 && (
        <div className="workflow-warning count-callout">
          <AlertTriangle />
          <div>
            <strong>Stock moved during this count — verify</strong>
            <p>Issues, returns or receipts happened while these were being counted: {moved.join(', ')}. Recheck those shelves.</p>
          </div>
        </div>
      )}
      {late && (
        <div className="workflow-warning count-callout">
          <History />
          <div>
            <strong>{late}</strong>
            <p>Arrived after the count was finalized. They are kept in history and did not change stock — start a new count if they matter.</p>
          </div>
        </div>
      )}
      {rows.length ? (
        <div className="count-table-wrap">
          <table className="count-table">
            <thead>
              <tr>
                <th scope="col">Item · size</th>
                <th scope="col">Before</th>
                <th scope="col">Counted</th>
                <th scope="col">On hand now</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.itemId}>
                  <th scope="row">{row.label}</th>
                  <td>{row.before ?? '—'}</td>
                  <td>{row.total}</td>
                  <td>{row.onHand}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="empty-state">
          <strong>No sizes were counted</strong>
          <span>This count was finalized without contributions, so no stock changed.</span>
        </p>
      )}
      <People participants={session.participants} memberName={memberName} />
    </section>
  )
}

/** Every finished count with its lifecycle label, newest first. */
export function CountHistory({ sessions, inventory, memberName, restore }: {
  sessions: CountSessionProjection[]
  inventory: InventoryProjection[]
  memberName: (publicIdentity: string) => string
  restore?: (sessionId: string, cancellationId: string) => Promise<void>
}) {
  const now = useNow()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const finished = sessions.filter(session => session.status === 'RECONCILED' || session.status === 'CANCELLED')
    .sort((a, b) => (b.reconciledAt ?? b.cancellation?.at ?? b.createdAt ?? '').localeCompare(a.reconciledAt ?? a.cancellation?.at ?? a.createdAt ?? ''))
  if (!finished.length) return null
  async function reopen(session: CountSessionProjection) {
    if (!restore || !session.cancellation || busy) return
    setBusy(true); setError('')
    try { await restore(session.sessionId, session.cancellation.eventId) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not restore the count. Sync and try again.') }
    finally { setBusy(false) }
  }
  return (
    <details className="table-card count-history" open={finished.some(entry => entry.status === 'CANCELLED')}>
      <summary>Earlier counts ({finished.length})</summary>
      <ul aria-label="Earlier counts">
        {finished.map(session => {
          const lifecycle = countLifecycle(session)
          const rows = countedRows(session, inventory).filter(row => Object.hasOwn(session.totals, row.itemId))
          return (
            <li key={session.sessionId}>
              <span>
                <b>{session.scope}</b>
                <small>{lifecycle === 'RECONCILED'
                  ? `Finalized${session.reconciledBy ? ` by ${memberName(session.reconciledBy)}` : ''} ${relativeTime(session.reconciledAt, now)}`
                  : session.cancellation ? `Cancelled by ${memberName(session.cancellation.by)} · ${new Date(session.cancellation.at).toLocaleString()} · ${session.cancellation.reason}` : 'Cancelled · no stock changed'}</small>
                {session.status === 'CANCELLED' && <details>
                  <summary>Review saved tallies ({plural(rows.length, 'size')})</summary>
                  {rows.length ? <dl>{rows.map(row => <div key={row.itemId}><dt>{row.label}</dt><dd>{row.total}</dd></div>)}</dl> : <p>No tallies are recorded on this device yet. Sync any phones used for counting.</p>}
                  {session.lateEventIds.length > 0 && <p>Restoring also includes saved contributions or corrections received after the count closed.</p>}
                </details>}
                {session.status === 'CANCELLED' && restore && session.cancellation && <button type="button" className="secondary-button" disabled={busy} onClick={() => void reopen(session)}>{workflowLabels.restoreCount}</button>}
              </span>
              <em className={`status-badge ${LIFECYCLE_TONE[lifecycle]}`}>{LIFECYCLE_LABEL[lifecycle]}</em>
            </li>
          )
        })}
      </ul>
      {error && <p role="alert">{error}</p>}
    </details>
  )
}

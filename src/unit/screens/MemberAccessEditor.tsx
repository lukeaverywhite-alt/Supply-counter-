import { useState } from 'react'
import { ROLE_PERMISSIONS } from '../../auth/authorization'
import { accessChoices, sameAccess } from '../../auth/memberAccess'
import type { AuthorityCredential } from '../../distributed/types'
import type { ArgusAppProjection } from '../../distributed/appIntegration'
import type { UnitRuntime } from '../runtime'
import { roleLabel } from './labels'
import './member-access.css'

type Props = {
  name: string
  credential: AuthorityCredential
  runtime: UnitRuntime
  close: () => void
  onSaved: (projection: ArgusAppProjection) => void
}

export function MemberAccessEditor({ name, credential, runtime, close, onSaved }: Props) {
  const [selected, setSelected] = useState(credential.permissions)
  const [staffTickets, setStaffTickets] = useState(!credential.staffTicketsDisabled)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const defaults = ROLE_PERMISSIONS[credential.role]

  const unchanged = sameAccess(selected, credential.permissions) && staffTickets === !credential.staffTicketsDisabled

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (saving || unchanged) return
    setSaving(true)
    setError('')
    try {
      onSaved(await runtime.changeMemberAccess(credential.subjectPublicIdentity, credential.credentialId, selected, !staffTickets))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Access could not be saved. Try again.')
    } finally { setSaving(false) }
  }

  return (
    <form className="member-access-editor" aria-label={`Access for ${name}`} onSubmit={save}>
      <h4>Access for {name}</h4>
      <p>Choose what {name} can do as {roleLabel(credential.role)}. Staff can read shared inventory, roster and calendar records.</p>
      {credential.role === 'INSTRUCTOR' && <fieldset disabled={saving}>
        <legend>Staff invitations</legend>
        <label><input type="checkbox" checked={staffTickets} onChange={event => setStaffTickets(event.target.checked)} />Invite Supply Officers and Supply Assistants</label>
        {!staffTickets && <small>Previously issued tickets stay valid until used, cancelled or expired.</small>}
      </fieldset>}
      {accessChoices.map(({ group, choices }) => (
        <fieldset key={group} disabled={saving}>
          <legend>{group}</legend>
          {choices.map(([permission, label]) => (
            <label key={permission}>
              <input type="checkbox" checked={selected.includes(permission)} onChange={event =>
                setSelected(event.target.checked ? [...selected, permission] : selected.filter(value => value !== permission))} />
              {label}
            </label>
          ))}
        </fieldset>
      ))}
      <button type="button" className="secondary-button" disabled={saving || (sameAccess(selected, defaults) && staffTickets)} onClick={() => { setSelected([...defaults]); setStaffTickets(true) }}>Use role defaults</button>
      {error && <p role="alert">{error}</p>}
      <div className="modal-actions">
        <button disabled={saving || unchanged}>{saving ? 'Saving…' : 'Save access'}</button>
        <button type="button" className="secondary-button" disabled={saving} onClick={close}>Cancel</button>
      </div>
    </form>
  )
}

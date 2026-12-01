import type { ArgusPermission, ArgusRole } from '../distributed/types'

export const accessChoices = [
  { group: 'Inventory', choices: [
    ['inventory.issue', 'Issue gear'], ['inventory.return', 'Accept returns'],
    ['inventory.count', 'Enter counts'], ['inventory.adjust', 'Adjust stock and reconcile counts'],
    ['inventory.create', 'Add items and sizes'],
  ] },
  { group: 'Cadets and events', choices: [
    ['cadets.manage', 'Manage the roster and cadet needs'], ['cadets.admit', 'Set up cadet phone access'],
    ['notices.send', 'Send cadet notices'], ['calendar.write', 'Edit events and tasks'],
    ['bundles.manage', 'Manage issue bundles'],
  ] },
  { group: 'Review', choices: [
    ['audit.read', 'View the activity log'], ['conflicts.resolve', 'Resolve conflicting changes'],
  ] },
] as const

const editable = new Set<ArgusPermission>(accessChoices.flatMap(group => group.choices.map(([permission]) => permission)))
export const canCustomizeRole = (role: ArgusRole) => ['INSTRUCTOR', 'SUPPLY_OFFICER', 'SUPPLY_ASSISTANT'].includes(role)

/** Staff share the unit ledger. Keep each role's shared read permissions and only delegate explicit actions. */
export function validMemberAccess(role: ArgusRole, permissions: readonly ArgusPermission[], defaults: readonly ArgusPermission[]) {
  if (!canCustomizeRole(role)) return false
  const fixed = defaults.filter(permission => !editable.has(permission))
  return fixed.every(permission => permissions.includes(permission)) &&
    permissions.every(permission => editable.has(permission) || fixed.includes(permission))
}

export function sameAccess(left: readonly ArgusPermission[], right: readonly ArgusPermission[]) {
  return left.length === right.length && left.every(permission => right.includes(permission))
}

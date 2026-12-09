import type { Panel, Tab } from '../../App'
import type { ArgusPermission } from '../../distributed/types'
import { workflowLabels as label } from './workflowLabels'

type Step = string | { text: string; requires: ArgusPermission | 'owner' | 'countOfficer' }
export type Topic = { title: string; steps: string[]; visit?: () => void }
export type GuideAccess = { can: (p: ArgusPermission) => boolean; owner: boolean; countOfficer: boolean }
export const gettingStarted: Topic = { title: 'Join or unlock your unit', steps: [
  'Open ARGUS the same way each time on this phone. For a home-screen icon, open the app in Safari and use Share → Add to Home Screen, or use the install option in Chrome.',
  'On a new phone, use the ticket issued for you. Scan or enter its code, follow the prompts to set a device passphrase, then tap Join unit once.',
  'If Finishing joining appears, bring the phone online and leave ARGUS open. If you close it, reopen the same app and unlock with your passphrase to resume.',
  'On an enrolled phone, unlock with your passphrase. Staff arrive at the unit dashboard. Cadets arrive at My gear. If access looks wrong, ask the Master to check your member record.',
] }
export const cadetHelp: Topic = { title: 'Use My gear and Notices', steps: [
  'Open My gear to see what Supply has issued to you, with the size and quantity of each item. Check what you still need before your next visit to Supply.',
  'After an issue, return or correction, tap Refresh while online. If a size or quantity looks wrong, give Supply the item, size and quantity you see so they can check the transaction.',
  'Open Notices for messages from the unit. Use Settings to manage notifications on this phone.',
] }
const sections: Record<Tab, Step[]> = {
  home: ['Read the dashboard alerts and readiness summary. Tap an alert to open the affected record.', 'Use the dashboard navigation for Calendar or Activity on phones where those sections are absent from the bottom bar.',
    { requires:'inventory.issue', text:'To issue gear, open Issue. Select the cadet and items or bundle, choose actual sizes and quantities, review the stock and missing items, then confirm.' },
    { requires:'inventory.return', text:'For a return, select the cadet and the property they are bringing back. Enter quantities and condition, then review. The condition determines whether a returned item goes back on the shelf.' }],
  inventory: ['Search the catalog for an item, open it and check its size rows. On hand is shelf stock. Issued is gear currently held by cadets.',
    'For Black Oxfords, choose Female or Male first. Female widths are N, M and W. Male widths are N, D and E. Record each shoe under its own size.',
    {requires:'inventory.create',text:'Use Add sizes inside a sized item to select the sizes the unit actually stocks. Adding a size creates a row so you can receive or count it.'},
    {requires:'inventory.adjust',text:'When a shipment arrives, receive stock against the exact item and size. Check the receipt in the item history before entering another one.'}],
  count: [`Tap ${label.syncCount} and check the open count’s name. If your unit already has a count underway, open that session.`,
    {requires:'inventory.count',text:`To begin a new count, name it, optionally assign categories, then tap ${label.startCount}. Choose the item and size and tally your shelf.`},
    {requires:'inventory.count',text:`Tap ${label.addTally} once when ready. The running tally on this phone is a draft until you submit it. Count each physical shelf once across the team.`},
    'Review the per-size totals before submitting for approval. A recorded zero means someone counted zero. An untouched size has no count.',
    {requires:'inventory.adjust',text:'Before finalizing, sync the contributing phones, review differences from stock and resolve late entries. Finalizing replaces on-hand quantities for the sizes counted.'},
    {requires:'countOfficer',text:`To resume a cancelled count, find its name under Earlier counts, review saved tallies and tap ${label.restoreCount}. Contributors can then check unsubmitted tallies on their own phones.`}],
  cadets: ['Find the cadet by their unit ID and open their record. Check current property and outstanding needs before issuing more gear.',
    {requires:'cadets.manage',text:'Edit the size card when measurements change. If the wrong size was recorded on an actual issue, use the property correction on that issued line and record why.'}],
  calendar: ['Open a supply event to review its date, attendees, bundles and preparation tasks.',
    {requires:'calendar.write',text:'Open the event to update its tasks or assignments. Mark a task complete after the work is done so other devices see the same status after sync.'}],
  activity: ['Find the entry by action, item, person and time. Compare its status with the inventory or count before making a correction.',
    'Queued means work is waiting to publish. Open Technical details for the event reference and delivery information. Related corrections link back to their originals.',
    {requires:'owner',text:`On this original or recovered Master device, choose ${label.undo} on an eligible event. Read the exact action, enter why it was wrong, then tap ${label.confirmUndo}. The original stays in Activity with a link to the undo. If later work depends on it, review those entries first.`}],
  more: ['Choose the tool you need in Command Center. The tools below match those available on this device.', 'In Settings, choose Light for maroon, scarlet, gold and white, Dark for the navy palette, or System to follow your phone. You can also adjust text size.'],
}
const panels: Record<NonNullable<Panel>, Step[]> = {
  'cadet-issue': sections.home, 'cadet-return': sections.home,
  members: ['Find the staff member and open their record to see their role and status.', {requires:'users.manageRoles',text:'Choose Edit access, review that person’s permissions, then Save access. Have them sync their phone to receive the change.'}],
  tickets: ['Choose the intended role, issue one ticket per person and give its QR or code to that person. Check the ticket status before issuing a replacement.'],
  notices: ['Review earlier notices to cadets.', {requires:'notices.send',text:'Choose the audience, write the notice and review it before sending. Cadets receive it when their phones sync.'}],
  wallet: ['Check whether this device has queued records or needs testnet funds. Bring it online, sync and check the queue again before re-entering any transaction.'],
  conflicts: ['Open the competing records and compare the item, size and quantities.', {requires:'conflicts.resolve',text:'Check the physical stock and choose the resolution that matches what happened. Sync other devices and check the resolved record.'}],
  bundles: ['Open a bundle to see the items and sizes it calls for.',{requires:'bundles.manage',text:'When editing, review the required and optional lines. Saving creates a new bundle version. Earlier issues retain the version used at the time.'}],
  import: ['Open the import tool and prepare the cadet IDs for the class. Review the proposed additions and resolve any flagged rows before confirming.'],
  rollover: ['Review the cadets and their current NS levels. Confirm the annual rollover only after checking who advances or graduates.'],
  export: ['Sync the unit first. Open the export tool and download the spreadsheet. Check that the inventory and cadet records reflect the work you meant to include.'],
  needed: ['Find the cadet’s outstanding item, size and remaining quantity. Check availability before issuing it.',{requires:'cadets.manage',text:'Review the reason before closing an outstanding requirement so the record explains why it is no longer needed.'}],
  diagnostics: ['Check data integrity and records that could not be applied. Use the event reference to find the affected change in Activity if you have audit access.'],
}
export function guideTopic(id: Tab | NonNullable<Panel>, title: string, access: GuideAccess, visit?: () => void): Topic {
  const list = id in sections ? sections[id as Tab] : panels[id as NonNullable<Panel>]
  const steps = list.flatMap(step => {
    if (typeof step === 'string') return [step]
    const allowed = step.requires === 'owner' || step.requires === 'countOfficer' ? access[step.requires] : access.can(step.requires)
    return allowed ? [step.text] : []
  })
  return { title, steps, visit }
}

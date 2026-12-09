import { expect, it } from 'vitest'
import { guideTopic } from './guide'
import { workflowLabels } from './workflowLabels'

it('updates instructions from action labels and the current owner and stock permissions', () => {
  const access = { owner: false, countOfficer: false, can: () => false }
  expect(guideTopic('activity', 'Activity', access).steps.join(' ')).not.toContain(workflowLabels.confirmUndo)
  expect(guideTopic('activity', 'Activity', {...access, owner:true}).steps.join(' ')).toContain(workflowLabels.confirmUndo)
  expect(guideTopic('count', 'Count', access).steps.join(' ')).not.toContain(workflowLabels.restoreCount)
  expect(guideTopic('members', 'Members & access', access).steps.join(' ')).not.toContain('Edit access')
  expect(guideTopic('members', 'Members & access', {...access, can: () => true}).steps.join(' ')).toContain('Edit access')
})

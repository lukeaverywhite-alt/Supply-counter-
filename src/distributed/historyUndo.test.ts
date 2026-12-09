import { describe, expect, it } from 'vitest'
import { AuthorizationService, ROLE_PERMISSIONS, issueCredential } from '../auth/authorization'
import { MockIdentityProvider } from '../identity/identity'
import { MemoryRepository } from '../storage/repository'
import { MockSyncProvider } from '../sync/mock'
import { ArgusReplica, unsignedEventJson } from './replica'

async function devices() {
  const root = new MockIdentityProvider('unit-authority')
  const owner = new MockIdentityProvider('founder')
  const delegate = new MockIdentityProvider('delegated-master')
  const auth = new AuthorizationService(await root.getPublicIdentity(), owner)
  for (const identity of [owner, delegate]) await auth.acceptCredential(await issueCredential(root, {
    subjectPublicIdentity: await identity.getPublicIdentity(), role: 'MASTER', permissions: [...ROLE_PERMISSIONS.MASTER], issuedAt: '2020-01-01T00:00:00Z',
  }))
  const open = async (own: boolean) => {
    const replica = new ArgusReplica(new MemoryRepository(), own ? owner : delegate, auth, new MockSyncProvider(), 'unit', own ? { authoritySigner: root } : {})
    await replica.initialize(['shoe', 'belt'].map(entityId => ({ entityId, name: entityId, onHand: 0, version: 1 })))
    replica.online = false
    return replica
  }
  return { a: await open(true), b: await open(false), delegate }
}
describe('original Master history undo', () => {
  it('undoes one selected receipt, preserves unrelated later stock and all signed events, including after reversed duplicate delivery', async () => {
    const { a, b, delegate } = await devices()
    const received = await a.receiveStock('shoe', 6)
    await a.receiveStock('belt', 3)
    await expect(a.undoEvent(received.eventId, '  ')).rejects.toThrow(/reason/)
    const undo = await a.undoEvent(received.eventId, 'Duplicate receipt')
    await expect(a.undoEvent(received.eventId, 'Again')).rejects.toThrow(/already undone/)
    const records = (await a.snapshot()).events.map(row => row.event).reverse()
    await b.receiveMany([...records, ...records])
    for (const replica of [a,b]) {
      expect((await replica.snapshot()).inventory.map(v => v.onHand)).toEqual([0,3])
      expect((await replica.snapshot()).events).toHaveLength(3)
    }
    await expect(b.undoEvent(received.eventId, 'I am also a Master')).rejects.toThrow(/original or recovered/)
    const fake = { ...undo, eventId: 'different', actorPublicIdentity: await delegate.getPublicIdentity() }
    fake.signature = await delegate.sign(unsignedEventJson(fake))
    await expect(a.receive(fake)).rejects.toThrow(/owner/)
  })
  it('reverses a multi-size issue as one operation, including the cadet’s holdings and missing lines', async () => {
    const {a} = await devices()
    await a.receiveStock('shoe',4)
    await a.receiveStock('belt',2)
    await a.createCadet({gender:'Female', nsLevel:'NS1',status:'ACTIVE'})
    const cadetId = (await a.snapshot()).cadets[0].cadetId
    const issue = await a.issueTransaction({transactionId:'issue-kit',cadetId,lines:[
      {lineId:'s',itemId:'shoe',quantity:2},{lineId:'b',itemId:'belt',quantity:1},
    ],missingLines:[{lineId:'m',label:'Shirt',quantity:1,required:true}]})
    await a.undoEvent(issue.eventId,'Kit was set aside before pickup')
    const state = await a.snapshot()
    expect(state.inventory.map(i=>[i.onHand,i.issued])).toEqual([[4,0],[2,0]])
    expect(state.cadets[0].currentProperty).toEqual([])
    expect(state.stillNeeded).toEqual([])
    expect(state.transactions).toEqual([])
    expect(state.events.find(r=>r.event.eventId===issue.eventId)).toBeDefined()
  })

  it('removes one open tally while retaining later contributions for the same size and real zeroes for another size', async () => {
    const {a,b} = await devices()
    await a.createCountSession({sessionId:'ami',scope:'AMI'})
    const first = await a.contributeCount('ami',{itemId:'shoe'},4)
    await a.contributeCount('ami',{itemId:'shoe'},3)
    await a.contributeCount('ami',{itemId:'belt'},0)
    await a.undoEvent(first.eventId,'This shelf was entered twice')
    await b.receiveMany((await a.snapshot()).events.map(r=>r.event).reverse())
    for (const replica of [a,b]) expect((await replica.snapshot()).countSessions[0].totals).toEqual({shoe:3,belt:0})
  })

  it('protects a later transaction on the same size and can undo finalization with its shared tallies intact', async () => {
    const {a} = await devices()
    const receipt = await a.receiveStock('shoe', 7)
    await a.issue('shoe', 2)
    await expect(a.undoEvent(receipt.eventId, 'Duplicate')).rejects.toThrow(/Later work/)
    await a.createCountSession({ sessionId:'ami', scope:'AMI' })
    await a.contributeCount('ami', {itemId:'shoe'}, 10)
    const final = await a.finalizeCountSession('ami')
    await a.undoEvent(final.eventId, 'A shelf still needs counting')
    expect((await a.snapshot()).countSessions[0]).toMatchObject({status:'ACTIVE', totals:{shoe:10}})
    expect((await a.snapshot()).inventory[0]).toMatchObject({onHand:5,issued:2})
    const stop = await a.cancelCountSession('ami', 'Wrong session')
    await a.undoEvent(stop.eventId, 'Resume AMI')
    expect((await a.snapshot()).countSessions[0]).toMatchObject({status:'ACTIVE', totals:{shoe:10}})
  })
})

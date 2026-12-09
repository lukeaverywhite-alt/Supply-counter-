import { Tutorial } from '../../features/tutorial/Tutorial'
import { gettingStarted } from '../../features/tutorial/guide'
import { useCallback, useEffect, useRef, useState } from 'react'
import { CadetApp } from '../../cadet/CadetApp'
import { UnitRuntime, type UnitRuntimeOptions } from '../runtime'
import { TicketCodeError } from '../../identity/ticketCode'
import { readCadetTicket, redeemCadetTicket, resumeCadetRedemption, type OpenedCadetTicket } from '../cadetTicket'
import { TicketRefusal, readTicket, redeemTicket, resumeTicketRedemption, type OpenedTicket } from '../ticketRedemption'
import { ticketCodeFromQrImage } from '../ticketQr'
import { CADET_VAULT_STORAGE_KEY, DEVICE_VAULT_STORAGE_KEY, createJoiningDevice, createMasterDevice, forgetDevice, forgetRedemption, sealRedemption, loadCadetVault, loadDeviceVault, readCadetRedemption, readRedemption, restoreFromRecoveryFile, unlockCadetDevice, unlockDevice, validatePassphrase, type CadetVaultRecord, type DeviceVaultRecord, type UnlockedCadetDevice, type UnlockedDevice } from '../vault'
import type { ChainApi } from '../../chain/types'
import { plainChainError, roleLabel } from './labels'
import './unit-gate.css'

type Step = { kind: 'welcome' } | { kind: 'create' } | { kind: 'ticket'; device?: UnlockedDevice } | { kind: 'restore' } | { kind: 'unlock'; record: DeviceVaultRecord } | { kind: 'pending'; device: UnlockedDevice } | { kind: 'opening' } | { kind: 'ready'; runtime: UnitRuntime } | { kind: 'cadetPending'; device: UnlockedCadetDevice } | { kind: 'cadetUnlock'; record: CadetVaultRecord } | { kind: 'cadet'; device: UnlockedCadetDevice }

/** What a typed or scanned ticket code turned out to be: a person's ticket for the unit, or a cadet's ticket for their own gear. */
type GateTicket = OpenedTicket | OpenedCadetTicket
const isCadetTicket = (ticket: GateTicket): ticket is OpenedCadetTicket => 'cadetId' in ticket

export type UnitGateProps = {
  children: (runtime: UnitRuntime, lock: () => void) => React.ReactNode
  /** Tests inject a fake chain and in-memory stores; the app uses WhatsOnChain testnet and IndexedDB. */
  runtimeOptions?: UnitRuntimeOptions
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
}

/**
 * Everything before the main app: create a unit (first device = Master), join one with a ticket (any
 * other person), unlock an existing device, and finish a ticket the network has not yet answered.
 * Each device creates its own keys and wallet here; nothing secret is ever copied between devices.
 */
export function UnitGate({ children, runtimeOptions, storage = localStorage }: UnitGateProps) {
  const [step, setStep] = useState<Step>(() => {
    const record = loadDeviceVault(storage); if (record) return { kind: 'unlock', record }
    const cadetRecord = loadCadetVault(storage); return cadetRecord ? { kind: 'cadetUnlock', record: cadetRecord } : { kind: 'welcome' }
  })
  const [error, setError] = useState('')
  const open = async (device: UnlockedDevice) => {
    if (device.record.role === 'PENDING' || !device.record.unit) {
      setStep({ kind: await readRedemption(device) ? 'pending' : 'ticket', device })
      return
    }
    setStep({ kind: 'opening' })
    try {
      const runtime = await UnitRuntime.open(device, { ...runtimeOptions, storage: runtimeOptions?.storage ?? storage })
      runtime.start()
      setStep({ kind: 'ready', runtime })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'A.R.G.U.S. could not open this unit.')
      setStep({ kind: 'unlock', record: device.record })
    }
  }
  useEffect(() => () => { if (step.kind === 'ready') step.runtime.stop() }, [step])
  const lock = () => {
    if (step.kind === 'ready') step.runtime.stop()
    setError('')
    const staff = loadDeviceVault(storage), cadet = loadCadetVault(storage)
    setStep(staff ? { kind: 'unlock', record: staff } : cadet ? { kind: 'cadetUnlock', record: cadet } : { kind: 'welcome' })
  }

  if (step.kind === 'ready') return <>{children(step.runtime, lock)}</>
  if (step.kind === 'cadet') return <CadetApp device={step.device} storage={storage} {...(runtimeOptions?.api ? { api: runtimeOptions.api } : {})} onLeave={async () => { await forgetDevice(storage); setError(''); setStep({ kind: 'welcome' }) }} />
  if (step.kind === 'opening') return <main className="loading-state unit-gate" aria-live="polite"><GateBanner /><div className="modal"><h2>Opening your unit…</h2><p>Decrypting this device&apos;s copy and checking BSV testnet for everyone&apos;s latest work.</p></div></main>
  const openOptions = { ...runtimeOptions, storage: runtimeOptions?.storage ?? storage }
  const readOptions = runtimeOptions?.api ? { api: runtimeOptions.api } : {}
  /** Redeems an opened ticket on `device` (a fresh one is made when none is given): in and open when the network accepts it, waiting when it has not answered. */
  const joinWith = async (opened: OpenedTicket, passphrase: string, existing?: UnlockedDevice) => {
    const device = existing ?? await createJoiningDevice({ passphrase, displayName: opened.displayName, joining: { ticketId: opened.ticketId, code: opened.code } }, storage)
    if (existing) await sealRedemption(existing, { ticketId: opened.ticketId, code: opened.code }, storage)
    try {
      const result = await redeemTicket(device, opened, openOptions)
      if (result.status === 'PENDING') setStep({ kind: 'pending', device: result.device }); else await open(result.device)
    } catch (cause) {
      const saved = await readRedemption(device)
      if (cause instanceof TicketRefusal && cause.endsRegistration(Boolean(saved?.txid))) {
        forgetRedemption(device, storage)
      } else if (saved) {
        setError(pendingProblem(cause))
        setStep({ kind: 'pending', device })
        return
      }
      if (!existing) storage.removeItem(DEVICE_VAULT_STORAGE_KEY)
      throw cause
    }
  }
  /** An interrupted cadet registration resumes from the same encrypted record after unlock. */
  const joinCadet = async (opened: OpenedCadetTicket, passphrase: string) => {
    try {
      const result = await redeemCadetTicket(opened, { passphrase }, { ...readOptions, storage })
      setStep(result.status === 'ACTIVE' ? { kind: 'cadet', device: result.device } : { kind: 'cadetPending', device: result.device })
    } catch (cause) {
      const record = loadCadetVault(storage)
      if (!record?.secrets.redeeming) throw cause
      const device = await unlockCadetDevice(record, passphrase)
      setError(pendingProblem(cause))
      setStep({ kind: 'cadetPending', device })
    }
  }
  if (step.kind === 'welcome') return <Welcome choose={kind => { setError(''); setStep({ kind }) }} />
  if (step.kind === 'restore') return <Restore back={() => setStep({ kind: 'welcome' })} submit={async input => open(await restoreFromRecoveryFile(input, storage))} />
  if (step.kind === 'create') return <CreateUnit back={() => setStep({ kind: 'welcome' })} submit={async input => open(await createMasterDevice({ passphrase: input.passphrase, displayName: input.displayName, unitName: input.unitName }, storage))} />
  if (step.kind === 'ticket') {
    if (step.device) {
      const device = step.device
      return <TicketEntry newDevice={false} initialError={error} back={lock} backLabel="Lock" check={code => readTicket(code, readOptions)} join={opened => joinWith(opened, '', device)} />
    }
    return <TicketEntry newDevice initialError={error} back={() => setStep({ kind: 'welcome' })} check={checkTicket(readOptions)} join={(opened, passphrase) => isCadetTicket(opened) ? joinCadet(opened, passphrase) : joinWith(opened, passphrase)} />
  }
  if (step.kind === 'pending') return <Pending walletAddress={step.device.record.walletAddress} initialError={error} lock={lock} resume={async () => {
    try {
      const result = await resumeTicketRedemption(step.device, openOptions)
      if (result?.status === 'ACTIVE') { setError(''); await open(result.device); return }
      if (result) return
    } catch (cause) {
      if (await readRedemption(step.device)) throw cause
      setError(ticketProblem(cause, 'Choose another ticket.'))
    }
    setStep({ kind: 'ticket', device: step.device })
  }} />
  if (step.kind === 'cadetPending') return <Pending initialError={error} lock={lock} resume={async () => {
    try {
      const result = await resumeCadetRedemption(step.device, { ...readOptions, storage })
      if (result?.status === 'ACTIVE') { setError(''); setStep({ kind: 'cadet', device: result.device }); return }
      if (result) return
    } catch (cause) {
      if (await readCadetRedemption(step.device)) throw cause
      setError(ticketProblem(cause, 'Choose another ticket.'))
    }
    storage.removeItem(CADET_VAULT_STORAGE_KEY)
    setStep({ kind: 'ticket' })
  }} />
  if (step.kind === 'cadetUnlock') return <Unlock record={step.record} initialError={error} unlock={async passphrase => {
    setError('')
    const device = await unlockCadetDevice(step.record, passphrase)
    if (device.cadet) { setStep({ kind: 'cadet', device }); return }
    if (await readCadetRedemption(device)) { setStep({ kind: 'cadetPending', device }); return }
    storage.removeItem(CADET_VAULT_STORAGE_KEY)
    setStep({ kind: 'ticket' })
  }} reset={() => { void forgetDevice(storage).then(() => setStep({ kind: 'welcome' })) }} />
  return <Unlock record={step.record} initialError={error} unlock={async passphrase => { setError(''); await open(await unlockDevice(step.record, passphrase)) }} reset={() => { void forgetDevice(storage).then(() => setStep({ kind: 'welcome' })) }} />
}

/** Spec §30: every screen of a testnet build says so, including the ones before sign-in. */
function GateBanner() {
  return <div className="environment-banner testnet unit-gate-banner" role="note"><strong>BSV TESTNET</strong><span>Development Environment · No Production Transactions</span></div>
}

function Welcome({ choose }: { choose: (kind: 'create' | 'ticket' | 'restore') => void }) {
  return (
    <main className="loading-state unit-gate" aria-live="polite">
      <GateBanner />
      <div className="modal">
        <p className="eyebrow">A.R.G.U.S. · BSV TESTNET</p>
        <h2>Set up this device</h2>
        <Tutorial topics={[gettingStarted]} />
        <p>Everyone in your unit uses their own device and their own key. Supply data is shared by writing encrypted records to the BSV testnet blockchain — there is no server and no shared password.</p>
        <div className="unit-gate-choices">
          <button className="primary-button" onClick={() => choose('ticket')}>I have a ticket<small>From your Master or Instructor: scan it or type it</small></button>
          <button className="secondary-button" onClick={() => choose('create')}>Create a new unit<small>Only the first person, who becomes the unit&apos;s Master</small></button>
          <button className="secondary-button" onClick={() => choose('restore')}>Restore Master from a recovery file<small>The Master&apos;s device was lost or its passphrase forgotten</small></button>
        </div>
      </div>
    </main>
  )
}

function CreateUnit({ back, submit }: { back: () => void; submit: (input: { unitName: string; displayName: string; passphrase: string }) => Promise<void> }) {
  const [unitName, setUnitName] = useState(''), [displayName, setDisplayName] = useState(''), [passphrase, setPassphrase] = useState(''), [confirm, setConfirm] = useState('')
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (passphrase !== confirm) { setError('The passphrases do not match.'); return }
    setBusy(true); setError('')
    try { await submit({ unitName, displayName, passphrase }) } catch (cause) { setError(cause instanceof Error ? cause.message : 'This device could not be set up.'); setBusy(false) }
  }
  return (
    <main className="loading-state unit-gate" aria-live="polite">
      <GateBanner />
      <form className="modal" aria-label="Create a new unit" onSubmit={onSubmit}>
        <h2>Create a new unit</h2>
        <p>This device becomes the unit&apos;s <strong>Master</strong>: it holds the unit authority key that makes tickets for new people and the key that encrypts the unit&apos;s records. Keep this device and its passphrase safe.</p>
        <label className="field">UNIT NAME<input aria-label="Unit name" value={unitName} onChange={event => setUnitName(event.target.value)} maxLength={80} required placeholder="e.g. Bethel NJROTC" /></label>
        <label className="field">YOUR NAME OR CALL SIGN<input aria-label="Your name" value={displayName} onChange={event => setDisplayName(event.target.value)} maxLength={60} required autoComplete="nickname" /><small>Shown to the rest of the unit (stored encrypted).</small></label>
        <label className="field">PASSPHRASE<input type="password" aria-label="Passphrase" value={passphrase} onChange={event => setPassphrase(event.target.value)} minLength={12} required autoComplete="new-password" /><small>At least 12 characters with a letter and a number. It cannot be recovered.</small></label>
        <label className="field">CONFIRM PASSPHRASE<input type="password" aria-label="Confirm passphrase" value={confirm} onChange={event => setConfirm(event.target.value)} minLength={12} required autoComplete="new-password" /></label>
        {error && <div className="workflow-error" role="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" onClick={back} disabled={busy}>Back</button>
          <button className="primary-button" type="submit" disabled={busy}>{busy ? 'Creating keys…' : 'Create unit'}</button>
        </div>
      </form>
    </main>
  )
}

function Unlock({ record, unlock, reset, initialError }: { record: DeviceVaultRecord | CadetVaultRecord; unlock: (passphrase: string) => Promise<void>; reset: () => void; initialError: string }) {
  const [passphrase, setPassphrase] = useState(''), [error, setError] = useState(initialError), [busy, setBusy] = useState(false), [resetting, setResetting] = useState(false), [confirmReset, setConfirmReset] = useState('')
  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError('')
    try { await unlock(passphrase) } catch (cause) { setError(cause instanceof Error ? cause.message : 'This device could not be unlocked.'); setBusy(false) }
  }
  return (
    <main className="loading-state unit-gate" aria-live="polite">
      <GateBanner />
      <form className="modal" aria-label="Unlock A.R.G.U.S." onSubmit={onSubmit}>
        <p className="eyebrow">{'unit' in record && record.unit ? record.unit.unitName.toUpperCase() : 'JOINING WITH A TICKET'}</p>
        <h2>Unlock A.R.G.U.S.</h2>
        <p>{'displayName' in record ? `Welcome back, ${record.displayName}. ` : ''}Enter this device&apos;s passphrase.</p>
        <label className="field">PASSPHRASE<input type="password" aria-label="Passphrase" value={passphrase} onChange={event => setPassphrase(event.target.value)} required autoFocus autoComplete="current-password" /></label>
        {error && <div className="workflow-error" role="alert">{error}</div>}
        <div className="modal-actions"><button className="primary-button" type="submit" disabled={busy}>{busy ? 'Unlocking…' : 'Unlock'}</button></div>
        <details className="unit-gate-reset" open={resetting} onToggle={event => setResetting((event.target as HTMLDetailsElement).open)}>
          <summary>Forgot the passphrase?</summary>
          <p>The passphrase cannot be recovered. You can erase this device and join the unit again with a new ticket from your Master or Instructor; everything shared returns from the chain. Anything this device had not yet published is lost.</p>
          <label className="field">TYPE ERASE TO CONFIRM<input aria-label="Type ERASE to confirm" value={confirmReset} onChange={event => setConfirmReset(event.target.value)} /></label>
          <button type="button" disabled={confirmReset !== 'ERASE'} onClick={reset}>Erase this device</button>
        </details>
      </form>
    </main>
  )
}

/**
 * Reads a code as a person's ticket first and, when that finds only a damaged or absent ticket, as a cadet's. A refusal the cadet
 * reading gives in words (used, cancelled, expired) wins over the staff reading's "damaged": the code was a cadet's, and was spent.
 */
const checkTicket = (options: { api?: ChainApi }) => async (code: string): Promise<GateTicket> => {
  try { return await readTicket(code, options) } catch (staffProblem) {
    if (!(staffProblem instanceof TicketRefusal) || (staffProblem.reason !== 'DAMAGED' && staffProblem.reason !== 'NOT_ON_NETWORK')) throw staffProblem
    try { return await readCadetTicket(code, options) } catch (cadetProblem) {
      if (cadetProblem instanceof TicketRefusal && cadetProblem.reason !== 'DAMAGED' && cadetProblem.reason !== 'NOT_ON_NETWORK') throw cadetProblem
      throw staffProblem
    }
  }
}

/** Words for a ticket that cannot be used (the code reader's and the ticket checker's own sentences); a lost connection in plain words; anything else as it was said. */
function ticketProblem(cause: unknown, fallback: string) {
  if (!(cause instanceof Error)) return fallback
  if (cause instanceof TicketRefusal || cause instanceof TicketCodeError) return cause.message
  return /could not reach|failed to fetch|network|timed? ?out|offline/i.test(cause.message) ? `${plainChainError(cause.message)} Try again.` : cause.message
}

/**
 * Scan or type a ticket, see who it is for, and join. `newDevice`: this device has no keys yet, so it also asks for a passphrase
 * and makes its keys only once the ticket has been checked and is about to be used.
 */
function TicketEntry<T extends GateTicket>({ newDevice, back, backLabel = 'Back', initialError = '', check, join }: { newDevice: boolean; back: () => void; backLabel?: string; initialError?: string; check: (code: string) => Promise<T>; join: (opened: T, passphrase: string) => Promise<void> }) {
  const [code, setCode] = useState(''), [opened, setOpened] = useState<T>(), [passphrase, setPassphrase] = useState(''), [confirm, setConfirm] = useState(''), [error, setError] = useState(initialError), [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const checkCode = async (file?: File) => {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true); setError(''); setOpened(undefined)
    try {
      const text = file ? await ticketCodeFromQrImage(file) : code
      if (file) setCode(text)
      setOpened(await check(text))
    } catch (cause) { setError(ticketProblem(cause, 'This ticket could not be checked.')) }
    finally { inFlight.current = false; setBusy(false) }
  }
  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (inFlight.current) return
    if (!opened) { await checkCode(); return }
    if (newDevice && passphrase !== confirm) { setError('The passphrases do not match.'); return }
    if (newDevice) {
      try { validatePassphrase(passphrase) } catch (cause) { setError(ticketProblem(cause, 'Choose a new passphrase.')); return }
    }
    inFlight.current = true
    setBusy(true); setError('')
    try { await join(opened, passphrase) } catch (cause) {
      setError(ticketProblem(cause, 'This ticket could not be used.'))
      if (cause instanceof TicketRefusal) setOpened(undefined)
    } finally { inFlight.current = false; setBusy(false) }
  }
  return (
    <main className="loading-state unit-gate" aria-live="polite">
      <GateBanner />
      <form className="modal" aria-label="I have a ticket" onSubmit={onSubmit}>
        <h2>I have a ticket</h2>
        <p>Your Master or Instructor made you a ticket. Scan its QR, or type its code (capitals, spaces and dashes do not matter). It works once.</p>
        <label className="field">TICKET CODE<input aria-label="Ticket code" disabled={busy} value={code} onChange={event => { setCode(event.target.value); setOpened(undefined); setError('') }} autoComplete="off" autoCapitalize="characters" spellCheck={false} required placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX" /></label>
        <label className="field">OR A PICTURE OF ITS QR<input type="file" accept="image/*" capture="environment" aria-label="Ticket QR image" disabled={busy} onChange={event => { const file = event.target.files?.[0]; if (file) void checkCode(file); event.target.value = '' }} /><small>Your phone may offer its camera or photo library. The picture never leaves this device.</small></label>
        {opened && isCadetTicket(opened) && (
          <div className="validation" role="status">
            <strong>Cadet ticket for {opened.displayName}</strong>
            <p>{opened.unitName}. Good until {new Date(opened.expiresAt).toLocaleDateString()}.</p>
          </div>
        )}
        {opened && !isCadetTicket(opened) && (
          <div className="validation" role="status">
            <strong>Ticket for {opened.displayName}</strong>
            <p>{roleLabel(opened.role)} · {opened.unitName} · made by {opened.issuerDisplayName}. Good until {new Date(opened.expiresAt).toLocaleDateString()}.</p>
          </div>
        )}
        {opened && newDevice && (
          <>
            <label className="field">PASSPHRASE<input type="password" aria-label="Passphrase" value={passphrase} onChange={event => setPassphrase(event.target.value)} minLength={12} required autoComplete="new-password" /><small>At least 12 characters with a letter and a number. It cannot be recovered.</small></label>
            <label className="field">CONFIRM PASSPHRASE<input type="password" aria-label="Confirm passphrase" value={confirm} onChange={event => setConfirm(event.target.value)} minLength={12} required autoComplete="new-password" /></label>
          </>
        )}
        {error && <div className="workflow-error" role="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" onClick={back} disabled={busy}>{backLabel}</button>
          <button className="primary-button" type="submit" disabled={busy || !code.trim()}>{busy ? 'Working…' : opened ? 'Join unit' : 'Check ticket'}</button>
        </div>
      </form>
    </main>
  )
}

function pendingProblem(cause: unknown) {
  if (cause instanceof TicketRefusal && cause.reason === 'NOT_ON_NETWORK') {
    return 'The network has not shown the unit’s ticket record yet. ARGUS will check again automatically.'
  }
  return ticketProblem(cause, 'The registration could not be confirmed yet.')
}

/** Only one retry may touch this device's saved redemption at a time, including on mobile foreground/reconnect. */
function Pending({ initialError, resume, lock, walletAddress }: { walletAddress?: string; initialError: string; resume: () => Promise<void>; lock: () => void }) {
  const [error, setError] = useState(initialError), [busy, setBusy] = useState(false), [again, setAgain] = useState(false)
  const running = useRef(false)
  const retry = useCallback(async () => {
    if (running.current) return
    running.current = true
    setBusy(true); setError(''); setAgain(false)
    try { await resume(); setAgain(true) } catch (cause) {
      setError(pendingProblem(cause))
    } finally { running.current = false; setBusy(false) }
  }, [resume])

  useEffect(() => {
    const check = () => { if (!document.hidden && navigator.onLine !== false) void retry() }
    const soon = window.setTimeout(check, 2_000)
    const interval = window.setInterval(check, 20_000)
    window.addEventListener('online', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearTimeout(soon); window.clearInterval(interval)
      window.removeEventListener('online', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [retry])

  return <main className="loading-state unit-gate" aria-live="polite">
    <GateBanner />
    <div className="modal">
      <h2>Finishing joining</h2>
      <p>Your ticket is saved on this device. ARGUS will open your account when the network confirms your registration. If you close the app, unlock it here to continue.</p>
      {again && <div className="validation" role="status">Waiting for confirmation. ARGUS will check again automatically.</div>}
      {error && <div className="workflow-error" role="alert">{error}</div>}
      <div className="modal-actions">
        <button type="button" onClick={lock} disabled={busy}>Lock</button>
        <button className="primary-button" type="button" disabled={busy} onClick={() => void retry()}>{busy ? 'Trying…' : 'Try again'}</button>
      </div>
      {walletAddress && <p className="safe-note">This device&apos;s testnet wallet: <code>{walletAddress}</code></p>}
    </div>
  </main>
}

function Restore({ back, submit }: { back: () => void; submit: (input: { fileText: string; recoveryPassphrase: string; passphrase: string; displayName: string }) => Promise<void> }) {
  const [fileText, setFileText] = useState(''), [recoveryPassphrase, setRecoveryPassphrase] = useState(''), [displayName, setDisplayName] = useState(''), [passphrase, setPassphrase] = useState(''), [confirm, setConfirm] = useState('')
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const readFile = async (file: File | undefined) => { if (file) setFileText((await file.text()).trim()) }
  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (passphrase !== confirm) { setError('The new passphrases do not match.'); return }
    setBusy(true); setError('')
    try { await submit({ fileText, recoveryPassphrase, passphrase, displayName }) } catch (cause) { setError(cause instanceof Error ? cause.message : 'The unit could not be restored.'); setBusy(false) }
  }
  return (
    <main className="loading-state unit-gate" aria-live="polite">
      <GateBanner />
      <form className="modal" aria-label="Restore Master from a recovery file" onSubmit={onSubmit}>
        <h2>Restore Master from a recovery file</h2>
        <p>This device gets its own new keys and takes the Master role back. Afterwards, open <strong>Members &amp; access</strong> and remove the lost device.</p>
        <label className="field">RECOVERY FILE<input type="file" accept=".txt,text/plain" aria-label="Recovery file" onChange={event => void readFile(event.target.files?.[0])} /><textarea aria-label="Recovery file text" rows={3} value={fileText} onChange={event => setFileText(event.target.value)} placeholder="…or paste the file's contents (starts with ARGUS-RECOVERY-1:)" required /></label>
        <label className="field">RECOVERY PASSPHRASE<input type="password" aria-label="Recovery passphrase" value={recoveryPassphrase} onChange={event => setRecoveryPassphrase(event.target.value)} required autoComplete="off" /></label>
        <label className="field">YOUR NAME OR CALL SIGN<input aria-label="Your name" value={displayName} onChange={event => setDisplayName(event.target.value)} maxLength={60} required autoComplete="nickname" /></label>
        <label className="field">NEW PASSPHRASE FOR THIS DEVICE<input type="password" aria-label="Passphrase" value={passphrase} onChange={event => setPassphrase(event.target.value)} minLength={12} required autoComplete="new-password" /><small>At least 12 characters with a letter and a number. It cannot be recovered.</small></label>
        <label className="field">CONFIRM PASSPHRASE<input type="password" aria-label="Confirm passphrase" value={confirm} onChange={event => setConfirm(event.target.value)} minLength={12} required autoComplete="new-password" /></label>
        {error && <div className="workflow-error" role="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" onClick={back} disabled={busy}>Back</button>
          <button className="primary-button" type="submit" disabled={busy}>{busy ? 'Restoring…' : 'Restore Master'}</button>
        </div>
      </form>
    </main>
  )
}

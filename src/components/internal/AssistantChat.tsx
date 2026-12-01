'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { CHAT_HISTORY_CHARS, CHAT_HISTORY_LIMIT, type ChatPart, type ChatRequest } from '@/lib/assistant-chat'
import { assistantFailure, AssistantError, sendChat, type AssistantFailure } from '@/lib/assistant-client'
import { highlight, highlightNames, type HighlightName } from '@/lib/assistant-highlight'
import { formatCents } from '@/lib/cashout'
import { SessionChangedError } from '@/lib/internal-tools/manager-session'
import { StoreAuthError } from '@/lib/schedule-store'
import { dateForDay, formatRoleLabel, formatTimeRange, PERIODS, SCHEDULE_STRATEGIES, type Employee, type ScheduleAssignment, type ShiftPeriod, type StaffingSlot } from '@/lib/scheduler'
import { answerShift, asksForShift, AssistantStepProblem, prepareAssistantOps, type AssistantIntent, type AssistantOp, type AssistantQuestion, type BuildRequest } from '@/lib/scheduler/assistant'
import type { BuildReason } from '@/lib/scheduler/make'
import { planningDate, planningWeek } from '../scheduler/planning-format'
import RoleBadge from '../scheduler/RoleBadge'
import AssistantBuild, { type BuiltPart } from './AssistantBuild'
import { useScheduleSources, type ScheduleSource } from './AssistantSchedule'
import { useInternalLanguage } from './InternalLanguage'
import { Tip } from './ui/Tip'
import useChatWindow from './useChatWindow'
import styles from './assistant-chat.module.css'

/** The draft as it was when a message was sent, so older messages keep their own names, colors and hours. */
type Sent = Pick<ScheduleSource, 'station' | 'stationName' | 'weekStart' | 'draftKey' | 'colors'> & {
  employees: readonly Employee[]; slots: readonly StaffingSlot[]; assignments: readonly ScheduleAssignment[]
}
/** The Worker's build requests become previews before they're shown. */
type Part = Exclude<ChatPart, { kind: 'build' }> | BuiltPart
type Message =
  | { id: number; from: 'manager'; text: string; sent: Sent | null }
  | { id: number; from: 'assistant'; parts: Part[]; sent: Sent | null; applied: readonly number[] }
/** One item inside a translated sentence, shown with its color or weight and also usable as plain text. */
type Piece = { name: string; id?: string } | { slotId: string } | { date: string } | { label: string }

const localToday = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}
function snapshot(source: ScheduleSource | undefined): Sent | null {
  if (!source) return null
  const { station, stationName, weekStart, draftKey, colors, input: { employees, slots, assignments } } = source
  return { station, stationName, weekStart, draftKey, colors: new Map(colors), employees, slots, assignments }
}
/** Names, positions and spots only. Availability and other staff details stay in the browser. */
function draftFor(sent: Sent | null): ChatRequest['draft'] {
  return sent && {
    weekStart: sent.weekStart,
    employees: sent.employees.map(({ id, name, roles, active }) => ({ id, name, roles, active })),
    slots: sent.slots.flatMap(({ id, day, period, role, label, start, end, required, date }) => date ? [{ id, day, period, role, label, start, end, required, date }] : []),
    assignments: sent.assignments.filter(a => a.employeeId).map(({ slotId, employeeId, locked }) => ({ slotId, employeeId, ...(locked ? { locked } : {}) })),
  }
}

/** One chat for the schedule and cash. It lives in memory only: the shell remounts it when the session changes. */
export default function AssistantChat({ token, onDenied }: { token: string; onDenied: () => void }) {
  const { t, locale } = useInternalLanguage()
  const router = useRouter()
  const { sources, latest } = useScheduleSources()
  // A preview starts after a wait, so it needs the schedule as it is by then.
  const currentSources = useRef(sources)
  currentSources.current = sources
  const choices = useRef<HTMLDetailsElement>(null)
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<Message[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<AssistantFailure | null>(null)
  const [unread, setUnread] = useState(false)
  const chatWindow = useChatWindow(open)
  const bulb = useRef<HTMLButtonElement>(null), input = useRef<HTMLInputElement>(null), log = useRef<HTMLDivElement>(null)
  const openRef = useRef(open)
  openRef.current = open
  // New chat moves this on, so an answer still on its way is dropped.
  const run = useRef(0), nextId = useRef(0), scroll = useRef(0), wasOpen = useRef(false)
  useEffect(() => () => { run.current++ }, [])

  useLayoutEffect(() => {
    if (open) {
      if (log.current) log.current.scrollTop = scroll.current
      input.current?.focus({ preventScroll: true })
    } else if (wasOpen.current) bulb.current?.focus({ preventScroll: true })
    wasOpen.current = open
  }, [open])
  // A new message or answer is scrolled into view. Reopening keeps the previous place.
  const count = messages.length
  useLayoutEffect(() => {
    if (!count) return
    if (log.current) log.current.scrollTop = log.current.scrollHeight
    scroll.current = log.current ? log.current.scrollTop : Number.MAX_SAFE_INTEGER
  }, [count, busy, failure])

  function close() {
    scroll.current = log.current?.scrollTop ?? 0
    setOpen(false)
  }
  function newChat() {
    run.current++
    setMessages([]); setText(''); setBusy(false); setFailure(null); setUnread(false)
    scroll.current = 0
    input.current?.focus({ preventScroll: true })
  }

  const weekLabel = (sent: Sent) => planningWeek(sent.weekStart, dateForDay(sent.weekStart, 'Saturday'), locale)
  // --- Plain text, for the recent messages sent with a follow-up ---
  const person = (sent: Sent | null, id?: string) => sent?.employees.find(e => e.id === id)?.name ?? '?'
  const holder = (sent: Sent, slotId: string) => sent.assignments.find(a => a.slotId === slotId && a.employeeId)?.employeeId
  function plain(piece: Piece, sent: Sent | null): string {
    if ('name' in piece) return piece.name
    if ('date' in piece) return planningDate(piece.date, locale)
    if ('label' in piece) return piece.label
    const slot = sent?.slots.find(s => s.id === piece.slotId)
    return slot?.date ? `${planningDate(slot.date, locale)} ${slot.period} ${slot.label}` : '?'
  }
  /** A translated sentence split around its values, so each can keep its color without changing the translation. */
  function sentence(key: string, values: Record<string, Piece[]>): (string | Piece)[] {
    const names = Object.keys(values)
    const marked = t(key as Parameters<typeof t>[0], Object.fromEntries(names.map((name, index) => [name, `\u0001${index}\u0001`])))
    return marked.split('\u0001').flatMap((part, index): (string | Piece)[] => index % 2 ? values[names[Number(part)]] : part ? [part] : [])
  }
  const asText = (line: (string | Piece)[], sent: Sent | null) =>
    line.map((item, index) => typeof item === 'string' ? item : `${index && typeof line[index - 1] !== 'string' ? ' ' : ''}${plain(item, sent)}`).join('')
  function describe(op: AssistantOp, sent: Sent) {
    const who = (id?: string): Piece[] => [{ name: person(sent, id), id }]
    const spot = (slotId: string): Piece[] => [{ slotId }]
    if (op.type === 'callout') return sentence('planning.ai.callout', { name: who(op.employeeId), date: [{ date: op.date }] })
    if (op.type === 'swap') return sentence('planning.ai.swap', { name: who(holder(sent, op.slotId)), spot: spot(op.slotId), other: who(holder(sent, op.otherSlotId)), otherSpot: spot(op.otherSlotId) })
    if (op.type === 'remove') return sentence('planning.ai.remove', { name: who(holder(sent, op.slotId)), spot: spot(op.slotId) })
    return op.fromSlotId ? sentence('planning.ai.move', { name: who(op.employeeId), from: spot(op.fromSlotId), to: spot(op.slotId) })
      : sentence('planning.ai.place', { name: who(op.employeeId), spot: spot(op.slotId) })
  }
  function describeQuestion({ code, employeeId, date, shift }: AssistantQuestion, sent: Sent | null) {
    const when: Piece[] = [...(date ? [{ date }] : []), ...(shift ? [{ label: shift }] : [])]
    return sentence(`planning.ai.ask.${code}`, { name: [{ name: person(sent, employeeId), id: employeeId }], when })
  }
  function describeBuild({ strategy, changes }: BuildRequest, sent: Sent) {
    const who = (id: string): Piece[] => [{ name: person(sent, id), id }]
    return [[t(`planning.goal.${strategy}`)], ...changes.map(change => change.type === 'maxHours'
      ? sentence('chat.build.maxHours', { name: who(change.employeeId), hours: [{ name: String(change.hours) }] })
      : sentence('chat.build.off', { name: who(change.employeeId), when: [{ date: change.date }, ...(change.shift ? [{ label: change.shift }] : [])] }))]
  }
  function describeReason(reason: BuildReason, sent: Sent): (string | Piece)[] {
    const week: Piece[] = [{ name: weekLabel(sent) }]
    if (reason.code === 'stale') return [t('planning.ai.stale')]
    if (reason.code === 'notLower') return sentence('chat.build.reason.notLower', { name: [{ name: person(sent, reason.employeeId), id: reason.employeeId }], hours: [{ name: String(reason.hours) }] })
    if (reason.code === 'kept') return sentence('chat.build.reason.kept', { where: reason.slotId ? [{ slotId: reason.slotId }] : week })
    if (reason.code !== 'notEnough') return [t(`chat.build.reason.${reason.code}`)]
    const where: Piece[] = [...(reason.date ? [{ date: reason.date }] : []), ...(reason.period ? [{ label: reason.period }] : []), ...(reason.role ? [{ name: formatRoleLabel(reason.role) }] : [])]
    return sentence('chat.build.reason.notEnough', { where: where.length ? where : week })
  }
  function partText(part: Part, sent: Sent | null, applied: boolean): string {
    // Only what was asked for. Who works when stays out of the recent messages sent to the AI.
    if (part.kind === 'built') return [`${t('chat.build')}: ${sent ? describeBuild(part.request, sent).map(item => asText(item, sent)).join('; ') : ''}`,
      ...(applied ? [t('chat.applied')] : part.preview.status === 'failed' ? [t('chat.build.failed')] : [])].join('. ')
    if (part.kind === 'schedule') return [...(sent && part.operations.length ? part.operations.map(op => asText(describe(op, sent), sent)) : [part.reply]), ...(applied ? [t('chat.applied')] : [])].join('. ')
    if (part.kind === 'question') return asText(describeQuestion(part.question, sent), sent)
    if (part.kind === 'cash') return part.answer
    if (part.kind === 'text') return part.text
    if (part.kind === 'openStation') return t('chat.openStation')
    if (part.kind === 'failed') return ''
    const about = [part.employeeId && person(sent, part.employeeId), part.date && planningDate(part.date, locale), part.shift].filter(Boolean).join(', ')
    const shifts = part.slotIds.map(id => `${plain({ slotId: id }, sent)} ${sent && holder(sent, id) ? person(sent, holder(sent, id)) : t('chat.openSpot')}`)
    return `${about}: ${shifts.join('; ') || t('chat.noShifts')}`
  }
  function history(): ChatRequest['history'] {
    return messages.map(message => ({
      from: message.from,
      text: (message.from === 'manager' ? message.text : message.parts.map((part, index) => partText(part, message.sent, message.applied.includes(index))).filter(Boolean).join(' ')).slice(0, CHAT_HISTORY_CHARS),
    })).filter(message => message.text).slice(-CHAT_HISTORY_LIMIT)
  }

  /** Keeps the keyboard's place when a used button goes away or turns off. The message box would open a phone's keyboard. */
  const focusLog = () => log.current?.focus({ preventScroll: true })
  /** Runs the scheduler in the browser. The draft stays as it is until Apply. */
  async function runBuild(request: BuildRequest, sent: Sent): Promise<BuiltPart> {
    // The search can block the page for a moment, so "Thinking…" is shown first.
    await new Promise(resolve => setTimeout(resolve, 50))
    const source = currentSources.current.get(sent.station)
    const failed = (code: 'stale' | 'notFound'): BuiltPart => ({ kind: 'built', request, preview: { status: 'failed', reasons: [{ code }] }, requestsUnconfirmed: false })
    if (!source || source.draftKey !== sent.draftKey) return failed('stale')
    try {
      return { kind: 'built', request, preview: await source.previewBuild(request), requestsUnconfirmed: source.requestsUnconfirmed }
    } catch { return failed('notFound') }
  }
  function addReply(parts: Part[], sent: Sent | null) {
    setMessages(list => [...list, { id: nextId.current++, from: 'assistant', parts, sent, applied: [] }])
    if (!openRef.current) setUnread(true)
  }
  /** The buttons go straight to the scheduler, with no AI call. */
  async function quickBuild(strategy: BuildRequest['strategy']) {
    const sent = snapshot(latest ? sources.get(latest) : undefined)
    if (busy || !sent) return
    const current = ++run.current
    if (choices.current) choices.current.open = false
    focusLog()
    setMessages(list => [...list, { id: nextId.current++, from: 'manager', text: `${t('chat.build')}: ${t(`planning.goal.${strategy}`)}`, sent }])
    setFailure(null); setBusy(true)
    const part = await runBuild({ strategy, changes: [] }, sent)
    if (current !== run.current) return
    addReply([part], sent)
    setBusy(false)
  }

  /** Finishes the request in the browser, using the draft it was asked about. No AI call. */
  function chooseShift(asked: AssistantIntent[], shift: ShiftPeriod, sent: Sent) {
    const draft = draftFor(sent)
    if (busy || !draft) return
    const { operations, question, intents } = answerShift(asked, draft, shift)
    setFailure(null)
    setMessages(list => [...list, { id: nextId.current++, from: 'manager', text: shift, sent }])
    addReply([question ? { kind: 'question', question, ...(asksForShift(question) ? { intents } : {}) } : { kind: 'schedule', reply: '', operations }], sent)
    focusLog()
  }

  async function send(event: FormEvent) {
    event.preventDefault()
    const message = text.trim()
    if (busy || !message) return
    const current = ++run.current
    // Everything about this message uses the draft as it is now, even if the manager switches stations before the answer.
    const sent = snapshot(latest ? sources.get(latest) : undefined)
    const recent = history()
    setMessages(list => [...list, { id: nextId.current++, from: 'manager', text: message, sent }])
    setText(''); setFailure(null); setBusy(true)
    try {
      const reply = await sendChat({ text: message, to: localToday(), history: recent, draft: draftFor(sent), supports: ['build'] }, token)
      const parts: Part[] = []
      for (const part of reply) {
        // New chat or a lock can happen during any wait, and the answer is dropped.
        if (current !== run.current) return
        parts.push(part.kind !== 'build' ? part : sent ? await runBuild(part.request, sent) : { kind: 'openStation' })
      }
      if (current !== run.current) return
      addReply(parts, sent)
    } catch (caught) {
      if (current !== run.current || caught instanceof SessionChangedError) return
      if (caught instanceof StoreAuthError) return onDenied()
      // Take the message back out, so a retry doesn't send it twice.
      setMessages(list => list.slice(0, -1))
      setText(value => value || message)
      setFailure(caught instanceof AssistantError ? caught.reason : 'failed')
    } finally {
      if (current === run.current) setBusy(false)
    }
  }

  // --- Display ---
  function nameLabel(name: string, id: string | undefined, sent: Sent | null, key?: number) {
    const color = id && sent?.colors.get(id)
    return color ? <span key={key} className={styles.name} data-chat-name style={{ '--employee-color': color } as CSSProperties}>{name}</span> : <strong key={key}>{name}</strong>
  }
  /** Hours come from the exact spots the label stands for. Without any, it's only a label. */
  function shiftLabel(period: string, sent?: Sent | null, slots: readonly StaffingSlot[] = []) {
    const className = `${styles.shift} ${period === 'AM' ? styles.am : styles.pm}`
    const content = <><ShiftIcon period={period} />{period}</>
    const date = slots[0]?.date
    if (!sent || !date) return <span className={className} data-chat-shift={period}>{content}</span>
    return <span data-chat-shift={period}><Tip className={className} label={t('chat.hours', { shift: period, date: planningDate(date, locale) })} content={<div className={styles.hours}>
      <strong>{planningDate(date, locale)}</strong>
      <ul>{slots.map(slot => <li key={slot.id}>
        {holder(sent, slot.id) ? nameLabel(person(sent, holder(sent, slot.id)), holder(sent, slot.id), sent) : <span>{t('chat.openSpot')}</span>}
        <span>{formatTimeRange(slot)}</span><RoleBadge role={slot.role} label={slot.label} />
      </li>)}</ul>
    </div>}>{content}</Tip></span>
  }
  function show(piece: Piece, sent: Sent | null): ReactNode {
    if ('name' in piece) return nameLabel(piece.name, piece.id, sent)
    if ('date' in piece) return <strong>{planningDate(piece.date, locale)}</strong>
    if ('label' in piece) return shiftLabel(piece.label)
    const slot = sent?.slots.find(s => s.id === piece.slotId)
    if (!slot?.date) return '?'
    return <><strong>{planningDate(slot.date, locale)}</strong> {shiftLabel(slot.period, sent, [slot])} <RoleBadge role={slot.role} label={slot.label} /></>
  }
  const line = (items: (string | Piece)[], sent: Sent | null) => items.map((item, index) =>
    <span key={index}>{typeof item === 'string' ? item : <>{index > 0 && typeof items[index - 1] !== 'string' && ' '}{show(item, sent)}</>}</span>)
  function prose(value: string, sent: Sent | null, others: readonly string[] = []) {
    const names: HighlightName[] = highlightNames(sent?.employees ?? [], others)
    return highlight(value, names).map((segment, index) => segment.kind === 'name' ? nameLabel(segment.text, segment.id, sent, index)
      : segment.kind === 'shift' ? <span key={index}>{shiftLabel(segment.text)}</span>
      : segment.kind === 'strong' ? <strong key={index}>{segment.text}</strong> : segment.text)
  }
  const scope = (sent: Sent) => <p className={styles.scope}>{sent.stationName} · {weekLabel(sent)}</p>

  function shiftsPart(part: Extract<ChatPart, { kind: 'shifts' }>, sent: Sent) {
    const slots = part.slotIds.flatMap(id => sent.slots.find(s => s.id === id) ?? [])
    const about: Piece[] = [...(part.employeeId ? [{ name: person(sent, part.employeeId), id: part.employeeId }] : []),
      ...(part.date ? [{ date: part.date }] : []), ...(part.shift ? [{ label: part.shift }] : [])]
    return <>
      {scope(sent)}
      <p>{line(about, sent)}</p>
      {slots.length === 0 && <p>{t('chat.noShifts')}</p>}
      {part.employeeId ? <ul className={styles.shifts}>{slots.map(slot => <li key={slot.id}>
        {!part.date && slot.date && <strong>{planningDate(slot.date, locale)}</strong>}
        {shiftLabel(slot.period, sent, [slot])}<strong>{formatTimeRange(slot)}</strong><RoleBadge role={slot.role} label={slot.label} />
      </li>)}</ul>
        : (['AM', 'PM'] as const).map(period => {
          const group = slots.filter(slot => slot.period === period)
          return group.length > 0 && <div key={period} className={styles.group}>{shiftLabel(period, sent, group)}
            <ul>{group.map(slot => <li key={slot.id}><RoleBadge role={slot.role} label={slot.label} />{' '}
              {holder(sent, slot.id) ? nameLabel(person(sent, holder(sent, slot.id)), holder(sent, slot.id), sent) : t('chat.openSpot')}</li>)}</ul>
          </div>
        })}
    </>
  }

  function cashPart(part: Extract<ChatPart, { kind: 'cash' }>, sent: Sent | null) {
    const figures = part.figures ?? []
    const cashiers = figures.flatMap(figure => 'cashier' in figure ? [figure.cashier] : [])
    const amount = (cents: number | null) => cents === null ? t('cash.ask.unavailable') : formatCents(cents)
    return <>
      <p className={styles.answer}>{prose(part.answer, sent, cashiers)}</p>
      <p className={styles.small}>{part.coveredDates ? t('cash.ask.covered', part.coveredDates) : t('cash.ask.none')}</p>
      {part.coveredDates && figures.length === 0 && <p>{t('cash.ask.noFigures')}</p>}
      {figures.length > 0 && <div>
        <p><strong>{t('cash.ask.figures')}</strong></p>
        <ul className={styles.figures} data-cash-figures>{figures.map((figure, index) => <li key={index}>
          <span>{prose(t(`cash.ask.${figure.kind}`, figure as Record<string, string | number>), sent, cashiers)}
            {'turnIn' in figure && <span className={styles.small}>{t(`cash.ask.${figure.kind}Parts`, { turnIn: amount(figure.turnIn), expected: amount(figure.expected) })}</span>}</span>
          <strong>{amount(figure.difference)}</strong>
        </li>)}</ul>
      </div>}
    </>
  }

  function partView(part: Part, index: number, message: Extract<Message, { from: 'assistant' }>) {
    const { sent } = message
    if (part.kind === 'cash') return cashPart(part, sent)
    if (part.kind === 'text') return <p>{prose(part.text, sent)}</p>
    if (part.kind === 'openStation') return <p>{t('chat.openStation')}</p>
    if (part.kind === 'failed') return <p role="alert">{t(`assistant.${assistantFailure(502, part.error)}`)}</p>
    if (part.kind === 'question') {
      const { intents } = part
      return <>
        <p>{line(describeQuestion(part.question, sent), sent)}</p>
        {intents && sent && !busy && message === messages.at(-1) && <div className={styles.actions} data-shift-answers>{PERIODS.map(shift =>
          <button key={shift} type="button" onClick={() => chooseShift(intents, shift, sent)}>{shift}</button>)}</div>}
      </>
    }
    if (!sent) return null
    if (part.kind === 'shifts') return shiftsPart(part, sent)
    const onOpen = () => router.push(`/scheduler-demo/${sent.station}`)
    const onApplied = () => {
      setMessages(list => list.map(item => item.id === message.id && item.from === 'assistant' ? { ...item, applied: [...item.applied, index] } : item))
      focusLog()
    }
    if (part.kind === 'built') return <AssistantBuild part={part} source={sources.get(sent.station)} sentKey={sent.draftKey} stationName={sent.stationName}
      applied={message.applied.includes(index)} scope={scope(sent)} onOpen={onOpen} onApplied={onApplied}
      requestLines={describeBuild(part.request, sent).map(item => line(item, sent))}
      reasonLines={part.preview.status === 'failed' ? part.preview.reasons.map(reason => line(describeReason(reason, sent), sent)) : []}
      changeLines={part.preview.status === 'ready' ? part.preview.changes.map(({ slotId, before, after, releasedKeep }) => <>
        {show({ slotId }, sent)}{': '}{before ? nameLabel(person(sent, before), before, sent) : t('chat.openSpot')}{' → '}
        {after ? nameLabel(person(sent, after), after, sent) : t('chat.openSpot')}{releasedKeep && ` · ${t('planning.released')}`}</>) : []} />
    return <Suggestion part={part} sent={sent} source={sources.get(sent.station)} applied={message.applied.includes(index)} scope={scope(sent)}
      steps={part.operations.map(op => ({ op, text: line(describe(op, sent), sent),
        affected: op.type === 'callout' ? sent.slots.filter(slot => slot.date === op.date && holder(sent, slot.id) === op.employeeId).map(slot => <span key={slot.id}>{shiftLabel(slot.period, sent, [slot])}</span>) : [] }))}
      onOpen={onOpen} onApplied={onApplied} />
  }

  if (!open) return <button ref={bulb} type="button" className={styles.bulb} aria-label={t(unread ? 'chat.openNew' : 'chat.open')} onClick={() => { setUnread(false); setOpen(true) }}>
    <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M9 18h6M10 21h4M8.5 15c0-1.6-2.5-2.9-2.5-6a6 6 0 0 1 12 0c0 3.1-2.5 4.4-2.5 6z" />
    </svg>
    {unread && <span className={styles.unread} />}
  </button>

  return <section className={styles.window} style={chatWindow.style} aria-label={t('chat.title')} data-assistant-chat
    onKeyDown={event => {
      // With hours showing, the first Escape closes only those.
      if (event.key === 'Escape' && !document.querySelector('[role="tooltip"]')) { event.stopPropagation(); close() }
    }}>
    <button type="button" className={styles.grip} aria-label={t('chat.resize')} title={t('chat.resize')} {...chatWindow.grip}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M5 14V5h9M5 5l13 13M18 11v7h-7" /></svg>
    </button>
    <header className={styles.header}>
      <h2>{t('chat.title')}</h2>
      <button type="button" onClick={newChat}><span aria-hidden="true">+ </span>{t('chat.new')}</button>
      <button type="button" aria-label={t('chat.close')} onClick={close}><span aria-hidden="true">✕</span></button>
    </header>
    <div ref={log} className={styles.log} role="log" tabIndex={0} aria-label={t('chat.log')}>
      {messages.length === 0 && !busy && <div className={styles.empty}><p>{t('chat.empty')}</p><p className={styles.small}>{t('chat.help')}</p></div>}
      {messages.map(message => message.from === 'manager'
        ? <div key={message.id} className={styles.manager} data-chat-message="manager"><span className={styles.hidden}>{t('chat.you')} </span>{prose(message.text, message.sent)}</div>
        : <div key={message.id} className={styles.assistant} data-chat-message="assistant">{message.parts.map((part, index) =>
          <div key={index} className={styles.part}>{partView(part, index, message)}</div>)}</div>)}
      {busy && <p className={styles.thinking}>{t('chat.thinking')}</p>}
      {failure && <p role="alert" className={styles.error}>{t(`assistant.${failure}`)}</p>}
    </div>
    {latest && sources.has(latest) && <details ref={choices} className={styles.choices} data-build-choices>
      <summary>{t('chat.build')}</summary>
      <div className={styles.actions}>{SCHEDULE_STRATEGIES.map(strategy =>
        <button key={strategy} type="button" disabled={busy} onClick={() => void quickBuild(strategy)}>{t(`planning.goal.${strategy}`)}</button>)}</div>
    </details>}
    <form className={styles.compose} onSubmit={send}>
      <input ref={input} value={text} maxLength={500} autoComplete="off" aria-label={t('chat.message')} placeholder={t('chat.placeholder')} onChange={event => setText(event.target.value)} />
      <button type="submit" className={styles.primary} disabled={busy || !text.trim()}>{t('chat.send')}</button>
    </form>
  </section>
}

function ShiftIcon({ period }: { period: string }) {
  return <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {period === 'AM' ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5" /></> : <path d="M20.9 13A9 9 0 0 1 11 3.1 9 9 0 1 0 20.9 13Z" />}
  </svg>
}

/** Suggested steps. They can be applied once, to the same draft, while its station is on screen. */
function Suggestion({ part, sent, source, applied, scope, steps, onOpen, onApplied }: {
  part: Extract<ChatPart, { kind: 'schedule' }>; sent: Sent; source: ScheduleSource | undefined; applied: boolean; scope: ReactNode
  steps: { op: AssistantOp; text: ReactNode; affected: ReactNode[] }[]; onOpen: () => void; onApplied: () => void
}) {
  const { t } = useInternalLanguage()
  const away = !source?.active
  const stale = !!source && source.draftKey !== sent.draftKey
  // Checked as soon as it arrives, so a step that can't be applied is flagged before Apply.
  const blocked = useMemo(() => {
    if (!source || applied || stale) return null
    try { prepareAssistantOps(source.input, part.operations); return null }
    catch (caught) {
      if (!(caught instanceof AssistantStepProblem)) throw caught
      return caught
    }
  }, [source, applied, stale, part.operations])
  const problem = applied || !steps.length ? '' : stale ? t('planning.ai.stale')
    : blocked ? t('planning.ai.step', { step: blocked.step, reason: t((blocked.problem.code === 'unavailable' ? 'planning.unavailablePlacement' : `planning.${blocked.problem.code}`) as Parameters<typeof t>[0]) }) : ''

  if (!steps.length) return <p>{part.reply}</p>
  return <>
    {scope}
    <ol>{steps.map(({ op, text, affected }, index) => <li key={index}>{text}
      {affected.length > 0 && <div className={styles.affected}><span>{t('chat.affected')}</span>{affected}</div>}
      {op.type === 'callout' && <div className={styles.actions}><button type="button" disabled={away} onClick={() => source?.record(op.employeeId, op.date)}>{t('planning.ai.record')}</button></div>}
    </li>)}</ol>
    <div className={styles.actions}>
      <button type="button" className={styles.primary} disabled={applied || away || stale || !!blocked || source.disabled}
        onClick={() => { if (source) { onApplied(); source.apply(part.operations) } }}>{t('planning.ai.apply')}</button>
      {away && !applied && <button type="button" onClick={onOpen}>{t('chat.goToStation', { station: sent.stationName })}</button>}
    </div>
    {applied && <p className={styles.small}>{t('chat.applied')}</p>}
    {problem && <p role="alert" className={styles.error}>{problem}</p>}
  </>
}

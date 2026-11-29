'use client'

import { useSchedulerText } from './useSchedulerText'
import css from './staff-workspace.module.css'

import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useInternalLanguage } from '@/components/internal/InternalLanguage'
import { Tip } from '@/components/internal/ui/Tip'
import type { Locale } from '@/lib/internal-tools/contracts'
import {
  DAYS,
  DEFAULT_PRIORITY,
  dateForDay,
  formatTimeRange,
  formatUpdatedAt,
  type DayOfWeek,
  type Employee,
  type RuleProblem,
  type ScheduleAssignment,
  type ScheduleStats,
  type StaffingSlot,
  type WeeklyStaffingTemplate,
} from '@/lib/scheduler'
import { dayHours, dayKind, type DayKind } from './day-hours'
import { planningDate } from './planning-format'
import RoleBadge from './RoleBadge'
import {
  roleLabel,
  suspensionText,
  type EmployeeDraft,
  type StaffSnapshot,
} from './helpers'
import { Button, Disclosure } from './ui'
import { EmployeeCard, EmployeeForm, shiftRolesText } from './StaffEditor'
import { TemplateEditor } from './RulesEditor'

export type StaffPanel = { employeeId: string } | 'rules'

export type StaffWorkspaceProps = {
  /** A new object each time another view asks to open a panel, so each request runs once. */
  panelRequest: { open: StaffPanel } | null
  /** Staff with this week's approved requests, plus the week's resolved spots and draft. */
  scheduleEmployees: Employee[]
  slots: StaffingSlot[]
  assignments: ScheduleAssignment[]
  employees: Employee[]
  filteredEmployees: Employee[]
  statsById: Map<string, ScheduleStats>
  roles: string[]
  readOnly: boolean
  scheduleOnly: boolean
  staffUnlocked: boolean
  activeEmployeeCount: number
  staffQuery: string
  onStaffQueryChange: (query: string) => void
  draft: EmployeeDraft
  employeePanelOpen: boolean
  gapSlot?: StaffingSlot
  weekStart: string
  canAddEmployee: boolean
  onDraftChange: (draft: EmployeeDraft) => void
  onAddEmployee: () => void
  onAddCustomRole: (role: string) => void
  onToggleEmployeePanel: () => void
  onUpdateEmployee: (employeeId: string, update: Partial<Employee>) => void
  onRemoveEmployee: (employeeId: string) => void
  rosterLoadError: string
  staffLoadError: string
  staffUpdatedAt: string | null
  rosterUpdatedAt: string | null
  rosterDirty: boolean
  staffDirty: boolean
  passwordInput: string
  onPasswordInputChange: (value: string) => void
  checkingPassword: boolean
  onUnlock: () => void
  onLock: () => void
  staffCanUndo: boolean
  savingSetup: boolean
  onUndoCrewSave: () => void
  isDefaultRoster: boolean
  onRestoreDefaultRoster: () => void
  confirmingClearStaff: boolean
  onAskClearStaff: () => void
  onClearStaff: () => void
  onCancelClearStaff: () => void
  staffSnapshots: StaffSnapshot[]
  snapshotName: string
  onSnapshotNameChange: (name: string) => void
  onSaveSnapshot: () => void
  onRestoreSnapshot: (snapshot: StaffSnapshot) => void
  onDeleteSnapshot: (id: string) => void
  setupParts: string[]
  storeLoading: boolean
  ruleProblemCount: number
  historyLength: number
  onSave: () => void
  onUndo: () => void
  onBack: () => void
  template: WeeklyStaffingTemplate
  ruleProblems: RuleProblem[]
  templateDirty: boolean
  templateLoadError: string
  templateUpdatedAt: string | null
  isDefaultTemplate: boolean
  restaurantId?: string
  onTemplateChange: (template: WeeklyStaffingTemplate) => void
  onUseDefaultTemplate: () => void
}

function staffNotes(employee: Employee, text: (value:string,params?:Record<string,string|number>)=>string) {
  const notes: string[] = []
  if (employee.newHire) notes.push(text('New hire'))
  if ((employee.maxDaysPerWeek ?? 7) !== 7) notes.push(text('Max {count} days',{count:employee.maxDaysPerWeek ?? 7}))
  if (employee.maxHoursPerWeek !== undefined) notes.push(text('Max {hours} h',{hours:employee.maxHoursPerWeek}))
  if (employee.allowDoubles) notes.push(text('Doubles allowed'))
  if ((employee.priority ?? DEFAULT_PRIORITY) !== DEFAULT_PRIORITY) notes.push(text('Priority {rank}',{rank:employee.priority ?? DEFAULT_PRIORITY}))
  if (employee.suspendedFrom) notes.push(text('Suspended {dates}',{dates:suspensionText(employee)}))
  if ((employee.shiftRoles?.length ?? 0) > 0) notes.push(text('Only {roles}',{roles:shiftRolesText(employee)}))
  return notes
}

const DAY_KINDS: DayKind[] = ['am', 'pm', 'all', 'custom', 'off']

function DayIcon({ kind }: { kind: DayKind }) {
  return <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {kind === 'am' ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5" /></>
      : kind === 'pm' ? <path d="M20.9 13A9 9 0 0 1 11 3.1 9 9 0 1 0 20.9 13Z" />
      : kind === 'all' ? <><circle cx="12" cy="12" r="9" /><path d="M12 3v18M16 5v14" /></>
      : kind === 'custom' ? <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>
      : <path d="M7 12h10" />}
  </svg>
}

function HoursDetail({ locale, ...query }: { employee: Employee; day: DayOfWeek; date: string; slots: readonly StaffingSlot[]; assignments: readonly ScheduleAssignment[]; locale: Locale }) {
  const { t } = useInternalLanguage()
  const { status, ranges, dated, shifts } = dayHours(query.employee, query.day, query.date, query.slots, query.assignments)
  return (
    <div className={css.hours}>
      <strong>{query.employee.name} · {planningDate(query.date, locale)}</strong>
      <dl>
        <dt>{t('planning.hours.available')}</dt>
        <dd>
          <span>{status === 'available' ? ranges.map(formatTimeRange).join(', ') : t(`planning.hours.${status}`)}</span>
          {dated && <span>{t('planning.hours.dated')}</span>}
        </dd>
        <dt>{t('planning.hours.scheduled')}</dt>
        <dd>
          {shifts.map((slot) => <span key={slot.id}>{formatTimeRange(slot)} <RoleBadge role={slot.role} label={slot.label} /></span>)}
          {shifts.length === 0 && <span>{t('planning.hours.none')}</span>}
        </dd>
      </dl>
    </div>
  )
}

/** Tab reaches each person's days once. The arrow keys move between days. */
function moveBetweenDays(event: KeyboardEvent<HTMLButtonElement>) {
  const days = [...(event.currentTarget.parentElement?.querySelectorAll('button') ?? [])]
  const at = days.indexOf(event.currentTarget)
  const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: days.length - 1 }[event.key]
  if (to === undefined || !days[to]) return
  event.preventDefault()
  days.forEach((day, index) => { day.tabIndex = index === to ? 0 : -1 })
  days[to].focus()
}

export default function StaffWorkspace(props: StaffWorkspaceProps) {
  const text = useSchedulerText()
  const host = useRef<HTMLDivElement>(null)
  const {
    employees,
    filteredEmployees,
    statsById,
    roles,
    readOnly,
    scheduleOnly,
    staffUnlocked,
    activeEmployeeCount,
    staffQuery,
    onStaffQueryChange,
    draft,
    employeePanelOpen,
    gapSlot,
    weekStart,
    canAddEmployee,
    onDraftChange,
    onAddEmployee,
    onAddCustomRole,
    onToggleEmployeePanel,
    onUpdateEmployee,
    onRemoveEmployee,
    rosterLoadError,
    staffLoadError,
    staffUpdatedAt,
    rosterUpdatedAt,
    rosterDirty,
    staffDirty,
    passwordInput,
    onPasswordInputChange,
    checkingPassword,
    onUnlock,
    onLock,
    staffCanUndo,
    savingSetup,
    onUndoCrewSave,
    isDefaultRoster,
    onRestoreDefaultRoster,
    confirmingClearStaff,
    onAskClearStaff,
    onClearStaff,
    onCancelClearStaff,
    staffSnapshots,
    snapshotName,
    onSnapshotNameChange,
    onSaveSnapshot,
    onRestoreSnapshot,
    onDeleteSnapshot,
    setupParts,
    storeLoading,
    ruleProblemCount,
    historyLength,
    onSave,
    onUndo,
    onBack,
    template,
    ruleProblems,
    templateDirty,
    templateLoadError,
    templateUpdatedAt,
    isDefaultTemplate,
    restaurantId,
    onTemplateChange,
    onUseDefaultTemplate,
  } = props

  const { locale, t } = useInternalLanguage()
  const [panel, setPanel] = useState<StaffPanel | null>(null)
  const side = useRef<HTMLElement>(null)
  const returnFocus = useRef<Element | null>(null)
  const editing = panel && panel !== 'rules' ? employees.find((employee) => employee.id === panel.employeeId) : undefined
  const adding = !panel && employeePanelOpen && !readOnly
  const sideLabel = panel === 'rules' ? text("Shift rules") : editing ? editing.name : adding ? text("Add employee") : ''

  // Runs after the panel is on the page. Focusing any earlier can miss a panel opened from another view.
  const [focusRequest, setFocusRequest] = useState(0)
  const focusSide = () => setFocusRequest((count) => count + 1)
  useEffect(() => {
    if (!focusRequest) return
    side.current?.focus({ preventScroll: true })
    // Narrow screens put the panel above the list, so bring it into view.
    if (window.matchMedia('(max-width: 1199px)').matches) side.current?.scrollIntoView({ block: 'start' })
  }, [focusRequest])
  function openPanel(next: StaffPanel, trigger: Element | null = document.activeElement) {
    returnFocus.current = trigger
    if (employeePanelOpen) onToggleEmployeePanel()
    setPanel(next)
    focusSide()
  }
  function closePanel() {
    if (adding) onToggleEmployeePanel()
    setPanel(null)
    const trigger = returnFocus.current
    const fallback = editing ? host.current?.querySelector<HTMLElement>(`[data-edit-employee="${CSS.escape(editing.id)}"]`) : host.current
    requestAnimationFrame(() => (trigger instanceof HTMLElement && trigger !== document.body && trigger.offsetParent ? trigger : fallback)?.focus())
  }

  // Other views can ask for one person, the shift rules or the new-employee form.
  useEffect(() => {
    if (props.panelRequest) openPanel(props.panelRequest.open, null)
  }, [props.panelRequest])
  useEffect(() => {
    if (!employeePanelOpen) return
    returnFocus.current = document.activeElement
    setPanel(null)
    focusSide()
  }, [employeePanelOpen])

  return (
    <div ref={host} tabIndex={-1} className={css.staff}>
      <div className={css.toolbar}>
        <h2>{t('planning.staff.count', { working: activeEmployeeCount, total: employees.length })}</h2>
        {/* Kitchen crew saves apply to every week. Dining room staff and all shift rules apply to the selected week. */}
        <span className={css.scope}>{t(scheduleOnly ? 'planning.staff.allWeeks' : 'planning.staff.thisWeek')}</span>
        <input
          className={css.search}
          value={staffQuery}
          onChange={(event) => onStaffQueryChange(event.target.value)}
          aria-label={text("Search staff")}
          placeholder={text("Search by name or position")}
        />
        {!readOnly && <Button icon="plus" onClick={() => { if (adding) focusSide(); else onToggleEmployeePanel() }}>{text("Add employee")}</Button>}
        <Button icon="target" onClick={() => openPanel('rules')}>{text("Shift rules")}</Button>
        <Button
          tone="primary"
          onClick={onSave}
          icon="check"
          loading={savingSetup}
          disabled={setupParts.length === 0 || storeLoading || ruleProblemCount > 0}
          title={ruleProblemCount > 0 ? text("Fix the shift rules below before saving.") : undefined}
        >{text("Save changes")}</Button>
        <Button onClick={onUndo} icon="undo" disabled={historyLength === 0}>{text("Undo")}</Button>
        <Button onClick={onBack} icon="chevronRight">{text("Back to schedule")}</Button>
        {!scheduleOnly && (
          <Disclosure summary={text("More")} tone="quiet">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-zinc-600">{text("Mistake? Go back to the station’s saved staff list.")}</p>
                <button
                  type="button"
                  className="min-h-11 rounded border border-zinc-300 bg-white px-3 text-sm font-semibold text-zinc-900 hover:bg-zinc-100 disabled:cursor-not-allowed disabled:border-zinc-200 disabled:bg-zinc-100 disabled:text-zinc-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                  onClick={onRestoreDefaultRoster}
                  disabled={isDefaultRoster}
                  title={isDefaultRoster ? text("Already using the saved staff list.") : text("Replace this week’s staff list with the station’s saved list. You can undo, then save to keep it.")}
                >{text("Use saved staff list")}</button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-3">
                <p className="text-xs text-zinc-600">{text("Start fresh with an empty list. Undo brings everyone back.")}</p>
                {confirmingClearStaff ? (
                  <span className="inline-flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="min-h-11 rounded bg-red-800 px-3 text-sm font-semibold text-white hover:bg-red-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                      onClick={onClearStaff}
                    >{text("Yes, clear all")}</button>
                    <button
                      type="button"
                      className="min-h-11 rounded border border-zinc-300 bg-white px-3 text-sm font-semibold text-zinc-900 hover:bg-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                      onClick={onCancelClearStaff}
                    >{text("Cancel")}</button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="min-h-11 rounded border border-zinc-300 bg-white px-3 text-sm font-semibold text-zinc-900 hover:bg-zinc-100 disabled:cursor-not-allowed disabled:border-zinc-200 disabled:bg-zinc-100 disabled:text-zinc-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                    onClick={onAskClearStaff}
                    disabled={employees.length === 0}
                    title={text("Remove everyone from the staff list. You can undo, then save to keep it.")}
                  >{text("Clear staff list")}</button>
                )}
              </div>

              <div className="border-t border-zinc-100 pt-3">
                <Disclosure summary={text('Copies on this device ({count})',{count:staffSnapshots.length})} tone="quiet">
                  <p className="text-xs text-zinc-600">{text("Keep a copy of a staff list on this device and bring it back anytime.")}</p>
                  <div className="mt-2 flex gap-2">
                    <input
                      className="min-w-0 flex-1 rounded border border-zinc-300 bg-white px-2.5 py-1.5 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                      value={snapshotName}
                      onChange={(event) => onSnapshotNameChange(event.target.value)}
                      placeholder={text('Name this list ({count} staff)',{count:employees.length})}
                      aria-label={text("Snapshot name")}
                    />
                    <button
                      type="button"
                      className="min-h-11 shrink-0 rounded border border-zinc-300 bg-white px-3 text-sm font-semibold text-zinc-900 hover:bg-zinc-100 disabled:cursor-not-allowed disabled:border-zinc-200 disabled:bg-zinc-100 disabled:text-zinc-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                      onClick={onSaveSnapshot}
                      disabled={employees.length === 0}
                      title={text("Save a copy of the current staff list on this device.")}
                    >{text("Save")}</button>
                  </div>
                  {staffSnapshots.length > 0 && (
                    <ul className="mt-2 space-y-2">
                      {staffSnapshots.map((snapshot) => (
                        <li key={snapshot.id} className="flex items-center justify-between gap-2 rounded border border-zinc-200 bg-zinc-50 px-2.5 py-2">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-zinc-900">{snapshot.name}</p>
                            <p className="text-xs text-zinc-600">{text('{count} staff · {saved}',{count:snapshot.employees.length,saved:formatUpdatedAt(snapshot.savedAt)})}</p>
                          </div>
                          <div className="flex shrink-0 gap-1.5">
                            <button
                              type="button"
                              className="min-h-11 rounded border border-zinc-300 bg-white px-3 text-sm font-semibold text-zinc-900 hover:bg-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                              onClick={() => onRestoreSnapshot(snapshot)}
                              title={text('Replace the staff list with “{name}”. You can undo.',{name:snapshot.name})}
                            >{text("Restore")}</button>
                            <button
                              type="button"
                              className="min-h-11 rounded border border-zinc-300 bg-white px-3 text-sm font-semibold text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                              onClick={() => onDeleteSnapshot(snapshot.id)}
                              title={text('Delete “{name}”.',{name:snapshot.name})}
                            >{text("Delete")}</button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </Disclosure>
              </div>
            </div>
          </Disclosure>
        )}
      </div>

      {ruleProblems.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-300 bg-red-50 p-3" role="alert">
          <p className="text-sm text-red-900">{text('Fix {count} shift rule problems before saving.',{count:ruleProblems.length})}</p>
          <Button onClick={() => openPanel('rules')} icon="target">{text("Review shift rules")}</Button>
        </div>
      )}

      {scheduleOnly && (
        <div className="flex flex-wrap items-center gap-2 rounded border border-zinc-200 bg-zinc-50 p-3">
          <p className="min-w-0 flex-1 text-sm text-zinc-600">
            {staffUnlocked
              ? text("Editing the crew and shift rules. Crew changes apply to every week.")
              : text("The crew and shift rules are locked. Enter the staff password to edit them.")}
          </p>
          {staffUnlocked ? (
            <button
              type="button"
              className="min-h-11 rounded border border-zinc-300 bg-white px-3 text-sm font-semibold text-zinc-900 hover:bg-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
              onClick={onLock}
            >{text("Lock")}</button>
          ) : (
            <form
              className="flex min-w-0 flex-wrap gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                onUnlock()
              }}
            >
              <input
                className="min-h-11 w-40 rounded border border-zinc-300 bg-white px-2.5 py-1.5 text-base focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                type="password"
                autoComplete="off"
                value={passwordInput}
                onChange={(event) => onPasswordInputChange(event.target.value)}
                placeholder={text("Staff password")}
                aria-label={text("Staff password")}
              />
              <button
                type="submit"
                className="min-h-11 rounded border border-zinc-300 bg-white px-3 text-sm font-semibold text-zinc-900 hover:bg-zinc-100 disabled:cursor-not-allowed disabled:text-zinc-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                disabled={!passwordInput || checkingPassword}
              >
                {checkingPassword ? text("Checking…") : text("Unlock editing")}
              </button>
            </form>
          )}
          {staffUnlocked && (
            <button
              type="button"
              className="min-h-11 rounded border border-zinc-300 bg-white px-3 text-sm font-semibold text-zinc-900 hover:bg-zinc-100 disabled:cursor-not-allowed disabled:text-zinc-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
              onClick={onUndoCrewSave}
              disabled={!staffCanUndo || savingSetup || staffDirty}
              title={staffDirty ? text("Save or undo your unsaved edits first.") : staffCanUndo ? text("Bring back the crew as it was before the last save.") : text("No saved crew change to undo.")}
            >{text("Undo last crew save")}</button>
          )}
        </div>
      )}

      {rosterLoadError && <p className="text-sm font-medium text-amber-800">{rosterLoadError}</p>}
      {scheduleOnly && staffLoadError && <p className="text-sm font-medium text-amber-800">{staffLoadError}</p>}

      <div className={css.keyRow}>
        <ul className={css.key} aria-label={t('planning.staff.key')}>
          {DAY_KINDS.map((kind) => (
            <li key={kind}><span className={`${css.day} ${css[kind]}`} data-day-kind={kind}><DayIcon kind={kind} /></span>{t(`planning.staff.${kind}`)}</li>
          ))}
        </ul>
        <span role="status">
          {setupParts.length > 0 ? t('planning.staff.unsaved') : t('planning.staff.saved', { saved: formatUpdatedAt(scheduleOnly ? staffUpdatedAt : rosterUpdatedAt) })}
        </span>
      </div>

      <div className={`${css.body} ${sideLabel ? css.withSide : ''} ${panel === 'rules' ? css.withRules : ''}`}>
        {/* Never its own scroll area: the page scrolls instead. */}
        <ul className={css.list}>
          {filteredEmployees.map((employee) => {
            const stat = statsById.get(employee.id)
            // Includes approved requests for this week, unlike the saved staff list.
            const dated = props.scheduleEmployees.find((item) => item.id === employee.id) ?? employee
            const kinds = DAYS.map((day) => dayKind(employee.recurringAvailability[day]))
            const custom = DAYS.flatMap((day, index) => kinds[index] === 'custom' ? (employee.recurringAvailability[day] ?? []).map(formatTimeRange) : [])
            const notes = [
              ...(stat && stat.shifts > 0 ? [t('planning.staff.hours', { hours: stat.hours.toFixed(1), days: stat.days })] : []),
              ...new Set(custom),
              ...staffNotes(employee, text),
            ]
            return (
              <li key={employee.id} id={`scheduler-employee-${employee.id}`} data-selected={editing?.id === employee.id || undefined}>
                <div className={css.who}>
                  <span className="font-semibold text-zinc-950">{employee.name}</span>
                  {employee.roles.map((role) => <RoleBadge key={role} role={role} label={roleLabel(role)} />)}
                  {!employee.active && <span className="text-xs font-semibold text-zinc-600">{text("Off the list")}</span>}
                  {notes.length > 0 && <p>{notes.join(' · ')}</p>}
                </div>
                <div className={css.days} role="group" aria-label={t('planning.staff.days', { name: employee.name })}>
                  {DAYS.map((day, index) => (
                    <Tip
                      key={day}
                      kind={kinds[index]}
                      className={`${css.day} ${css[kinds[index]]}`}
                      label={t('planning.staff.day', { name: employee.name, day: text(day), kind: t(`planning.staff.${kinds[index]}`) })}
                      tabIndex={index === 0 ? 0 : -1}
                      onKeyDown={moveBetweenDays}
                      content={weekStart && <HoursDetail employee={dated} day={day} date={dateForDay(weekStart, day)} slots={props.slots} assignments={props.assignments} locale={locale} />}
                    ><b>{text(day).charAt(0)}</b><DayIcon kind={kinds[index]} /></Tip>
                  ))}
                </div>
                <label className="flex min-h-11 items-center gap-2 text-sm text-zinc-700">
                  <input
                    type="checkbox"
                    checked={employee.active}
                    aria-label={text('{name} working',{name:employee.name})}
                    disabled={readOnly}
                    onChange={(event) => onUpdateEmployee(employee.id, { active: event.target.checked })}
                  />{text("Working")}</label>
                <button
                  type="button"
                  className={css.plain}
                  data-edit-employee={employee.id}
                  aria-label={t('planning.staff.edit', { name: employee.name })}
                  aria-expanded={editing?.id === employee.id}
                  onClick={(event) => { if (editing?.id === employee.id) closePanel(); else openPanel({ employeeId: employee.id }, event.currentTarget) }}
                >{text("Edit")}</button>
              </li>
            )
          })}
            {filteredEmployees.length === 0 && (
              <li className="p-3 text-sm text-zinc-600">
                {employees.length === 0 ? text("Nobody on the list yet.") : text('Nobody matches “{query}”.',{query:staffQuery.trim()})}
              </li>
            )}
        </ul>

        {sideLabel && (
          <aside ref={side} tabIndex={-1} className={css.side} aria-label={sideLabel}>
            <div className={css.sideHead}>
              <h3>{sideLabel}</h3>
              {panel === 'rules' && <span className={css.scope}>{t('planning.staff.thisWeek')}</span>}
              <button type="button" className={css.plain} onClick={closePanel}>{text("Close")}</button>
            </div>
            {adding && (
              <EmployeeForm
                draft={draft}
                gapSlot={gapSlot}
                weekStart={weekStart}
                canAddEmployee={canAddEmployee}
                roles={roles}
                onDraftChange={onDraftChange}
                onAdd={onAddEmployee}
                onAddCustomRole={onAddCustomRole}
              />
            )}
            {editing && (
                <EmployeeCard
                  employee={editing}
                  stat={statsById.get(editing.id)}
                  roles={roles}
                  onUpdate={onUpdateEmployee}
                  onRemove={onRemoveEmployee}
                  readOnly={readOnly}
                />
            )}
            {panel === 'rules' && (
              <TemplateEditor
                template={template}
                roles={roles}
                readOnly={readOnly}
                problems={ruleProblems}
                onChange={onTemplateChange}
                onUseDefault={onUseDefaultTemplate}
                isDefaultTemplate={isDefaultTemplate}
                dirty={templateDirty}
                loadError={templateLoadError}
                restaurantId={restaurantId}
                updatedAt={templateUpdatedAt}
              />
            )}
          </aside>
        )}
      </div>
    </div>
  )
}

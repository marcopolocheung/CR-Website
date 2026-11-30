'use client'

import { createContext, useContext, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { formFieldValue, formSections, type FormIssue, type FormValue, type PresentationField } from '@/lib/internal-tools/form-presentation'
import { translate, type TranslationKey } from '@/lib/internal-tools/i18n'
import type { PaperKey } from '@/lib/internal-tools/i18n/forms-paper'
import type { DigitalForm } from '@/lib/digital-forms'
import { useInternalLanguage } from './InternalLanguage'
import styles from './paper-form.module.css'

type Answers = Record<string, string | string[]>
type Sheet = {
  value: FormValue; fields: PresentationField[]; issues: FormIssue[]; prefix: string; print: boolean
  change?: (answers: Answers) => void
  t: (key: TranslationKey, params?: Record<string, string | number>) => string
  text: (key: PaperKey) => string
}
const SheetContext = createContext<Sheet | null>(null)
const useSheet = () => useContext(SheetContext)!
const image = (name: string) => `${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/imgs/${name}`
const paperTime = (time: string) => time.replace(/^(\d\d):(\d\d)$/, (_, hour, minute) => `${hour % 12 || 12}:${minute} ${hour < 12 ? 'AM' : 'PM'}`)
const paperDate = (date: string) => date.replace(/^(\d{4})-(\d\d)-(\d\d)$/, '$2/$3/$1')

/**
 * One copy of each original form for filling in (`onChange`), reading and printing.
 * Printing is always English. Only the editable copy contains text boxes.
 */
export default function PaperForm({ value, onChange, issues = [], idPrefix = 'form', print = false, showContext = true }: {
  value: FormValue; onChange?: (value: FormValue) => void; issues?: FormIssue[]; idPrefix?: string; print?: boolean; showContext?: boolean
}) {
  const language = useInternalLanguage()
  const t: Sheet['t'] = print ? (key, params) => translate('en', key, params) : language.t
  const sections = formSections(value)
  const change = onChange && ((answers: Answers) => onChange(value.type === 'write-up'
    ? { type: value.type, form: { ...value.form, ...answers } }
    : { type: value.type, form: { ...value.form, fields: { ...value.form.fields, ...answers } } }))
  const sheet: Sheet = { value, issues, print, change, t, prefix: idPrefix, fields: sections.flatMap(section => section.fields), text: key => t(`formsPaper.${key}`) }
  return <SheetContext.Provider value={sheet}>
    <div className={styles.content} id={`${idPrefix}-field-form`} tabIndex={-1} data-form-content={value.type} lang={print ? 'en' : undefined}>
      {value.type === 'write-up' ? <WriteUp/>
        : <>
          {value.type === 'injury-report' ? <Injury form={value.form}/> : value.type === 'payroll-change-request' ? <Payroll form={value.form}/>
            : value.type === 'customer-complaint' ? <Complaint form={value.form}/> : <PayRaise form={value.form}/>}
          <Extra form={value.form} showContext={showContext}/>
        </>}
      {!print && sections.some(section => section.signature) && <p className={styles.note}>{t('formsEntry.recordedSignature')}</p>}
    </div>
  </SheetContext.Provider>
}

function useField(name: string) {
  const sheet = useSheet()
  const field = sheet.fields.find(item => item.key === name)!
  const id = `${sheet.prefix}-field-${name}`
  const issue = sheet.issues.find(item => item.field === name)
  return { ...sheet, field, id, raw: formFieldValue(sheet.value, name), issue,
    control: { 'aria-invalid': !!issue || undefined, 'aria-describedby': issue ? `${id}-error` : undefined, required: field.required, maxLength: field.maxLength } }
}
function FieldError({ name }: { name: string }) {
  const { issue, id, t } = useField(name)
  return issue ? <p id={`${id}-error`} className={styles.error} role="alert">{t(issue.message.key, issue.message.params)}</p> : null
}
/** `full` adds the longer field name for screen readers where the paper repeats a label such as "Name:". */
function useLabel(name: string, label: PaperKey | null, full?: boolean) {
  const { field, text, t } = useField(name)
  const shown = label ? text(label) : t(field.label)
  return { shown, aria: full ? `${shown} ${t(field.label)}` : undefined }
}
/** Printed answers are always named. On screen the label beside the answer is enough unless the paper repeats it. */
const answerName = (name?: string) => name ? { role: 'group', 'aria-label': name } : {}
const Required = ({ name }: { name: string }) => {
  const { field, change } = useField(name)
  return field.required && change && !field.readOnly ? <span aria-hidden="true" className={styles.required}> *</span> : null
}

function Row({ children, gap }: { children: ReactNode; gap?: boolean }) {
  return <div className={`${styles.row} ${gap ? styles.gap : ''}`}>{children}</div>
}
/** A label and a ruled line. Without a field it holds fixed text, or stays blank for handwriting. */
function Rule({ label, children, grow = 1, hand }: { label?: PaperKey; children?: ReactNode; grow?: number; hand?: boolean }) {
  const { text, change } = useSheet()
  return <div className={styles.cell} style={{ flexGrow: grow }}><div className={styles.line}>
    {label && <span className={styles.label}>{text(label)}</span>}
    <span className={styles.fill}><span className={hand ? styles.hand : styles.answer}>{hand ? change && text('byHand') : children}</span></span>
  </div></div>
}
function Line({ name, label, grow = 1, under, full, id: ownId, aria: ownAria, onText }: {
  name: string; label: PaperKey | null; grow?: number; under?: boolean; full?: boolean; id?: string; aria?: string; onText?: (text: string) => void
}) {
  const { field, raw, id: fieldId, change, control, print, t } = useField(name)
  const { shown, aria } = useLabel(name, label, full)
  const id = ownId ?? fieldId, text = raw as string
  const set = onText ?? ((next: string) => change?.({ [name]: next }))
  const shared = { ...control, id, 'aria-label': ownAria ?? aria, value: text }
  const option = field.options?.find(item => item.value === text)
  return <div className={styles.cell} style={{ flexGrow: grow }}>
    <div className={`${styles.line} ${under ? styles.under : ''}`}>
      {change ? <label htmlFor={id} className={styles.label}>{shown}<Required name={name}/></label> : <span className={styles.label}>{shown}</span>}
      <span className={styles.fill}>
        {field.kind === 'money' && (change || text) && <span aria-hidden={change ? true : undefined}>$</span>}
        {!change ? <span id={id} {...answerName(ownAria ?? (print ? t(field.label) : aria))} className={styles.answer}>{option ? t(option.label) : field.kind === 'date' ? paperDate(text) : field.kind === 'time' ? paperTime(text) : text}</span>
          : field.options ? <select {...shared} onChange={event => set(event.target.value)}><option value="">{t('formsEntry.choose')}</option>{field.options.map(item => <option key={item.value} value={item.value}>{t(item.label)}</option>)}</select>
            : <input {...shared} type={field.kind === 'date' || field.kind === 'time' ? field.kind : 'text'} inputMode={field.kind === 'money' ? 'decimal' : undefined} readOnly={field.readOnly} onChange={event => set(event.target.value)}/>}
      </span>
    </div>
    <FieldError name={name}/>
  </div>
}
/** A long answer. It starts beside its label on ruled lines, under it (`below`), or in an open box, and grows as needed. */
function Lines({ name, label, rows, below, box, full }: { name: string; label: PaperKey | null; rows: number; below?: boolean; box?: boolean; full?: boolean }) {
  const { raw, id, change, control, print, t, field } = useField(name)
  const { shown, aria } = useLabel(name, label, full)
  const area = useRef<HTMLDivElement>(null), tag = useRef<HTMLLabelElement>(null)
  useLayoutEffect(() => {
    const element = tag.current
    if (!element) return
    const measure = () => area.current?.style.setProperty('--indent', `${element.offsetWidth + 6}px`)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const text = raw as string
  const layout = box ? styles.boxed : below ? styles.below : styles.beside
  // Real bordered rows, because background lines print unreliably. Extra rows (at least one per 8 characters) are clipped.
  const rules = !box && <span aria-hidden="true" className={styles.rules}>{Array.from({ length: text.split('\n').reduce((total, part) => total + 1 + Math.floor(part.length / 8), rows) }, (_, index) => <i key={index}/>)}</span>
  return <div className={styles.cell}>
    <div ref={area} className={`${styles.lines} ${layout}`} style={{ '--rows': rows } as CSSProperties}>
      {change ? <label ref={tag} htmlFor={id} className={styles.label}>{shown}<Required name={name}/></label> : <span className={styles.label}>{shown}</span>}
      {change
        ? <span className={styles.grow} data-value={`${text} `}>{rules}<textarea {...control} id={id} aria-label={aria} rows={1} value={text} onChange={event => change({ [name]: event.target.value })}/></span>
        : <div className={styles.prose}>{rules}<span id={id} {...answerName(print ? t(field.label) : aria)} data-print-text={print || undefined}>{text}</span></div>}
    </div>
    <FieldError name={name}/>
  </div>
}
function Group({ name, children, className }: { name: string; children: ReactNode; className?: string }) {
  const { id, field, t, control } = useField(name)
  return <div id={id} role="group" tabIndex={-1} aria-label={t(field.label)} aria-describedby={control['aria-describedby']} className={className}>{children}<FieldError name={name}/></div>
}
/** A paper checkbox. Where the form stores a single choice, ticking one box clears the others. */
function Tick({ name, option, label }: { name: string; option: string; label: PaperKey }) {
  const { raw, change, print, text, t } = useField(name)
  const on = Array.isArray(raw) ? raw.includes(option) : raw === option
  const toggle = () => change?.({ [name]: Array.isArray(raw) ? on ? raw.filter(item => item !== option) : [...raw, option] : on ? '' : option })
  if (!change && !print) return <span className={styles.tick}><span role="img" aria-label={t(on ? 'formsPaper.checked' : 'formsPaper.unchecked')} data-on={on || undefined} className={styles.mark}/><span>{text(label)}</span></span>
  return <label className={styles.tick}>
    <input type="checkbox" checked={on} readOnly={!change} aria-readonly={!change || undefined} tabIndex={change ? undefined : -1} onChange={toggle}/>
    <span aria-hidden="true" data-on={on || undefined} className={styles.mark}/><span>{text(label)}</span>
  </label>
}
function Letterhead({ title }: { title: PaperKey }) {
  const { text } = useSheet()
  return <>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={image('forms-letterhead.png')} alt="China Rose, Fire Wok Asian Stir Fry, Golden Wok Dim Sum Pan Asian" className={styles.letterhead}/>
    <h3 className={styles.title}>{text(title)}</h3>
  </>
}
function Logo() {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={image('china-rose-logo.png')} alt="China Rose" className={styles.logo}/>
}

function WriteUp() {
  const { text } = useSheet()
  const tick = (name: 'violations' | 'actions', option: 'attendance' | 'job-performance' | 'others' | 'conduct' | 'company-policy' | 'verbal' | 'written' | 'suspension' | 'termination') =>
    <Tick name={name} option={option} label={`writeup.${option}`}/>
  return <>
    <article className={`${styles.sheet} ${styles.writeUp}`}>
      <Logo/><h3 className={styles.title}>{text('writeup.title')}</h3>
      <div className={styles.frame}>
        <div className={styles.people}><Line name="date" label="writeup.date" under/><span/><Line name="employee" label="writeup.employee" under/><Line name="manager" label="writeup.manager" under/></div>
        <p className={styles.declaration}>{text('writeup.declaration')}</p>
        <h4>{text('writeup.violations')}</h4>
        <Group name="violations" className={styles.ticks}>
          <div>{tick('violations', 'attendance')}{tick('violations', 'conduct')}</div>
          <div>{tick('violations', 'job-performance')}{tick('violations', 'company-policy')}</div>
          <div className={styles.others}>{tick('violations', 'others')}<Line name="otherSpecify" label="writeup.specify"/></div>
        </Group>
        <h4>{text('writeup.actions')}</h4>
        <Group name="actions" className={styles.ticks}>
          <div>{tick('actions', 'verbal')}{tick('actions', 'suspension')}</div>
          <div>{tick('actions', 'written')}{tick('actions', 'termination')}</div>
        </Group>
        <Lines name="incident" label="writeup.incident" rows={5} box/>
      </div>
      <p className={styles.revision}>OCT, 2025</p>
    </article>
    <article className={`${styles.sheet} ${styles.writeUp} ${styles.nextPage}`}>
      <Logo/><h3 className={styles.title}>{text('writeup.title')}</h3>
      <div className={styles.frame}>
        <Lines name="incidentCont" label="writeup.incidentCont" rows={5} box/>
        <Lines name="expected" label="writeup.expected" rows={7} box/>
        <Lines name="employeeComments" label="writeup.comments" rows={7} box/>
        <div className={styles.signatures}>
          <Row><Line name="employeeSignature" label="writeup.employeeSignature" grow={3}/><Line name="employeeSignedDate" label="date" full grow={2}/></Row>
          <Row><Line name="managerSignature" label="writeup.managerSignature" grow={3}/><Line name="managerSignedDate" label="date" full grow={2}/></Row>
        </div>
      </div>
      <p className={styles.revision}>OCT, 2025</p>
    </article>
  </>
}

function Injury({ form }: { form: DigitalForm }) {
  const { text } = useSheet()
  return <article className={`${styles.sheet} ${styles.scan}`}>
    <Letterhead title="injury.title"/>
    <Row><Line name="company" label="company" grow={4}/><Rule label="store" grow={3}>{form.store}</Rule></Row>
    <Group name="personType"><Row gap>
      <span className={styles.label}>{text('injury.person')}</span>
      <Tick name="personType" option="Employee" label="injury.employee"/><Tick name="personType" option="Customer" label="injury.customer"/><Tick name="personType" option="Other" label="injury.others"/>
      <Rule hand/>
    </Row></Group>
    <Row gap><Line name="employee" label="name" full grow={4}/><Line name="phone" label="phone" grow={3}/></Row>
    <Lines name="address" label="address" rows={1}/>
    <Row gap><Line name="incidentDate" label="injury.date"/><Line name="incidentTime" label="injury.time"/></Row>
    <Row><Line name="manager" label="injury.manager"/></Row>
    <div className={styles.gap}><Lines name="firstResponse" label="injury.firstResponse" rows={1}/></div>
    <Group name="emergencyResponse">
      <Row gap><Tick name="emergencyResponse" option="Called 911" label="injury.call911"/><Line name="referenceNumber" label="injury.reference" grow={2}/><Line name="paramedic" label="injury.paramedic" grow={3}/></Row>
      <Row gap><Tick name="emergencyResponse" option="Called police" label="injury.police"/><Line name="policeCase" label="injury.case" grow={2}/><Line name="officer" label="injury.officer" grow={3}/></Row>
    </Group>
    <Location form={form}/>
    <p className={`${styles.gap} ${styles.label}`}>{text('injury.witness')}</p>
    <Row><Line name="witness1" label="name" full grow={3}/><Line name="witness1Phone" label="phone" full grow={2}/></Row>
    <Row><Line name="witness1Address" label="address" full/></Row>
    <Row gap><Line name="witness2" label="name" full grow={3}/><Line name="witness2Phone" label="phone" full grow={2}/></Row>
    <Row><Line name="witness2Address" label="address" full/></Row>
    <div className={styles.gap}><Lines name="evidence" label="injury.evidence" rows={3}/></div>
    <div className={styles.gap}><Lines name="description" label="injury.description" rows={8}/></div>
    <Row gap><Line name="reportedBy" label="injury.reportedBy" grow={3}/><Line name="reportDate" label="date" full grow={2}/></Row>
    <p className={styles.revision}>FW/GW/CR<br/>Revised 08/2017</p>
  </article>
}
/** The paper has three "Where" lines but the form stores one place, so it always sits beside the ticked box. */
function Location({ form }: { form: DigitalForm }) {
  const { text, change, prefix } = useSheet()
  const picked = form.fields.locationType as string, place = form.fields.location as string
  const open = !!change && !picked && !place
  const rows = [['Inside the store', 'injury.inside'], ['Outside the store', 'injury.outside'], ['Other', 'injury.other']] as const
  return <Group name="locationType" className={styles.gap}>
    <Row><span className={styles.label}>{text('injury.location')}</span>{!picked && place && <Line name="location" label="where"/>}</Row>
    {rows.map(([option, label], index) => <div key={option} className={`${styles.row} ${styles.place}`}>
      <Tick name="locationType" option={option} label={label}/>
      {picked === option || open
        // Typing before ticking picks this row, without moving the cursor.
        ? <Line name="location" label="where" id={open && index ? `${prefix}-field-location-${index}` : undefined} aria={`${text('where')} ${text(label)}`}
            onText={open ? next => change({ locationType: option, location: next }) : undefined}/>
        : <Rule label="where"/>}
    </div>)}
  </Group>
}

function Payroll({ form }: { form: DigitalForm }) {
  const { text } = useSheet()
  return <article className={`${styles.sheet} ${styles.scan} ${styles.roomy}`}>
    <Letterhead title="payroll.title"/>
    <Row><Line name="company" label="company" grow={4}/><Rule label="store" grow={3}>{form.store}</Rule></Row>
    <Row><Line name="employeeNumber" label="payroll.number" grow={2}/><Line name="employee" label="payroll.employee" grow={3}/></Row>
    <Row><Line name="periodEnd" label="payroll.period"/></Row>
    <h4 className={styles.gap}>{text('payroll.discrepancy')}</h4>
    <Row><Line name="hoursShort" label="payroll.hours"/><Line name="payShort" label="payroll.pay"/></Row>
    <Row><Line name="otherDiscrepancy" label="payroll.other" full/></Row>
    <Lines name="explanation" label="payroll.explanation" rows={2}/>
    <h4 className={styles.gap}>{text('payroll.change')}</h4>
    <Row><Line name="nameChange" label="payroll.nameChange"/></Row>
    <p className={styles.small}>{text('payroll.idNote')}</p>
    <Lines name="addressChange" label="payroll.addressChange" rows={2}/>
    <Row><Line name="taxChange" label="payroll.tax"/><span className={`${styles.label} ${styles.small}`}>{text('payroll.w4')}</span></Row>
    <Lines name="otherChange" label="payroll.otherChange" rows={2}/>
    <Row gap><Line name="employeeSignature" label="payroll.sign" grow={3}/><Line name="signedDate" label="payroll.signedDate" full grow={2}/></Row>
    <div className={`${styles.gap} ${styles.approvals}`}><Row><Line name="manager" label="payroll.manager"/></Row><Row><Line name="officeApproved" label="payroll.office"/></Row></div>
    <p className={styles.revision}>FW/GW/CR<br/>Revised 08/2017</p>
  </article>
}

function Complaint({ form }: { form: DigitalForm }) {
  const { text, fields } = useSheet()
  return <article className={`${styles.sheet} ${styles.complaint}`}>
    <Logo/><h3 className={styles.title}>{text('complaint.title')}</h3>
    <div className={styles.visit}>
      <Row><Rule label="complaint.location">{['CR2', 'CR3'].map((store, index) => <span key={store}>{index > 0 && <span aria-hidden="true"> / </span>}{store === form.store ? <strong className={styles.circled}>{store}</strong> : <span aria-hidden="true" className={styles.plainStore}>{store}</span>}</span>)}</Rule></Row>
      <Row><Rule label="complaint.date">{paperDate(form.date)}</Rule><Line name="shift" label="complaint.shift"/></Row>
      <Row><Line name="customer" label="complaint.customer"/><span className={`${styles.label} ${styles.small}`}>{text('complaint.optional')}</span></Row>
    </div>
    <h4>{text('complaint.type')}</h4>
    <div className={styles.table}>
      {(['service', 'quality', 'quantity', 'other'] as const).map(name => <Group key={name} name={name}>
        <h5>{text(`complaint.${name}`)}</h5>
        {fields.find(field => field.key === name)!.options!.map(option => <Tick key={option.value} name={name} option={option.value} label={`complaint.option.${option.value}` as PaperKey}/>)}
      </Group>)}
    </div>
    <Lines name="comments" label="complaint.comments" rows={2} below/>
    <Row gap><Line name="manager" label="complaint.manager" grow={3}/><Line name="managerDate" label="complaint.managerDate" full grow={2}/></Row>
    <p className={styles.revision}>REV A<br/>MAY, 2026</p>
  </article>
}

function PayRaise({ form }: { form: DigitalForm }) {
  const { text } = useSheet()
  return <article className={`${styles.sheet} ${styles.raise}`}>
    <Logo/><h3 className={styles.title}>{text('raise.title')}</h3>
    <Row><Rule label="raise.company"><span className={styles.centered}>CHINA ROSE #{form.store.slice(2)}</span></Rule></Row>
    <div className={styles.ledger}><Line name="employee" label="raise.employee"/><Rule label="raise.ssn" hand/></div>
    <div className={styles.ledger}><Row><Line name="department" label="raise.department"/><Line name="position" label="raise.position"/></Row><Line name="employeeNumber" label="raise.number"/></div>
    <div className={styles.ledger}><Line name="presentRate" label="raise.present"/><Line name="raiseDate" label="raise.raiseDate"/></div>
    <div className={styles.ledger}><Line name="proposedRate" label="raise.proposed"/><Line name="effectiveDate" label="raise.effective"/></div>
    <p className={styles.declaration}>{text('raise.declaration')}</p>
    <div className={styles.approver}><Line name="manager" label="raise.manager" under/><Line name="managerDate" label="raise.date" under full/></div>
    <h4>{text('raise.office')}</h4>
    <Row><Line name="approvedBy" label="raise.approved"/></Row>
    <Lines name="denialReason" label="raise.denied" rows={1}/>
    <p className={styles.revision}>CR / Nov, 2019</p>
  </article>
}

/** Record details and the three added questions, kept off the copy of the original. */
function Extra({ form, showContext }: { form: DigitalForm; showContext: boolean }) {
  const { value, t, text } = useSheet()
  const raise = value.type === 'pay-rate-increase', complaint = value.type === 'customer-complaint'
  if (!showContext && !raise && !complaint) return null
  return <section className={styles.extra}>
    {(raise || complaint) && <>
      <h4>{text('extra')}</h4>
      {raise && <><Row><Line name="payBasis" label={null}/></Row><Lines name="reason" label={null} rows={2} below/></>}
      {complaint && <Lines name="resolution" label={null} rows={2} below/>}
    </>}
    {showContext && <dl className={styles.context} aria-label={t('formsEntry.context')}>
      {([['store', form.store], ['date', paperDate(form.date)], ['preparedBy', form.preparedBy]] as const).map(([name, shown]) =>
        <div key={name}><dt>{t(`formsEntry.${name}`)}</dt><dd>{shown || t('formsEntry.notProvided')}</dd></div>)}
    </dl>}
  </section>
}

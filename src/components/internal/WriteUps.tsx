'use client'
import { useCallback, useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import { useManagerSession } from './ManagerSession'
import { WorkspaceVisibility, useWorkspaceVisible } from './WorkspaceVisibility'
import { useNavigationProtection, useWorkTransitions } from './NavigationProtection'
import { useShellTask } from './ShellTask'
import { useInternalLanguage } from './InternalLanguage'
import { CodeGate, STORE_LABELS } from './CashOut'
import { ErrorSummary, focusField } from './Feedback'
import { InternalTheme } from './ui/Theme'
import { Button, Paper } from './ui/controls'
import FormDraftWorkspace, { type FormDraftPayload, type FormEditorProps } from './FormDraftWorkspace'
import FormsList from './FormsList'
import FilesWorkspace from './FilesWorkspace'
import FileBadge from './FileBadge'
import PaperForm from './PaperForm'
import { Modal, STORE_KEY, StillOpen } from './SheetKit'
import kit from './sheet-kit.module.css'
import { formIssues, type FormValue } from '@/lib/internal-tools/form-presentation'
import { isWriteUpDraft } from '@/lib/internal-tools/writeup-draft'
import { CASHOUT_STORES, type CashoutStore } from '@/lib/cashout-store'
import { businessDate } from '@/lib/internal-tools/contracts'
import { newDraft, type Draft } from '@/lib/internal-tools/drafts'
import type { ReadyFormDraftSource } from '@/lib/internal-tools/form-drafts'
import { fileKind } from '@/lib/files'
import { BLANK_FORMS, blankFormHref, blankFormPreview, NO_FILTER, SAVED_FORM_TYPES, type SavedFormFilter, type SavedFormRow, type SavedFormType } from '@/lib/forms'
import { DIGITAL_FORMS, emptyDigitalForm, isDigitalForm, digitalFormPerson, type DigitalForm, type DigitalFormDoc } from '@/lib/digital-forms'
import { fetchWriteUp, fetchWriteUps, saveWriteUp, saveWriteUpLabel, type WriteUpDoc, type WriteUpForm } from '@/lib/writeup-store'
import { deleteSavedForm, fetchDigitalForm, fetchDigitalForms, saveDigitalForm, saveDigitalFormLabel } from '@/lib/digital-form-store'
import { StoreAuthError } from '@/lib/schedule-store'
import { errorKey, type Message } from '@/lib/internal-tools/i18n'
import styles from './forms-workspace.module.css'

type Library = 'blank'|'saved'|'files'
type FormData = WriteUpForm|DigitalForm
type Slot = {type:SavedFormType;id:string;initial:Draft<FormDraftPayload<FormData>>}
type RecordSelection = {type:SavedFormType;id:string;doc:WriteUpDoc|DigitalFormDoc|null}
const LIBRARIES: Library[] = ['blank','saved','files']
const emptyWriteUp = (date:string):WriteUpForm => ({date,employee:'',manager:'',violations:[],otherSpecify:'',actions:[],incident:'',incidentCont:'',expected:'',employeeComments:'',employeeSignature:'',employeeSignedDate:'',managerSignature:'',managerSignedDate:''})
const asValue = (type:SavedFormType,form:FormData):FormValue => type==='write-up'?{type,form:form as WriteUpForm}:{type,form:form as DigitalForm}
const person = (type:SavedFormType,form:FormData) => type==='write-up'?(form as WriteUpForm).employee.trim():digitalFormPerson(type,form as DigitalForm)
const summary = (type:SavedFormType,id:string,form:FormData,label=''):SavedFormRow => ({type,id,date:form.date,employee:person(type,form),label,...(type!=='write-up'?{store:(form as DigitalForm).store}:{})})
function failure(caught:unknown):Message {
  const message=caught instanceof Error?caught.message:''
  if (/not found/i.test(message)) return {key:'formsWorkspace.notFound'}
  if (/required|rejected|Check the date/.test(message)) return {key:'formsWorkspace.rejected'}
  if (/too large/i.test(message)) return {key:'formsWorkspace.tooLarge'}
  return {key:errorKey(caught)}
}

/** One retained forms controller; library browsing never replaces the active draft. */
export default function WriteUps() {
  const session=useManagerSession(), liveSession=useRef(session); liveSession.current=session
  const {token}=session, visible=useWorkspaceVisible(), {t}=useInternalLanguage(), transitions=useWorkTransitions()
  const mounted=useRef(true), requests=useRef({list:0,record:0}), mutationBusy=useRef(false)
  const [library,setLibrary]=useState<Library>('blank'), [pane,setPane]=useState<'library'|'editor'|'record'>('library')
  const paneRef=useRef(pane);paneRef.current=pane
  const [unlocked,setUnlocked]=useState(false), [busy,setBusy]=useState(false), [opening,setOpening]=useState(false)
  const [list,setList]=useState<SavedFormRow[]|null>(null), [loading,setLoading]=useState(false), [loadFailed,setLoadFailed]=useState(false)
  const [filter,setFilter]=useState<SavedFormFilter>(NO_FILTER), [status,setStatus]=useState<Message|null>(null)
  const [slot,setSlot]=useState<Slot|null>(null), slotRef=useRef(slot);slotRef.current=slot
  const [activeDraft,setActiveDraft]=useState<Draft<FormDraftPayload<FormData>>|null>(null)
  const [selection,setSelection]=useState<RecordSelection|null>(null), selectionRef=useRef(selection);selectionRef.current=selection
  const [starting,setStarting]=useState<SavedFormType|'choose'|null>(null), [resume,setResume]=useState<ReadyFormDraftSource|null>(null), [deleting,setDeleting]=useState<SavedFormRow|null>(null)
  const [draftRefresh,setDraftRefresh]=useState(0)
  const filesShown=visible&&pane==='library'&&library==='files', [filesVisited,setFilesVisited]=useState(false)
  if(filesShown&&!filesVisited)setFilesVisited(true)
  const heading=useRef<HTMLHeadingElement>(null)
  const savedHere=useRef(new Map<string,SavedFormRow>()), deleted=useRef(new Set<string>())
  const focusHeading=()=>requestAnimationFrame(()=>heading.current?.focus())
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;requests.current.list++;requests.current.record++}},[])
  useEffect(()=>{
    requests.current.list++;requests.current.record++;mutationBusy.current=false;setBusy(false);setOpening(false);setLoading(false)
    setResume(null);setDeleting(null);setStatus(null)
    // Unlocking inside the New form dialog continues it; locking closes it.
    if(token)setUnlocked(true);else setStarting(null)
  },[session.generation,token])
  useEffect(()=>{
    const follow=()=>{
      if(!visible)return
      const hash=location.hash.slice(1)
      // Old #drafts links open the shared list showing drafts only.
      if(hash==='drafts')setFilter(current=>({...current,status:'draft'}))
      requests.current.record++;setOpening(false);setLibrary(hash==='drafts'?'saved':LIBRARIES.find(value=>value===hash)??'blank');setPane('library');focusHeading()
    }
    follow();window.addEventListener('hashchange',follow);window.addEventListener('popstate',follow)
    return()=>{window.removeEventListener('hashchange',follow);window.removeEventListener('popstate',follow)}
  },[visible])
  function navigate(event:MouseEvent<HTMLAnchorElement>,next:Library) {
    if(event.metaKey||event.ctrlKey||event.altKey||event.shiftKey)return
    event.preventDefault()
    show(next)
  }
  function show(next:Library) {
    if(location.hash!==`#${next}`)history.pushState(history.state,'',`#${next}`)
    requests.current.record++;setOpening(false);setLibrary(next);setPane('library');focusHeading()
  }
  function credential() {
    const current=liveSession.current, generation=current.generation, value=current.token
    return {token:value,live:()=>mounted.current&&!!value&&liveSession.current.token===value&&liveSession.current.generation===generation}
  }
  const refresh=useCallback(async()=>{
    const generation=liveSession.current.generation, credential=liveSession.current.token
    if(!credential)return
    const request=++requests.current.list
    const live=()=>mounted.current&&request===requests.current.list&&generation===liveSession.current.generation&&credential===liveSession.current.token
    setLoading(true);setLoadFailed(false)
    try {
      const [writeups,forms]=await Promise.all([fetchWriteUps(credential),fetchDigitalForms(credential)])
      if(!live())return
      const merged=new Map<string,SavedFormRow>([...writeups.map(row=>({...row,type:'write-up' as const})),...forms].map(row=>[`${row.type}:${row.id}`,row]))
      for(const [key,row] of savedHere.current)merged.set(key,row)
      setList([...merged.values()].filter(row=>!deleted.current.has(`${row.type}:${row.id}`)).sort((a,b)=>b.date.localeCompare(a.date)||a.employee.localeCompare(b.employee)))
    } catch(caught) {if(live()){setLoadFailed(true);if(caught instanceof StoreAuthError)liveSession.current.expire()}}
    finally {if(live())setLoading(false)}
  },[])
  useEffect(()=>{if(token&&visible)void refresh()},[token,session.generation,visible,refresh])
  const onActiveChange=useCallback((draft:Draft<FormDraftPayload<FormData>>|null)=>{setActiveDraft(draft);setDraftRefresh(value=>value+1)},[])
  useShellTask('forms',{onLock:token?session.expire:undefined})
  useShellTask('forms-context',{context:!token?null:pane==='editor'&&activeDraft?`${activeDraft.context.storeId} · ${activeDraft.context.businessDate}`:pane==='record'&&selection?.doc?`${selection.type==='write-up'?'':(selection.doc.form as DigitalForm).store+' · '}${selection.doc.form.date}`:null})
  useNavigationProtection({dirty:false,deviceSaved:true,busy,leave:()=>{requests.current.record++;setPane('library');setStarting(null);setResume(null);setDeleting(null)}})

  const openContext=activeDraft?`${activeDraft.context.storeId} · ${activeDraft.context.businessDate}`:''
  const alreadyOpen=()=>activeDraft?{key:'formsWorkspace.already' as const,params:{type:t(`forms.type.${slot!.type}`),context:openContext}}:undefined
  function openDraft(type:SavedFormType, initial:Draft<FormDraftPayload<FormData>>) {
    setSlot({type,id:crypto.randomUUID(),initial});setActiveDraft(null);setPane('editor');setStarting(null);setResume(null);setStatus(null);focusHeading()
  }
  function resumeDraft(type:SavedFormType, initial:Draft<FormDraftPayload<FormData>>) {
    if(mutationBusy.current)return
    setResume(null)
    void transitions.change(()=>openDraft(type,initial),alreadyOpen())
  }
  function startNew(choice:SavedFormType|'choose') {
    if(mutationBusy.current)return
    // Ask about open work before anything is typed; the modal then keeps that work unchanged.
    void transitions.change(()=>setStarting(choice),alreadyOpen())
  }
  function closeEditor() {
    setSlot(null);onActiveChange(null);setFilter({...NO_FILTER,status:'draft'});show('saved')
  }
  async function readRecord(row:Pick<SavedFormRow,'type'|'id'>,show=true) {
    const auth=credential();if(!auth.token)return
    const request=++requests.current.record
    const live=()=>auth.live()&&request===requests.current.record
    setOpening(true);setStatus(null)
    if(show){setSelection({...row,doc:null});setPane('record');focusHeading()}
    try {
      const doc=row.type==='write-up'?await fetchWriteUp(row.id,auth.token):await fetchDigitalForm(row.id,auth.token)
      if(live()){setSelection({...row,doc});savedHere.current.set(`${row.type}:${row.id}`,summary(row.type,row.id,doc.form,doc.label))}
    } catch(caught) {if(live()){setStatus(failure(caught));if(caught instanceof StoreAuthError)liveSession.current.expire()}}
    finally {if(live())setOpening(false)}
  }
  async function mutate(task:(auth:ReturnType<typeof credential>)=>Promise<void>) {
    if(mutationBusy.current)return
    const auth=credential();if(!auth.token)return
    mutationBusy.current=true;setBusy(true);setStatus(null)
    try {await task(auth)}
    catch(caught){if(auth.live()){setStatus(failure(caught));if(caught instanceof StoreAuthError)liveSession.current.expire()}}
    finally {if(auth.live()){mutationBusy.current=false;setBusy(false)}}
  }
  function save(type:SavedFormType,form:FormData,editor:FormEditorProps<FormData>) {
    const activeSlot=slotRef.current, draftId=editor.draft.id, submitted=structuredClone(form)
    void mutate(async auth=>{
      let accepted=false
      const same=()=>auth.live()&&slotRef.current===activeSlot
      try {
        let id:string,doc:DigitalFormDoc|undefined
        if(type==='write-up')id=await saveWriteUp(submitted as WriteUpForm,auth.token)
        else {doc=await saveDigitalForm(type,submitted as DigitalForm,auth.token);id=doc.id}
        accepted=true
        if(!same())return
        // Acknowledge before a subsequent GET. Its failure can only offer GET retry.
        editor.markSaved(id)
        savedHere.current.set(`${type}:${id}`,summary(type,id,doc?.form??submitted,doc?.label??''))
        setList(rows=>[summary(type,id,doc?.form??submitted,doc?.label??''),...(rows??[]).filter(row=>row.type!==type||row.id!==id)].sort((a,b)=>b.date.localeCompare(a.date)||a.employee.localeCompare(b.employee)))
        const recordRequest=++requests.current.record
        setSelection({type,id,doc:doc??null})
        if(paneRef.current==='editor'){setPane('record');focusHeading()}
        setStatus({key:'formsWorkspace.saveConfirmed'})
        if(type==='write-up') {
          try {
            const saved=await fetchWriteUp(id,auth.token)
            if(same()&&recordRequest===requests.current.record)setSelection({type,id,doc:saved})
          } catch(caught) {
            if(!same()||recordRequest!==requests.current.record)return
            setStatus({key:'formsWorkspace.savedReadFailed'})
            if(caught instanceof StoreAuthError)liveSession.current.expire()
          }
        }
      } catch(caught) {
        if(!same()||editor.draft.id!==draftId)return
        if(caught instanceof StoreAuthError){liveSession.current.expire();return}
        const reason=failure(caught)
        setStatus(accepted?{key:'formsWorkspace.savedReadFailed'}:reason.key==='errors.unavailable'?{key:'formsWorkspace.unconfirmed'}:reason)
      }
    })
  }
  function labelRecord(label:string) {
    const target=selectionRef.current;if(!target?.doc)return
    void mutate(async auth=>{
      let doc:WriteUpDoc|DigitalFormDoc
      if(target.type==='write-up'){const acknowledged=await saveWriteUpLabel(target.id,label,auth.token);doc={...target.doc!,...acknowledged}}
      else doc=await saveDigitalFormLabel(target.id,label,auth.token)
      if(!auth.live())return
      const row=summary(target.type,target.id,doc.form,doc.label);savedHere.current.set(`${target.type}:${target.id}`,row)
      setList(rows=>rows?.map(value=>value.type===target.type&&value.id===target.id?row:value)??null)
      if(selectionRef.current?.id===target.id&&selectionRef.current.type===target.type)setSelection({...target,doc})
      setStatus({key:'formsWorkspace.labelSaved'})
    })
  }
  function deleteRecord() {
    const target=deleting;if(!target)return
    void mutate(async auth=>{
      await deleteSavedForm(target,auth.token)
      if(!auth.live())return
      const key=`${target.type}:${target.id}`;deleted.current.add(key);savedHere.current.delete(key)
      setList(rows=>rows?.filter(row=>row.type!==target.type||row.id!==target.id)??null)
      if(selectionRef.current?.id===target.id&&selectionRef.current.type===target.type){requests.current.record++;setSelection(null);setPane('library')}
      setDeleting(null);setStatus({key:'formsWorkspace.deleted'});void refresh();focusHeading()
    })
  }
  const recordValue=selection?.doc?asValue(selection.type,selection.doc.form):null
  const printable=pane==='record'?recordValue:pane==='editor'&&activeDraft?asValue(slot!.type,activeDraft.payload.form):null
  return <><InternalTheme><div className={styles.workspace}>
    <div className={styles.screen}>
      <div className={styles.titleRow}><h1>{t('shell.forms')}</h1><div className={kit.titleActions}>
        {visible&&token&&activeDraft&&pane!=='editor'&&<StillOpen items={[{id:'form',title:t(`forms.type.${slot!.type}`),context:openContext,onOpen:()=>{setPane('editor');focusHeading()}}]}/>}
        {token&&<Button data-forms-new onClick={()=>startNew('choose')} disabled={busy} variant="primary">{t('formsWorkspace.new')}</Button>}</div></div>
      <nav aria-label={t('formsWorkspace.navigation')} className={styles.views}>{LIBRARIES.map(value=><a key={value} data-local-view="true" href={`#${value}`} aria-current={pane==='library'&&library===value?'page':undefined} onClick={event=>navigate(event,value)}>{t(`formsWorkspace.${value}`)}</a>)}</nav>
      <h2 ref={heading} tabIndex={-1} data-forms-heading className={styles.heading}>{pane==='editor'&&slot?t(`forms.type.${slot.type}`):pane==='record'?t('formsWorkspace.record'):t(`formsWorkspace.${library}`)}</h2>
      {(library==='saved'||pane!=='library')&&!token&&visible&&<CodeGate onUnlock={session.unlock} title={t(pane==='editor'?'formsWorkspace.new':'formsWorkspace.saved')}/>}
      <div hidden={!token}>
        {status&&<p role="status" className={styles.status}>{t(status.key,status.params)}</p>}
        {unlocked&&<>
          <section hidden={pane!=='library'||library!=='saved'} data-forms-library="saved"><FormsList list={list} failed={loadFailed} loading={loading} busy={busy} filter={filter} setFilter={setFilter} refreshKey={draftRefresh} onRefresh={()=>void refresh()} onOpen={row=>void readRecord(row)} onDelete={row=>{setStatus(null);setDeleting(row)}} onResume={setResume}/></section>
          <section hidden={pane!=='editor'} data-form-editor>{slot&&<ActiveForm key={slot.id} slot={slot} busy={busy} onActiveChange={onActiveChange} onClose={closeEditor} onSave={save}/>}</section>
          <section hidden={pane!=='record'} data-form-record data-form-record-type={selection?.type} data-form-record-id={selection?.id}>
            <div className={styles.actions}><Button onClick={()=>{show('saved');void refresh()}}>{t('formsWorkspace.back')}</Button><Button data-forms-print-action disabled={!recordValue} onClick={()=>window.print()}>{t('common.print')}</Button>{selection?.doc&&<Button disabled={busy} onClick={()=>{setStatus(null);setDeleting(summary(selection.type,selection.id,selection.doc!.form,selection.doc!.label))}}>{t('formsWorkspace.deleteForm')}</Button>}</div>
            {opening&&<p role="status">{t('common.loading')}</p>}
            {!selection?.doc&&selection&&!opening&&<Button onClick={()=>void readRecord(selection)}>{t('formsWorkspace.retryRecord')}</Button>}
            {selection?.doc&&recordValue&&<>
              <LabelEditor key={`${selection.type}:${selection.id}`} doc={selection.doc} busy={busy} onSave={labelRecord}/>
              <p className="my-3">{t('formsWorkspace.immutable')}</p>
              {selection.type==='write-up'&&<p className="my-3">{t('formsWorkspace.storeUnavailable')}</p>}
              <Paper emphasis="active"><PaperForm value={recordValue} idPrefix="saved-form"/></Paper>
            </>}
          </section>
        </>}
      </div>
      <section hidden={pane!=='library'||library!=='blank'} data-forms-library="blank"><BlankForms busy={busy} onNew={startNew}/></section>
      {filesVisited&&<WorkspaceVisibility.Provider value={filesShown}><section hidden={!filesShown} data-forms-library="files"><FilesWorkspace/></section></WorkspaceVisibility.Provider>}
      {visible&&starting&&<StartDialog type={starting==='choose'?null:starting} unlocked={!!token} busy={busy} onUnlock={session.unlock} onClose={()=>setStarting(null)} onStart={openDraft}/>}
      {visible&&token&&resume&&<ResumeDialog source={resume} busy={busy} onClose={()=>setResume(null)} onResume={preparer=>resumeDraft(resume.formType,newDraft(resume.draft.context,preparer,resume.draft.payload,{source:resume.draft}))}/>}
      {visible&&token&&deleting&&<Modal footer={false} title={t('forms.deleteTitle')} onClose={()=>{if(!busy){setDeleting(null);setStatus(null)}}}><p>{t(`forms.type.${deleting.type}`)} · {deleting.employee} · {deleting.date}{deleting.store&&` · ${deleting.store}`}</p><p className="my-3">{t('forms.deleteDescription')}</p>{status&&<p role="alert">{t(status.key,status.params)}</p>}<div className={styles.actions}><Button autoFocus disabled={busy} onClick={()=>setDeleting(null)}>{t('feedback.cancel')}</Button><Button variant="primary" disabled={busy} onClick={deleteRecord}>{t('forms.delete')}</Button></div></Modal>}
    </div>
    </div></InternalTheme>
    <div className={styles.print} data-forms-print hidden={!token||!printable}>{printable&&<PaperForm value={printable} print idPrefix="print-form"/>}</div>
  </>
}

function ActiveForm({slot,busy,onActiveChange,onClose,onSave}:{slot:Slot;busy:boolean;onClose:()=>void;onActiveChange:(draft:Draft<FormDraftPayload<FormData>>|null)=>void;onSave:(type:SavedFormType,form:FormData,editor:FormEditorProps<FormData>)=>void}) {
  const validate=useCallback((value:unknown):value is FormData=>slot.type==='write-up'?isWriteUpDraft(value):isDigitalForm(value,slot.type),[slot.type])
  return <FormDraftWorkspace<FormData> initialDraft={slot.initial} onActiveChange={onActiveChange} onClose={onClose} busy={busy} validateForm={validate}>
    {editor=><Editor key={editor.draft.id} type={slot.type} editor={editor} busy={busy} onSave={form=>onSave(slot.type,form,editor)}/>}
  </FormDraftWorkspace>
}
function Editor({type,editor,busy,onSave}:{type:SavedFormType;editor:FormEditorProps<FormData>;busy:boolean;onSave:(form:FormData)=>void}) {
  const {t}=useInternalLanguage(), [form,setForm]=useState(editor.draft.payload.form), [review,setReview]=useState(false), [attempted,setAttempted]=useState(false), [acknowledged,setAcknowledged]=useState<string|null>(null)
  const issues=formIssues(asValue(type,form)), alreadySaved=!!editor.draft.payload.savedId&&editor.draft.payload.savedId!==acknowledged
  const title=useRef<HTMLHeadingElement>(null)
  const focus=()=>requestAnimationFrame(()=>title.current?.focus())
  const change=(next:FormValue)=>{setForm(next.form);editor.persist(next.form)}
  function submit(event:FormEvent) {
    event.preventDefault();if(busy||alreadySaved)return
    setAttempted(true)
    if(issues.length){requestAnimationFrame(()=>focusField(`form-field-${issues[0].field}`));return}
    if(review)onSave(form)
    else {setReview(true);focus()}
  }
  return <form onSubmit={submit} noValidate>
    <div className={styles.actions}><h3 ref={title} tabIndex={-1}>{t(review?'formsWorkspace.review':'formsWorkspace.edit')}</h3><Button data-forms-print-action onClick={()=>window.print()}>{t('common.print')}</Button></div>
    {alreadySaved&&<div role="alert" className={styles.notice}><p>{t('formsWorkspace.alreadySaved')}</p><Button onClick={()=>{setAcknowledged(editor.draft.payload.savedId);setReview(false);focus()}}>{t('formsWorkspace.editNew')}</Button></div>}
    {review&&<p className={styles.notice}>{t('formsWorkspace.immutable')}</p>}
    {!review&&<p className="my-3">{t('formsWorkspace.requiredHelp')}</p>}
    {attempted&&!review&&<ErrorSummary issues={issues.map(issue=>({fieldId:`form-field-${issue.field}`,message:issue.message}))}/>}
    <Paper emphasis="active"><fieldset disabled={busy||alreadySaved} className="min-w-0"><div data-form-review={review||undefined}><PaperForm value={asValue(type,form)} showContext={false} onChange={!review&&!alreadySaved?change:undefined} issues={attempted?issues:[]}/></div></fieldset></Paper>
    <div className={styles.actions}>{review&&<Button disabled={busy} onClick={()=>{setReview(false);focus()}}>{t('formsWorkspace.editAnswers')}</Button>}<Button type="submit" variant="primary" busy={busy} disabled={alreadySaved}>{t(review?'formsWorkspace.save':'formsWorkspace.reviewAction')}</Button></div>
  </form>
}
function LabelEditor({doc,busy,onSave}:{doc:Pick<WriteUpDoc,'label'|'createdAt'|'labelUpdatedAt'>;busy:boolean;onSave:(label:string)=>void}) {
  const {t}=useInternalLanguage(),[label,setLabel]=useState(doc.label)
  return <form onSubmit={event=>{event.preventDefault();if(!busy&&label.trim()!==doc.label)onSave(label.trim())}} className={styles.labelEditor}>
    <div><label htmlFor="forms-label">{t('formsWorkspace.label')}</label><p id="forms-label-help">{t('formsWorkspace.labelHelp')}</p><input id="forms-label" aria-describedby="forms-label-help" value={label} maxLength={120} onChange={event=>setLabel(event.target.value)}/></div><Button type="submit" disabled={busy||label.trim()===doc.label} variant="primary">{t('formsWorkspace.saveLabel')}</Button><p>{t('formsWorkspace.savedTime',{time:new Date(doc.createdAt).toLocaleString()})}{doc.labelUpdatedAt&&` · ${t('formsWorkspace.labelTime',{time:new Date(doc.labelUpdatedAt).toLocaleString()})}`}</p>
  </form>
}
function BlankForms({busy,onNew}:{busy:boolean;onNew:(type:SavedFormType)=>void}) {
  const {t}=useInternalLanguage(),base=process.env.NEXT_PUBLIC_BASE_PATH??''
  return <><p className="mb-5">{t('formsWorkspace.blankHelp')}</p><ul className={styles.blanks}>{BLANK_FORMS.map(({file,digital},index)=>{
    const title=t(`formsWorkspace.blank.${index}` as Parameters<typeof t>[0]), pdf=file.endsWith('.pdf')
    return <li key={file} data-file-kind={fileKind(file)}>
      <a href={blankFormHref(base,file)} download={!pdf||undefined} target={pdf?'_blank':undefined} rel={pdf?'noopener':undefined}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={blankFormPreview(base,file)} alt="" loading="lazy"/>
        <span className={styles.blankTitle}><FileBadge name={file}/><span>{title}</span></span>
      </a>
      {digital&&<Button icon="plus" data-forms-blank-new={digital} disabled={busy} aria-label={`${t('formsWorkspace.new')} · ${title}`} onClick={()=>onNew(digital)}>{t('formsWorkspace.new')}</Button>}
    </li>})}</ul>
    {/* Linked, not copied: these agencies replace their forms, and an old copy is not valid. */}
    <p className="mt-5" data-official-forms>{t('formsWorkspace.officialHelp')}{' '}
      <a className="underline" href="https://www.irs.gov/forms-pubs/about-form-w-4" target="_blank" rel="noopener">{t('formsWorkspace.officialW4')}</a>{' · '}
      <a className="underline" href="https://www.uscis.gov/i-9" target="_blank" rel="noopener">{t('formsWorkspace.officialI9')}</a></p></>
}
/** Everything a new form needs before its first field. `type` is null when the person still has to pick one. */
function StartDialog({type:preset,unlocked,busy,onUnlock,onClose,onStart}:{type:SavedFormType|null;unlocked:boolean;busy:boolean;onUnlock:(token:string)=>void;onClose:()=>void;onStart:(type:SavedFormType,draft:Draft<FormDraftPayload<FormData>>)=>void}) {
  const {t}=useInternalLanguage()
  return <Modal footer={!unlocked} title={t(preset?`forms.type.${preset}`:'formsWorkspace.new')} onClose={onClose}>
    {unlocked?<StartFields preset={preset} busy={busy} onClose={onClose} onStart={onStart}/>:<CodeGate onUnlock={onUnlock} title={t('formsWorkspace.new')}/>}
  </Modal>
}
function StartFields({preset,busy,onClose,onStart}:{preset:SavedFormType|null;busy:boolean;onClose:()=>void;onStart:(type:SavedFormType,draft:Draft<FormDraftPayload<FormData>>)=>void}) {
  const {t}=useInternalLanguage(),[type,setType]=useState(preset),[date,setDate]=useState(()=>new Date().toLocaleDateString('en-CA')),[name,setName]=useState('')
  // Never guess a store: the first form on a device asks, later ones reuse the answer.
  const [store,setStore]=useState<CashoutStore|''>(()=>{try{return CASHOUT_STORES.find(value=>value===localStorage.getItem(STORE_KEY))??''}catch{return ''}})
  useEffect(()=>{if(preset)requestAnimationFrame(()=>document.getElementById('form-draft-preparer')?.focus())},[preset])
  const day=businessDate(date), preparer=name.trim()
  function submit(event:FormEvent) {
    event.preventDefault()
    if(busy||!type||!day||!preparer||!store)return
    try{localStorage.setItem(STORE_KEY,store)}catch{/* asks again next time */}
    const form:FormData=type==='write-up'?emptyWriteUp(day):{...emptyDigitalForm(type,day),store,preparedBy:preparer}
    onStart(type,newDraft<FormDraftPayload<FormData>>({task:'form',formType:type,storeId:store,businessDate:day},preparer,{form,savedId:null}))
  }
  return <form onSubmit={submit} className={styles.start}>
    {!preset&&<fieldset><legend>{t('forms.type')}</legend>{SAVED_FORM_TYPES.map(value=><label key={value} data-forms-new-type={value}><input type="radio" name="form-draft-type" required checked={type===value} onChange={()=>setType(value)}/>{t(`forms.type.${value}`)}</label>)}</fieldset>}
    <div><label htmlFor="form-draft-date">{t('common.date')}</label><input id="form-draft-date" type="date" required value={date} onChange={event=>setDate(event.target.value)}/></div>
    <div><label htmlFor="form-draft-preparer">{t('files.yourName')}</label><input id="form-draft-preparer" required pattern=".*\S.*" maxLength={120} autoComplete="name" value={name} onChange={event=>setName(event.target.value)}/></div>
    <div><label htmlFor="form-draft-store">{t('common.store')}</label><select id="form-draft-store" required value={store} onChange={event=>setStore(event.target.value as CashoutStore|'')}><option value="">{t('files.chooseStore')}</option>{CASHOUT_STORES.map(value=><option key={value} value={value}>{STORE_LABELS[value]}</option>)}</select></div>
    <div className={styles.startActions}><Button onClick={onClose}>{t('feedback.cancel')}</Button><Button type="submit" variant="primary" disabled={busy}>{t('drafts.startNew')}</Button></div>
  </form>
}
function ResumeDialog({source,busy,onClose,onResume}:{source:ReadyFormDraftSource;busy:boolean;onClose:()=>void;onResume:(preparer:string)=>void}) {
  const {t}=useInternalLanguage(),[preparer,setPreparer]=useState(source.draft.preparer)
  return <Modal title={t('drafts.resumeCopy')} onClose={onClose}><form onSubmit={event=>{event.preventDefault();if(preparer.trim()&&!busy)onResume(preparer.trim())}}><p className="my-3">{t(`forms.type.${source.formType}`)} · {source.draft.context.storeId} · {source.draft.context.businessDate}</p><label htmlFor="forms-resume-preparer">{t('drafts.preparer')}</label><input id="forms-resume-preparer" value={preparer} maxLength={120} onChange={event=>setPreparer(event.target.value)}/><p className="my-3">{t('drafts.preparerHelp')}</p><Button type="submit" variant="primary" disabled={busy||!preparer.trim()}>{t('drafts.resumeCopy')}</Button></form></Modal>
}

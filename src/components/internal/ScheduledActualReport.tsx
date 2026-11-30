'use client'
import { useManagerSession } from './ManagerSession'
import { useImportAccess } from './useImportAccess'

import { useShellTask } from './ShellTask'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useInternalLanguage } from './InternalLanguage'
import { useConfirmation } from './Feedback'
import ScheduleIdentityMapping from './ScheduleIdentityMapping'
import { getDirectory, getHistory, getPublishedHours, ImportApiError } from '@/lib/converter/import-api'
import { weeksInPeriod } from '@/lib/converter/published-hours'
import { compareScheduledActual, defaultImportSelection, type ComparisonInput } from '@/lib/converter/scheduled-actual'
import { InternalTheme } from './ui/Theme'
import { Button, Paper } from './ui/controls'
import { PaperSheet, SheetHeading, SheetLine, SheetRow, StoreMark, paperDate } from './SheetKit'
import type { SheetStart } from './CashStart'
import kit from './sheet-kit.module.css'
import styles from './import-history-workspace.module.css'
import type { StoreId } from '@/lib/internal-tools/contracts'
export default function ScheduledActualReport({token,start:opening,onOpen,onClose}:{token:string;start:SheetStart|null;onOpen:(context:string|null)=>void;onClose:(show:'sheets')=>void}){
 const failureKey = useImportAccess(), session = useManagerSession()
 const {t}=useInternalLanguage(),confirmation=useConfirmation(),[start,setStart]=useState(''),[end,setEnd]=useState(''),[store,setStore]=useState('both'),[preparer,setPreparer]=useState(''),[busy,setBusy]=useState(false),[status,setStatus]=useState(''),[inputs,setInputs]=useState<ComparisonInput[]|null>(null),[scope,setScope]=useState({start:'',end:'',store:''}),[selected,setSelected]=useState<Set<string>>(new Set()),[report,setReport]=useState<ReturnType<typeof compareScheduledActual>|null>(null),[loadVersion,setLoadVersion]=useState(0)
 const [open,setOpen]=useState(false),opened=[store==='both'?t('shell.bothStores'):store,start&&end?`${start} – ${end}`:''].filter(Boolean).join(' · ')
 useEffect(()=>{onOpen(open?opened:null)},[open,opened,onOpen])
 useShellTask('comparison', {context:[store==='both'?t('shell.bothStores'):store,start,end].filter(Boolean).join(' · ')})
 const [mappingBusy,setMappingBusy] = useState<Set<string>>(new Set())
 const mappingOperation = useCallback((storeId:string,pending:boolean)=>setMappingBusy(old=>{if(old.has(storeId)===pending)return old;const next=new Set(old);if(pending)next.add(storeId);else next.delete(storeId);return next}),[])
 const running=useRef(false),request=useRef(0),credential=useRef(token);credential.current=token
 const sessionGeneration = useRef(session.generation); sessionGeneration.current = session.generation
 useEffect(()=>{request.current++;running.current=false;setBusy(false)},[session.generation])
 const matches=scope.start===start&&scope.end===end&&scope.store===store
 const number=(value:number|null)=>value===null?t('salesReview.missingValue'):String(Math.round(value*1000000)/1000000)
 async function load(next={start,end,store},fresh=false){
  const {start,end,store}=next
  if(running.current||mappingBusy.size||!token)return
  try{weeksInPeriod(start,end)}catch{setStatus('comparison.period');return}
  const capturedToken=token,capturedGeneration=session.generation
  if(inputs&&!fresh&&!await confirmation.ask({key:'comparison.reload'},true))return
  if(capturedToken!==credential.current||capturedGeneration!==sessionGeneration.current)return
  const at=++request.current;running.current=true;setBusy(true);setStatus('comparison.loading')
  try{
   const stores:StoreId[]=store==='both'?['CR2','CR3']:[store as StoreId]
   const next=await Promise.all(stores.map(async storeId=>{
    const [directory,page,history]=await Promise.all([getDirectory(storeId,token),getPublishedHours(storeId,start,end,token),getHistory(storeId,'hours',start,end,token)])
    return {storeId,directory,page,imports:history.records,hasMore:!!history.nextCursor,nextCursor:history.nextCursor}
   }))
   if(at!==request.current||capturedToken!==credential.current||capturedGeneration!==sessionGeneration.current)return
   setInputs(next);setScope({start,end,store});setSelected(defaultImportSelection(next));setReport(null);setLoadVersion(v=>v+1);setStatus('comparison.loaded')
  }catch(e){if(at===request.current&&capturedToken===credential.current&&capturedGeneration===sessionGeneration.current)setStatus(failureKey(e))}
  finally{if(at===request.current){running.current=false;setBusy(false)}}
 }
 const [notes,setNotes]=useState(false)
 // Editing only hides a finished report, so a failed reload never loses it.
 const [editing,setEditing]=useState(false),viewing=!!report&&!!token&&!editing
 const started=useRef('')
 useEffect(()=>{
  if(!opening||!token||started.current===opening.nonce)return
  started.current=opening.nonce
  const next={start:opening.start,end:opening.end,store:opening.store}
  setStart(next.start);setEnd(next.end);setStore(next.store);setPreparer(opening.name);setInputs(null);setReport(null);setEditing(false);setScope({start:'',end:'',store:''});setOpen(true)
  void load(next,true)
 },[opening,token])  // eslint-disable-line react-hooks/exhaustive-deps -- each nonce opens once
 function close(){
  if(busy||mappingBusy.size)return
  request.current++;setInputs(null);setReport(null);setStatus('');setStart('');setEnd('');setPreparer('');setOpen(false);onClose('sheets')
 }
 async function loadMore(input:ComparisonInput){
  if(running.current||mappingBusy.size||!token||!input.nextCursor)return
  const at=request.current,capturedToken=token,capturedGeneration=session.generation;running.current=true;setBusy(true)
  try{const page=await getHistory(input.storeId,'hours',input.page.start,input.page.end,token,input.nextCursor);if(at!==request.current||capturedToken!==credential.current||capturedGeneration!==sessionGeneration.current)return;setInputs(old=>old?.map(item=>item.storeId===input.storeId?{...item,imports:[...item.imports,...page.records.filter(record=>!item.imports.some(r=>r.id===record.id))],hasMore:!!page.nextCursor,nextCursor:page.nextCursor}:item)??null);setReport(null)}catch(e){if(at===request.current&&capturedGeneration===sessionGeneration.current)setStatus(failureKey(e))}finally{if(at===request.current){running.current=false;setBusy(false)}}
 }
 const noticeGroups = report ? [...new Set(report.limitations.map(notice=>notice.code))].map(code=>({code,notices:report.limitations.filter(notice=>notice.code===code)})) : []
 function compare(){if(inputs&&matches){setReport(compareScheduledActual(inputs,start,end,selected));setEditing(false)}}
 return <InternalTheme><div className={`comparison-print ${styles.sheet}`}>
  <div className={`${kit.bar} print:hidden`}><div><p className="font-medium">{t('sheets.working',{context:[opened,preparer].filter(Boolean).join(' · ')})}</p></div>
   <div><Button disabled={busy||!!mappingBusy.size} onClick={close}>{t('sheets.close')}</Button></div></div>
  <SheetHeading step={viewing?'ready':'fill'}>{viewing&&<Button icon="print" onClick={()=>window.print()}>{t('common.print')}</Button>}</SheetHeading>
  {confirmation.dialog}
  {!token&&<p className="mt-2 text-sm">{t('mapping.unlock')}</p>}
  <div hidden={viewing} className="print:hidden"><Paper emphasis="active"><PaperSheet title={t('sheets.comparison.title')}>
   <fieldset disabled={busy} className={`${kit.visit} min-w-0`}>
    <SheetRow><SheetLine label={t('imports.startDate')} id="comparison-start"><input id="comparison-start" type="date" value={start} onChange={e=>setStart(e.target.value)}/></SheetLine>
     <SheetLine label={t('imports.endDate')} id="comparison-end"><input id="comparison-end" type="date" value={end} onChange={e=>setEnd(e.target.value)}/></SheetLine></SheetRow>
    <SheetRow><SheetLine label={t('common.store')} id="comparison-store"><select id="comparison-store" value={store} onChange={e=>setStore(e.target.value)}><option value="both">{t('comparison.both')}</option><option value="CR2">CR2</option><option value="CR3">CR3</option></select></SheetLine>
     <SheetLine label={t('sheets.paper.name')} id="comparison-preparer"><input id="comparison-preparer" value={preparer} maxLength={120} onChange={e=>setPreparer(e.target.value)}/></SheetLine></SheetRow>
   </fieldset>
   <section className={kit.section} hidden={!token}><h4>{t('sheets.comparison.sources')}</h4>
    {inputs&&matches&&<ul data-comparison-found>{inputs.map(input=><li key={input.storeId}>{t('sheets.comparison.found',{store:input.storeId,imports:input.imports.length,schedules:input.page.publications.filter(item=>item.status==='published').length})}</li>)}</ul>}
    <p role="status" className="mt-2 text-sm">{status==='comparison.loaded'?t('sheets.comparison.ready'):status?t(status as 'comparison.loaded'):''}</p>
   </section>
  </PaperSheet></Paper>
  <details className={kit.checks}><summary>{t('sheets.comparison.details')}</summary><p>{t('comparison.scope')}</p></details>
  <div className="my-5 flex flex-wrap gap-3">
   <Button id="comparison-load" variant={inputs&&matches?undefined:'primary'} disabled={!token||busy||!!mappingBusy.size} onClick={()=>void load()}>{t('sheets.comparison.load')}</Button>
   {inputs&&token&&<Button id="comparison-run" variant={matches?'primary':undefined} disabled={!matches||busy||!!mappingBusy.size} onClick={compare}>{t('sheets.comparison.run')}</Button>}
   {report&&token&&<Button data-comparison-back disabled={busy} onClick={()=>setEditing(false)}>{t('sheets.comparison.back')}</Button>}
  </div></div>
  {viewing&&<div className="mb-4 print:hidden"><Button data-comparison-edit disabled={busy||!!mappingBusy.size} onClick={()=>setEditing(true)}>{t('sheets.edit')}</Button></div>}
  {report&&<Paper emphasis="active" hidden={!viewing}><PaperSheet title={t('sheets.comparison.title')}><section aria-labelledby="comparison-result-title">
   <h4 id="comparison-result-title" className="sr-only">{t('comparison.result')}</h4>
   <div className={kit.visit} data-report-context>
    <SheetRow><SheetLine label={t('sheets.paper.store')}><StoreMark store={report.storeTotals.length>1?'both':report.storeTotals[0]?.storeId??''}/></SheetLine><SheetLine label={t('sheets.paper.period')}>{paperDate(report.start)} – {paperDate(report.end)}</SheetLine></SheetRow>
    <SheetRow><SheetLine label={t('sheets.paper.name')}>{preparer}</SheetLine></SheetRow>
   </div>
   {!matches&&<p role="alert" className="mt-2">{t('comparison.stale')}</p>}
   <div className="mt-3 max-w-full overflow-auto" tabIndex={0} role="region" aria-label={t('comparison.employees')}><table className={`${kit.ruled} ${kit.auto} min-w-[40rem]`}><thead><tr>{['sheets.hours.employee','common.store','sheets.comparison.worked','sheets.hours.regular','sheets.hours.overtime','sheets.comparison.scheduled','sheets.comparison.gap'].map(key=><th className="p-2" key={key}>{t(key as 'common.store')}</th>)}</tr></thead><tbody>{report.employees.map(row=><tr key={`${row.storeId}:${row.employeeId}`}><th scope="row" className="border-b p-2 font-medium">{row.name}</th><td className="p-2">{row.storeId}</td><td className="p-2">{number(row.actualHours)}</td><td className="p-2">{number(row.regularHours)}</td><td className="p-2">{number(row.overtimeHours)}</td><td className="p-2">{number(row.scheduledMinutes===null?null:row.scheduledMinutes/60)}</td><td className="p-2">{number(row.actualHours===null||row.scheduledMinutes===null?null:row.actualHours-row.scheduledMinutes/60)}</td></tr>)}</tbody></table></div>
   <section className={kit.section}><h4>{t('sheets.comparison.byStore')}</h4><div className="mt-3 max-w-full overflow-auto" tabIndex={0} role="region" aria-label={t('comparison.perStore')}><table className={`${kit.ruled} ${kit.auto} min-w-[36rem]`}><thead><tr>{['common.store','sheets.comparison.worked','sheets.hours.regular','sheets.hours.overtime','sheets.comparison.scheduled','sheets.comparison.unmatched'].map(key=><th className="p-2" key={key}>{t(key as 'common.store')}</th>)}</tr></thead><tbody>{report.storeTotals.map(total=><tr key={total.storeId} data-comparison-store={total.storeId}><th scope="row" className="p-2">{total.storeId}</th><td className="p-2">{total.selectedImports?number(total.includedHours):t('salesReview.missingValue')}</td><td className="p-2">{total.selectedImports?number(total.regularHours):t('salesReview.missingValue')}</td><td className="p-2">{total.selectedImports?number(total.overtimeHours):t('salesReview.missingValue')}</td><td className="p-2">{number(total.scheduledMinutes===null?null:total.scheduledMinutes/60)}</td><td className="p-2">{total.selectedImports?number(total.unmatchedActualHours):t('salesReview.missingValue')}</td></tr>)}</tbody></table></div></section>
   <p className="mt-4 text-sm">{t('comparison.estimate')}</p>
   {/* A closed <details> never prints, so a button folds these on screen and paper always has them. */}
   <Button variant="quiet" className="mt-4 print:hidden" data-comparison-notes aria-expanded={notes} aria-controls="comparison-notes" onClick={()=>setNotes(!notes)}>{t('sheets.comparison.notes',{count:noticeGroups.length})}</Button>
   <div id="comparison-notes" className={notes?undefined:'hidden print:block'}>
    <ul className={`${styles.screenNotices} mt-3 space-y-3 text-sm text-amber-950`} aria-label={t('comparison.limitations')}>{noticeGroups.map(group=><li key={group.code}><p>{t(`comparison.${group.code}`)} · {t('historyHub.notices',{count:group.notices.length})}</p><details><summary>{t('historyHub.details')}</summary><ul>{group.notices.map((notice,index)=><li key={index}>{notice.storeId} {notice.stationId} {notice.weekStart} {notice.count??''}</li>)}</ul></details></li>)}</ul>
    <h4 className="mt-4 font-semibold">{t('historyHub.coverage')}</h4><div className={styles.coverage}>{report.storeTotals.map(total=><div key={total.storeId}><p>{t('historyHub.coverageStore',{store:total.storeId,imports:total.selectedImports,rows:total.includedRows,excluded:total.excludedRows,publications:total.publishedSnapshots})}</p><p>{t('historyHub.quarantine',{duplicates:total.skippedDuplicateImports,overlaps:total.skippedOverlappingImports})}</p></div>)}</div><p className="mt-3 text-sm" data-comparison="combined">{t('comparison.combined',{actual:number(report.combinedTotals.includedHours),scheduled:number(report.combinedTotals.scheduledMinutes===null?null:report.combinedTotals.scheduledMinutes/60),people:report.combinedTotals.uniqueMappedEmployees})}</p>
    <h4 className="mt-4 font-semibold">{t('comparison.combinedEmployees')}</h4><ul className="mt-2 grid gap-3 sm:grid-cols-2">{report.combinedEmployees.map(row=><li key={row.employeeId} className="break-words rounded border p-3 text-sm"><p className="font-semibold">{row.name} · {row.stores.join(' + ')}</p><p className="break-all text-xs">{row.employeeId}</p><dl>{([['comparison.actual',row.actualHours],['comparison.regular',row.regularHours],['comparison.overtime',row.overtimeHours],['comparison.scheduled',row.scheduledMinutes===null?null:row.scheduledMinutes/60]] as const).map(([key,value])=><div key={key}><dt className="inline">{t(key)}: </dt><dd className="inline">{number(value)}</dd></div>)}</dl></li>)}</ul>
    <ul className="mt-3 text-sm">{report.employees.map(row=><li key={`${row.storeId}:${row.employeeId}`} className="break-words">{row.name} · {row.storeId} · {row.employeeId}<details><summary>{t('comparison.sourceAssignments')}</summary><ul>{row.sourceRefs.map((ref,index)=><li key={index} className="break-all text-xs">{ref}</li>)}</ul></details></li>)}</ul>
    <details className="mt-4 text-sm"><summary className="min-h-11 cursor-pointer py-2">{t('comparison.evidence')}</summary><p className="break-all">{report.sources.map(source=>`${source.storeId} ${source.id} rev ${source.revision} / mapping ${source.mappingRevision}`).join(' · ')}</p><ul>{report.sourceExceptions.map(row=><li key={`${row.storeId}:${row.jobId}:${row.sourceRow}`} className="break-words">{row.storeId} · {t('salesReview.row',{row:row.sourceRow})} · {row.values.Employee} · {row.issues.map(issue=>t(`hoursReview.${issue}` as 'hoursReview.open')).join(' · ')}</li>)}{report.unmatchedActual.map(row=><li key={`${row.storeId}:${row.jobId}:${row.sourceRow}`} className="break-words">{row.storeId} · {row.name} · {row.externalId} · {t('salesReview.row',{row:row.sourceRow})} · {row.hours}</li>)}{report.publications.map(pub=><li key={`${pub.stationId}:${pub.weekStart}`} className="mt-2 break-all">{pub.stationId} · {pub.weekStart} · {pub.status} · rev {pub.revision??'—'} · {pub.fingerprint??'—'}</li>)}</ul></details><p className="mt-2 text-sm">{report.generatedAt}</p>
   </div>
   <ul className={styles.printNotices}>{report.limitations.map((notice,index)=><li key={index}>{t(`comparison.${notice.code}`)} {notice.storeId} {notice.stationId} {notice.weekStart} {notice.count??''}</li>)}</ul>
  </section></PaperSheet></Paper>}
  {viewing&&<div className="mt-5 print:hidden"><button id="comparison-download" type="button" onClick={()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=`scheduled-actual-${report.start}-${report.end}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}} className="min-h-11 border px-3 py-2">{t('comparison.download')}</button></div>}
  <details hidden={!token} className={`${kit.checks} print:hidden`} data-comparison-controls><summary>{t('historyHub.sourceControls')}</summary>  {inputs&&<div hidden={!token} className="mt-4"><p className="text-sm">{t('comparison.loadedScope',{start:scope.start,end:scope.end,store:scope.store==='both'?t('comparison.both'):scope.store})}</p>{!matches&&<p role="alert" className="mt-2 text-sm text-amber-900">{t('comparison.stale')}</p>}
   <fieldset disabled={busy || !matches || !!mappingBusy.size} className="min-w-0">{inputs.map(input=><div key={`${input.storeId}:${loadVersion}`}>
    <h3 className="mt-4 font-semibold">{t('comparison.imports')} · {input.storeId}</h3>
    {!input.imports.length&&<p className="mt-2 text-sm">{t('comparison.missing_history')}</p>}
    <ul className="mt-2 space-y-2">{input.imports.map(record=><li key={record.id} className="break-words text-sm"><label className="flex min-h-11 items-start gap-2"><input type="checkbox" data-comparison-import={record.id} checked={selected.has(`${input.storeId}:${record.id}`)} onChange={e=>{setSelected(old=>{const next=new Set(old);if(e.target.checked)next.add(`${input.storeId}:${record.id}`);else next.delete(`${input.storeId}:${record.id}`);return next});setReport(null)}} className="mt-1 size-5 shrink-0"/><span>{record.data.sources.map(s=>s.filename).join(' · ')} · {record.createdAt}<span className="block break-all">{record.id}{record.data.supersedesId?` ← ${record.data.supersedesId}`:''}</span></span></label></li>)}</ul>
    {input.hasMore&&<div><p role="alert" className="mt-2 text-sm">{t('comparison.more_history')}</p><button type="button" disabled={busy||!token} onClick={()=>void loadMore(input)} className="mt-2 min-h-11 rounded border px-3 py-2 text-sm">{t('importHistory.more')}</button></div>}
    <ScheduleIdentityMapping input={input} token={token} preparer={preparer} onBusy={mappingOperation} onSaved={record=>{setInputs(old=>old?.map(item=>item.storeId===input.storeId?{...item,directory:record}:item)??null);setReport(null)}}/>
   </div>)}</fieldset>
  </div>}
</details>
  <style>{`@media print {
    .comparison-print { padding: 0; border: 0; max-width: none; }
    .comparison-print [role="region"] { overflow: visible; }
    .comparison-print table { min-width: 0 !important; width: 100%; table-layout: fixed; }
    .comparison-print th, .comparison-print td { padding: 3px; font-size: 8.5pt; overflow-wrap: anywhere; vertical-align: top; }
    .comparison-print tr { break-inside: avoid; }
    .comparison-print thead { display: table-header-group; }
    .comparison-print details { display: none; }
  }`}</style>
 </div></InternalTheme>
}

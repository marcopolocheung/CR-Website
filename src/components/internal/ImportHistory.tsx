'use client'
import { useManagerSession } from './ManagerSession'
import { useImportAccess } from './useImportAccess'
import { useEffect, useRef, useState } from 'react'
import { useInternalLanguage } from './InternalLanguage'
import { useConfirmation } from './Feedback'
import { canonicalJson } from '@/lib/internal-tools/json'
import { historyData, historySources } from '@/lib/converter/import-history'
import { putHistory, ImportApiError, type ImportHistoryRecord } from '@/lib/converter/import-api'
import type { DraftContext } from '@/lib/internal-tools/drafts'
import { InternalTheme } from './ui/Theme'
import { Button, Paper } from './ui/controls'
import RelatedFiles from './RelatedFiles'
import type { ImportSnapshot } from '@/lib/converter/import-snapshot'
/** Saves one reviewed report. Saved reports are found and reopened in Drafts & saved. */
export default function ImportHistory({context,snapshot,preparer,token,accepted,busy,onSaved,sources=[]}:{sources?:File[];context:DraftContext|null;snapshot:ImportSnapshot|null;preparer:string;token:string;accepted:boolean;busy:boolean;onSaved:(record:ImportHistoryRecord)=>void}){
 const failureKey = useImportAccess(), session = useManagerSession()
 const {t}=useInternalLanguage(),confirmation=useConfirmation(),[pending,setPending]=useState(false),[status,setStatus]=useState(''),[justSaved,setJustSaved]=useState<ImportHistoryRecord|null>(null),[duplicate,setDuplicate]=useState<string|null>(null)
 const version=useRef(0),running=useRef(false),retry=useRef<{content:string;id:string;operationId:string}|null>(null)
 const liveSession=useRef(session);liveSession.current=session
 const key=canonicalJson({context,tokenPresent:!!token,generation:session.generation}),current=useRef(snapshot);current.current=snapshot
 useEffect(()=>{version.current++;running.current=false;setPending(false);setStatus('');setDuplicate(null);setJustSaved(null);retry.current=null;return()=>{version.current++}},[key,token])
 const ready=!!(context&&snapshot?.output&&accepted&&preparer.trim()&&token&&historySources(snapshot).every(source=>/^sha256:[a-f0-9]{64}$/.test(source.fingerprint)))
 async function save(reprocess=false){
  if(!ready||!context||!snapshot||running.current)return
  const at=version.current,source=snapshot,generation=session.generation
  if(reprocess&&!await confirmation.ask({key:'importHistory.reprocessWarning'},false))return
  if(at!==version.current||generation!==liveSession.current.generation||!liveSession.current.token||current.current!==source)return
  running.current=true;setPending(true)
  try{
   const data=await historyData(source,preparer.trim(),reprocess?duplicate:null),content=canonicalJson(data)
   if(at!==version.current||generation!==liveSession.current.generation||!liveSession.current.token||current.current!==source)return
   if(retry.current?.content!==content)retry.current={content,id:reprocess?crypto.randomUUID():`imp_${data.identity}`,operationId:crypto.randomUUID()}
   const saved=await putHistory(context.storeId,token,retry.current.id,data,retry.current.operationId)
   if(at!==version.current||current.current!==source)return
   setDuplicate(saved.id);setJustSaved(saved);setStatus('importHistory.saved');retry.current=null;onSaved(saved)
  }catch(e){
   if(at===version.current&&current.current===source){if(e instanceof ImportApiError&&e.code==='conflict'){setDuplicate(retry.current?.id??null);setStatus('importHistory.duplicate')}else setStatus(failureKey(e))}
  }finally{if(at===version.current){running.current=false;setPending(false)}}
 }
 return <InternalTheme><Paper className="mt-5" aria-label={t('sheets.saveReport')}>
  {confirmation.dialog}
  <h3 className="font-semibold">{t('sheets.saveReport')}</h3>
  {!token&&<p className="mt-2 text-sm">{t('mapping.unlock')}</p>}
  <div className="mt-3 flex flex-wrap gap-2">
   <Button data-history="save" variant={justSaved?undefined:'primary'} disabled={!ready||pending||busy} onClick={()=>void save()}>{t('sheets.saveReportAction')}</Button>
   {duplicate&&<Button data-history="reprocess" disabled={!ready||pending||busy} onClick={()=>void save(true)}>{t('importHistory.reprocess')}</Button>}
  </div>
  <p role="status" className="mt-2 text-sm">{status?t(status as 'importHistory.saved'):''}</p>
  {token&&justSaved&&<RelatedFiles link={{kind:'import',key:justSaved.id}} storeId={justSaved.storeId} folder={justSaved.data.kind==='sales'?'Imports/Sales':'Imports/Hours'}
   labels={[justSaved.data.kind]} sources={sources} preparer={preparer||justSaved.data.reviewedBy} title="files.importSources"/>}
  <details className="mt-2"><summary>{t('historyHub.details')}</summary><p className="text-sm">{t('importHistory.policy')}</p></details>
 </Paper></InternalTheme>
}

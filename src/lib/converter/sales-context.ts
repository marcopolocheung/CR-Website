import * as XLSX from 'xlsx'
import { isStoreId } from '../internal-tools/contracts'
import { importStore } from './import-snapshot'
import { sourceTime, weekday, DATE_POLICY } from './business-date'
import type { SalesSources } from './sales-review'
import type { CashoutLink, SalesContext } from './sales-context-record'
export * from './sales-context-record'
export function salesContext(sources:SalesSources,cashout:CashoutLink|null=null):SalesContext {
 return {policy:DATE_POLICY,reason:'',cashout,sources:Object.entries(sources).map(([slot,source])=>{
   const dates=new Set<string>(),stores=new Set<string>();let uncertain=false
   for(const name of source.workbook.SheetNames){
    const records=XLSX.utils.sheet_to_json<Record<string,unknown>>(source.workbook.Sheets[name])
    for(const row of records)for(const [key,value] of Object.entries(row)){
      if(/^(business date|date|start date|end date)$/i.test(key)){
       const serial=typeof value==='number'?XLSX.SSF.parse_date_code(value):null
       const raw=serial?`${String(serial.y).padStart(4,'0')}-${String(serial.m).padStart(2,'0')}-${String(serial.d).padStart(2,'0')}`:String(value??'')
       const parsed=sourceTime(raw);if(!parsed.issue&&parsed.date)dates.add(parsed.date);else uncertain=true
      }
      if(/^(store|location|restaurant)$/i.test(key)){
       const raw=String(value??'').trim(),store=isStoreId(raw)?raw:importStore(raw)
       if(store)stores.add(store);else uncertain=true
      }
    }
   }
   return {slot,dates:[...dates],stores:[...stores],uncertain}
 })}
}
export {weekday}

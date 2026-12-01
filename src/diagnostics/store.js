/* Service worker: único escritor, fila serial, armazenamento local limitado. */
const KEY='senai.diagnostics.v1', LIMIT=3000, AGE=14*86400000;
const modules=new Set('batch single scan download reports audit verify dates repair governor runtime'.split(' '));
const events=new Set('start progress performance finish error cancelled interrupted file_selected file_cancelled file_parsed preview activity_read activity_start edit_load edit_ready plan_ready save_missing submit_start submit_return submit_error verify_start verify_attempt verify_result activity_result pause resume cancel_requested close pagehide retry circuit_open circuit_pause reset exception action unavailable manual_save awaiting_reload verify_expired'.split(' '));
const reasons=new Set('session_expired permission not_found timeout circuit_open governor_cancelled quick_missing quick_disabled no_editable_fields missing_table redirect save_missing iframe_blocked changed_since_preview missing_student file_read file_format network http_error unknown user_cancel page_closed page_navigation no_selection no_changes unverified divergent storage_failure query_limit invalid_participant_row no_students pagination_incomplete roster_mismatch recalculation_pending download_interrupted scan_partial context_invalidated'.split(' '));
const outcomes=new Set('success warning error cancelled pending busy conferido sem_alteracao nao_lancada divergente nao_verificada nao_executada cancelada ignored'.split(' '));
const numeric=new Set('done total count fields rows rejected ready blocked course section activity participantCount activitiesRequested activitiesRead downloadsStarted downloadTrackingUnavailable unchanged http attempt page durationMs activitiesChecked cacheHits sectionCacheHits failed countRequests discoveryRequests requests detailRequests selectionMs gradesMs participantsMs prepareMs downloadMs zipMs queued concurrency trips gradeCount feedbackCount validTables pagesRead gradeConfirmed gradeDivergent gradeUnverified feedbackConfirmed feedbackDivergent feedbackUnverified previousValue emptyValue differentValue rowMissing controlMissing inconsistentRead missing confirmed divergent unverified ignored noControl undated statementReview statementUnavailable submissionDownloadFailures materialDownloadFailures preparationFailures saveFailures'.split(' '));
const phases=new Set('activity_count course_discovery section_discovery grades participants consolidation package_prepare submission_archive statement_materials browser_download opening submitting verifying'.split(' '));
const flags=new Set('hasTable quickEnabled hasQuickOption redirected truncated hasMorePages submitted paused overwriteGrade overwriteFeedback packageBuildFailed'.split(' '));
let chain=Promise.resolve();
let loggedTabs;
const serial=fn=>{const p=chain.then(fn);chain=p.catch(()=>{});return p;};
const trusted=s=>s.id===chrome.runtime.id;
const validOp=x=>typeof x==='string'&&/^[a-f\d-]{36}$/i.test(x);
function clean(data){const result={}; if(!data||typeof data!=='object')return result;
 for(const [k,v] of Object.entries(data)){
  if(numeric.has(k)&&Number.isFinite(v)&&v>=0&&v<=1e9)result[k]=Math.round(v);
  else if(flags.has(k)&&typeof v==='boolean')result[k]=v;
  else if(k==='phase'&&phases.has(v))result[k]=v;
  else if(k==='reason'&&reasons.has(v))result[k]=v;
  else if(k==='outcome'&&outcomes.has(v))result[k]=v;
  else if(k==='format'&&['xlsx','csv','tsv','txt','other'].includes(v))result[k]=v;
  else if(k==='source'&&typeof v==='string'&&/^(?:src\/[\w./-]+|radial\.js|modules-background\.js):\d+:\d+$/.test(v)&&v.length<180)result[k]=v;
 }
 return result;
}
async function read(){const v=(await chrome.storage.local.get(KEY))[KEY];return Array.isArray(v)?v.filter(e=>e.at>=Date.now()-AGE).slice(-LIMIT):[];}
async function append(message,sender){
 const entries=await read();const route=(()=>{try{const u=new URL(sender.url||'');return ['ead.senai.br','ead.fieg.com.br'].includes(u.hostname)?u.hostname+u.pathname:'';}catch{return '';}})();
 const row={at:Date.now(),version:chrome.runtime.getManifest().version,module:message.module,event:message.event,operation:validOp(message.operation)?message.operation:null,tab:Number.isInteger(sender.tab?.id)?sender.tab.id:null,route,...clean(message.data)};
 entries.push(row);await chrome.storage.local.set({[KEY]:entries.slice(-LIMIT)});
 if (row.operation && row.tab !== null) loggedTabs?.add(row.tab);
 return {ok:true};
}
export function recordPackageDownload(operation, state, sender) {
 return serial(() => append({module:'download',event:'activity_result',operation,data:{
  phase:'browser_download',outcome:state==='complete'?'success':'error',
  ...(state==='complete'?{}:{reason:'download_interrupted'})
 }},sender));
}
chrome.runtime.onMessage.addListener((m,s,reply)=>{
 if(!trusted(s)||m?.type!=='senai:log')return false;
 if (!modules.has(m.module) || !events.has(m.event)) { reply({ok:false,reason:'invalid_event'}); return false; }
 serial(()=>append(m,s)).then(reply,()=>reply({ok:false,reason:'storage_failure'}));
 return true;
});
// O encerramento pode ocorrer antes de o content script conseguir enviar pagehide.
// Nunca rotula como cancelamento voluntário; o estado de eventual POST permanece incerto.
function interrupt(tab,reason){void serial(async()=>{
 if (loggedTabs && !loggedTabs.has(tab)) return;
 const entries=await read();
 loggedTabs ??= new Set(entries.filter(entry => entry.operation && entry.tab !== null).map(entry => entry.tab));
 if (reason === 'page_closed') loggedTabs.delete(tab);
 const originalLength=entries.length;const last=new Map();for(const e of entries)if(e.tab===tab&&e.operation&&['batch','single','scan','download','reports','audit','verify','dates'].includes(e.module))last.set(e.operation,e);
 const terminal=new Set(['finish','error','cancelled','interrupted','verify_expired','file_cancelled']);
 for(const e of last.values())if((!terminal.has(e.event)||(e.event==='error'&&e.activity))&&!(reason==='page_navigation'&&e.module==='single'&&['awaiting_reload','manual_save'].includes(e.event)))entries.push({at:Date.now(),version:chrome.runtime.getManifest().version,module:e.module,event:'interrupted',operation:e.operation,tab,route:e.route,reason,outcome:'warning'});
 if(entries.length!==originalLength)await chrome.storage.local.set({[KEY]:entries.slice(-LIMIT)});
}).catch(()=>{});}
chrome.tabs.onRemoved.addListener(tab=>interrupt(tab,'page_closed'));
chrome.tabs.onUpdated.addListener((tab,change)=>{if(change.status==='loading')interrupt(tab,'page_navigation');});

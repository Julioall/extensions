const assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm'),crypto=require('crypto');
const base=require('node:path').resolve(__dirname,'..')+'/';
const load=(ctx,p)=>vm.runInContext(fs.readFileSync(base+p,'utf8').replace(/^export function /gm,'function '),ctx,{filename:p});
(async()=>{
 let data={},listener,removed,updated;const sender={id:'extension',tab:{id:7},url:'https://ead.senai.br/course/view.php?id=123&sesskey=secret'};
 const chrome={runtime:{id:'extension',getManifest:()=>({version:'0.7.8'}),getURL:p=>'chrome-extension://extension/'+p,onMessage:{addListener:f=>listener=f}},storage:{local:{get:async k=>({[k]:data[k]}),set:async obj=>{data={...data,...obj}},remove:async k=>delete data[k]}},tabs:{onRemoved:{addListener:f=>removed=f},onUpdated:{addListener:f=>updated=f}}};
 const ctx=vm.createContext({chrome,URL,Date,console});load(ctx,'src/diagnostics/store.js');
 const send=(m,s=sender)=>new Promise(r=>listener(m,s,r));const op=crypto.randomUUID();
 await Promise.all(Array.from({length:30},(_,i)=>send({type:'senai:log',module:'batch',event:'activity_read',operation:op,data:{activity:i,reason:'permission',name:'Aluno Teste',feedback:'segredo',grade:10,url:'secret',http:403}})));
 const key='senai.diagnostics.v1';
 const read=async()=>{await vm.runInContext('chain',ctx);return (await chrome.storage.local.get(key))[key]||[];};
 let entries=await read();assert.equal(entries.length,30);const json=JSON.stringify(entries);assert(!/Aluno Teste|segredo|sesskey|secret/.test(json));assert(entries.every(e=>e.http===403));
 updated(7,{status:'loading'});entries=await read();assert.equal(entries.at(-1).event,'interrupted');assert.equal(entries.at(-1).reason,'page_navigation');
 const op2=crypto.randomUUID();await send({type:'senai:log',module:'single',event:'awaiting_reload',operation:op2,data:{fields:2}});updated(7,{status:'loading'});entries=await read();assert.equal(entries.at(-1).event,'awaiting_reload');removed(7);entries=await read();assert.equal(entries.at(-1).reason,'page_closed');
 for(const type of ['senai:diagnostics-open','senai:diagnostics-read','senai:diagnostics-clear'])assert.equal(listener({type},sender,()=>{throw Error('Legacy UI handler');}),false);
 assert.equal(listener({type:'senai:log'},{id:'other'},()=>{throw Error('Unauthorized');}),false);
 assert(!fs.existsSync(base+'src/diagnostics/index.html'));assert(!/diagnostics/.test(fs.readFileSync(base+'radial.js','utf8')));
 // Existing history survives worker restart and the same key stays readable by DevTools.
 const ctx2=vm.createContext({chrome,URL,Date,console});load(ctx2,'src/diagnostics/store.js');assert.equal((await chrome.storage.local.get(key))[key].length,entries.length);
 await send({type:'senai:log',module:'batch',event:'finish',operation:op,data:{outcome:'success'}});assert.equal((await chrome.storage.local.get(key))[key].length,entries.length+1);
 // Retention and developer-only clearing, using the native storage API.
 data[key]=[{at:Date.now()-15*86400000,event:'expired'},...Array.from({length:3000},()=>({at:Date.now(),event:'progress'}))];
 await send({type:'senai:log',module:'batch',event:'finish',operation:op});entries=(await chrome.storage.local.get(key))[key];assert.equal(entries.length,3000);assert(!entries.some(e=>e.event==='expired'));assert.equal(entries.at(-1).event,'finish');
 await chrome.storage.local.remove(key);assert.equal((await chrome.storage.local.get(key))[key],undefined);
 await send({type:'senai:log',module:'batch',event:'activity_result',operation:op,
   data:{outcome:'divergente',reason:'divergent',gradeDivergent:1,previousValue:1,pagesRead:2,from:'privado',to:'privado',after:'privado',userId:123}});
 const diagnostic=(await read()).at(-1);
 assert.equal(diagnostic.gradeDivergent,1);assert.equal(diagnostic.previousValue,1);assert.equal(diagnostic.pagesRead,2);
 assert(!Object.hasOwn(diagnostic,'userId'));assert(!JSON.stringify(diagnostic).includes('privado'));
 await vm.runInContext('recordPackageDownload',ctx2)(op,'interrupted',sender);
 const download=(await read()).at(-1);
 assert.equal(download.operation,op);assert.equal(download.phase,'browser_download');
 assert.equal(download.reason,'download_interrupted');assert(!download.route.includes('sesskey'));
 // Real runner + simulated Moodle. Submit fails after possible write, even a retrying governor must not send twice.
 const logs=[];let clicks=0;const c=vm.createContext({URL,Date,console,setTimeout,clearTimeout,crypto,IMN:{dom:{h(){}},moodle:{readiness:()=>({ok:true}),readRows:()=>[],decimalSeparator:()=>'.',fillPlan:()=>{},saveButton:()=>({})},plan:{buildPlan:()=>({items:[{status:'ready',row:{userId:'2'},changes:[{field:'grade',from:'0',to:'10'}]}]}),toExpected:p=>p.items.flatMap(i=>i.status==='ready'?i.changes.map(x=>({userId:i.row.userId,...x})):[])},reconcile:{diagnostics:()=>({}),verifySaved:async(j,changes)=>({fields:changes.map(e=>({...e,status:'conferido'})),message:'ok',urls:[]}),outcomeFor:()=> 'conferido'}},SenaiLog:{classify:e=>({reason:'timeout'}),send:(m,e,d)=>{logs.push({m,e,d});return Promise.resolve(true)}}});
 load(c,'src/modules/correcoes/batch/runner.js');let job={cmid:1,url:'https://ead.senai.br/mod/assign/view.php?id=1&action=grading',records:[],expected:[{userId:'2',field:'grade',to:'10'}]};
 const governor={run:async fn=>{try{return await fn()}catch(e){if(e.noRetry)throw e;return fn()}}};
 const driver={load:async()=>({URL:job.url}),submit:async()=>{clicks++;throw new TypeError('network');},close:()=>{}};
 const runner=c.IMN.batchRunner.createBatchRunner({driver,governor,fetchDoc:()=>{},win:{setTimeout},gapMs:0,operation:op});const result=await runner.run([job]);assert.equal(clicks,1);assert.equal(result.results[0].outcome,'conferido');assert(logs.some(x=>x.e==='submit_error'));assert(logs.some(x=>x.e==='verify_start'));
 const order=[];
 const checkpoint={save:async(_cmid,fields)=>{assert.equal(fields.length,1);order.push('checkpoint');return 'saved'},remove:async()=>order.push('removed')};
 const trackedDriver={...driver,submit:async()=>{order.push('submit')}};
 const tracked=await c.IMN.batchRunner.runJob(job,{driver:trackedDriver,governor,fetchDoc:()=>{},checkpoint});
 assert.equal(tracked.outcome,'conferido');assert.deepEqual(order,['checkpoint','submit','removed']);
 const storageDown=await c.IMN.batchRunner.runJob(job,{driver:trackedDriver,governor,fetchDoc:()=>{},checkpoint:{save:async()=>{throw Error('storage')}}});
 assert.equal(storageDown.outcome,'nao_lancada');assert.match(storageDown.message,/conferência de retomada/);
 assert.deepEqual(order,['checkpoint','submit','removed']);
 const redirected=await c.IMN.batchRunner.runJob(job,{driver:{load:async()=>({URL:job.url.replace('id=1','id=9')})}});assert.equal(redirected.outcome,'nao_lancada');
 const originalReadiness=c.IMN.moodle.readiness;
 c.IMN.moodle.readiness=()=>({ok:false,isGrading:true,hasTable:false,problem:'Tabela de envios não encontrada'});
 c.IMN.reconcile.verifySaved=async(j,fields)=>({outcome:'conferido',fields,urls:[j.url]});
 const confirmedWithoutTable=await c.IMN.batchRunner.runJob(job,{driver:trackedDriver,governor,fetchDoc:()=>{},checkpoint});
 assert.equal(confirmedWithoutTable.outcome,'conferido');
 assert.deepEqual(order,['checkpoint','submit','removed']);
 c.IMN.moodle.readiness=originalReadiness;
 const runner2=c.IMN.batchRunner.createBatchRunner({driver,governor,fetchDoc:()=>{},win:{setTimeout},gapMs:0,operation:op});runner2.cancel();const cancelled=await runner2.run([job]);assert.equal(cancelled.results[0].outcome,'cancelada');assert(logs.some(x=>x.e==='cancel_requested'));
 console.log('PASS: concurrent logs, privacy, navigation, expected reload, tab close, removed UI, persistence, retention, clear; runner no duplicate POST, verification, redirect and cancel');
})().catch(e=>{console.error(e);process.exit(1)});

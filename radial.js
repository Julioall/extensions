/* SENAI 0.7.8 — menu radial mais compacto em dois níveis, compatível com os módulos existentes.
 * Ícones SVG locais de traço, visual de quadro/branco, sem dependência de fonte.
 * O pacote Font Awesome Whiteboard é Pro+: substitua os SVGs por um Kit
 * autorizado quando a licença da organização estiver configurada.
 */
(() => {
  'use strict';
  if(window.top!==window)return;
  const ID='moodle-tools-radial';if(document.getElementById(ID))return;
  const glyphs={
    school:'<path d="m2 9 10-5 10 5-10 5L2 9Z"/><path d="M6 11v5c3.2 2.7 8.8 2.7 12 0v-5M22 9v7"/>',
    corrections:'<path d="M14 5 5 14l-2 7 7-2 9-9M13 6l5 5M9 10l5 5"/>',
    reports:'<path d="M5 20h15M7 17v-6m5 6V5m5 12v-9M5 4h3"/>',
    dates:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4m8-4v4M3 10h18m5 5v4m-2-2h4"/>',
    search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
    download:'<path d="M12 3v12m-4-4 4 4 4-4M4 17v4h16v-4"/>',
    upload:'<path d="M12 16V4m-4 4 4-4 4 4M4 17v4h16v-4"/>',
    spreadsheet:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M3 14.5h18M9 9v11m6-11v11"/>',
    gradeAudit:'<path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="m8.5 12.5 2.5 2.5 4.5-5M9 18h6"/>',
    courseAudit:'<circle cx="9" cy="7" r="3"/><path d="M2 20v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M16 4.2a3 3 0 0 1 0 5.6M18 13.4a5 5 0 0 1 4 4.6v2"/>',
    back:'<path d="m14 5-7 7 7 7M7 12h14"/>',
    check:'<path d="m5 12 4 4L19 6"/>',
    warning:'<path d="M12 8v5m0 4h.01"/><path d="M10.3 3.9 2.5 18a2 2 0 0 0 1.7 3h15.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/>',
    error:'<path d="m6 6 12 12M18 6 6 18"/>',
    pause:'<path d="M9 5v14M15 5v14"/>',
    processing:'<path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1M5.6 18.4l2.1-2.1m8.6-8.6 2.1-2.1"/>',
    archive:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M12 3v3m0 2v2m0 2v2m-2 2h4v2h-4z"/>',
    plus:'<path d="M12 4v16M4 12h16"/>'
  };
  const svg=name=>`<svg viewBox="0 0 24 24" aria-hidden="true" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${glyphs[name]}</svg>`;
  const groups=[
    {id:'corrections',label:'Correções',icon:'corrections'},
    {id:'reports',label:'Relatórios',icon:'reports'},
    {id:'dates',label:'Datas',icon:'dates'}
  ];
  const actions=[
    {id:'scan',group:'corrections',label:'Buscar',desc:'Buscar pendências',icon:'search',selector:'.imn-root.imn-bar .imn-refresh',path:'radar'},
    {id:'download',group:'corrections',label:'Baixar',desc:'Baixar envios',icon:'download',selector:'.imn-root.imn-bar .imn-download',path:'radar'},
    {id:'import',group:'corrections',label:'Enviar',desc:'Importar notas e pacotes',icon:'upload',path:'import'},
    {id:'notes',group:'reports',label:'Notas',desc:'Planilha de notas e acessos',icon:'spreadsheet',selector:'#modules-reports-trigger',path:'reports'},
    {id:'verify',group:'reports',module:'corrections',label:'Auditoria de notas',desc:'Auditoria de notas por nota de corte',icon:'gradeAudit',selector:'#senai-verificacao-trigger',path:'verification'},
    {id:'audit',group:'reports',label:'Auditoria de cursos',desc:'Auditoria de cursos e participantes',icon:'courseAudit',selector:'#modules-audit-trigger',path:'reports'},
    {id:'dates',group:'dates',label:'Ajustar datas',desc:'Alterar datas dos módulos',icon:'dates',selector:'#mod-date-button',path:'course'}
  ];
  function route(path){
    const u=new URL(location.href),id=/^[1-9]\d*$/.test(u.searchParams.get('id')||'');
    const course=u.pathname==='/course/view.php'&&id;
    const category=u.pathname==='/course/index.php'&&/^[1-9]\d*$/.test(u.searchParams.get('categoryid')||'');
    const search=u.pathname==='/course/search.php';
    const dashboard=['/my/','/my/courses.php'].includes(u.pathname);
    const grading=u.pathname==='/mod/assign/view.php'&&u.searchParams.get('action')==='grading';
    if(path==='course')return course;
    if(path==='radar')return course||category||search||dashboard;
    if(path==='reports')return course||category||search||dashboard||((u.pathname==='/user/index.php'||u.pathname==='/grade/report/grader/index.php')&&id);
    if(path==='import')return grading||course||category||search||dashboard;
    if(path==='verification')return grading||course||category||search||dashboard;
    return false;
  }
  function target(a){
    if(a.id==='import')return route('import')?document.querySelector(route('radar')?'.imn-root.imn-bar .imn-batch-open':'.imn-launcher'):null;
    return route(a.path)?document.querySelector(a.selector):null;
  }
  function available(a){
    const t=target(a);return Boolean(t&&t.isConnected&&!t.disabled);
  }
  function activatable(a){
    const t=target(a);
    return t ? Boolean(t.isConnected&&!t.disabled) : route(a.path);
  }
  function init(){
    if(document.getElementById(ID)||!document.body)return;
    const root=document.createElement('div');root.id=ID;root.className='mrm-root';
    root.setAttribute('aria-label','Ferramentas SENAI');
    const orbit=document.createElement('div');orbit.className='mrm-items';orbit.setAttribute('role','group');orbit.setAttribute('aria-label','Opções da extensão');
    const toggle=document.createElement('button');toggle.type='button';toggle.className='mrm-toggle';toggle.setAttribute('aria-label','Abrir ferramentas SENAI');toggle.setAttribute('aria-expanded','false');toggle.innerHTML=svg('school');
    toggle.id='moodle-tools-radial-toggle';
    toggle.innerHTML='<span class="mrm-ring" aria-hidden="true"></span><span class="mrm-face" aria-hidden="true"><span class="mrm-symbol"></span><span class="mrm-value" hidden></span></span>';
    const symbol=toggle.querySelector('.mrm-symbol'), value=toggle.querySelector('.mrm-value');
    let mode='closed';let lastMoved=false;let dragState=null;
    const pendingRepairs = new Map();
    const active=new Map(), outcomes=new Map();let feedbackTimer,sequence=0;
    const status=document.createElement('div');status.className='mrm-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.setAttribute('aria-atomic','true');
    const labels={scan:'Busca de pendências',download:'Pacote de envios',reports:'Relatórios',audit:'Auditoria de cursos',verify:'Auditoria de notas',dates:'Datas',batch:'Importação',repair:'Carregamento do módulo'};
    const icons={scan:'search',download:'download',reports:'spreadsheet',audit:'courseAudit',verify:'gradeAudit',dates:'dates',batch:'upload',repair:'processing'};
    const compact=n=>n>999?'999+':String(n);
    function renderFeedback(){
      const now=Date.now();for(const [id,d] of outcomes)if(d.until<=now)outcomes.delete(id);
      const current=[...active.values()].sort((a,b)=>a.order-b.order)[0]||[...outcomes.values()].sort((a,b)=>b.order-a.order)[0];
      const state=current?.state||'idle';const label=current?.message||'Ferramentas SENAI';
      const total=Number(current?.total)||0,done=Math.max(0,Number(current?.done)||0);
      const determinate=state==='busy'&&total>0&&!current.indeterminate;
      const number=state==='busy'&&determinate?`${Math.min(100,Math.floor(done/total*100))}%`:current?.count!=null?compact(current.count):'';
      const icon=state==='busy'?(current.paused?'pause':current.stage==='zip'?'archive':icons[current.id]||'processing'):
        state==='pending'?'search':state==='success'?'check':state==='warning'?'warning':state==='error'?'error':state==='cancelled'?'pause':'school';
      if(symbol.dataset.icon!==icon){symbol.innerHTML=svg(icon);symbol.dataset.icon=icon;}
      if(value.textContent!==number)value.textContent=number;value.hidden=!number;
      toggle.dataset.feedback=state;toggle.dataset.ring=state==='busy'?(current.paused?'paused':determinate?'progress':'spin'):'none';
      toggle.style.setProperty('--mrm-progress',`${determinate?Math.min(100,done/total*100):0}%`);
      toggle.classList.toggle('mrm-has-value',Boolean(number));
      toggle.setAttribute('aria-label',`${mode==='closed'?'Abrir':'Fechar'} ferramentas SENAI${current?`. ${label}`:''}${active.size>1?`. ${active.size} operações em andamento`:''}`);
      const announcement=current?label:'';if(status.textContent!==announcement)status.textContent=announcement;
      clearTimeout(feedbackTimer);if(outcomes.size)feedbackTimer=setTimeout(renderFeedback,Math.max(1,Math.min(...[...outcomes.values()].map(d=>d.until))-now));
    }
    function updateFeedback(id,d){
      const message=d.message||labels[id]||'Processando';
      if(d.active){const old=active.get(id);outcomes.delete(id);active.set(id,{...d,id,message,state:'busy',order:old?.order??++sequence});}
      else {active.delete(id);const state=d.state||(d.stage==='failed'?'error':d.failed?'warning':'success');outcomes.set(id,{...d,id,message,state,order:++sequence,until:Date.now()+(d.count!=null?8000:4500)});}
      renderFeedback();
    }
    function notify(message,state='error'){updateFeedback('repair',{active:state==='busy',state,message});globalThis.SenaiLog?.send('repair',state==='busy'?'start':state==='error'?'error':'finish',{outcome:state,...(state==='error'?globalThis.SenaiLog.classify(message):{})});}
    function waitForGroup(group,action,timeout=3000){
      const ready=()=>action?available(action):actions.some(a=>(a.module||a.group)===group&&available(a));
      if(ready()) return Promise.resolve(true);
      return new Promise(resolve=>{
        const observer=new MutationObserver(()=>{
          if(ready()){observer.disconnect();clearTimeout(timer);resolve(true);}
        });
        observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled']});
        const timer=setTimeout(()=>{observer.disconnect();resolve(false);},timeout);
      });
    }
    async function repair(group,action){
      const key=group+':'+(action?.id||'');
      if(pendingRepairs.has(key))return pendingRepairs.get(key);
      const pending=(async()=>{
        if(!chrome.runtime?.sendMessage)throw Error('A extensão não está respondendo. Recarregue a aba.');
        const result=await chrome.runtime.sendMessage({type:'senai:repair-module',group});
        if(!result?.ok)throw Error(result?.error||'Não foi possível carregar este módulo.');
        if(!await waitForGroup(group,action))throw Error('O módulo não apareceu. Recarregue a aba Moodle.');
        refresh();return true;
      })();
      pendingRepairs.set(key,pending);
      try{return await pending;}
      finally{pendingRepairs.delete(key);refresh();}
    }
    function button(kind,id,label,icon){
      const b=document.createElement('button');b.type='button';b.className='mrm-action mrm-'+kind;b.dataset.kind=kind;b.dataset.action=id;
      b.innerHTML=svg(icon);b.title=label;b.setAttribute('aria-label',label);
      const tip=document.createElement('span');tip.className='mrm-tip';tip.textContent=label;b.append(tip);orbit.append(b);return b;
    }
    for(const group of groups){
      const b=button('group',group.id,group.label,group.icon);
      b.addEventListener('click',async()=>{
        if(group.id==='dates'){
          const item=actions.find(a=>a.id==='dates');
          if(!route('course'))return;
          if(!target(item)){
            notify('Carregando o módulo de datas...','busy');
            try{await repair('dates');notify('Datas prontas.','success');}
            catch(error){notify(error.message);return;}
          }
          const t=target(item);
          if(t&&!t.disabled){collapse();t.click();}else notify('Datas indisponíveis nesta página.');
          return;
        }
        setMode(mode===group.id?'main':group.id);
        const eligible=actions.some(a=>a.group===group.id&&route(a.path));
        if(eligible&&!actions.some(a=>a.group===group.id&&available(a))){
          notify('Carregando '+group.label+'...','busy');
          try{const item=actions.find(a=>a.group===group.id&&route(a.path));await repair(item.module||item.group,item);notify(group.label+' pronto.','success');}
          catch(error){notify(error.message);}
        }
      });
    }
    for(const action of actions.filter(a=>a.id!=='dates')){
      const b=button('leaf',action.id,action.desc,action.icon);
      b.addEventListener('click',async event=>{
        event.preventDefault();if(b.disabled)return;
        let t=target(action);
        if(!t){
          notify('Carregando '+action.label+'...','busy');
          try{await repair(action.module||action.group,action);t=target(action);notify(action.label+' pronto.','success');}
          catch(error){notify(error.message);return;}
        }
        if(!t||t.disabled){notify('Função indisponível nesta página.');return;}
        // Buscar usa apenas a pesquisa de atividades ativa nesta página.
        globalThis.SenaiLog?.send(action.id==='import'?'batch':action.id==='notes'?'reports':action.id,'action');
        collapse();t.click();
      });
    }
    function refresh(){
      for(const a of actions){const b=orbit.querySelector(`[data-kind="leaf"][data-action="${a.id}"]`);
        if(b){const enabled=activatable(a);if(b.disabled===enabled)b.disabled=!enabled;const title=available(a)?a.desc:(enabled?`${a.desc} (clique para carregar)`:`${a.desc} (indisponível nesta página)`);if(b.title!==title)b.title=title;if(b.getAttribute('aria-disabled')!==String(!enabled))b.setAttribute('aria-disabled',String(!enabled));}
      }
      const dates=orbit.querySelector('[data-kind="group"][data-action="dates"]');
      if(dates){const enabled=activatable(actions.find(a=>a.id==='dates'));if(dates.disabled===enabled)dates.disabled=!enabled;}
      for(const g of groups.filter(x=>x.id!=='dates')){
        const b=orbit.querySelector(`[data-kind="group"][data-action="${g.id}"]`);
        const enabled=actions.some(a=>a.group===g.id&&activatable(a));if(b.disabled===enabled)b.disabled=!enabled;
      }
    }
    function positions(){
      const box=root.getBoundingClientRect();const x=box.left+28,y=box.top+28;
      const dirX=x<window.innerWidth*.43?1:-1;
      const dirY=y<window.innerHeight*.43?1:-1;
      root.dataset.side=dirX>0?'right':'left';
      const scale=Math.min(1,Math.max(.83,Math.min(window.innerWidth/370,window.innerHeight/425)));
      // Menus mais próximos do botão principal, com folga entre ícones de 44 a 48 px.
      const first=[[78,0],[74,65],[0,88]];
      groups.forEach((g,i)=>{
        const b=orbit.querySelector(`[data-kind="group"][data-action="${g.id}"]`);
        b.style.setProperty('--mrm-x',`${Math.round(dirX*first[i][0]*scale)}px`);
        b.style.setProperty('--mrm-y',`${Math.round(dirY*first[i][1]*scale)}px`);
        b.style.setProperty('--mrm-delay',`${i*35}ms`);
      });
      const second={corrections:[[148,0],[160,51],[143,108]],reports:[[148,51],[155,108],[95,159]]};
      for(const g of ['corrections','reports']){
        const subset=actions.filter(a=>a.group===g);
        subset.forEach((a,i)=>{
          const b=orbit.querySelector(`[data-kind="leaf"][data-action="${a.id}"]`),pt=second[g][i];
          b.style.setProperty('--mrm-x',`${Math.round(dirX*pt[0]*scale)}px`);
          b.style.setProperty('--mrm-y',`${Math.round(dirY*pt[1]*scale)}px`);
          b.style.setProperty('--mrm-delay',`${i*45}ms`);
        });
      }
    }
    function setMode(next){mode=next;root.dataset.level=next;toggle.setAttribute('aria-expanded',String(next!=='closed'));
      renderFeedback();
      orbit.setAttribute('aria-hidden',String(next==='closed'));orbit.inert=next==='closed';
      if(next!=='closed'){positions();refresh();}
      for(const b of orbit.querySelectorAll('.mrm-leaf')){
        const a=actions.find(x=>x.id===b.dataset.action);b.tabIndex=next===a.group?0:-1;
      }
    }
    function collapse(){setMode('closed');}
    toggle.addEventListener('click',()=>{if(lastMoved){lastMoved=false;return;}setMode(mode==='closed'?'main':'closed');});
    chrome.runtime.onMessage.addListener((message, sender, respond) => {
      if(message?.type!=='senai:toggle-radial')return false;
      // O menu é criado apenas no frame superior do próprio Moodle.
      toggle.click();
      respond({ok:true});
      return false;
    });
    root.append(orbit,toggle,status);document.body.append(root);
    const key='senai.radial.position.v1.'+location.hostname;
    try{chrome.storage.local.get(key,data=>{
      const saved=data?.[key];if(!saved||!root.isConnected)return;
      if(Number.isFinite(saved.x)&&Number.isFinite(saved.y)){
        root.style.left=Math.min(Math.max(8,saved.x),window.innerWidth-64)+'px';
        root.style.top=Math.min(Math.max(8,saved.y),window.innerHeight-64)+'px';
        root.style.right='auto';root.style.bottom='auto';
      }
    });}catch(_){/* armazenamento indisponível */}
    toggle.addEventListener('pointerdown',e=>{if(e.button!==0)return;
      const rect=root.getBoundingClientRect();dragState={id:e.pointerId,x:e.clientX,y:e.clientY,originX:rect.left,originY:rect.top,moved:false};
      toggle.setPointerCapture?.(e.pointerId);
    });
    toggle.addEventListener('pointermove',e=>{if(!dragState||dragState.id!==e.pointerId)return;
      const dx=e.clientX-dragState.x,dy=e.clientY-dragState.y;
      if(!dragState.moved&&Math.hypot(dx,dy)<9)return;
      dragState.moved=true;
      root.style.left=Math.max(8,Math.min(window.innerWidth-64,dragState.originX+dx))+'px';
      root.style.top=Math.max(8,Math.min(window.innerHeight-64,dragState.originY+dy))+'px';
      root.style.right='auto';root.style.bottom='auto';positions();
    });
    const endDrag=e=>{if(!dragState||dragState.id!==e.pointerId)return;
      if(dragState.moved){lastMoved=true;collapse();
        try{chrome.storage.local.set({[key]:{x:parseFloat(root.style.left),y:parseFloat(root.style.top)}});}catch(_){}
        setTimeout(()=>{lastMoved=false;},250);
      }
      dragState=null;
    };
    toggle.addEventListener('pointerup',endDrag);toggle.addEventListener('pointercancel',endDrag);
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&mode!=='closed'){collapse();toggle.focus();}});
    document.addEventListener('pointerdown',e=>{if(mode!=='closed'&&!root.contains(e.target))collapse();},true);
    const sources={'imn:scan-progress':'scan','imn:download-progress':'download','modules:reports-progress':'reports','modules:audit-progress':'audit','imn:verification-progress':'verify','modules:dates-progress':'dates','imn:batch-progress':'batch'};
    const telemetry=new Map();
    for(const [type,id] of Object.entries(sources))document.addEventListener(type,event=>{
      const d=event.detail||{};updateFeedback(id,d);
      if(id==='batch')return; // importação tem rastreamento próprio, por etapa
      const log=globalThis.SenaiLog;if(!log)return;
      let entry=telemetry.get(id);
      if(d.active){if(!entry){entry={op:d.operation||log.id(),last:0};telemetry.set(id,entry);log.send(id,'start',{total:d.total},entry.op);}
        if(Date.now()-entry.last>=5000||Boolean(d.paused)!==Boolean(entry.paused)){entry.last=Date.now();entry.paused=d.paused;log.send(id,'progress',{done:d.done,total:d.total,paused:Boolean(d.paused)},entry.op);}}
      else{log.send(id,d.state==='cancelled'?'cancelled':'finish',{outcome:d.state||(d.stage==='failed'?'error':d.failed?'warning':'success'),done:d.done,total:d.total,count:d.count,unverified:d.unverified,noControl:d.noControl,undated:d.undated,...(id==='download' ? {
        statementReview:d.statementReview, statementUnavailable:d.statementUnavailable,
        submissionDownloadFailures:d.submissionDownloadFailures, materialDownloadFailures:d.materialDownloadFailures,
        preparationFailures:d.preparationFailures, saveFailures:d.saveFailures, packageBuildFailed:d.packageBuildFailed
      } : {}),reason:id==='scan'&&d.reason==='scan_partial'?d.reason:undefined,...((d.state==='error'||d.stage==='failed')?log.classify(d.message):{}),...d.metrics},entry?.op);telemetry.delete(id);}
    });
    let queued=false;
    const commandSelector = actions.map(action => action.selector).filter(Boolean)
      .concat('.imn-root.imn-bar .imn-batch-open', '.imn-launcher').join(',');
    const observer=new MutationObserver(records=>{
      if(queued)return;
      const affectsCommands = records.some(record => record.type === 'attributes'
        ? record.target.matches(commandSelector)
        : [...record.addedNodes, ...record.removedNodes].some(node => node.nodeType === 1 &&
          (node.matches(commandSelector) || node.querySelector(commandSelector))));
      if (!affectsCommands) return;
      queued=true;queueMicrotask(()=>{queued=false;if(root.isConnected)refresh();});
    });
    observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled']});
    setMode('closed');refresh();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();

/* Interface explícita de verificação. Só consulta o Moodle após o clique em Gerar pacote.
 * Correção e salvamento continuam a depender do fluxo Correções > Enviar.
 */
(function(root) {
  'use strict';
  const IMN = root.IMN;
  const h = (tag, attrs = {}, ...children) => {
    const e = document.createElement(tag);
    for (const [k,v] of Object.entries(attrs)) {
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k === 'type') e.type = v;
      else if (k === 'value') e.value = v;
      else e.setAttribute(k,v);
    }
    for (const child of children.flat()) if (child !== null && child !== undefined) e.append(child.nodeType ? child : document.createTextNode(String(child)));
    return e;
  };
  const path = new URL(location.href).pathname;
  const supported = ['/course/view.php','/course/index.php','/course/search.php','/my/','/my/courses.php','/mod/assign/view.php'].includes(path);
  const grading = path === '/mod/assign/view.php' && new URL(location.href).searchParams.get('action') === 'grading';
  if (!supported || (path === '/mod/assign/view.php' && !grading)) return;
  let busy = false;
  let overlay = null;
  const trigger = h('button', { id:'senai-verificacao-trigger', type:'button', style:'display:none', 'aria-label':'Auditoria de notas' });

  function textTitle(doc, fallback) {
    return String(doc.querySelector('#page-header h1, .page-header-headings h1, [role="main"] h1, h1')?.textContent || fallback).replace(/\s+/g,' ').trim();
  }
  function getDeps() {
    if (IMN.radar?.createDeps) return IMN.radar.createDeps(window);
    const governor = IMN.governor.createGovernor({maxConcurrent:2, initialConcurrent:1, minIntervalMs:450, isTabHidden:()=>false});
    return { governor, fetchDoc: url => IMN.pages.fetchDocument(url,{origin:location.origin}) };
  }
  async function discover(status) {
    const url = new URL(location.href);
    if (grading) {
      const id = url.searchParams.get('id');
      if (!/^\d+$/.test(id || '')) throw new Error('ID da atividade não identificado.');
      const page = new URL('/mod/assign/view.php',location.origin);page.searchParams.set('id',id);
      const cr = document.body.className.match(/\bcourse-(\d+)\b/)?.[1] || '';
      return [{assignmentId:id, href:page.href, name:(document.title.split(':')[1] || 'Atividade '+id).replace(/\s*-\s*Envios.*$/i, '').trim(),courseId:cr,courseName:document.title.split(':')[0] || ''}];
    }
    if (path === '/course/view.php') {
      const items = IMN.pages.collectAssignments(document, location.href);
      if (!items.length) throw new Error('Nenhuma tarefa de envio identificada no curso.');
      return items.map(a=>({...a, courseId:url.searchParams.get('id'),courseName:textTitle(document,'Curso')}));
    }
    const snapshot = ['/my/','/my/courses.php'].includes(path) ? window.ModulesDashboard?.snapshot() : null;
    if (snapshot?.limited) throw new Error('A lista de cursos está paginada. Refine a pesquisa ou abra um curso para evitar extração parcial.');
    if (!snapshot && [...document.querySelectorAll('nav.pagination a[href],ul.pagination a[href],.paging a[href]')].some(a => {
      try {const u = new URL(a.href,location.href); return u.pathname === path && u.searchParams.has('page');}catch(_){return false;}
    })) throw new Error('A listagem de cursos está paginada. Refine o filtro ou abra um curso para garantir a coleta completa.');
    const courses = snapshot ? snapshot.courses : IMN.pages.collectCourses(document,location.href);
    if (!courses?.length) throw new Error('Nenhum curso identificado no filtro atual.');
    if (courses.length > 30) throw new Error('Há mais de 30 cursos. Refine a pesquisa para extrair com segurança.');
    const deps = getDeps();
    const list = [], errors = [];
    for (let i=0;i<courses.length;i++) {
      const course = courses[i];
      status(`Localizando atividades: ${i+1}/${courses.length} · ${course.name}`);
      try {
        const {doc,finalUrl}=await deps.governor.run(()=>deps.fetchDoc(course.href));
        const groups = [IMN.pages.collectAssignments(doc,finalUrl)];
        const tabs = IMN.pages.collectAssessmentSections(doc,finalUrl).filter(t=>t.hasAssignment || t.preferred).slice(0,12);
        for (const tab of tabs) {
          try {
            const {doc: section,finalUrl:source} = await deps.governor.run(()=>deps.fetchDoc(tab.href));
            groups.push(IMN.pages.collectAssignments(section,source));
          } catch(e) { errors.push(`${course.name}: aba ${tab.number}: ${e.message}`); }
        }
        const unique = new Map(groups.flat().map(a=>[a.assignmentId,a]));
        list.push(...[...unique.values()].map(a=>({...a,courseId:course.courseId,courseName:course.name})));
      } catch(e) { errors.push(`${course.name}: ${e.message}`); }
    }
    if (errors.length) throw new Error('Descoberta incompleta; nenhuma nota foi extraída. '+errors.slice(0,5).join(' | '));
    if (!list.length) throw new Error('Nenhuma atividade de envio encontrada nos cursos do filtro.');
    return [...new Map(list.map(a=>[a.assignmentId,a])).values()];
  }

  function open() {
    if (overlay) return;
    const shade = h('div',{class:'sva-shade',role:'presentation'});
    const heading = h('h2',{text:'Auditoria de notas'});
    const description = h('p',{text:'Extraia notas e feedbacks, selecione entregas pela nota de corte e reúna enunciados e respostas. Pesquisas grandes são divididas automaticamente em ZIPs de até 30 atividades. Nenhuma nota é alterada durante a extração.'});
    const cutoff = h('input',{type:'number',value:'60',min:'0',max:'100',step:'0.01',id:'sva-cutoff', 'aria-label':'Nota de corte'});
    const unit = h('select',{id:'sva-unit','aria-label':'Unidade da nota de corte'},h('option',{value:'percent',text:'% da nota máxima'}),h('option',{value:'points',text:'Pontos absolutos'}));
    const ungraded = h('input',{type:'checkbox',id:'sva-ungraded'});
    const progress = h('div',{class:'sva-progress',role:'status','aria-live':'polite',text:'Aguardando configuração.'});
    const alert = h('div',{class:'sva-alert',role:'alert'});
    const run = h('button',{type:'button',class:'sva-primary',text:'Gerar pacote de auditoria'});
    const close = h('button',{type:'button',class:'sva-close',text:'Fechar'});
    const content = h('section',{class:'sva-dialog',role:'dialog','aria-modal':'true','aria-label':'Auditoria de notas'},
      h('div',{class:'sva-header'},heading,close),description,
      h('div',{class:'sva-controls'},h('label',{},'Nota de corte (inclusive)',cutoff),h('label',{},'Comparar como',unit)),
      h('label',{class:'sva-ung'},ungraded,' Incluir entregas sem nota (somente quando há envio identificado)'),
      h('p',{class:'sva-note',text:'Exemplo: 60% seleciona nota 20 de 34 pontos (58,82%). O CSV de recorreção sairá com nota e feedback em branco, para sua revisão.'}),
      h('div',{class:'sva-actions'},run),progress,alert,
      h('p',{class:'sva-note',text:'Após revisar o CSV: Correções > Enviar. A sobrescrita exige sua confirmação e a extensão confere os valores gravados.'}));
    shade.append(content);document.body.append(shade);overlay=shade;cutoff.focus();
    close.onclick=()=>{if (busy) return; overlay?.remove();overlay=null;};
    shade.addEventListener('click',e=>{if(e.target===shade && !busy) close.click();});
    unit.addEventListener('change',()=>{cutoff.max=unit.value==='percent'?'100':'100000';});
    run.addEventListener('click',async()=>{
      if(busy) return;
      const amount=IMN.verificacao.number(cutoff.value);
      if(amount===null || amount<0 || (unit.value==='percent'&&amount>100)) { alert.textContent='Informe uma nota de corte válida.';return; }
      const options={cutoff:amount,unit:unit.value,includeUngraded:ungraded.checked};
      busy=true;run.disabled=true;close.disabled=true;alert.textContent='';
      const feedback=detail=>document.dispatchEvent(new CustomEvent('imn:verification-progress',{detail}));
      let done=0,totalBatches=0, activitiesRequested=0, activitiesRead=0;
      const metrics = () => ({ activitiesRequested, activitiesRead, downloadsStarted: done });
      feedback({active:true,message:'Localizando atividades…'});
      try {
        const deps = getDeps();
        const status = value=>{progress.textContent=value;feedback({active:true,done,total:totalBatches,message:value});};
        const assignments=await discover(status);
        const batches=IMN.verificacao.planBatches(assignments);
        const distinct=batches.flat();
        activitiesRequested = distinct.length;
        const total=batches.length;totalBatches=total;
        const safe = IMN.downloads?.sanitizeSegment || (s=>s.replace(/\W+/g,'_'));
        const basename=safe(textTitle(document,'Moodle')).slice(0,35);
        const date=new Date().toISOString().slice(0,10);
        let downloadsStarted=0, totalRows=0, selectedRows=0, warnings=0;
        const incomplete=[];
        status(`${distinct.length} atividades encontradas em ${total} lote(s) de até 30. Iniciando extração...`);
        for(let i=0;i<batches.length;i++){
          const current=i+1;
          const label=`Lote ${current}/${total}`;
          try {
            const out=await IMN.verificacao.createPackage(batches[i],options,{
              origin:location.origin,fetchDoc:deps.fetchDoc,governor:deps.governor,
              batchInfo:{index:current,total,allAssignments:distinct},
              onProgress:message=>status(`${label}: ${message}`)
            });
            const suffix=total>1?`_Lote_${String(current).padStart(2,'0')}_de_${String(total).padStart(2,'0')}`:'';
            const filename=`Verificacao_SENAI_${basename}_${date}${suffix}.zip`;
            status(`${label}: pacote preparado, iniciando download...`);
            await IMN.packageSave.download(window,document,out.blob,filename);
            downloadsStarted++;done=downloadsStarted;
            totalRows+=out.all;selectedRows+=out.selected;activitiesRead+=out.activities;warnings+=out.warnings;
            if(out.incomplete)incomplete.push(label);
            status(`${label} iniciado (${out.activities}/${out.activitiesRequested} atividades). Downloads iniciados: ${downloadsStarted}/${total}.`);
          }catch(error){
            throw new Error(`${label} falhou: ${error.message}. Downloads iniciados antes da falha: ${downloadsStarted}/${total}; os demais lotes não foram processados.`);
          }
        }
        const isPartial=incomplete.length>0 || activitiesRead!==distinct.length;
        status(`${downloadsStarted}/${total} downloads iniciados. ${activitiesRead}/${distinct.length} atividades lidas; ${totalRows} registros; ${selectedRows} selecionados; ${warnings} avisos.`);
        alert.className=isPartial?'sva-alert sva-error':'sva-alert sva-ok';
        alert.textContent=isPartial
          ?`Extração PARCIAL (${incomplete.join(', ') || 'dados incompletos'}). ${downloadsStarted} arquivo(s) iniciado(s). Revise os avisos de cada ZIP e não considere a auditoria completa.`
          :`${downloadsStarted} download(s) iniciado(s) para ${distinct.length} atividades. Cada ZIP contém suas notas, feedbacks e CORRECOES_PARA_ENVIAR.csv; o PLANO_COMPLETO_DOS_LOTES.csv identifica todos os ${total} lotes. Se o Chrome pedir permissão para vários downloads, autorize.`;
        feedback({active:false,state:isPartial||warnings?'warning':'success',message:progress.textContent,metrics:metrics()});
      } catch(e) {
        feedback({active:false,state:'error',message:e.message,metrics:metrics()});
        alert.className='sva-alert sva-error';alert.textContent=`Não foi possível gerar o pacote completo: ${e.message}`;
        progress.textContent='Extração não concluída ou parcialmente concluída. Nenhuma nota foi alterada. Consulte a mensagem e os downloads iniciados.';
      } finally {busy=false;run.disabled=false;close.disabled=false;}
    });
  }
  trigger.addEventListener('click',open);
  function mount(){ if(!document.getElementById(trigger.id))document.body.append(trigger); }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true}); else mount();
  root.IMN.verificacaoUI={open};
})(globalThis);

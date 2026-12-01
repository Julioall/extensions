/* Auditoria SENAI/FIEG — somente leitura. Integrada ao menu radial de Relatórios.
 * Consulta cursos, índices OneTopic/Tiles, participantes, monitores e último acesso.
 * Não realiza ações sobre matrículas, notas, mensagens ou atividades.
 */
(() => {
  'use strict';
  if (window.top !== window || window.ModulesAudit) return;
  const HOSTS = new Set(['ead.fieg.com.br', 'ead.senai.br']);
  if (!HOSTS.has(location.hostname)) return;
  const SCOPE = new Map();
  const grupos = [
    ['1069157',[33038,33039,33040,33041,33042,33043,33044,33045,33046]],
    ['1069492',[33526,33527,33528,33529,33530,33531,33532,33533,33534]],
    ['1069597',[33331,33332,33333,33334,33335,33336,33337,33338,33339]],
    ['1069615',[33315,33316,33317,33318,33319,33320,33321,33322,33323]],
    ['1070516',[33291,33292,33293,33294,33295,33296,33297,33298,33299]],
    ['1070628',[33269,33270,33271,33272,33273,33274,33275,33276,33277]],
    ['1071864',[33416,33417,33418,33419,33420,33421]],
    ['1072738',[33599,33600,33601,33602,33603,33604,33605,33606,33607]],
    ['1072743',[33608,33609,33610,33611,33612,33613,33614,33615,33616]],
    ['1072989',[33726,33727,33728,33729,33730,33731,33732]],
    ['1091629',[34593,34594,34595,34596,34597,34598]]
  ];
  for (const [turma, ids] of grupos) for (const id of ids) SCOPE.set(id,turma);
  const PRIORITY = new Set([33605,33606,33607,33726,33727,33728,33729,33730,33731,33732,34595,34596,34597,34598]);
  const clean = v => String(v ?? '').replace(/\s+/g,' ').trim();
  const wait = n => new Promise(r=>setTimeout(r,n));
  const uid = v => /^\d{1,10}$/.test(String(v)) ? Number(v) : null;
  const base = location.origin;
  const state = {running:false,stop:false, courses:[],people:[],errors:[], count:0, total:0};
  window.ModulesAudit = state;
  const element = (tag,props={},children=[]) => {
    const el=document.createElement(tag);
    Object.entries(props).forEach(([k,v])=>{if(k==='text')el.textContent=v;else if(k==='class')el.className=v;else el.setAttribute(k,v);});
    for (const child of children) el.append(child);
    return el;
  };
  function notice(msg) { const line=document.querySelector('#modules-audit-panel [data-audit="status"]');if(line)line.textContent=msg; }
  function progress(done,total,message,outcome){document.dispatchEvent(new CustomEvent('modules:audit-progress',{detail:{active:state.running,done,total,message,state:outcome}}));}
  function createPanel() {
    const existing=document.getElementById('modules-audit-panel');if(existing)return existing;
    const dialog=element('section',{id:'modules-audit-panel',role:'dialog','aria-modal':'true','aria-label':'Auditoria de cursos e participantes'});
    dialog.innerHTML=`<div class="audit-head"><div><h2>Auditoria de cursos</h2><p>Atividades, webaulas, monitores e alunos</p></div><button type="button" data-action="close" aria-label="Fechar painel">×</button></div>
    <div class="audit-actions"><label>Escopo <select data-audit="scope"><option value="page">Cursos desta página/filtro</option><option value="list">11 turmas FIEG · 91 cursos</option></select></label><button type="button" data-action="start" class="audit-primary">Iniciar auditoria</button><button type="button" data-action="stop" disabled>Parar</button></div>
    <div data-audit="status" role="status" aria-live="polite">Selecione o escopo e inicie a leitura. Nenhuma informação será alterada no Moodle.</div>
    <progress data-audit="bar" max="100" value="0"></progress><div data-audit="totals" class="audit-stats"></div>
    <div class="audit-actions"><label>Mostrar <select data-audit="filter"><option value="pending">Com apontamentos</option><option value="all">Todos</option><option value="noassign">Sem envio</option><option value="empty">Sem atividades confirmadas</option><option value="errors">Verificação incompleta</option></select></label><button type="button" data-action="csv-courses">Cursos CSV</button><button type="button" data-action="csv-monitors">Monitores CSV</button><button type="button" data-action="csv-students">Alunos CSV</button><button type="button" data-action="csv-unique">Alunos únicos CSV</button><button type="button" data-action="copy">Copiar resumo</button></div>
    <div class="audit-table-wrap"><table><thead><tr><th>Curso / turma</th><th>Monitor</th><th>Alunos</th><th>Envio</th><th>Quiz</th><th>Webaulas</th><th>Situação</th></tr></thead><tbody data-audit="rows"></tbody></table></div>
    <label class="audit-label">Participantes por curso <select data-audit="selected"><option value="">Selecione um curso</option></select></label>
    <div class="audit-table-wrap audit-students"><table><thead><tr><th>Nome</th><th>Papel</th><th>Último acesso</th><th>Matrícula</th><th>E-mail</th></tr></thead><tbody data-audit="students"></tbody></table></div>
    <label class="audit-label">Resumo selecionável para copiar</label><textarea data-audit="preview" spellcheck="false" aria-label="Resumo editável"></textarea>
    <p class="audit-foot">“Sem atividades” somente após conferência das seções. “Sem envio” indica que há quiz e não há assign. Último acesso não comprova participação/entrega. Arquivos exportados contêm dados pessoais: compartilhe apenas com pessoas autorizadas.</p>`;
    document.body.append(dialog);
    dialog.querySelector('[data-action="close"]').addEventListener('click',()=>dialog.remove());
    dialog.querySelector('[data-action="start"]').addEventListener('click',()=>void run());
    dialog.querySelector('[data-action="stop"]').addEventListener('click',()=>{state.stop=true;notice('Interrompendo após a consulta atual. Os dados já coletados poderão ser exportados.');});
    dialog.querySelector('[data-audit="filter"]').addEventListener('change',render);
    dialog.querySelector('[data-audit="selected"]').addEventListener('change',renderStudents);
    dialog.querySelector('[data-action="csv-courses"]').addEventListener('click',()=>download('auditoria_cursos.csv',coursesCSV()));
    dialog.querySelector('[data-action="csv-monitors"]').addEventListener('click',()=>download('auditoria_monitores.csv',monitorsCSV()));
    dialog.querySelector('[data-action="csv-students"]').addEventListener('click',()=>download('auditoria_alunos_por_curso.csv',peopleCSV('students')));
    dialog.querySelector('[data-action="csv-unique"]').addEventListener('click',()=>download('auditoria_alunos_unicos_por_turma.csv',uniqueCSV()));
    dialog.querySelector('[data-action="copy"]').addEventListener('click',async()=>{
      const t=dialog.querySelector('[data-audit="preview"]');t.select();
      try {await navigator.clipboard.writeText(t.value);notice('Resumo copiado.');}catch(_){document.execCommand('copy');notice('Resumo selecionado para copiar.');}
    });
    render();return dialog;
  }
  const q=s=>document.querySelector(`#modules-audit-panel [data-audit="${s}"]`);
  function csv(rows){return '\uFEFF'+rows.map(row=>row.map(v=>{
    let value=String(v??'');if(/^[\s]*[=+@\-]/.test(value))value="'"+value;
    return '"'+value.replace(/"/g,'""')+'"';
  }).join(';')).join('\r\n');}
  function download(name,data){
    const a=document.createElement('a'),url=URL.createObjectURL(new Blob([data],{type:'text/csv;charset=utf-8'}));
    a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  function coursesCSV(){return csv([['Turma','ID curso','Curso','Link','Monitor(es)','Contato(s)','Participantes','Alunos','Alunos sem acesso','Assign','Quiz','Web Aulas','Situação','Verificação','Falhas'],...state.courses.map(c=>[c.turma,c.id,c.name,c.link,c.monitorNames,c.monitorEmails,c.peopleTotal,c.studentCount,c.neverAccess,c.assign,c.quiz,c.web,c.status,c.verification,c.errors.join(' | ')])]);}
  function peopleCSV(mode){
    const rows=state.people.filter(p=> mode==='monitors' ? p.kind==='Monitor' : p.kind==='Aluno');
    return csv([['Turma','ID curso','Curso','ID usuário','Nome','E-mail','Papel','Último acesso ao curso','Situação da matrícula','Link perfil'],...rows.map(p=>[p.turma,p.courseId,p.courseName,p.id,p.name,p.email,p.role,p.access,p.enrol,p.profile])]);
  }
  function monitorsCSV(){
    const found=new Map();
    for(const p of state.people.filter(p=>p.kind==='Monitor')){
      const key=`${p.turma}|${p.id}`;
      if(!found.has(key))found.set(key,{...p,courses:[],accesses:[]});
      const r=found.get(key);r.courses.push(`${p.courseName} (${p.courseId})`);
      r.accesses.push(`${p.courseId}: ${p.access}`);
    }
    return csv([['Turma','ID monitor','Monitor','E-mail','Cursos vinculados','Último acesso por curso','Perfil'],
      ...[...found.values()].map(p=>[p.turma,p.id,p.name,p.email,p.courses.join(' | '),p.accesses.join(' | '),p.profile])]);
  }
  function uniqueCSV(){
    const found=new Map();
    for(const p of state.people.filter(p=>p.kind==='Aluno')){
      const key=`${p.turma}|${p.id}`;
      if(!found.has(key))found.set(key,{...p,courses:[],accesses:[],statuses:[]});
      const r=found.get(key);r.courses.push(`${p.courseName} (${p.courseId})`);r.accesses.push(`${p.courseId}: ${p.access}`);r.statuses.push(`${p.courseId}: ${p.enrol}`);
    }
    return csv([['Turma','ID aluno','Aluno','E-mail','Cursos','Últimos acessos por curso','Situação por curso'],...[...found.values()].map(p=>[p.turma,p.id,p.name,p.email,p.courses.join(' | '),p.accesses.join(' | '),p.statuses.join(' | ')])]);
  }
  function statusFor(c){
    if(c.errors.length)return 'Verificação incompleta';
    if(!c.assign&&!c.quiz)return 'Sem atividades';
    if(!c.assign&&c.quiz)return 'Sem envio';
    if(c.assign&&!c.quiz)return 'Sem questionários';
    return 'Atividades disponíveis';
  }
  function render(){
    const panel=document.getElementById('modules-audit-panel');if(!panel)return;
    const filter=q('filter').value;
    const list=state.courses.filter(c=>filter==='all'||(filter==='errors'&&c.errors.length)||(filter==='noassign'&&!c.assign&&c.quiz&&!c.errors.length)||(filter==='empty'&&!c.assign&&!c.quiz&&!c.errors.length)||(filter==='pending'&&c.status!=='Atividades disponíveis'));
    const tbody=q('rows');tbody.replaceChildren();
    for (const c of list){
      const tr=document.createElement('tr'), cell=(value)=>{const td=document.createElement('td');td.textContent=String(value??'');tr.append(td);return td;};
      const first=cell('');const a=element('a',{href:c.link,target:'_blank',rel:'noopener noreferrer',text:`${c.name} (${c.id})`});first.append(a,element('small',{text:c.turma}));
      cell(c.monitorNames||'Não identificado');cell(c.studentCount ?? 'Não verificado');cell(c.assign);cell(c.quiz);cell(c.web);cell(c.status);
      tbody.append(tr);
    }
    const selected=q('selected'), prior=selected.value;
    selected.replaceChildren(element('option',{value:'',text:'Selecione um curso'}));
    for(const c of state.courses)selected.append(element('option',{value:String(c.id),text:`${c.name} (${c.id}) · ${c.turma}`}));
    selected.value=prior&&state.courses.some(c=>String(c.id)===prior)?prior:String(state.courses[0]?.id||'');
    renderStudents();
    q('totals').textContent=`${state.courses.length}/${state.total} cursos · ${state.people.filter(p=>p.kind==='Aluno').length} vínculos de alunos · ${state.courses.filter(c=>c.status==='Sem envio').length} sem envio · ${state.courses.filter(c=>c.status==='Sem atividades').length} sem atividades · ${state.errors.length} avisos`;
    q('preview').value=list.map(c=>`${c.turma} | ${c.name} (${c.id}) | ${c.status} | Monitor: ${c.monitorNames||'Não identificado'} | Alunos: ${c.studentCount ?? 'Não verificado'} | Últimos acessos disponíveis no CSV | ${c.link}`).join('\n');
  }
  function renderStudents(){
    const id=Number(q('selected')?.value||0);const body=q('students');if(!body)return;body.replaceChildren();
    for(const p of state.people.filter(p=>p.courseId===id)){
      const tr=document.createElement('tr');
      for(const value of [p.name,p.role,p.access,p.enrol,p.email])tr.append(element('td',{text:value}));
      body.append(tr);
    }
  }
  function checkUrl(href){try{const u=new URL(href,base);return u.origin===base?u:null;}catch{return null;}}
  async function get(url){
    if(state.stop)throw Error('Consulta interrompida');
    const u=checkUrl(url);if(!u)throw Error('URL fora do Moodle');
    await wait(180);const ac=new AbortController(),t=setTimeout(()=>ac.abort(),25000);
    try{
      const r=await fetch(u.href,{credentials:'same-origin',redirect:'follow',signal:ac.signal});
      if(!r.ok)throw Error(`HTTP ${r.status}`);
      if(new URL(r.url).origin!==base||new URL(r.url).pathname.startsWith('/login/'))throw Error('Sessão expirada ou acesso não permitido');
      const html=await r.text();const doc=new DOMParser().parseFromString(html,'text/html');
      if(doc.querySelector('form#login'))throw Error('Sessão expirada');
      return {doc,url:r.url};
    }finally{clearTimeout(t);}
  }
  function parsePeople(doc,courseId,courseName,turma){
    const result=window.ModulesParticipants.read(doc,base,courseId);
    return {people:result.rows.map(p=>({...p,turma,courseId,courseName})),total:result.total};
  }
  async function participants(id,name,turma,doc0){
    const all=new Map(),url=`${base}/user/index.php?id=${id}&perpage=100`;
    let total=null,failed=false,pageCount=0;const MAX=70;
    for(let page=0;page<MAX&&!state.stop;page++){
      const doc=page===0&&doc0?doc0:(await get(`${url}&page=${page}`)).doc;
      const current=parsePeople(doc,id,name,turma);pageCount++;
      if(current.total!==null){if(total!==null&&current.total!==total){failed=true;break;}total=current.total;}
      if (current.people.some(person => all.has(person.id))) { failed = true; break; }
      for (const person of current.people) all.set(person.id, person);
      const next=[...doc.querySelectorAll('.pagination a[href],.paging a[href]')].some(a=>{
        const u=checkUrl(a.getAttribute('href'));return u?.pathname==='/user/index.php'&&u.searchParams.get('id')===String(id)&&Number(u.searchParams.get('page'))>page;
      });
      if (total !== null && all.size >= total) {
        if (all.size !== total || next) failed = true;
        break;
      }
      if (!next && current.people.length < 100) break;
      if (!current.people.length) { failed = true; break; }
      if(page===MAX-1)failed=true;
    }
    if(state.stop || (total!==null&&all.size<total))failed=true;
    return {people:[...all.values()],total:total??all.size,failed,pageCount};
  }
  // Moodle hospeda as webaulas como rótulos, URLs e conteúdo incorporado.
  // O título de uma seção "Web Aulas", sozinho, não confirma uma aula lançada.
  const WEB_CLASS_RE = /web\s*[- ]?aulas?|aulas?\s+(?:online|ao\s*vivo|gravadas?)|encontros?\s+s[ií]ncronos?/i;
  const WEB_MEDIA_RE = /(?:teams\.microsoft\.com|meet\.google\.com|(?:[\w.-]+\.)?zoom\.us|youtu\.be|youtube\.com|vimeo\.com|\.mp4(?:[?#]|$))/i;
  const activityId = node => {
    const raw = node.getAttribute('data-id') || (node.id || '').match(/(?:module-|course-index-cm-)(\d+)/)?.[1] || '';
    return uid(raw);
  };
  function discover(doc,url,counts){
    const labels=new Set();
    for(const a of doc.querySelectorAll('#courseindex .courseindex-section a[data-for="section_title"], #courseindex .courseindex-section-title a, .course-content .sectionname, #multi_section_tiles .tile h3')){
      const title=clean(a.textContent);
      if(title)labels.add(title);
    }
    for(const name of labels)if(WEB_CLASS_RE.test(name))counts.webSections.add(name);
    for(const a of doc.querySelectorAll('a[href*="/mod/assign/view.php"],a[href*="/mod/quiz/view.php"]')){
      const u=checkUrl(a.getAttribute('href'));if(!u)continue;
      const match=u.pathname.match(/^\/mod\/(assign|quiz)\/view\.php$/),id=uid(u.searchParams.get('id'));
      if(match&&id)counts[match[1]].add(id);
    }
    counts.hasIndex ||= !!doc.querySelector('#courseindex .courseindex-section, #courseindex a[href*="/mod/"]');

    // O índice lateral informa o módulo e a seção, mesmo quando o Moodle
    // renderiza apenas a aba selecionada (OneTopic) ou um tile (Tiles).
    for(const module of doc.querySelectorAll('#courseindex [data-for="cm"], #region-main li.activity, .course-content li.activity')){
      const id=activityId(module);
      const title=clean(module.querySelector('[data-for="cm_name"], .activityname, .instancename')?.textContent || '');
      if(id&&WEB_CLASS_RE.test(title))counts.webModules.add(id);
    }
    const content=doc.querySelector('.course-content, #region-main')||doc;
    for(const a of content.querySelectorAll('a[href]')){
      const href=a.getAttribute('href')||'';
      if(!WEB_MEDIA_RE.test(href))continue;
      const text=clean([a.textContent,a.getAttribute('title'),a.getAttribute('aria-label')].join(' '));
      const module=a.closest('li.activity, [id^="module-"]');
      const moduleTitle=clean(module?.querySelector('.activityname, .instancename')?.textContent || '');
      const section=a.closest('.course-section, li.section, [data-sectionid]');
      const sectionTitle=clean(section?.querySelector('.sectionname, .sectionname a')?.textContent || '');
      const isWeb=WEB_CLASS_RE.test(text)||WEB_CLASS_RE.test(moduleTitle)||WEB_CLASS_RE.test(sectionTitle);
      if(!isWeb)continue; // Vídeo genérico do material didático não é webaula comprovada.
      counts.webLinks.add(href.split('#')[0]);
      const id=module&&activityId(module);
      if(id)counts.webModules.add(id);
    }
    // Players incorporados podem guardar seus endereços fora dos <a>.
    for(const node of content.querySelectorAll('iframe[src],video[src],[data-setup-lazy]')){
      const module=node.closest('li.activity, [id^="module-"]');
      const section=node.closest('.course-section, li.section, [data-sectionid]');
      const context=clean((module?.querySelector('.activityname, .instancename')?.textContent||'')+' '+(section?.querySelector('.sectionname')?.textContent||''));
      if(!WEB_CLASS_RE.test(context))continue;
      const sources=[node.getAttribute('src')];
      if(node.hasAttribute('data-setup-lazy')){
        try{const cfg=JSON.parse(node.getAttribute('data-setup-lazy'));for(const s of cfg.sources||[])sources.push(s.src);}catch(_){}
      }
      for(const href of sources)if(href&&WEB_MEDIA_RE.test(href))counts.webLinks.add(href.split('#')[0]);
      const id=module&&activityId(module);
      if(id)counts.webModules.add(id);
    }
  }
  function sectionLinks(doc,id){
    const list=new Set();
    const add=href=>{
      const parsed=checkUrl(href);if(!parsed)return;
      if(parsed.pathname==='/course/section.php'&&uid(parsed.searchParams.get('id')))list.add(parsed.href.split('#')[0]);
      if(parsed.pathname==='/course/view.php'&&parsed.searchParams.get('id')===String(id)&&parsed.searchParams.has('section'))list.add(parsed.href.split('#')[0]);
    };
    doc.querySelectorAll('a[href*="section.php?id="],a[href*="section="]').forEach(a=>add(a.getAttribute('href')));
    doc.querySelectorAll('[data-true-sectionid]').forEach(x=>{
      const sec=uid(x.getAttribute('data-true-sectionid'));if(sec)add(`${base}/course/section.php?id=${sec}`);
    });
    const urls=[...list];
    return {urls:urls.slice(0,24),overflow:Math.max(0,urls.length-24)};
  }
  async function structure(id,errors){
    const count={assign:new Set(),quiz:new Set(),webSections:new Set(),webModules:new Set(),webLinks:new Set(),hasIndex:false};
    // IMPORTANTE: NÃO usar a página de participantes recebida na auditoria.
    // Ela não contém o índice do curso, nem atividades ou links de webaulas.
    let page;
    try{
      page=await get(`${base}/course/view.php?id=${id}`);
      const final=new URL(page.url);
      if(final.pathname!=='/course/view.php'||final.searchParams.get('id')!==String(id)||
        (page.doc.body&&[...page.doc.body.classList].some(c=>/^course-\d+$/.test(c)&&c!==`course-${id}`)))throw Error('Resposta não corresponde ao curso solicitado');
    }catch(e){errors.push(`Estrutura do curso: ${e.message}`);return {assign:0,quiz:0,web:'Não verificado',verification:'Falha'};}
    discover(page.doc,page.url,count);
    let checked=0;
    const {urls,overflow}=sectionLinks(page.doc,id);
    if(overflow)errors.push(`${overflow} seção(ões) fora do limite de consulta`);
    // OneTopic carrega uma aba por vez; Tiles usa /course/section.php?id=<id da seção>.
    // Conferir as páginas evita considerar como ausentes itens invisíveis na capa.
    for(const url of urls){if(state.stop)break;
      try{
        const response=await get(url);
        if(response.doc.body&&[...response.doc.body.classList].some(c=>/^course-\d+$/.test(c)&&c!==`course-${id}`))throw Error('Seção de outro curso');
        discover(response.doc,response.url,count);checked++;
      }catch(e){errors.push(`Seção ${url}: ${e.message}`);}
    }
    if(state.stop)errors.push('Consulta interrompida');
    if(!urls.length&&!count.hasIndex&&!count.assign.size&&!count.quiz.size)errors.push('Não foi possível confirmar todas as seções');
    const modules=count.webModules.size,links=count.webLinks.size;
    const web=modules?`${modules} webaula(s) identificada(s)${links?` · ${links} link(s)`:''}`:
      links?`${links} link(s) de webaula identificado(s)`:
      count.webSections.size?'Seção existente, sem webaula confirmada':'Nenhuma webaula identificada';
    return {assign:count.assign.size,quiz:count.quiz.size,web,verification:`Curso + ${checked}/${urls.length} seção(ões)`};
  }
  async function pageCourses(){
    const path=location.pathname, url=new URL(location.href),found=new Map();
    if(path==='/my/'||path==='/my/courses.php'){
      const selected=window.ModulesDashboard?.snapshot();if(!selected?.courses.length)throw Error('Nenhum curso no filtro atual de Meus cursos.');
      return selected.courses.map(c=>({id:Number(c.courseId),name:clean(c.name),turma:SCOPE.get(Number(c.courseId))||''}));
    }
    if(['/course/view.php','/user/index.php','/grade/report/grader/index.php'].includes(path)){
      const id=uid(url.searchParams.get('id'));if(!id)throw Error('ID do curso inválido');
      return [{id,name:clean(document.querySelector('#page-header h1')?.textContent)||`Curso ${id}`,turma:SCOPE.get(id)||''}];
    }
    if(path==='/course/index.php'||path==='/course/search.php'){
      const collect=doc=>{
        for(const a of doc.querySelectorAll('.courses a[href*="/course/view.php"],.coursebox a[href*="/course/view.php"],.course-listitem a[href*="/course/view.php"]')){
          const u=checkUrl(a.getAttribute('href')),id=u?.pathname==='/course/view.php'?uid(u.searchParams.get('id')):null;
          if(id&&!found.has(id))found.set(id,{id,name:clean(a.textContent)||`Curso ${id}`,turma:SCOPE.get(id)||''});
        }
      };
      collect(document);
      const visited=new Set([location.href.split('#')[0]]),front=[...document.querySelectorAll('.pagination a[href]')].map(a=>a.href);
      for(let i=0;i<15&&front.length;i++){
        const next=front.shift(),u=checkUrl(next);if(!u||visited.has(u.href)||u.pathname!==path)continue;
        if(path==='/course/index.php'&&u.searchParams.get('categoryid')!==url.searchParams.get('categoryid'))continue;
        visited.add(u.href);const response=await get(u.href);collect(response.doc);
        response.doc.querySelectorAll('.pagination a[href]').forEach(a=>{const x=checkUrl(a.href);if(x&&!visited.has(x.href))front.push(x.href);});
      }
      if(!found.size)throw Error('Nenhum curso listado nesta página.');
      return [...found.values()];
    }
    throw Error('Abra Meus cursos, uma categoria, uma pesquisa ou um curso para usar a auditoria.');
  }
  async function run(){
    if(state.running){notice('Auditoria já em andamento.');return;}
    const panel=createPanel(),known=q('scope').value==='list';
    if(known&&location.hostname!=='ead.fieg.com.br'){notice('A lista das 11 turmas pertence ao Moodle FIEG.');return;}
    let courses;
    try{courses=known?[...SCOPE].map(([id,turma])=>({id,name:`Curso ${id}`,turma})):await pageCourses();}
    catch(e){notice(e.message);return;}
    if(!courses.length){notice('Nenhum curso selecionado.');return;}
    // Os alertas conhecidos são consultados primeiro; os demais seguem depois.
    courses.sort((a,b)=>Number(PRIORITY.has(b.id))-Number(PRIORITY.has(a.id)));
    if(courses.length>1&&!confirm(`Auditar ${courses.length} curso(s), com consulta às páginas de participantes e às seções?\nA operação é somente leitura e pode gerar vários acessos ao Moodle.`))return;
    state.running=true;state.stop=false;state.courses=[];state.people=[];state.errors=[];state.total=courses.length;
    q('bar').max=state.total;q('bar').value=0;
    panel.querySelector('[data-action="start"]').disabled=true;panel.querySelector('[data-action="stop"]').disabled=false;
    render();
    try{
      for(let i=0;i<courses.length&&!state.stop;i++){
        const course=courses[i],id=course.id,errors=[];
        notice(`Consultando ${i+1}/${courses.length} · ${course.name} (${id})`);
        progress(i,courses.length,`Curso ${id}`);
        let doc=null,persons=[],total=null,parseOk=false,estrutura={assign:0,quiz:0,web:'Não verificado',verification:'Não verificado'};
        let courseName=course.name,turma=course.turma;
        try{
          const page=await get(`${base}/user/index.php?id=${id}&perpage=100&page=0`);doc=page.doc;
          const title=clean(doc.title||'').match(/^(\d{6,8})\s*[-–]\s*(.*?):\s*(?:Participantes|Participants)/i);
          if(title){turma=title[1];courseName=title[2];}
          if(!turma)turma=window.ModulesParticipants.turma(doc,base)?.code||'Não identificada';
          const data=await participants(id,courseName,turma,doc);persons=data.people;total=data.total;parseOk=!data.failed;
          if(data.failed){
            errors.push(`Paginação incompleta (${persons.length}/${total})`);
            void globalThis.SenaiLog?.send('audit', 'activity_result', { course: Number(id), phase:'participants',
              participantCount: persons.length, total, outcome:'warning', reason:'pagination_incomplete' });
          }
        } catch (error) {
          errors.push(`Participantes: ${error.message}`);
          const log = globalThis.SenaiLog;
          log?.send('audit', 'activity_result', { course: Number(id), phase:'participants', ...log.classify(error), outcome: 'warning' });
        }
        try{estrutura=await structure(id,errors);}catch(e){errors.push(`Atividades: ${e.message}`);}
        const students=persons.filter(p=>p.kind==='Aluno'),monitors=persons.filter(p=>p.kind==='Monitor');
        state.people.push(...persons);
        const record={id,name:courseName,turma,link:`${base}/course/view.php?id=${id}`,peopleTotal:total,studentCount:parseOk?students.length:null,neverAccess:parseOk?students.filter(p=>/^(nunca|never)$/i.test(p.access)).length:null,
          monitorNames:monitors.map(p=>p.name).join(' | '),monitorEmails:monitors.map(p=>p.email).join(' | '),assign:estrutura.assign,quiz:estrutura.quiz,web:estrutura.web,verification:estrutura.verification,errors,status:''};
        if(!parseOk&&!errors.length)record.errors.push('Não foi possível confirmar participantes');
        record.status=statusFor(record);
        state.courses.push(record);
        for(const reason of errors)state.errors.push({id,reason});
        q('bar').value=i+1;render();
      }
    }finally{
      state.running=false;panel.querySelector('[data-action="start"]').disabled=false;panel.querySelector('[data-action="stop"]').disabled=true;
      progress(state.courses.length,state.total,state.stop?'Auditoria interrompida.':'Auditoria concluída.',state.stop?'cancelled':state.courses.length<state.total||state.errors.length?'warning':'success');
      notice(`${state.stop?'Interrompida':'Concluída'}: ${state.courses.length}/${state.total} cursos · ${state.errors.length} avisos. Você pode exportar ou copiar os resultados.`);
    }
  }
  const trigger=element('button',{id:'modules-audit-trigger',type:'button',hidden:''});
  trigger.style.display='none';trigger.addEventListener('click',createPanel);
  document.body.append(trigger);
  window.ModulesAudit.open=createPanel;
})();

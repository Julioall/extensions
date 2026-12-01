/* Reports: uma planilha por TURMA, UCs em colunas lado a lado, acesso neutro.
 * Funciona em cursos, notas, participantes, Painel, categorias e pesquisa. */
(() => {
  'use strict';
  if (window.top !== window || document.getElementById('modules-reports-trigger')) return;
  const HOSTS = new Set(['ead.fieg.com.br', 'ead.senai.br']);
  if (!HOSTS.has(location.hostname)) return;
  const ROOT = 'Relatorios Moodle';
  const MAX_COURSES = 160;
  const MAX_BYTES = 16 * 1024 * 1024;
  const INTERVAL_MS = 400;
  const PAGE_SIZE = 500;
  const MAX_PAGES = 60;
  const MAX_STUDENTS = 25000;
  let running = false;
  let reportMetrics;
  let operation;
  let completed = 0;
  let failures = 0;
  let total = 0;
  const downloadsPending = new Map();
  let exportRun = 0;
  const earlyDownloadStates = new Map();
  let trackingWarnings = 0;
  let lastError = "";
  let toastTimer;
  let dashboardSelection = null;
  // Após atualizar/recarregar a extensão, scripts ainda abertos em abas antigas
  // podem continuar executando JS, mas perdem o acesso a chrome.runtime.
  // Não insistir nas próximas turmas: é necessário recarregar a aba do Moodle.
  const INVALID_CONTEXT_CODE = 'MODULES_CONTEXT_INVALIDATED';
  function extensionContextReady() {
    try { return typeof chrome !== 'undefined' && Boolean(chrome.runtime?.id); }
    catch (_) { return false; }
  }
  function isInvalidContext(error) {
    return error?.code === INVALID_CONTEXT_CODE ||
      /extension context invalidated|contexto da extens[aã]o (?:foi )?invalidado/i.test(String(error?.message || error || '')) ||
      !extensionContextReady();
  }
  function contextInvalidatedError() {
    const error = new Error('Conexão com a extensão encerrada após atualização ou recarregamento. Recarregue esta aba do Moodle (F5), aplique novamente o filtro e gere o relatório.');
    error.code = INVALID_CONTEXT_CODE;
    return error;
  }
  function assertExtensionContext() {
    if (!extensionContextReady()) throw contextInvalidatedError();
  }
  function showReloadNotice() {
    tell('A conexão da extensão com o Chrome foi encerrada. Recarregue esta aba do Moodle (F5), reaplique o filtro e execute novamente o relatório. Nenhuma nota foi modificada.', 'error', true);
    const status = document.getElementById('modules-reports-status');
    if (!status || status.querySelector('[data-reports-reload]')) return;
    const reload = document.createElement('button');
    reload.type = 'button';
    reload.dataset.reportsReload = '1';
    reload.textContent = 'Recarregar esta página';
    reload.addEventListener('click', () => location.reload());
    status.append(reload);
  }

  function safeId(value) {
    const v = String(value || '');
    return /^[1-9]\d{0,9}$/.test(v) ? Number(v) : null;
  }
  function cleanName(value) {
    return String(value || '').replace(/\s+/g, ' ').trim().slice(0, 180);
  }
  function splitCourse(value, fallbackId) {
    const name=cleanName(value);
    const idx=name.lastIndexOf(' - ');
    if(idx>1) {
      const code=name.slice(idx+3).trim();
      // Only group by an explicit course/turma code at the END of the title.
      // Other hyphenated titles are not evidence of belonging to same turma.
      if (/^[A-Z]{2,8}[A-Z0-9]*[.-][A-Z0-9.-]*\d$/i.test(code) && code.length<=52)
        return {code:code.toUpperCase(),unit:name.slice(0,idx).trim()};
    }
    // Turma do Nacional pode aparecer antes da unidade/da localização:
    // "UC - TEC0015.2026.1-00037 - SENAI - Porto Alegre - RS".
    // Identificar código estruturado evita criar uma planilha por UC.
    const middle=name.match(/(?:^|\s-\s)([A-Z]{2,12}\d{0,8}[.\-]\d{2,8}(?:[.\-]\d{1,8}){1,5})(?=\s-\s|$)/i);
    if(middle && middle[1].length<=52) {
      const code=middle[1].toUpperCase();
      const unit=name.slice(0,middle.index).trim() || name;
      return {code,unit};
    }
    return {code:`Curso ${fallbackId}`,unit:name};
  }
  function courseDates(root) {
    const t=cleanName(root?.textContent || '');
    const date='(\\d{2}\\/\\d{2}\\/\\d{4})';
    const start=t.match(new RegExp('(?:\\bDe\\s*|\\bComeça\\s+em\\s*|\\bIn[ií]cio\\s*)'+date,'i'));
    const end=t.match(new RegExp('(?:\\bAt[eé]\\s*|\\bTermina\\s+em\\s*|\\bFim\\s*)'+date,'i'));
    const status=cleanName(root?.querySelector('.statusuc')?.getAttribute('title') || root?.querySelector('.statusuc')?.textContent || '');
    return {startDate:start?.[1] || '',endDate:end?.[1] || '',status};
  }
  function courseFromLink(link, rootUrl) {
    try {
      const url=new URL(link.getAttribute('href'),rootUrl);
      if(url.origin!==location.origin || url.pathname!=='/course/view.php')return null;
      const id=safeId(url.searchParams.get('id'));
      if(!id)return null;
      const card=link.closest('.dashboard-card, .coursebox, .course-card, .course-listitem') ||
        link.querySelector('.dashboard-card, .coursebox, .course-card, .course-listitem');
      const label = window.ModulesDashboard.courseTitle(card || link,link);
      return {id,name:label||`Curso ${id}`,...courseDates(card || link)};
    } catch (_) {return null;}
  }
  function courseNameFromDocument(doc) {
    const title=doc.querySelector('header#page-header h1, .page-header-headings h1, #page-header h1, h1')?.textContent;
    return cleanName(title || doc.title.split('|')[0] || 'Curso');
  }
  function collectCourses(doc,pageUrl) {
    const found=new Map();
    const selectors=[
      '.dashboard-card a[href*="/course/view.php"]',
      '#overview-view-cards > a[href*="/course/view.php"]',
      '.card.dashboard-card > a[href*="/course/view.php"]',
      'a.coursename[href*="/course/view.php"]',
      '.coursebox .coursename a[href*="/course/view.php"]',
      '.coursebox a[href*="/course/view.php"]',
      '.course-card a[href*="/course/view.php"]',
      '.courses .coursename a[href*="/course/view.php"]',
      '.course-listitem a[href*="/course/view.php"]'
    ].join(', ');
    for(const link of doc.querySelectorAll(selectors)){
      const c=courseFromLink(link,pageUrl);
      if(!c)continue;
      const old=found.get(c.id);
      if(!old)found.set(c.id,c);
      else {
        if(c.startDate)old.startDate=c.startDate;
        if(c.endDate)old.endDate=c.endDate;
        if(c.status)old.status=c.status;
        if(c.name.length>old.name.length && c.name.length<110)old.name=c.name;
      }
    }
    return [...found.values()];
  }
  function pageLinks(doc, pageUrl) {
    const curr = new URL(pageUrl);
    const result = new Set();
    for (const link of doc.querySelectorAll('.pagination a[href], .paging a[href], a[rel="next"][href]')) {
      try {
        const u = new URL(link.getAttribute('href'), curr);
        if (u.origin !== curr.origin || u.pathname !== curr.pathname) continue;
        if (curr.pathname === '/course/index.php' && u.searchParams.get('categoryid') !== curr.searchParams.get('categoryid')) continue;
        if (curr.pathname === '/course/search.php' &&
            (u.searchParams.get('search') || u.searchParams.get('q') || '') !==
            (curr.searchParams.get('search') || curr.searchParams.get('q') || '')) continue;
        const page = u.searchParams.get('page');
        if (!/^\d+$/.test(page || '') || Number(page) > 1000) continue;
        u.hash = '';
        result.add(u.href);
      } catch (_) { /* Skip malformed links. */ }
    }
    return [...result];
  }
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  function tell(text, kind = 'info', sticky = false) {
    let box = document.getElementById('modules-reports-status');
    if (!box) {
      box = document.createElement('div');
      box.id = 'modules-reports-status';
      box.setAttribute('role', 'status');
      box.setAttribute('aria-live', 'polite');
      document.body.append(box);
    }
    clearTimeout(toastTimer);
    box.textContent = text;
    box.dataset.kind = kind;
    box.hidden = false;
    if (!sticky) toastTimer = setTimeout(() => { box.hidden = true; }, 11000);
  }
  function progress(message, active = true, state) {
    document.dispatchEvent(new CustomEvent('modules:reports-progress', {
      detail: { operation, active, done: completed, failed: failures, total, message, state, metrics: active ? undefined : reportMetrics }
    }));
  }
  async function fetchText(url, signal) {
    if (reportMetrics) reportMetrics.requests++;
    const response = await fetch(url, { credentials: 'same-origin', redirect: 'follow', cache: 'no-store', signal });
    const destination = new URL(response.url);
    if (response.status === 401 || /\/login\//.test(destination.pathname))
      throw Object.assign(Error('Sessão do Moodle expirada. Entre novamente no Moodle e repita a exportação.'), { code: 'MOODLE_SESSION_EXPIRED' });
    if (!response.ok || destination.origin !== location.origin)
      throw Error(`Página do Moodle indisponível (HTTP ${response.status}).`);
    if (!(response.headers.get('content-type') || '').includes('html')) throw Error('Resposta de formulário inesperada.');
    return { text: await response.text(), url: response.url };
  }
  async function dashboardCourses() {
    const controller=new AbortController(), timeout=setTimeout(()=>controller.abort(),20000);
    try {
      const loaded=await fetchText(`${location.origin}/my/`,controller.signal);
      const parsed=new DOMParser().parseFromString(loaded.text,'text/html');
      return collectCourses(parsed,loaded.url);
    } finally {clearTimeout(timeout);}
  }
  async function loadAllCourses() {
    if(['/my/','/my/courses.php'].includes(location.pathname)) {
      const scope=window.ModulesDashboard?.snapshot();
      if(!scope)throw Error('Painel de cursos não encontrado. Abra Meus cursos e aplique seu filtro.');
      if(!scope.courses.length)throw Error('O filtro selecionado não apresenta cursos nesta página. Confira a busca.');
      if(scope.courses.length>MAX_COURSES)throw Error('Mais de 160 cursos no filtro. Refine a pesquisa antes de gerar o relatório.');
      dashboardSelection=scope;
      // Congela os IDs da seleção antes das consultas: o gerador NÃO varre
      // outros blocos nem troca para a lista geral /my/ sem o filtro.
      const result=scope.courses.map(item=>({
        id:safeId(item.courseId),name:item.name,
        ...courseDates(item.card)
      })).filter(c=>c.id);
      tell(`Filtro do painel: ${scope.label} · ${result.length} cursos selecionados.`, 'info', true);
      return result;
    }
    const individual=['/course/view.php','/grade/report/grader/index.php','/user/index.php'].includes(location.pathname);
    if(individual){
      const id=safeId(new URL(location.href).searchParams.get('id'));
      if(!id)throw Error('ID de curso inválido.');
      const name=courseNameFromDocument(document);
      // On individual UC pages, use the same-origin dashboard to find other
      // UCs from the same turma and the dates supplied by Moodle.
      try {
        const cards=await dashboardCourses(),current=cards.find(c=>c.id===id);
        if(current){
          const key=splitCourse(current.name,current.id).code;
          return cards.filter(c=>splitCourse(c.name,c.id).code===key);
        }
      } catch (error) {
        if (error.code === 'MOODLE_SESSION_EXPIRED') throw error;
        console.info('[Reports] Painel sem metadados de períodos; exportando UC atual.');
      }
      return [{id,name}];
    }
    const results=new Map(collectCourses(document,location.href).map(c=>[c.id,c]));
    const seen=new Set([location.href.split('#')[0]]);
    let frontier=pageLinks(document,location.href),pages=0;
    while(frontier.length && pages<15 && results.size<MAX_COURSES){
      const link=frontier.shift();if(seen.has(link))continue;
      seen.add(link);await sleep(INTERVAL_MS);
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);
      let loaded;
      try{loaded=await fetchText(link,controller.signal);}finally{clearTimeout(timer);}
      const dom=new DOMParser().parseFromString(loaded.text,'text/html');
      for(const c of collectCourses(dom,loaded.url))if(!results.has(c.id))results.set(c.id,c);
      for(const next of pageLinks(dom,loaded.url))if(!seen.has(next)&&!frontier.includes(next))frontier.push(next);
      pages++;
    }
    if(frontier.length || results.size>MAX_COURSES)
      throw Error('Página com cursos acima do limite de segurança. Restrinja a pesquisa.');
    const all=[...results.values()];
    if(!all.length)return all;
    // Dates on the dashboard are optional metadata, not grounds to flag access.
    if(all.some(c=>!c.startDate || !c.endDate)) {
      try {
        const byId=new Map((await dashboardCourses()).map(c=>[c.id,c]));
        for(const c of all){
          const d=byId.get(c.id);if(!d)continue;
          c.startDate ||= d.startDate;c.endDate ||= d.endDate;c.status ||= d.status;
        }
      }catch(error){
        if (error.code === 'MOODLE_SESSION_EXPIRED') throw error;
        console.info('[Reports] Datas de UC indisponíveis no painel.');
      }
    }
    return all;
  }
  async function resolveTurmas(courses) {
    for(const c of courses) {
      if(splitCourse(c.name,c.id).code !== `Curso ${c.id}`)continue;
      assertExtensionContext();
      const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),25000);
      try {
        const current = safeId(new URL(location.href).searchParams.get('id')) === c.id && ['/course/view.php','/user/index.php','/grade/report/grader/index.php'].includes(location.pathname);
        let doc=current?document:null;
        let turma=doc&&window.ModulesParticipants.turma(doc,location.origin);
        if(!turma){
          reportMetrics.detailRequests++;
          const loaded=await fetchText(`${location.origin}/course/view.php?id=${c.id}`,controller.signal);
          doc=new DOMParser().parseFromString(loaded.text,'text/html');
          turma=window.ModulesParticipants.turma(doc,location.origin);
          await sleep(INTERVAL_MS);
        }
        if(turma)c.turma=turma;
        if(doc){
          const period=[...doc.querySelectorAll('#region-main h2,#region-main h3,#region-main h4')].map(h=>cleanName(h.textContent)).find(t=>/^Per[ií]odo de Realiza[cç][aã]o:/i.test(t));
          const dates=period?.match(/(\d{2}\/\d{2}\/\d{4})\s*(?:a|até|[-–])\s*(\d{2}\/\d{2}\/\d{4})/i);
          if(dates){c.startDate ||= dates[1];c.endDate ||= dates[2];}
        }
        const name=doc.querySelector('#page-header h1')?.textContent;
        if(name)c.name=cleanName(name);
      } catch(error) {
        if (error.code === 'MOODLE_SESSION_EXPIRED') throw error;
        if(isInvalidContext(error))throw contextInvalidatedError();
        console.info('[Reports] Turma não confirmada para UC',c.id);
      } finally {clearTimeout(timer);}
    }
    return courses;
  }
  function groupCourses(courses, provisional = false) {
    const groups=new Map();
    for(const c of courses){
      const split=splitCourse(c.name,c.id), key=c.turma?.code || split.code;
      if(!groups.has(key))groups.set(key,{code:key,courses:[],category:c.turma?.category});
      const group=groups.get(key);
      if(!provisional&&group.category&&c.turma?.category&&group.category!==c.turma.category)throw Error(`Código de turma ${key} aparece em categorias distintas; refine o filtro.`);
      group.category ||= c.turma?.category;
      groups.get(key).courses.push({...c,unitName:split.unit});
    }
    // Match the reference workbook order, followed by any other UCs.
    const order=['Sistema Operacional','Editor de Texto','Planilha Eletrônica','Apresentação Eletrônica','Ferramentas da Internet'];
    for(const g of groups.values())g.courses.sort((a,b)=>{
      const ia=order.findIndex(v=>a.unitName.toLowerCase()===v.toLowerCase());
      const ib=order.findIndex(v=>b.unitName.toLowerCase()===v.toLowerCase());
      return (ia<0?100:ia)-(ib<0?100:ib) || a.unitName.localeCompare(b.unitName,'pt-BR');
    });
    return [...groups.values()];
  }
  // As duas páginas são unidas pelo ID Moodle, nunca pelo nome ou posição.
  // Ignora rows artificiais (emptyrow) adicionadas pela visualização "Todos".
  function parseParticipantPage(text, courseId) {
    const doc = new DOMParser().parseFromString(text, 'text/html');
    return window.ModulesParticipants.read(doc, location.origin, courseId);
  }
  function numericGrade(value, lang = 'pt') {
    const text = String(value ?? '').trim();
    if (!text || /^[-–—]$/.test(text)) return null;
    const v = text.replace(/\s/g, '');
    const en = /^en(?:[-_]|$)/i.test(lang);
    const decimal = en ? '.' : ',';
    const grouped = en ? /^-?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/ : /^-?\d{1,3}(?:\.\d{3})+(?:,\d+)?$/;
    let normalized = v;
    if (grouped.test(v)) normalized = en ? v.replace(/,/g,'') : v.replace(/\./g,'').replace(',','.');
    else if (v.includes(decimal)) normalized = en ? v : v.replace(',','.');
    else if (en && v.includes(',')) return null;
    if (!/^-?\d+(?:\.\d+)?$/.test(normalized)) return null;
    const num = Number(normalized);
    return Number.isFinite(num) ? num : null;
  }
  function parseGradesPage(text, courseId) {
    const doc = new DOMParser().parseFromString(text, 'text/html');
    const table = doc.querySelector('table#user-grades, table.gradereport-grader-table');
    if (!table) throw Error('Tabela do relatório de notas não encontrada.');
    // Identifica o total pelo ID do item do cabeçalho, não pela posição.
    const headers = [...table.querySelectorAll('th.courseitem')];
    if (headers.length !== 1) throw Error('Coluna Total do curso ausente ou ambígua.');
    const header = headers[0];
    const itemId = safeId(header.dataset.itemid || [...header.classList].find(c=>/^i\d+$/.test(c))?.slice(1));
    const result = [], seen = new Set();
    for (const tr of table.querySelectorAll('tr.userrow[data-uid], tr[id^="user_"]')) {
      const id = safeId(tr.dataset.uid || tr.id.match(/^user_(\d+)$/)?.[1]);
      if (!id) continue;
      const name = cleanName(tr.querySelector('th.user a.username, th.user a[href*="/user/view.php"], th.user a[href*="/user/profile.php"]')?.textContent);
      let cells = [...tr.querySelectorAll('td')].filter(td => {
        if (itemId) return td.dataset.itemid === String(itemId) || td.id === `u${id}i${itemId}` || (!td.dataset.itemid && td.classList.contains(`i${itemId}`));
        return td.classList.contains('course');
      });
      if (!cells.length && itemId) cells = [...tr.querySelectorAll('td.course')].filter(td=>!td.dataset.itemid && !/^u\d+i\d+$/.test(td.id) && ![...td.classList].some(c=>/^i\d+$/.test(c)));
      if (cells.length !== 1) throw Error(`Total do curso ${cells.length?'ambíguo':'ausente'} na linha de notas (item ${itemId||'sem ID'}).`);
      const cell = cells[0];
      if (cell.querySelector('.gradingerror') || cell.classList.contains('gradingerror')) throw Error('O Moodle indica erro de cálculo no Total do curso.');
      const gradeEl = cell.querySelector('.gradevalue');
      const input = cell.querySelector('input[name^="grade["]:not([type="hidden"])');
      let raw;
      if (input) raw = input.value;
      else if (gradeEl) raw = gradeEl.textContent;
      else {
        // Notas ocultas no Moodle podem ser um hífen sem .gradevalue nem classe course.
        const copy = cell.cloneNode(true);
        copy.querySelectorAll('.action-menu, .dropdown, .accesshide, .sr-only, .visually-hidden, button, [role="button"], script, style').forEach(n=>n.remove());
        raw = copy.textContent;
      }
      const displayed = String(raw ?? '').trim();
      const grade = numericGrade(displayed, doc.documentElement.lang || 'pt');
      if (grade === null && !/^[-–—]$/.test(displayed) && !(input && !displayed))
        throw Error('Total do curso sem valor numérico reconhecível; confira a visualização do boletim.');
      if (seen.has(id)) throw Error('Estudante duplicado no relatório de notas.');
      seen.add(id);
      result.push({ id, name, grade });
    }
    if (!result.length) throw Error('Nenhum estudante encontrado no relatório de notas.');
    return {
      rows: result,
      name: cleanName(doc.querySelector('header#page-header h1, #page-header h1, h1')?.textContent),
      hasNext: hasNextPage(doc, '/grade/report/grader/index.php', courseId)
    };
  }
  function hasNextPage(doc, path, id, page = 0) {
    for (const link of doc.querySelectorAll('.pagination a[href], .paging a[href], .page-item a[href]')) {
      try {
        const u = new URL(link.getAttribute('href'),location.origin);
        if (u.origin !== location.origin || u.pathname !== path || Number(u.searchParams.get('id')) !== id) continue;
        const p = u.searchParams.get('page');
        if (p !== null && /^\d+$/.test(p) && Number(p) > page) return true;
      } catch (_) { /* paginação inválida */ }
    }
    return false;
  }
  async function loadFiegGrades(url, courseId, signal) {
    const read = async () => {
      signal.throwIfAborted();
      const response = await fetchText(url, signal);
      const final = new URL(response.url);
      if (final.pathname !== '/grade/report/grader/index.php' || final.searchParams.get('id') !== String(courseId))
        throw Error('O Moodle redirecionou a consulta de notas para outra página.');
      return response;
    };
    const parse = response => new DOMParser().parseFromString(response.text, 'text/html');
    const pending = doc => !doc.querySelector('table#user-grades, table.gradereport-grader-table') &&
      Boolean(doc.querySelector('[role="main"] .stored-progress-bar[id^="core_course_task_regrade_final_grades_"]'));
    const first = await read();
    if (!pending(parse(first))) return first;

    return navigator.locks.request(`senai-grade-recalculation-${courseId}`, { signal }, async () => {
      tell(`UC ${courseId}: aguardando o recálculo de notas do Moodle…`, 'info', true);
      await sleep(4000);
      let response = await read();
      const doc = parse(response);
      if (!pending(doc)) return response;

      const target = new URL('/local/forceregrade/index.php', location.origin);
      const link = doc.querySelector('li[data-key="local_forceregrade"] a[href]');
      const destination = link && new URL(link.getAttribute('href'), location.origin);
      target.searchParams.set('courseid', String(courseId));
      if (destination?.href !== target.href)
        throw Error('Recálculo pendente. O Moodle não ofereceu o recálculo forçado para esta UC.');

      const confirmation = await fetchText(target.href, signal);
      if (confirmation.url !== target.href)
        throw Error('O Moodle redirecionou a confirmação do recálculo.');
      const confirmationDoc = parse(confirmation);
      const form = [...confirmationDoc.querySelectorAll('#notice form[method="post"][action]')].find(candidate =>
        new URL(candidate.getAttribute('action'), target.href).href === new URL(target.pathname, target).href);
      const field = name => form?.querySelector(`input[type="hidden"][name="${name}"]`)?.value;
      const sesskey = field('sesskey');
      if (field('courseid') !== String(courseId) || field('confirm') !== '1' || !sesskey)
        throw Error('O Moodle não apresentou uma confirmação válida para recalcular esta UC.');

      // A tarefa pode terminar enquanto a página de confirmação está carregando.
      response = await read();
      if (!pending(parse(response))) return response;
      assertExtensionContext();
      tell(`UC ${courseId}: solicitando o recálculo das notas…`, 'info', true);
      try {
        if (reportMetrics) reportMetrics.requests++;
        const result = await fetch(new URL(target.pathname, target), {
          method: 'POST', credentials: 'same-origin', redirect: 'manual', signal,
          body: new URLSearchParams({ courseid: String(courseId), confirm: '1', sesskey })
        });
        if (result.type !== 'opaqueredirect' && !result.ok)
          throw Error(`HTTP ${result.status}`);
      } catch (_) {
        if (signal.aborted) throw Error('O recálculo pode ter sido iniciado, mas não foi possível verificar o boletim a tempo.');
        // A resposta pode falhar depois de o Moodle receber o pedido. Só repetir a leitura.
      }

      for (let attempt = 0; attempt < 8; attempt++) {
        response = await read();
        if (!pending(parse(response))) return response;
        if (attempt < 7) await sleep(4000);
      }
      throw Error('Recálculo ainda pendente. O Moodle não liberou a tabela de notas a tempo.');
    });
  }

  async function loadPaged(courseId, type, signal) {
    const started = performance.now();
    try {
      return await readPages(courseId, type, signal);
    } finally {
      if (reportMetrics) reportMetrics[type === 'grades' ? 'gradesMs' : 'participantsMs'] += performance.now() - started;
    }
  }
  async function readPages(courseId, type, signal) {
    const isGrades = type === 'grades';
    const path = isGrades ? '/grade/report/grader/index.php' : '/user/index.php';
    const parse = isGrades ? parseGradesPage : parseParticipantPage;
    const found = new Map();
    let courseName = '', expected = null;
    for (let page = 0; page < MAX_PAGES; page++) {
      assertExtensionContext();
      const url = `${location.origin}${path}?id=${courseId}&perpage=${PAGE_SIZE}&page=${page}`;
      const response = isGrades && page === 0 && location.origin === 'https://ead.fieg.com.br'
        ? await loadFiegGrades(url, courseId, signal)
        : await fetchText(url, signal);
      const data = parse(response.text, courseId);
      if (data.name) courseName = data.name;
      if (Number.isInteger(data.total)) {
        if(expected !== null && expected !== data.total) throw Error('Total de participantes mudou durante a consulta.');
        expected=data.total;
      }
      const previousCount = found.size;
      for (const row of data.rows) {
        if(found.has(row.id)) throw Error(`Participante repetido entre páginas de ${type}; relatório parcial recusado.`);
        found.set(row.id, row);
      }
      if (found.size > MAX_STUDENTS) throw Error('Turma acima do limite de 25 mil alunos.');
      if (page > 0 && data.rows.length && previousCount === found.size)
        throw Error(`A paginação do Moodle não avançou em ${type}; relatório parcial recusado.`);
      // Continua também quando há exatamente PAGE_SIZE registros, pois outra
      // página pode existir mesmo sem links "Próximo" visíveis no tema.
      if (expected !== null && found.size > expected) throw Error('Lista de participantes excede o total informado pelo Moodle.');
      if ((data.rows.length < PAGE_SIZE || (expected !== null && found.size === expected)) && !hasNextPage(new DOMParser().parseFromString(response.text,'text/html'),path,courseId,page)) {
        if(expected !== null && found.size !== expected) throw Error(`Paginação incompleta: ${found.size}/${expected} participantes.`);
        return { rows: [...found.values()], name: courseName };
      }
      if (page < MAX_PAGES-1) await sleep(130);
    }
    throw Error('Muitas páginas no Moodle. Relatório incompleto não será exportado.');
  }
  function consolidate(participants, grades) {
    const gradeMap = new Map(grades.map(row => [row.id, row]));
    const ambiguous = participants.filter(row => row.kind === 'Ambíguo' && gradeMap.has(row.id));
    if(ambiguous.length) throw Error(`Papéis de estudante e profissional simultâneos em ${ambiguous.length} registro(s); confira os papéis.`);
    const students = participants.filter(row => row.student || (!row.role && gradeMap.has(row.id)));
    if (!students.length) throw Error(`Nenhum estudante identificado: ${participants.length} participante(s), ${grades.length} registro(s) no boletim. Confira papéis e filtros.`);
    const unmatched = students.filter(p => !gradeMap.has(p.id));
    if (unmatched.length) throw Error(`O boletim não contém ${unmatched.length} estudante(s) da lista. Verifique filtros e paginação.`);
    const rows = students.map(p => ({
      id:p.id, name: p.name || gradeMap.get(p.id)?.name || `Usuário ${p.id}`,
      access: p.access, grade: gradeMap.get(p.id)?.grade ?? null
    }));
    // Se o professor puder consultar notas de alguém que não aparece na lista
    // de participantes, não vincular por nome; alertar sobre dados incompletos.
    const studentIds = new Set(students.map(x=>x.id));
    const extra = grades.filter(g=>!studentIds.has(g.id));
    if (extra.length) throw Error(`A lista de participantes não contém ${extra.length} aluno(s) do boletim. Verifique filtros de grupo e permissões.`);
    return rows.sort((a,b) => a.name.localeCompare(b.name,'pt-BR'));
  }
  function base64FromBytes(bytes) {
    let result = '';
    const step = 0x4000;
    for (let i = 0; i < bytes.length; i += step)
      result += String.fromCharCode(...bytes.subarray(i, i + step));
    return btoa(result);
  }
  async function exportGroup(group) {
    const units=[];
    for(let index=0;index<group.courses.length;index++){
      assertExtensionContext();
      const course=group.courses[index];
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),90000);
      let phase = 'grades';
      let gradeData, participants;
      try{
        tell(`Turma ${group.code}: notas da UC ${index+1}/${group.courses.length} — ${course.unitName}`, 'info',true);
          gradeData=await loadPaged(course.id,'grades',controller.signal);
          phase = 'participants';
          tell(`Turma ${group.code}: acessos da UC ${index+1}/${group.courses.length} — ${course.unitName}`,'info',true);
          participants=await loadPaged(course.id,'participants',controller.signal);
        phase = 'consolidation';
        units.push({
          id:course.id,name:course.unitName,rows:consolidate(participants.rows,gradeData.rows),
          startDate:course.startDate||'',endDate:course.endDate||'',status:course.status||'',
          source:{grades:`${location.origin}/grade/report/grader/index.php?id=${course.id}`,
            participants:`${location.origin}/user/index.php?id=${course.id}`}
        });
      } catch (error) {
        const log = globalThis.SenaiLog;
        void log?.send('reports', 'activity_result', { course: Number(course.id), phase,
          gradeCount: gradeData?.rows.length, participantCount: participants?.rows.length,
          ...log.classify(error), outcome: 'error' }, operation);
        if (error.code === 'MOODLE_SESSION_EXPIRED') throw error;
        throw Error(`UC ${course.unitName} (ID ${course.id}): ${error.message}. Não foi gerado arquivo incompleto.`);
      } finally {clearTimeout(timer);}
    }
    if (!units.length || units.every(u => !u.rows.length))
      throw Error(`A turma ${group.code} não apresentou estudantes confirmados. Nenhuma planilha vazia será exportada.`);
    tell(`Formatando ${units.length} UCs lado a lado — ${group.code}`,'info',true);
    const xlsx=await window.modulesReportXlsx.build({units,code:group.code,generatedAt:new Date().toLocaleString('pt-BR')});
    if(xlsx.size<100 || xlsx.size>MAX_BYTES)throw Error('XLSX inválido ou acima de 16 MB.');
    const data=base64FromBytes(new Uint8Array(await xlsx.arrayBuffer()));
    // Um worker reiniciado normalmente não quebra sendMessage. Já a extensão
    // recarregada invalida o contexto da aba e exige recarga (não novo retry).
    let result;
    try {
      assertExtensionContext();
      result=await chrome.runtime.sendMessage({
        source:'modules.reports',action:'save',courseId:(
          ['/course/view.php', '/grade/report/grader/index.php', '/user/index.php'].includes(location.pathname)
            ? safeId(new URL(location.href).searchParams.get('id'))
            : group.courses[0].id),
        courseName:group.code, fileName:`Relatorio_de_notas_${group.code}.xlsx`, data
      });
    } catch (error) {
      if (isInvalidContext(error)) throw contextInvalidatedError();
      throw error;
    }
    if(!result?.ok)throw Error(result?.error||'Não foi possível salvar a planilha.');
    const state = result.state || earlyDownloadStates.get(result.downloadId);
    earlyDownloadStates.delete(result.downloadId);
    if (state === 'interrupted') throw Error('O Chrome interrompeu o download da planilha.');
    if (result.trackingUnavailable) trackingWarnings++;
    else if (!state) downloadsPending.set(result.downloadId, exportRun);
    return result.downloadId;
  }
  async function start() {
    // Mesmo o botão antigo pode permanecer no DOM após atualizar a extensão.
    // Detecte isso ANTES de consultar dados e montar um XLSX inutilizável.
    if (!extensionContextReady()) { showReloadNotice(); return; }
    if(running){tell('A exportação de relatórios já está em andamento.','info');return;}
    if(!['/my/','/my/courses.php','/course/view.php','/course/index.php','/course/search.php',
      '/grade/report/grader/index.php','/user/index.php'].includes(location.pathname))return;
    exportRun++;
    running=true;completed=0;failures=0;total=0;trackingWarnings=0;earlyDownloadStates.clear();lastError='';dashboardSelection=null;
    operation = globalThis.SenaiLog?.id();
    let cancelled=false;progress('Localizando turmas…');
    const started = performance.now();
    reportMetrics = { requests: 0, detailRequests: 0, gradesMs: 0, participantsMs: 0 };
    try {
      tell('Localizando unidades curriculares e turmas…','info',true);
      const courses=await loadAllCourses();
      if(!courses.length)throw Error('Nenhuma unidade curricular encontrada na página.');
      const selection = window.ModulesReportSelection.selectUnits(groupCourses(courses, true), {
        scope:dashboardSelection, destination:`Downloads/${ROOT}/<turma>/`
      });
      reportMetrics.selectionMs = performance.now() - started;
      const selected = (await selection).flatMap(group => group.courses);
      if (!selected.length) {
        cancelled = true;
        tell('Exportação cancelada.');
        return;
      }
      const groups = groupCourses(await resolveTurmas(selected));
      total=groups.length;progress('Iniciando',true);
      for(const group of groups){
        assertExtensionContext();
        try{await exportGroup(group);}
        catch(err){
          // Falha do contexto é global, não específica da turma. Não reportar
          // várias falhas falsas nem continuar fazendo consultas ao Moodle.
          if (isInvalidContext(err)) throw contextInvalidatedError();
          if (err.code === 'MOODLE_SESSION_EXPIRED') throw err;
          failures++;lastError=String(err.message||err).slice(0,240);
          console.warn('[Reports] Turma',group.code,String(err.message||err));
        }
        completed++;
        const message=`Turmas preparadas: ${completed}/${total}${failures?` · ${failures} erro(s)`:''}`;
        progress(message,true);tell(message,failures?'warn':'info',true);
        if(completed<total)await sleep(INTERVAL_MS);
      }
      tell(`${total-failures} planilha(s) enviada(s) para download${failures?` · ${failures} erro(s): ${lastError}`:''}.${trackingWarnings ? ' A confirmação de alguns downloads está indisponível. Consulte os downloads do Chrome.' : ''}`,failures||trackingWarnings?'warn':'ok');
    }catch(err){
      failures++;
      if (err.code === 'MOODLE_SESSION_EXPIRED') reportMetrics.reason = 'session_expired';
      if (isInvalidContext(err)) showReloadNotice();
      else tell(`Relatórios: ${String(err.message||err)}`,'error',true);
    }
    finally{
      running=false;
      progress(cancelled?'Exportação cancelada.':failures?'Relatórios concluídos com falhas.':dashboardSelection?.limited?'Exportação parcial: lista paginada.':trackingWarnings?'Planilhas enviadas. Confirmação de download indisponível.':'Planilhas enviadas para download.',false,cancelled?'cancelled':failures?(completed>failures?'warning':'error'):dashboardSelection?.limited||trackingWarnings?'warning':'success');
      earlyDownloadStates.clear();
      reportMetrics = undefined;
    }
  }

  const trigger = document.createElement('button');
  trigger.type = 'button'; trigger.id = 'modules-reports-trigger';
  trigger.hidden = true; trigger.style.display = 'none';
  trigger.addEventListener('click', () => void start());
  (document.body || document.documentElement).append(trigger);
  chrome.runtime.onMessage.addListener(message => {
    if (message?.source !== 'modules.reports' || message.action !== 'download-state') return;
    if (downloadsPending.has(message.downloadId)) {
      const sameRun = downloadsPending.get(message.downloadId) === exportRun;
      downloadsPending.delete(message.downloadId);
      if (message.state === 'interrupted') {
        if (sameRun) {
          failures++;
          lastError = `Download do curso ${message.courseId} interrompido pelo Chrome.`;
        }
        tell(`Falha ao salvar o XLSX do curso ${message.courseId}. Confira os downloads do Chrome.`, 'error');
      } else if (sameRun && !running && !failures && !trackingWarnings && ![...downloadsPending.values()].includes(exportRun)) tell(`Downloads concluídos. Arquivos em Downloads/${ROOT}/`, 'ok');
    } else if (running) {
      earlyDownloadStates.set(message.downloadId, message.state);
    }
  });
})();

// Interface do radar de pendências: selos por atividade (curso) ou por curso (categoria), resumo e download.
(function (root) {
  'use strict';
  const IMN = root.IMN;
  const h = IMN.dom.h;
  const icon = IMN.icons.make;

  function pageName(doc, fallback) {
    for (const selector of ['.page-header-headings h1', '.page-context-header h1', '#page-header h1', '[role="main"] h1', 'h1']) {
      const text = ((doc.querySelector(selector) || {}).textContent || '').replace(/\s+/g, ' ').trim();
      if (text) return text;
    }
    return fallback;
  }

  function badgeText(result) {
    if (!result) return 'Verificando…';
    if (result.state === 'ok') return result.count === 0 ? 'Em dia' : `${result.count} pendente${result.count === 1 ? '' : 's'}`;
    if (result.state === 'future') return 'Curso futuro';
    if (result.state === 'empty') return 'Sem atividades';
    if (result.state === 'quizonly') return 'Sem envio';
    if (result.state === 'na') return 'Sem contagem';
    return 'Não verificado';
  }
  function badgeTone(result) {
    if (!result) return 'loading';
    if (result.state === 'future') return 'future';
    if (result.state === 'na' || result.state === 'quizonly') return 'na'; // informativo (azul): não há o que corrigir ali, mas também não é "zero verificado"
    if (result.state !== 'ok') return 'error'; // 'empty' e 'error': âmbar, nunca verde
    return result.count > 0 ? 'pending' : 'clear';
  }

  function setBadge(badge, result, detail) {
    badge.hidden = false;
    badge.textContent = badgeText(result);
    badge.className = `imn-badge imn-badge-${badgeTone(result)}`;
    badge.title = result && result.state !== 'ok' ? (result.message || 'Não foi possível verificar.') : (detail || '');
  }

  function summaryText(summary) {
    if (summary.total > 0) {
      const found = `${summary.total} ${summary.total === 1 ? 'envio pendente' : 'envios pendentes'} em ${summary.activitiesPending} ${summary.activitiesPending === 1 ? 'atividade' : 'atividades'}`;
      return summary.unverified ? `${found} · ${summary.unverified} sem conferir` : found;
    }
    if (summary.unverified) return `Nenhuma pendência confirmada · ${summary.unverified} sem conferir`;
    if (summary.noControl) return `Nenhuma pendência confirmada · ${summary.noControl} sem informação`;
    return 'Nenhum envio pendente';
  }

  function createBar(doc, title) {
    const status = h(doc, 'span', { class: 'imn-bar-status', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' }, '');
    const statusIcon = null;
    const detail = h(doc, 'div', { class: 'imn-bar-detail', hidden: true });
    const refresh = h(doc, 'button', {
      type: 'button', class: 'imn-btn imn-primary imn-icon-button imn-refresh',
      title: 'Buscar pendências', 'aria-label': 'Buscar pendências'
    }, icon(doc, 'search'));
    const resume = h(doc, 'button', {
      type: 'button', class: 'imn-btn', hidden: true
    }, 'Retomar pendentes');
    const full = h(doc, 'button', { type: 'button', class: 'imn-btn' }, 'Atualizar tudo');
    const download = h(doc, 'button', {
      type: 'button', class: 'imn-btn imn-primary imn-icon-button imn-download', disabled: true,
      title: 'Baixar pendentes', 'aria-label': 'Baixar pendentes'
    }, icon(doc, 'download'));
    const el = h(doc, 'section', { class: 'imn-root imn-bar imn-toolbar', 'aria-label': title, 'aria-busy': 'false' },
      h(doc, 'div', { class: 'imn-radar-main' },
        h(doc, 'div', { class: 'imn-bar-row', role: 'group', 'aria-label': 'Ações de correção' }, refresh, full, resume, download),
        h(doc, 'div', { class: 'imn-radar-status' }, status)),
      detail);
    return { el, status, detail, refresh, full, resume, download };
  }

  // Na página de curso, usar a mesma área do cabeçalho que o Moodle reserva para ações.
  // Em temas sem cabeçalho, preservar a inserção no conteúdo.
  function mountBar(doc, bar) {
    const header = doc.querySelector('#page-header');
    if (header) { header.append(bar.el); return; }
    const main = doc.querySelector('[role="main"], #region-main') || doc.body;
    main.prepend(bar.el);
  }

  function showDetail(bar, doc, nodes) {
    bar.detail.hidden = false;
    bar.detail.replaceChildren(...nodes.flat().filter(Boolean));
  }

  // Composição: o radar somente apresenta leitura e invoca o caso de uso de pacotes.
  function offerDownloads(context) {
    return IMN.packageFlow.open({ ...context, showDetail });
  }

  // Linha de status que mostra a pausa do disjuntor por cima do progresso (o progresso não apaga o aviso de pausa).
  function makeStatus(deps, bar, progressText, counts) {
    let pausedText = '';
    const refresh = () => { bar.status.textContent = pausedText || progressText(); if(bar.el.getAttribute('aria-busy')==='true'&&bar.refresh.classList.contains('imn-searching')) scanFeedback(bar, {active:true,...counts(),paused:!!pausedText,message:bar.status.textContent}); };
    if (deps.governor.onEvent) {
      deps.governor.onEvent(event => {
        if (event.type === 'pause') {
          const seconds = Math.max(1, Math.round((event.resumeAt - Date.now()) / 1000));
          pausedText = `Moodle ocupado. Retomando em ${seconds} s…`;
        } else pausedText = '';
        refresh();
      });
    }
    return { refresh, clear() { pausedText = ''; } };
  }

  function scanFeedback(bar,detail){bar.el.ownerDocument.dispatchEvent(new CustomEvent('imn:scan-progress',{detail:{...detail,operation:bar.operation}}));}
  function scanResult(bar, summary, message, extraWarnings = [], metrics = {}) {
    const { oldestCacheAt, ...counts } = metrics;
    const warnings = [
      summary.unverified > 0 && `${summary.unverified} atividade(s) não verificadas`,
      summary.noControl > 0 && `${summary.noControl} atividade(s) sem resumo de avaliação`,
      ...extraWarnings
    ].filter(Boolean);
    const incomplete = warnings.length > 0;
    let result = incomplete ? `Busca parcial: ${summary.total} envio(s) confirmado(s). ${warnings.join(' · ')}.` : message;
    if (counts.cacheHits && oldestCacheAt)
      result += ` · ${counts.cacheHits} do cache (conferência mais antiga às ${new Date(oldestCacheAt).toLocaleTimeString('pt-BR')})`;
    if (counts.sectionCacheHits) result += ` · ${counts.sectionCacheHits} seção(ões) reaproveitada(s)`;
    if (incomplete || counts.cacheHits || counts.sectionCacheHits) {
      toastTokens.delete(bar);
      bar.status.textContent = result;
    }
    scanFeedback(bar, {
      active: false, state: incomplete ? 'warning' : summary.total > 0 ? 'pending' : 'success',
      reason: incomplete ? 'scan_partial' : undefined,
      count: summary.total, message: result,
      unverified: summary.unverified, noControl: summary.noControl,
      undated: summary.undated, metrics: counts
    });
  }

  const toastTokens = new WeakMap();
  function flash(bar, message, win) {
    const token = (toastTokens.get(bar) || 0) + 1;
    toastTokens.set(bar, token);
    bar.status.textContent = message;
    win.setTimeout(() => { if (toastTokens.get(bar) === token && bar.el.getAttribute('aria-busy') !== 'true') bar.status.textContent = ''; }, 5000);
  }

  // O mesmo botão alterna entre busca e atualização enquanto a operação está ativa.
  function setSearchBusy(bar, busy) {
    const btn = bar.refresh;
    btn.replaceChildren(icon(btn.ownerDocument, busy ? 'refresh' : 'search'));
    btn.classList.toggle('imn-searching', busy);
    btn.disabled = busy;
    bar.resume.disabled = busy;
    bar.full.disabled = busy;
    const label = busy ? 'Atualizando pendências' : 'Buscar pendências';
    btn.title = label;
    btn.setAttribute('aria-label', label);
  }

  function initCourse(doc, win, deps) {
    const url = win.location.href;
    const discovered = deps.pages.collectAssignments(doc, url);
    if (!discovered.length) return null;
    // Apenas tarefas da seção atual e comprovadamente abertas no Moodle.
    // Tiles and single-section courses expose tasks only in #courseindex.
    // Scan all discoverable assignments, even if only the index supplies the link.
    // A task is marked pending only after the grading summary confirms it.
    const selection = IMN.scope.selectAssignments(discovered, doc, new Date(),
      { restrictSection: false, includeUndated: true, includeIndexUndated: true });
    const assignments = selection.active;
    const bar = createBar(doc, 'Correção de atividades');
    mountBar(doc, bar);
    const badges = new Map();
    for (const a of assignments) {
      const badge = h(doc, 'span', { class: 'imn-badge imn-badge-loading', hidden: true }, 'Verificando…');
      badges.set(a.assignmentId, badge);
      (a.link.parentElement || a.card).append(' ', badge);
    }
    let last = null;
    let finished = 0;
    const progressText = () => `Buscando… ${finished}/${assignments.length}`;
    const status = makeStatus(deps, bar, progressText,()=>({done:finished,total:assignments.length}));
    if (!assignments.length) bar.status.textContent = 'Nenhuma atividade elegível identificada.';
    else if (selection.excluded.undated) bar.status.textContent = `${assignments.length} atividades para conferir · ${selection.excluded.undated} sem datas visíveis.`;

    // Busca manual: somente a lupa dispara a varredura.
    async function scan(force) {
      if(bar.refresh.classList.contains('imn-searching')) return;
      setSearchBusy(bar, true);
      bar.operation = globalThis.SenaiLog?.id();
      scanFeedback(bar,{active:true,message:'Buscando pendências…'});
      try {
      bar.refresh.disabled = true; bar.download.disabled = true;
      bar.refresh.classList.remove('imn-primary', 'imn-success');
      bar.download.classList.remove('imn-primary');
      bar.el.querySelector('.imn-batch-open')?.classList.remove('imn-primary');
      bar.detail.hidden = true;
      bar.el.dataset.searched = 'true';
      bar.el.setAttribute('aria-busy', 'true');
      deps.scanner.resetBudget(bar.operation);
      deps.governor.reset();
      assignments.forEach(a => setBadge(badges.get(a.assignmentId), null));
      finished = 0;
      status.clear(); status.refresh();
      const scan = await deps.scanner.scanAssignments(assignments, (a, r) => { finished += 1; setBadge(badges.get(a.assignmentId), r); status.refresh(); }, { force });
      last = scan;
      bar.resume.hidden = !scan.summary.partial;
      status.clear();
      deps.lastSummaryText = `${summaryText(scan.summary)}${selection.excluded.undated ? ` · ${selection.excluded.undated} sem datas visíveis` : ''}`;
      bar.el.setAttribute('aria-busy', 'false');
      flash(bar, deps.lastSummaryText, win);
      bar.refresh.disabled = false;
      bar.download.disabled = !scan.results.some(r => r.state === 'ok' && r.count > 0);
      bar.refresh.classList.add('imn-success');
      (bar.download.disabled ? bar.refresh : bar.download).classList.add('imn-primary');
      const undated = selection.excluded.undated;
      scanResult(bar, { ...scan.summary, undated }, deps.lastSummaryText,
        [undated > 0 && `${undated} atividade(s) sem datas visíveis ficaram fora da busca`], deps.scanner.metrics);
      return scan;
      } catch (error) {
        bar.resume.hidden = false;
        bar.download.disabled = true;
        bar.refresh.classList.add('imn-primary');
        bar.status.textContent = `Busca interrompida: ${error.message}. Tente novamente.`;
        scanFeedback(bar,{active:false,state:'error',message:bar.status.textContent});
        throw error;
      } finally {
        setSearchBusy(bar, false);
        bar.el.setAttribute('aria-busy', 'false');
      }
    }

    bar.refresh.disabled = assignments.length === 0;
    const runSearch = force => scan(force).catch(error => console.warn('[Corrections] Busca no curso:', error));
    bar.refresh.addEventListener('click', () => runSearch(false));
    bar.full.addEventListener('click', () => runSearch(true));
    bar.resume.addEventListener('click', () => runSearch('resume'));
    bar.download.addEventListener('click', () => {
      if (!last) return;
      const folder = pageName(doc, 'Curso');
      const entries = last.results.filter(r => r.state === 'ok' && r.count > 0).map(r => ({ assignment: r.assignment, count: r.count, folders: [folder], courseId: new URL(win.location.href).searchParams.get('id') || '', courseName: folder }));
      offerDownloads({ doc, win, bar, deps, entries, unverified: last.summary.unverified });
    });
    return { bar, badges, scan, assignments };
  }

  function initCategory(doc, win, deps, options = {}) {
    const dashboard = Boolean(options.dashboard);
    // Mesmo recorte usado pelo gerador de relatórios: somente os cartões
    // renderizados pela lista/filtro ativo em /my/, nunca todos os cursos da conta.
    const selected = dashboard ? options.scope() : null;
    const discovered = dashboard ? (selected?.courses || []) : deps.pages.collectCourses(doc, win.location.href);
    if (!discovered.length && !dashboard) return null;
    // Busca manual na categoria: conferir todos os cursos listados, mesmo que
    // não exibam um selo 'Em andamento' (o layout do Moodle nem sempre exibe).
    let courses = [...discovered];
    const ids = new Set(courses.map(c => c.courseId));
    const MAX_PAGES = 12;
    let paginationIncomplete = false;
    const bar = createBar(doc, 'Correção de atividades');
    if (dashboard) {
      const target = selected?.block?.querySelector('.search-cursos-action, .search-cursos') || selected?.block || doc.querySelector('[role="main"]') || doc.body;
      target.after(bar.el);
    } else mountBar(doc, bar);
    const badges = new Map();
    function syncBadges(list) {
      for (const old of badges.values()) old.remove();
      badges.clear();
      for (const c of list) {
        if (!c.link?.isConnected) continue;
        const badge = h(doc, 'span', { class: 'imn-badge imn-badge-loading', hidden: true }, 'Verificando…');
        badges.set(c.courseId, badge);
        (c.card?.querySelector('.course-card-title') || c.link.parentElement || c.link).append(' ', badge);
      }
    }
    syncBadges(courses);
    let last = [];
    let scannedSignature = null;
    const progress = { courses: 0, acts: 0, actsDone: 0, eligible: courses.length };
    const progressText = () => `Buscando… ${progress.courses}/${progress.eligible} cursos · ${progress.actsDone}/${progress.acts} atividades`;
    const status = makeStatus(deps, bar, progressText,()=>({done:progress.courses,total:progress.eligible}));
    if (!courses.length) bar.status.textContent = dashboard ? 'Aplique o filtro para selecionar cursos do painel.' : 'Nenhum curso encontrado nesta categoria.';
    else bar.status.textContent = `${courses.length} cursos encontrados${dashboard ? ' no filtro escolhido' : ''}. Clique na lupa para conferir as pendências.`;

    // O painel DN atualiza a lista por AJAX e pode trocar completamente os
    // cartões após a inicialização da extensão. Não manter a seleção inicial
    // em memória: sincronizar com o mesmo snapshot utilizado por Reports.
    let renderedSignature = selected?.signature ?? null;
    // O Moodle atualiza os cartões do painel por AJAX. Durante a troca, a lista
    // pode desaparecer por instantes; não descartar uma busca válida por isso.
    // O download permanece bloqueado se o recorte atual for diferente.
    function hasConfirmedDownloads() {
      return last.some(r => r?.results?.some(x => x.state === 'ok' && x.count > 0));
    }
    function refreshDashboardState() {
      if (!dashboard || bar.el.getAttribute('aria-busy') === 'true') return;
      const now = options.scope();
      if (!now) {
        courses = [];
        ids.clear();
        syncBadges([]);
        renderedSignature = null;
        bar.download.disabled = true;
        bar.download.classList.remove('imn-primary');
        bar.status.textContent = 'A lista do Moodle não está disponível. Aguarde o carregamento e confira o filtro.';
        return;
      }
      const target = now.block?.querySelector('.search-cursos-action, .search-cursos') || now.block;
      if (target && bar.el.previousElementSibling !== target) target.after(bar.el);
      const changed = renderedSignature !== now.signature;
      // O Moodle substitui os cartões mesmo se IDs/filtro não mudarem.
      const badgesDetached = now.courses.some(c => c.link?.isConnected &&
        (!badges.get(c.courseId)?.isConnected ||
          (c.card && !c.card.contains(badges.get(c.courseId)))));
      if (changed || badgesDetached) {
        courses = [...now.courses];
        renderedSignature = now.signature;
        ids.clear();
        for (const course of courses) ids.add(course.courseId);
        syncBadges(courses);
      }
      // Nunca usar resultados de outro filtro. Quando o mesmo filtro reaparece
      // após atualização transitória do DOM, o download volta sem nova busca.
      if (scannedSignature !== null) {
        const matches = now.signature === scannedSignature;
        bar.download.disabled = !matches || !hasConfirmedDownloads();
        bar.download.classList.toggle('imn-primary', matches && hasConfirmedDownloads());
        if (!matches && changed) {
          bar.status.textContent = `${courses.length} curso(s) no filtro atual. Se a seleção mudou, clique na lupa para verificar.`;
        }
      } else if (changed) {
        bar.download.disabled = true;
        bar.status.textContent = courses.length
          ? `${courses.length} curso(s) no filtro atual. Clique na lupa para buscar pendências.`
          : 'Nenhum curso no filtro atual. Ajuste a busca em Meus cursos.';
      }
    }
    if (dashboard) {
      // Eventos de pesquisa/filtro são imediatos; o observer cobre a troca
      // tardia de cartões no DN sem disparar consultas HTTP ao Moodle.
      let refreshTimer = null;
      const scheduleRefresh = () => {
        if (refreshTimer !== null) win.clearTimeout(refreshTimer);
        refreshTimer = win.setTimeout(() => {
          refreshTimer = null;
          refreshDashboardState();
        }, 120);
      };
      for (const eventName of ['input','change','click']) {
        doc.addEventListener(eventName, scheduleRefresh, true);
      }
      const root = doc.querySelector('[role="main"], #region-main') || doc.body;
      if (root && typeof MutationObserver !== 'undefined') {
        const observer = new MutationObserver(scheduleRefresh);
        observer.observe(root, { childList: true, subtree: true, attributes: true,
          attributeFilter: ['hidden', 'class', 'data-grouping', 'data-paging'] });
        win.addEventListener('pagehide', () => {
          observer.disconnect();
          if (refreshTimer !== null) win.clearTimeout(refreshTimer);
        }, { once: true });
      }
    }

    async function scan(force) {
      if(bar.refresh.classList.contains('imn-searching')) return;
      let pageRequests = 0;
      setSearchBusy(bar, true);
      bar.operation = globalThis.SenaiLog?.id();
      scanFeedback(bar,{active:true,message:'Buscando pendências…'});
      try {
      bar.refresh.disabled = true; bar.download.disabled = true;
      bar.refresh.classList.remove('imn-primary', 'imn-success');
      bar.download.classList.remove('imn-primary');
      bar.el.querySelector('.imn-batch-open')?.classList.remove('imn-primary');
      bar.detail.hidden = true;
      bar.el.dataset.searched = 'true';
      bar.el.setAttribute('aria-busy', 'true');
      deps.scanner.resetBudget(bar.operation);
      deps.governor.reset();
      Object.assign(progress, { courses: 0, acts: 0, actsDone: 0 });
      const currentScope=dashboard ? options.scope() : null;
      if (dashboard) {
        if (!currentScope) throw Error('Abra Meus cursos no painel DN para selecionar a lista que será consultada.');
        courses=[...currentScope.courses];
        if (!courses.length) throw Error('Nenhum curso no filtro atual do painel DN. Ajuste a pesquisa antes de buscar.');
        renderedSignature = currentScope.signature;
        if(courses.length > 120) throw Error(`O filtro contém ${courses.length} cursos. Refine para até 120 cursos por busca.`);
        ids.clear();courses.forEach(c=>ids.add(c.courseId));
        syncBadges(courses);
      }
      // Percorrer paginação apenas depois do clique, sempre na mesma categoria.
      // As páginas são lidas em background e compartilhamos a fila de consultas.
      const collectPages = deps.pages.collectCategoryPages || (() => []);
      const maxCourses = deps.pages.MAX_COURSES_PER_CATEGORY || 120;
      const seenPages = new Set([new URL(win.location.href).href]);
      const pendingPages = dashboard ? [] : collectPages(doc, win.location.href);
      let readPages = 0;
      paginationIncomplete = false;
      while (pendingPages.length && readPages < MAX_PAGES && courses.length < maxCourses) {
        const nextUrl = pendingPages.shift();
        if (seenPages.has(nextUrl)) continue;
        seenPages.add(nextUrl);
        try {
          const { doc: pageDoc, finalUrl } = await deps.governor.run(() => {
            pageRequests++;
            return deps.fetchDoc(nextUrl);
          });
          readPages += 1;
          for (const course of deps.pages.collectCourses(pageDoc, finalUrl)) {
            if (ids.has(course.courseId)) continue;
            ids.add(course.courseId);
            if (courses.length >= maxCourses) { paginationIncomplete = true; break; }
            courses.push(course);
          }
          for (const href of collectPages(pageDoc, finalUrl)) {
            if (!seenPages.has(href) && !pendingPages.includes(href)) pendingPages.push(href);
          }
          bar.status.textContent = `${courses.length} cursos identificados na categoria…`;
        } catch (error) {
          // Página indisponível não é equivalente a ausência de pendências.
          paginationIncomplete = true;
        }
      }
      if (pendingPages.length || (!dashboard && courses.length >= maxCourses) || (dashboard && currentScope?.limited)) paginationIncomplete = true;
      // O mesmo filtro de data também se aplica ao clique simples na categoria.
      // Só excluímos quando o início FUTURO está comprovado no cartão;
      // cartões sem período continuam no fluxo original para não causar regressão.
      const futureCourses = courses.filter(c => IMN.scope.isFutureCourse(c, new Date()) === 'future');
      for (const course of futureCourses) {
        const badge = badges.get(course.courseId);
        if (badge) setBadge(badge, { state: 'future', message: 'Curso ainda não iniciado; não consultado.' });
      }
      const eligibleCourses = courses.filter(c => !futureCourses.includes(c));
      progress.eligible = eligibleCourses.length;
      status.clear(); status.refresh();
      // Demand-driven pool: start at most two courses, and only start the next
      // after one of those finishes. Never create a promise per course upfront.
      // The governor below also caps total Moodle HTTP requests at two.
      const inspectCourse = async course => {
        const badge = badges.get(course.courseId) || null; // curso de outra página
        if (badge) setBadge(badge, null);
        let total = 0; let finishedHere = 0;
        try {
          const r = await deps.scanner.scanCourse(course, () => {
            finishedHere += 1; progress.actsDone += 1;
            if (total && badge) badge.textContent = `Verificando… ${finishedHere}/${total}`;
            status.refresh();
          }, { force, maxInflight: 1, onAssignments: list => {
            total = list.length;
            progress.acts += list.length;
            if (badge) badge.textContent = `Verificando… 0/${total}`;
            status.refresh();
          } });
          const s = r.summary;
          let result;
          let detail = '';
          if (s.assignmentCount === 0) {
            result = r.sectionFailures
              ? { state: 'error', message: `Não foi possível verificar ${r.sectionFailures} aba(s) de atividades.` }
              : r.quizCount > 0
                ? { state: 'quizonly', message: `${r.quizCount} questionário(s) encontrado(s), mas nenhuma atividade de envio (assign).` }
                : { state: 'empty', message: 'Não foram encontradas atividades de envio nem questionários neste curso.' };
            r.skipped = !r.sectionFailures;
          } else if (s.partial && s.total === 0) {
            // total parcial igual a 0 não pode virar "Sem pendências": o que falhou pode ter pendência
            result = { state: 'error', message: `${s.unverified} atividade(s) não verificada(s).` };
          } else if (s.checked === 0 && s.noControl > 0) {
            result = { state: 'error', message: `${s.assignmentCount} tarefa(s) identificada(s), mas sem resumo de avaliação verificável.` };
          } else {
            result = { state: 'ok', count: s.total };
            detail = s.partial ? `${s.unverified} atividade(s) não verificada(s): total parcial.` : `${s.activitiesPending} de ${s.assignmentCount} atividade(s) com pendência.`;
          }
          if (badge) setBadge(badge, result, detail);
          if (badge && s.partial && result.state === 'ok') { badge.textContent += ' · parcial'; badge.title = `${s.unverified} atividades não conferidas.`; }
          return r;
        } catch (error) {
          if (badge) setBadge(badge, { state: 'error', message: error.message });
          return { course, assignments: [], results: [], summary: null, error };
        } finally {
          // Progress counts completed courses, not merely scheduled courses.
          progress.courses += 1;
          status.refresh();
        }
      };
      const done = new Array(eligibleCourses.length);
      let nextCourse = 0;
      const courseWorker = async () => {
        for (;;) {
          const index = nextCourse++;
          if (index >= eligibleCourses.length) return;
          done[index] = await inspectCourse(eligibleCourses[index]);
        }
      };
      await Promise.all(Array.from({ length: Math.min(2, eligibleCourses.length) }, () => courseWorker()));
      last = done;
      scannedSignature = dashboard ? currentScope.signature : null;
      const sums = done.filter(r => r.summary).map(r => r.summary);
      const agg = {
        total: sums.reduce((s, x) => s + x.total, 0),
        activitiesPending: sums.reduce((s, x) => s + x.activitiesPending, 0),
        noControl: sums.reduce((s, x) => s + (x.noControl || 0), 0),
        unverified: sums.reduce((s, x) => s + x.unverified, 0) + done.filter(r => !r.summary).length
      };
      agg.partial = agg.unverified > 0 || paginationIncomplete;
      bar.resume.hidden = !agg.partial;
      status.clear();
      deps.lastSummaryText = `${summaryText(agg)} · ${eligibleCourses.length} cursos verificados · ${futureCourses.length} futuros ignorados${paginationIncomplete ? (dashboard ? ' · somente a página renderizada da lista paginada' : ' · lista de cursos incompleta (limite ou página indisponível)') : ''}`;
      bar.el.setAttribute('aria-busy', 'false');
      flash(bar, deps.lastSummaryText, win);
      bar.refresh.disabled = false;
      bar.download.disabled = !done.some(r => r.results.some(x => x.state === 'ok' && x.count > 0));
      if(dashboard && options.scope()?.signature !== scannedSignature) {
        bar.download.disabled = true;
        bar.status.textContent = 'O filtro mudou durante a busca. Atualize a consulta antes de baixar.';
      }
      bar.refresh.classList.add('imn-success');
      (bar.download.disabled ? bar.refresh : bar.download).classList.add('imn-primary');
      scanResult(bar, agg, bar.status.textContent || deps.lastSummaryText, [
        paginationIncomplete && 'lista de cursos incompleta',
        done.some(r => r.sectionFailures > 0) && 'seções de curso não verificadas',
        done.some(r => r.error) && 'falha ao consultar um ou mais cursos',
        done.some(r => r.summary?.assignmentCount === 0 && !r.quizCount) && 'cursos sem atividades de envio identificadas',
        dashboard && options.scope()?.signature !== scannedSignature && 'o filtro mudou durante a busca',
        agg.partial && !agg.unverified && 'parte da consulta não pôde ser confirmada'
      ], { ...deps.scanner.metrics, discoveryRequests: deps.scanner.used - deps.scanner.metrics.countRequests + pageRequests });
      return done;
      } catch(error){
        bar.resume.hidden = false;
        scanFeedback(bar,{active:false,state:'error',message:`Falha ao buscar: ${error.message}`});throw error;
      } finally {
        setSearchBusy(bar, false);
        bar.el.setAttribute('aria-busy', 'false');
      }
    }

    bar.refresh.disabled = courses.length === 0 && !dashboard;
    const runSearch = force => scan(force).catch(e=>{
      bar.status.textContent=`Falha ao buscar: ${e.message}`;bar.download.disabled=true;bar.refresh.classList.add('imn-primary');console.warn('[Corrections] Busca:',e);
    });
    bar.refresh.addEventListener('click', () => runSearch(false));
    bar.full.addEventListener('click', () => runSearch(true));
    bar.resume.addEventListener('click', () => runSearch('resume'));
    bar.download.addEventListener('click', () => {
      if(dashboard && (!scannedSignature || options.scope()?.signature !== scannedSignature)) {
        bar.download.disabled=true;
        bar.status.textContent='Filtro mudou após a busca. Clique novamente na lupa antes de baixar.';
        return;
      }
      const category = dashboard ? `Painel - ${options.scope()?.label || 'Cursos'}` : pageName(doc, 'Categoria');
      const entries = last.flatMap(r => r.results.filter(x => x.state === 'ok' && x.count > 0).map(x => ({ assignment: x.assignment, count: x.count, folders: [category, r.course.name], courseId: r.course.courseId, courseName: r.course.name })));
      const unverified = last.reduce((s, r) => s + (r.summary ? r.summary.unverified : 1), 0);
      offerDownloads({ doc, win, bar, deps, entries, unverified });
    });
    return { bar, badges, scan, courses };
  }

  function initDashboard(doc,win,deps) {
    if(!win.ModulesDashboard) return null;
    const options={dashboard:true,scope:()=>win.ModulesDashboard.snapshot()};
    return initCategory(doc,win,deps,options);
  }

  function createDeps(win) {
    // Category/search pages must be conservative even when Chrome throttles
    // timers in a background tab. Course-page behaviour is unchanged.
    const path = new URL(win.location.href).pathname;
    const isCourseList = ['/course/index.php','/course/search.php','/my/','/my/courses.php'].includes(path);
    const governor = IMN.governor.createGovernor(isCourseList ? {
      maxConcurrent: 2, initialConcurrent: 1, minIntervalMs: 450,
      growAfter: 10, retryDelaysMs: [1500, 4000, 10000],
      isTabHidden: () => false,
    } : {});
    const account = () => win.document.querySelector('#nav-notification-popover-container[data-userid]')?.dataset.userid
      || win.document.querySelector('.usermenu a[href*="/user/profile.php?id="]')?.href.match(/[?&]id=(\d+)/)?.[1];
    const cache = IMN.cache.createCache({ origin: () => win.location.origin, account });
    const fetchDoc = (url, options = {}) => IMN.pages.fetchDocument(url, { origin: win.location.origin, ...options });
    const scanner = IMN.scanner.createScanner({ governor, cache, fetchDoc });
    win.addEventListener('pagehide', () => governor.cancel({ pageLeaving: true }));
    return { governor, cache, fetchDoc, scanner, pages: IMN.pages, downloads: IMN.downloads, lastSummaryText: '' };
  }

  root.IMN.radar = { initCourse, initCategory, initDashboard, createDeps, summaryText, badgeText };
})(globalThis);

// Varredura de pendências ("Precisa de avaliação") por atividade, curso e categoria.
// Toda consulta passa pelo governador (máx. 2 simultâneas, recuo, disjuntor). Falha nunca vira zero.
(function (root) {
  'use strict';
  const { makeError } = root.IMN.governor;
  const NA = root.IMN.cache.NA;

  const DEFAULT_BUDGET = 1500; // consultas de rede por varredura (cabem ~12 cursos cheios); o que sobrar fica "não verificado" e o cache permite continuar

  function createScanner({ governor, cache, fetchDoc, pages = root.IMN.pages, budget = DEFAULT_BUDGET }) {
    const inflight = new Map();
    let used = 0;

    const spend = () => {
      if (used >= budget) throw makeError(`Limite de ${budget} consultas por varredura atingido. Clique em "Tentar só as não verificadas" para continuar do ponto onde parou.`, 'BUDGET', { noRetry: true });
      used += 1;
    };
    const resetBudget = () => { used = 0; };

    // Devolve o número de pendências, ou null quando a atividade não tem controle de avaliação (cache guarda -1).
    function pendingCount(assignment, { force = false } = {}) {
      const id = assignment.assignmentId;
      if (!force) {
        const cached = cache.get(id);
        if (cached !== null) return Promise.resolve(cached === NA ? null : cached);
      }
      if (inflight.has(id)) return inflight.get(id);
      const request = governor.run(async () => {
        spend();
        // Primeiro só o começo da página (resumo); se não resolver, lê a página inteira antes de decidir.
        let { doc } = await fetchDoc(assignment.href, { partial: pages.SUMMARY_PARTIAL });
        let info = pages.parsePendingInfo(doc);
        if (info.kind !== 'count') {
          spend();
          ({ doc } = await fetchDoc(assignment.href));
          info = pages.parsePendingInfo(doc);
        }
        if (info.kind === 'unknown') throw makeError('Resumo da avaliação não confirmou pendências; tarefa encontrada, mas não verificada.', 'PARSE', { noRetry: true });
        return info.kind === 'na' ? null : info.count;
      }).then(count => { cache.set(id, count === null ? NA : count); return count; })
        .finally(() => inflight.delete(id));
      inflight.set(id, request);
      return request;
    }

    // onResult(assignment, { state: 'ok'|'error'|'cancelled', count?, message? }) é chamado a cada atividade.
    async function scanAssignments(assignments, onResult = () => {}, { force = false, maxInflight = Infinity } = {}) {
      const checkOne = async assignment => {
        let result;
        try {
          const count = await pendingCount(assignment, { force });
          result = count === null ? { state: 'na', message: 'Esta atividade não mostra "Precisa de avaliação" (sem envio a corrigir).' } : { state: 'ok', count };
        } catch (error) {
          result = { state: error && error.code === 'CANCELLED' ? 'cancelled' : 'error', message: error && error.message ? error.message : String(error) };
        }
        onResult(assignment, result);
        return { assignment, ...result };
      };
      let results;
      if (Number.isFinite(maxInflight) && maxInflight >= 1) {
        // Only the currently requested activity is scheduled. This prevents
        // dozens of per-course HTTP requests being queued simultaneously.
        results = new Array(assignments.length);
        let cursor = 0;
        const worker = async () => {
          for (;;) {
            const index = cursor++;
            if (index >= assignments.length) return;
            results[index] = await checkOne(assignments[index]);
          }
        };
        await Promise.all(Array.from({ length: Math.min(maxInflight, assignments.length) }, () => worker()));
      } else {
        results = await Promise.all(assignments.map(checkOne));
      }
      return { results, summary: summarize(results) };
    }

    async function scanCourse(course, onResult, { force = false, maxInflight = Infinity, deep = false, onAssignments = () => {} } = {}) {
      const { doc, finalUrl } = await governor.run(async () => { spend(); return fetchDoc(course.href); });
      const assignmentsById = new Map();
      // A busca por envios precisa distinguir quizzes de ausência total de atividades.
      // Usar o índice de módulos evita falsos vazios em cursos OneTopic/Tiles.
      const quizIds = new Set();
      const merge = (page, pageUrl) => {
        for (const link of page.querySelectorAll('a[href*="/mod/quiz/view.php"]')) {
          try {
            const url = new URL(link.getAttribute('href'), pageUrl);
            const qid = url.searchParams.get('id');
            if (url.origin === new URL(pageUrl).origin && url.pathname === '/mod/quiz/view.php' && /^\d+$/.test(qid || '')) quizIds.add(qid);
          } catch (_) { /* URL de quiz inválida */ }
        }
        for (const activity of pages.collectAssignments(page, pageUrl)) {
          const old = assignmentsById.get(activity.assignmentId);
          // Prefer the real activity card from its opened OneTopic section
          // to a sidebar/index copy without dates or availability metadata.
          if (!old || (old.fromIndex && !activity.fromIndex)) assignmentsById.set(activity.assignmentId, activity);
        }
      };
      merge(doc, finalUrl);

      // Inspect actual assessment tabs in the authenticated course. The
      // section is discovered from its label or activity links, NOT hardcoded.
      const tabs = pages.collectAssessmentSections?.(doc, finalUrl) || [];
      const onetopic = !!doc.querySelector('li[class*="tab_position_"]') || !!doc.body?.classList?.contains('format-onetopic');
      const tiles = !!doc.body?.classList?.contains('format-tiles') || !!doc.querySelector('#multi_section_tiles');
      const MAX_SECTIONS = 12; // at most 12 additional HTML pages per course
      let sectionFailures = 0;
      let checkedSections = 0;
      if ((onetopic || tiles) && tabs.length) {
        const preferred = tabs.filter(t => t.preferred);
        // Try named assessment tabs first. If their headings are generic and
        // the index lists no assignments, inspect the remaining tabs carefully.
        const queue = preferred.length ? preferred : tabs;
        const remaining = preferred.length ? tabs.filter(t => !t.preferred) : [];
        const current = new URL(finalUrl).searchParams.get('section');
        let attempted = 0;
        const visitTabs = async candidates => {
          for (const tab of candidates) {
            if (!tiles && current === String(tab.number)) continue; // current OneTopic tab already fetched
            if (attempted >= MAX_SECTIONS) {
              sectionFailures += 1; // not checked because of safety limit
              continue;
            }
            attempted += 1;
            try {
              const section = await governor.run(async () => { spend(); return fetchDoc(tab.href); });
              // Prevent cross-course redirects; Tiles section IDs are not course IDs.
              const actual = new URL(section.finalUrl);
              const sameCourse = actual.origin === new URL(course.href).origin && (
                actual.pathname === '/course/view.php'
                  ? actual.searchParams.get('id') === String(course.courseId)
                  : actual.pathname === '/course/section.php' &&
                    actual.searchParams.get('id') === String(tab.sectionId) &&
                    // Section IDs came from the authenticated course page.
                    // Reject any explicit mismatch; older Moodle themes can
                    // omit the course-N body class on section.php.
                    (![...(section.doc.body?.classList || [])].some(c => /^course-\d+$/.test(c) && c !== 'course-' + course.courseId))
              );
              if (!sameCourse) { sectionFailures += 1; continue; }
              merge(section.doc, section.finalUrl);
              checkedSections += 1;
            } catch (error) {
              sectionFailures += 1;
            }
          }
        };
        await visitTabs(queue);
        // Some courses use a generic title and hide assignments until the tab
        // is opened. Only when nothing was found, probe the other tabs with
        // the same per-course request ceiling.
        if ((deep || !assignmentsById.size) && remaining.length) await visitTabs(remaining);
      }
      const discovered = [...assignmentsById.values()];
      const selection = root.IMN.scope.selectAssignments(discovered, doc, new Date(),
        { restrictSection: false, includeUndated: true, includeIndexUndated: true });
      // A busca profunda só exclui atividades comprovadamente futuras.
      // Cursos passados podem ter envios ainda aguardando avaliação.
      const assignments = deep
        ? discovered.filter(a => root.IMN.scope.activityState(a, doc, new Date()) !== 'future')
        : selection.active;
      onAssignments(assignments);
      const scan = await scanAssignments(assignments, onResult, { force, maxInflight });
      if (sectionFailures) {
        scan.summary.unverified += sectionFailures;
        scan.summary.partial = true;
      }
      return { course, assignments, excludedAssignments: selection.excluded,
        sectionFailures, checkedSections, quizCount: quizIds.size, ...scan };
    }

    return { pendingCount, scanAssignments, scanCourse, resetBudget, get used() { return used; } };
  }

  // Soma só o que foi verificado. errors > 0 significa total PARCIAL (nunca apresentar como completo).
  function summarize(results) {
    const ok = results.filter(r => r.state === 'ok');
    const noControl = results.filter(r => r.state === 'na').length;
    const failed = results.filter(r => r.state !== 'ok' && r.state !== 'na');
    return {
      total: ok.reduce((sum, r) => sum + r.count, 0),
      activitiesPending: ok.filter(r => r.count > 0).length,
      checked: ok.length,
      unverified: failed.length,
      noControl,
      assignmentCount: results.length,
      partial: failed.length > 0
    };
  }

  root.IMN.scanner = { createScanner, summarize, DEFAULT_BUDGET };
})(globalThis);

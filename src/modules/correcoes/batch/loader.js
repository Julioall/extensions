// Lê a tela de avaliação de cada atividade citada no CSV (somente leitura, pelo governador).
(function (root) {
  'use strict';
  const IMN = root.IMN;

  const PAGE_SIZE = 500;

  function activityUrl(cmid, origin) {
    const url = new URL('/mod/assign/view.php', origin);
    url.searchParams.set('id', String(cmid));
    url.searchParams.set('action', 'grading');
    url.searchParams.set('perpage', String(PAGE_SIZE));
    return url.href;
  }

  const text = el => ((el && el.textContent) || '').replace(/\s+/g, ' ').trim();

  function titleOf(doc, fallback) {
    for (const selector of ['.page-header-headings h1', '.page-context-header h1', '#page-header h1', '[role="main"] h1', 'h1']) {
      const t = text(doc.querySelector(selector));
      if (t) return t;
    }
    return fallback;
  }

  function courseOf(doc, origin) {
    const links = [...doc.querySelectorAll('.breadcrumb a[href*="/course/view.php"], nav[aria-label] a[href*="/course/view.php"]')];
    for (const link of links.reverse()) {
      try {
        const url = new URL(link.getAttribute('href'), origin);
        const courseId = url.searchParams.get('id');
        if (url.origin === origin && url.pathname === '/course/view.php' && /^[1-9]\d*$/.test(courseId || '')) {
          return { course:text(link), courseId };
        }
      } catch (_) { /* Breadcrumb inválido. */ }
    }
    return { course:'', courseId:'' };
  }

  function submissionUrl(row, cmid, origin) {
    for (const link of row.row.querySelectorAll('a[href*="action=grader"]')) {
      try {
        const url = new URL(link.getAttribute('href'), origin);
        if (url.origin === origin && url.pathname === '/mod/assign/view.php' &&
            url.searchParams.get('id') === String(cmid) &&
            url.searchParams.get('action') === 'grader' &&
            url.searchParams.get('userid') === String(row.userId)) {
          const grader = new URL(url.pathname,origin);
          grader.search = new URLSearchParams({ id:cmid, action:'grader', userid:row.userId });
          return grader.href;
        }
      } catch (_) { /* Link inválido. */ }
    }
    return '';
  }

  async function loadActivity(cmid, { fetchDoc, governor, origin }) {
    const url = activityUrl(cmid, origin);
    try {
      const { doc, finalUrl } = await governor.run(() => fetchDoc(url));
      const actual=new URL(finalUrl);
      if(actual.origin!==new URL(url).origin||actual.searchParams.get("id")!==String(cmid))return {cmid,url,error:"O Moodle redirecionou para outra página ou atividade."};
      const M = IMN.moodle;
      const ready = M.readiness(doc, { href: finalUrl });
      const name = titleOf(doc, `Atividade ${cmid}`);
      if (!ready.isAssign || !ready.isGrading) return { cmid, url, name, error: 'O Moodle não abriu a tela de avaliação desta atividade (id inválido ou sem permissão).' };
      const rows = ready.hasTable && ready.quickEnabled ? M.readRows(doc).map(row => ({ ...row, submissionUrl:submissionUrl(row,cmid,origin) })) : [];
      if (!ready.ok && !rows.length) return { cmid, url, name, error: ready.problem };
      return {
        cmid, url, name, ...courseOf(doc,origin), rows, max: M.readMaxGrade(doc), decimal: M.decimalSeparator(doc),
        files: M.readSubmissionFiles(doc), hasMorePages: M.pagination(doc).hasMorePages
      };
    } catch (error) {
      return { cmid, url, error: error && error.message ? error.message : 'Falha ao ler a atividade.' };
    }
  }

  root.IMN.batchLoader = { activityUrl, loadActivity, PAGE_SIZE };
})(globalThis);

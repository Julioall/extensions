/* Read Moodle's native activity completion report. No form controls are used. */
(() => {
  'use strict';
  const path = '/report/progress/index.php';
  const reportPath = value => value === path || value === '/report/progress/';
  const safeId = value => /^[1-9]\d{0,11}$/.test(String(value ?? '')) ? Number(value) : null;

  function statusOf(cell) {
    const icons = [...cell.querySelectorAll('img, [data-pix], use')];
    const states = new Set();
    for (const icon of icons) {
      const attrs = ['data-pix','src','href','xlink:href'].map(key => icon.getAttribute(key) || '').join(' ');
      const match = attrs.match(/completion-(?:auto|manual)-(n|y|pass|fail)(?:-override)?(?=[./?#\s&%]|$)/i);
      if (match) states.add(match[1].toLowerCase());
    }
    if (states.size !== 1) return 'unknown';
    const [state] = states;
    return { n:'pending', y:'complete', pass:'complete', fail:'failed' }[state];
  }

  function parse(doc, origin, courseId, page) {
    const table = doc.querySelector('table#completion-progress');
    if (!table) throw Error('Relatório de conclusão indisponível no Moodle.');
    const activities = [...table.querySelectorAll('thead th.completion-header')].map(header => {
      const link = header.querySelector('a[href]');
      const url = new URL(link?.getAttribute('href') || '/', origin);
      const id = safeId(url.searchParams.get('id'));
      if (url.origin !== origin || !/^\/mod\/[a-z0-9_]+\/view\.php$/.test(url.pathname) || !id) {
        throw Error('Coluna de conclusão sem atividade identificável.');
      }
      return { id, name:(link.getAttribute('title') || link.textContent || `Atividade ${id}`).trim().slice(0,180) };
    });
    if (!activities.length || new Set(activities.map(a => a.id)).size !== activities.length) {
      throw Error('Colunas de conclusão ausentes ou repetidas.');
    }
    const rows = new Map();
    for (const row of table.querySelectorAll('tbody tr')) {
      const link = row.querySelector('th[scope="row"] a[href], th a[href*="/user/view.php"], th a[href*="/user/profile.php"]');
      const url = new URL(link?.getAttribute('href') || '/', origin);
      const id = safeId(url.searchParams.get('id'));
      const linkedCourse = url.searchParams.get('course');
      const cells = [...row.querySelectorAll('td.completion-progresscell')];
      if (url.origin !== origin || !/^\/user\/(view|profile)\.php$/.test(url.pathname) || !id ||
          (linkedCourse && Number(linkedCourse) !== courseId) || rows.has(id) || cells.length !== activities.length) {
        throw Error('Linha de conclusão incompleta ou ambígua.');
      }
      rows.set(id,cells.map(statusOf));
    }
    const nextPage = [...doc.querySelectorAll('.pagination a[href], .paging a[href], .page-item a[href]')].some(link => {
      try {
        const url = new URL(link.getAttribute('href'),origin);
        return url.origin === origin && reportPath(url.pathname) && Number(url.searchParams.get('course')) === courseId &&
          Number(url.searchParams.get('page')) > page;
      } catch (_) { return false; }
    });
    return { activities, rows, nextPage };
  }

  async function load(courseId, origin, signal, fetchText) {
    const rows = new Map();
    let activities;
    for (let page = 0; page < 60; page++) {
      const url = new URL(path,origin);
      url.search = new URLSearchParams({ course:courseId, page, group:0, sifirst:'all', silast:'all' });
      const response = await fetchText(url.href,signal);
      const final = new URL(response.url);
      if (final.origin !== origin || !reportPath(final.pathname) || Number(final.searchParams.get('course')) !== courseId) {
        throw Error('Redirecionamento inesperado no relatório de conclusão.');
      }
      const parsed = parse(new DOMParser().parseFromString(response.text,'text/html'),origin,courseId,page);
      if (activities && (activities.length !== parsed.activities.length ||
          activities.some((activity,i) => activity.id !== parsed.activities[i].id))) {
        throw Error('As atividades mudaram durante a consulta de conclusão.');
      }
      activities = parsed.activities;
      if (!parsed.rows.size) throw Error('Página de conclusão sem participantes identificados.');
      for (const [id, states] of parsed.rows) {
        if (rows.has(id)) throw Error('Participante repetido no relatório de conclusão.');
        rows.set(id,states);
      }
      if (rows.size * activities.length > 250000) throw Error('Relatório de conclusão acima do limite.');
      if (!parsed.nextPage) return { activities, rows };
    }
    throw Error('Paginação do relatório de conclusão incompleta.');
  }

  function label(completion, id, includeDetails = true) {
    if (!completion) return 'Conclusão indisponível';
    const states = completion.rows.get(Number(id));
    if (!states) return 'Não verificado no relatório de conclusão';
    const count = state => states.filter(value => value === state).length;
    const lines = [`${count('complete')}/${states.length} concluídas`, `${count('pending')} pendentes`];
    for (const [state,name] of [['pending','Pendentes'],['failed','Sem aprovação'],['unknown','Não verificadas']]) {
      const matches = completion.activities.filter((activity,i) => states[i] === state);
      if (!matches.length) continue;
      if (!includeDetails) {
        if (state !== 'pending') lines.push(`${name} (${matches.length})`);
        continue;
      }
      const listed = matches.slice(0,12).map(a => a.name.slice(0,70)).join('; ');
      lines.push(`${name} (${matches.length}): ${listed}${matches.length > 12 ? '…' : ''}`);
    }
    return lines.join(' · ');
  }

  globalThis.ModulesCompletion = { load, label };
})();

/* Escopo compartilhado Corrections/Reports do painel Moodle /my/.
 * Lê SOMENTE a lista renderizada pelo filtro escolhido, nunca os links
 * de navegação, nem os cartões de outro bloco do painel. */
(() => {
  'use strict';
  if (window.ModulesDashboard) return;
  const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
  const path = () => location.pathname === '/my/' || location.pathname === '/my/courses.php';
  let lastBlockId = '';
  const roots = (doc = document) => [...doc.querySelectorAll('[data-region="courses-view"]')]
    .filter(view => view.closest('.block_myoverview_turma, .block_meuscursos_turma, .block_myoverview, .block_meuscursos'));
  const block = view => view?.closest('.block_myoverview_turma, .block_meuscursos_turma, .block_myoverview, .block_meuscursos') || null;
  const searchInput = view => block(view)?.querySelector('input[data-action="search"][name="search"]') || null;
  const label = view => block(view)?.classList.contains('block_myoverview') ? 'Meus cursos (lista paginada)' :
    block(view)?.classList.contains('block_meuscursos') ? 'Meus cursos (lista completa)' : 'Cursos do painel';
  function isHidden(el) {
    if (!el || el.hidden || el.closest('[hidden], [aria-hidden="true"], .d-none, .hidden')) return true;
    // Não considerar a lista de cartões mantida no DOM mas escondida na visão de lista.
    if (typeof getComputedStyle === 'function') {
      for (let node=el; node && node.nodeType===1 && !node.matches('[data-region="courses-view"]'); node=node.parentElement) {
        const style=getComputedStyle(node);
        if (style.display==='none' || style.visibility==='hidden') return true;
      }
    }
    return false;
  }
  function courseTitle(card, link) {
    const titleNode = card?.querySelector('.multiline[title], .course-card-title [title]');
    const heading = card?.querySelector('.course-card-tittle, .course-card-title, .coursename') || link;
    const accessible = card?.querySelector('.course-card-title .multiline .sr-only');
    const visible = heading.cloneNode(true);
    visible.querySelectorAll('.sr-only, .accesshide, .visually-hidden, [hidden], [data-region="favourite-icon"], .imn-badge')
      .forEach(node => node.remove());
    const raw = titleNode?.getAttribute('title') || link.getAttribute('aria-label') || accessible?.textContent ||
      link.getAttribute('title') || visible.textContent;
    return String(raw || '').replace(/^(?:Acessar\s+Curso|Access\s+course)\s*/i,'')
      .replace(/\s+/g,' ').trim().slice(0,200);
  }
  function fromCard(card, view) {
    if (isHidden(card)) return null;
    const link = card.querySelector('a[href*="/course/view.php"]') || card.closest('a[href*="/course/view.php"]');
    if (!link) return null;
    let url;
    try { url=new URL(link.getAttribute('href'),location.href); }catch (_) {return null;}
    const courseId = url.searchParams.get('id');
    if (url.origin!==location.origin || url.pathname!=='/course/view.php' || !/^[1-9]\d*$/.test(courseId || '')) return null;
    const name = courseTitle(card,link) || `Curso ${courseId}`;
    const status=card.querySelector('.statusuc')?.getAttribute('title') || card.querySelector('.statusuc')?.textContent || '';
    const dateText=card.querySelector('.coursedate')?.textContent || card.textContent || '';
    return {courseId,href:url.href,name,link,card,status,dateText};
  }
  function collect(view) {
    if (!view) return [];
    const search=normalize(searchInput(view)?.value);
    const words=search.split(' ').filter(Boolean);
    const group=normalize(view.dataset.grouping || 'all');
    const found=new Map();
    for (const card of view.querySelectorAll('[data-region="course-content"][data-course-id], .dashboard-card[data-course-id]')) {
      const c=fromCard(card,view);
      if (!c || found.has(c.courseId)) continue;
      if (words.length && !words.every(word=>normalize(c.name).includes(word))) continue;
      const state=normalize(c.status);
      if (['inprogress','andamento'].includes(group) && !/(andamento|in progress)/.test(state)) continue;
      if (['future','naoiniciado','nao iniciado'].includes(group) && !/(nao iniciado|not started|a iniciar)/.test(state)) continue;
      if (['past','completed','concluido'].includes(group) && !/(concluido|concluida|completed|encerrad)/.test(state)) continue;
      if (group==='favourites' && !card.querySelector('[data-fav="1"], .is-favourite, .favourite, [aria-label*="Desfavoritar"]')) continue;
      found.set(c.courseId,c);
    }
    return [...found.values()];
  }
  function select(doc = document) {
    const views=roots(doc);
    if (!views.length) return null;
    const prior=views.find(v=>v.id===lastBlockId);
    if (prior) return prior;
    const active=views.find(v=>block(v)?.contains(doc.activeElement));
    if (active) return active;
    const modified=views.filter(v=>Boolean(searchInput(v)?.value?.trim()) ||
      !['all',''].includes(String(v.dataset.grouping || '').toLowerCase()) ||
      Boolean(v.dataset.customfieldvalue));
    if (modified.length===1) return modified[0];
    return views.find(v=>block(v)?.classList.contains('block_meuscursos_turma') || block(v)?.classList.contains('block_meuscursos')) || views[0];
  }
  function snapshot(view = select()) {
    if (!view) return null;
    const courses=collect(view);
    const search=searchInput(view)?.value?.trim() || '';
    const grouping=view.dataset.grouping || 'all';
    const pagination=Number(view.dataset.paging || 0);
    // Paginação do Moodle pode carregar só a página visível. Não presumir que
    // os demais resultados foram verificados nem carregar cursos fora do filtro.
    const limited=pagination>0;
    const signature=[view.id,search,grouping,view.dataset.customfieldvalue||'',courses.map(c=>c.courseId).join(',')].join('|');
    return {view,block:block(view),courses,signature,label:label(view),search,grouping,limited};
  }
  function markFromEvent(event) {
    if (!path()) return;
    const node=event.target?.nodeType===1 ? event.target : null;
    if (!node) return;
    const container=node.closest('.block_myoverview_turma, .block_meuscursos_turma, .block_myoverview, .block_meuscursos');
    if (container) {
      const view=container.querySelector('[data-region="courses-view"]');
      if(view?.id)lastBlockId=view.id;
    }
  }
  document.addEventListener('input',markFromEvent,true);
  document.addEventListener('change',markFromEvent,true);
  document.addEventListener('click',markFromEvent,true);
  window.ModulesDashboard={roots,block,searchInput,select,collect,snapshot,label,courseTitle,isDashboard:path};
})();

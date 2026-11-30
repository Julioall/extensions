/* Verificação SENAI: extração de notas e feedbacks existentes, com recorte por nota de corte.
 * NÃO avalia automaticamente e NÃO grava nada no Moodle. Gravação usa o importador já existente.
 */
(function (root) {
  'use strict';
  const IMN = root.IMN;
  const trim = value => String(value ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  const number = value => {
    const s = String(value ?? '').trim().replace(/\s/g, '');
    if (!/^(?:\d+)(?:[.,]\d+)?$/.test(s)) return null;
    const n = Number(s.replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  };
  function gradeOf(raw) {
    const text = trim(raw);
    const match = text.match(/(?:^|\s)(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)(?=\s|$)/);
    if (!match) return { grade: null, max: null };
    const grade = number(match[1]), max = number(match[2]);
    return grade !== null && max !== null && max > 0 && grade <= max
      ? { grade, max } : { grade: null, max: null };
  }
  function select(records, { cutoff = 60, unit = 'percent', includeUngraded = false } = {}) {
    if (!Number.isFinite(cutoff) || cutoff < 0 || (unit === 'percent' && cutoff > 100)) {
      throw new Error('Informe uma nota de corte válida (de 0 a 100% no modo percentual).');
    }
    if (!['percent', 'points'].includes(unit)) throw new Error('Unidade da nota de corte inválida.');
    return records.filter(row => {
      if (!row.submitted) return false;
      if (row.grade === null) return includeUngraded;
      if (unit === 'percent') return Number.isFinite(row.max) && row.max > 0 && (100 * row.grade / row.max) <= cutoff + 1e-8;
      return row.grade <= cutoff + 1e-8;
    });
  }
  const MAX_ACTIVITIES_PER_PACKAGE = 30;
  // O limite é por ZIP, não por pesquisa. Preserva a ordem e evita processar
  // a mesma tarefa duas vezes quando ela aparece em mais de uma aba do curso.
  function planBatches(assignments) {
    if (!Array.isArray(assignments) || !assignments.length) throw new Error('Nenhuma atividade para verificar.');
    const unique = [...new Map(assignments.map(a => [String(a.assignmentId), a])).values()];
    const batches = [];
    for (let offset = 0; offset < unique.length; offset += MAX_ACTIVITIES_PER_PACKAGE) {
      batches.push(unique.slice(offset, offset + MAX_ACTIVITIES_PER_PACKAGE));
    }
    return batches;
  }
  function batchManifest(assignments, batchNumber) {
    return assignments.map((a, i) => ({
      lote: String(Math.floor(i / MAX_ACTIVITIES_PER_PACKAGE) + 1),
      atividade_id: String(a.assignmentId), curso_id: a.courseId || '',
      curso: a.courseName || '', atividade: a.name || '',
      neste_lote: Math.floor(i / MAX_ACTIVITIES_PER_PACKAGE) + 1 === batchNumber ? 'SIM' : 'NÃO'
    }));
  }
  function textWithoutWidgets(cell) {
    if (!cell) return '';
    const copy = cell.cloneNode(true);
    copy.querySelectorAll('a,button,input,textarea,script,style,i,svg,img,.accesshide,.sr-only,.visually-hidden').forEach(n => n.remove());
    return trim(copy.textContent);
  }
  function readRows(doc, assignment, origin) {
    const table = doc.querySelector('table#submissions');
    if (!table) throw new Error(`A tabela de envios não apareceu em ${assignment.name}.`);
    const found = new Map();
    for (const tr of table.querySelectorAll('tbody tr')) {
      const id = tr.querySelector('input[name="selectedusers"][value]')?.value ||
        tr.querySelector('input[id^="selectuser_"]')?.id.replace('selectuser_', '') || '';
      if (!/^\d+$/.test(id) || found.has(id)) continue;
      const link = tr.querySelector('td.username a[href*="/user/view.php"], td.c1 a[href*="/user/view.php"]');
      const clone = link?.cloneNode(true);
      clone?.querySelectorAll('img,.userinitials,.accesshide,.sr-only,.visually-hidden').forEach(n => n.remove());
      const name = trim(clone?.textContent || tr.querySelector('td.username')?.textContent);
      if (!name) continue;
      const status = trim(tr.querySelector('td.status,td.c3')?.textContent);
      const scoreCell = tr.querySelector('td.grade,td.c4');
      const finalCell = tr.querySelector('td.c10');
      const { grade: rawGrade, max: rawMax } = gradeOf((finalCell?.textContent || '') + ' ' + (scoreCell?.textContent || ''));
      const quickValue = scoreCell?.querySelector('input[name^="quickgrade_"]:not([name^="quickgrade_comments_"])')?.value;
      const fallbackMax = IMN.moodle?.readMaxGrade(doc) ?? null;
      const grade = rawGrade ?? number(quickValue);
      const max = rawMax ?? fallbackMax;
      const feedbackCell = tr.querySelector('td.feedbackcomments, td.c9');
      const feedbackInput = tr.querySelector('textarea[name^="quickgrade_comments_"]');
      const feedback = trim(feedbackInput?.value || textWithoutWidgets(feedbackCell));
      const feedbackLink = feedbackCell?.querySelector('a[href*="action=viewpluginassignfeedback"]')?.getAttribute('href') || '';
      const graderLink = scoreCell?.querySelector('a[href*="action=grader"]')?.getAttribute('href') || '';
      const submitCell = tr.querySelector('td.c6,td.submissionstatus,td.files');
      const attachments = new Map();
      for (const a of submitCell?.querySelectorAll('a[href*="/pluginfile.php/"]') || []) {
        try {
          const url = new URL(a.getAttribute('href'), origin);
          if (url.origin === origin && !attachments.has(url.href)) attachments.set(url.href, { url: url.href, filename: trim(a.textContent) || 'Arquivo do aluno' });
        } catch (_) { /* link inválido */ }
      }
      const online = trim(textWithoutWidgets(tr.querySelector('td.c6 .onlinetext,td.c6 .assignsubmission_onlinetext')));
      const submitted = /enviado para avalia[çc][aã]o|avaliad[oa]|submitted|graded|reenviad[oa]/i.test(status) || attachments.size > 0 || Boolean(online);
      const validGrade = grade !== null && (max === null || grade <= max);
      found.set(id, {
        activityId: String(assignment.assignmentId), activity: assignment.name,
        courseId: assignment.courseId || '', course: assignment.courseName || '', id, name,
        status, submitted, grade: validGrade ? grade : null,
        max, feedback, feedbackStatus: /(?:\.{3}|…)\s*$/.test(feedback) ? 'resumido' : feedback ? 'listagem' : 'ausente',
        feedbackUrl: feedbackLink ? new URL(feedbackLink, origin).href : '',
        graderUrl: graderLink ? new URL(graderLink, origin).href : '',
        submissionText: online, files: [...attachments.values()],
        submittedAt: trim(tr.querySelector('td.c5')?.textContent),
        gradedAt: trim(tr.querySelector('td.c8')?.textContent),
        errors: []
      });
    }
    return [...found.values()];
  }
  function gradingUrl(origin, assignmentId, page) {
    const u = new URL('/mod/assign/view.php', origin);
    u.searchParams.set('id', String(assignmentId));
    u.searchParams.set('action', 'grading');
    u.searchParams.set('status', 'all');
    u.searchParams.set('perpage', '500');
    u.searchParams.set('page', String(page));
    return u.href;
  }
  async function collectGrades(assignment, { fetchDoc, governor, origin, progress = () => {} }) {
    const rows = new Map();
    let previousSignature = '';
    for (let page = 0; page < 40; page++) {
      const href = gradingUrl(origin, assignment.assignmentId, page);
      const { doc, finalUrl } = await governor.run(() => fetchDoc(href));
      if (new URL(finalUrl || href).origin !== origin) throw new Error('Redirecionamento fora do Moodle detectado.');
      const fetched = readRows(doc, assignment, origin);
      if (!fetched.length && page === 0) throw new Error('Nenhum aluno encontrado na listagem. Verifique as permissões e os filtros da tarefa.');
      const signature = fetched.map(s => s.id).join('|');
      if (page && signature === previousSignature) throw new Error('O Moodle repetiu a página de alunos. Extração interrompida para evitar dados incompletos.');
      previousSignature = signature;
      for (const student of fetched) rows.set(student.id, student);
      progress(rows.size);
      const nextPage = [...doc.querySelectorAll('nav.pagination a[href],ul.pagination a[href],.paging a[href]')].some(link => {
        try { return Number(new URL(link.href, href).searchParams.get('page')) > page; } catch (_) { return false; }
      });
      if (!nextPage && fetched.length < 500) return [...rows.values()];
      if (!nextPage && fetched.length === 500) {
        // Pode haver exatamente 500 alunos; verificar a página seguinte para não perder registros.
        continue;
      }
      if (nextPage) continue;
      return [...rows.values()];
    }
    throw new Error('A tarefa excedeu o limite de 40 páginas. A extração não pode ser considerada completa.');
  }
  function csv(headers, rows) {
    const escape = value => {
      const s = String(value ?? '');
      const safe = /^[\t\r\n\s]*[=+@-]/.test(s) && !/^-?\d+(?:[.,]\d+)?$/.test(s) ? "'" + s : s;
      return '"' + safe.replace(/"/g, '""') + '"';
    };
    return '\ufeff' + [headers.join(';'), ...rows.map(r => headers.map(k => escape(r[k])).join(';'))].join('\r\n');
  }
  const compact = r => Number.isFinite(r) ? String(r).replace('.', ',') : '';
  function rowCsv(s, selected) {
    const percentage = s.grade === null || !Number.isFinite(s.max) || s.max <= 0 ? '' : compact(Math.round(10000 * s.grade / s.max) / 100);
    const feedback = s.feedback || '';
    const flags = [];
    if (!feedback) flags.push('Feedback ausente');
    else if (s.feedbackStatus === 'resumido') flags.push('Feedback abreviado: confirmar original');
    else if (feedback.length < 50) flags.push('Feedback curto: revisar contexto');
    if (s.grade === null) flags.push('Sem nota identificada');
    if (!Number.isFinite(s.max)) flags.push('Nota máxima não identificada');
    if (!s.submitted) flags.push('Sem envio comprovado');
    if (s.errors.length) flags.push('Coleta parcial: ' + s.errors.join(' | '));
    return {
      curso_id: s.courseId, curso: s.course, atividade_id: s.activityId, atividade: s.activity,
      id: s.id, nome: s.name, situacao_moodle: s.status, nota_atual: compact(s.grade), nota_maxima: compact(s.max),
      percentual: percentage, feedback_atual: feedback, feedback_integridade: s.feedbackStatus,
      data_envio: s.submittedAt, data_correcao: s.gradedAt, arquivos_resposta: s.responsePaths?.join(' | ') || '',
      texto_resposta: s.submissionText || '', enunciado_status: s.statementStatus || '',
      enunciado_arquivos: s.statementPaths?.join(' | ') || '',
      selecionado: selected ? 'SIM' : 'NÃO', alertas_iniciais: flags.join(' | '),
      status_auditoria: '', justificativa_auditoria: '', parecer_recorrecao: ''
    };
  }
  const HEADERS = ['curso_id','curso','atividade_id','atividade','id','nome','situacao_moodle','nota_atual','nota_maxima','percentual',
    'feedback_atual','feedback_integridade','data_envio','data_correcao','arquivos_resposta','texto_resposta','enunciado_status',
    'enunciado_arquivos','selecionado','alertas_iniciais','status_auditoria','justificativa_auditoria','parecer_recorrecao'];
  function fileName(name) { return IMN.downloads.sanitizeSegment(name || 'arquivo').slice(0, 84); }
  function safePath(folder, filename, used) {
    return IMN.zip.uniqueName(`${folder}/${fileName(filename)}`, used);
  }
  async function getBinary(url, { origin, governor, maxBytes = 30 * 1024 * 1024 }) {
    if (new URL(url).origin !== origin) throw new Error('Arquivo fora do Moodle bloqueado.');
    return governor.run(async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 45000);
      try {
        const res = await fetch(url, { credentials: 'include', cache: 'no-store', signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        if (new URL(res.url || url).origin !== origin) throw new Error('Redirecionamento externo bloqueado.');
        const length = Number(res.headers.get('content-length'));
        if (length > maxBytes) throw new Error('Arquivo excede 30 MB.');
        const blob = await res.blob();
        if (blob.size > maxBytes) throw new Error('Arquivo excede 30 MB.');
        if (!blob.size || /text\/html/i.test(res.headers.get('content-type') || '')) throw new Error('Download não retornou arquivo válido.');
        return blob;
      } finally { clearTimeout(timer); }
    });
  }
  async function fetchDetail(student, { origin, governor, fetchDoc, feedbackOnly = false }) {
    if (!student.graderUrl && !student.feedbackUrl) return;
    if (student.feedbackStatus === 'resumido' && student.feedbackUrl) {
      try {
        const { doc } = await governor.run(() => fetchDoc(student.feedbackUrl));
        const candidates = [
          ...doc.querySelectorAll('.assignfeedback_comments .commentarea, .assignfeedback_comments .no-overflow, .feedbacktext, .feedbackcomments .no-overflow, #region-main .box.generalbox, #region-main .no-overflow, [role="main"] .feedback')
        ];
        const prefix = student.feedback.replace(/(?:\.{3}|…)\s*$/, '').trim().slice(0, 48);
        const candidate = candidates.map(textWithoutWidgets)
          .filter(text => prefix && text.includes(prefix) && text.length > student.feedback.length)
          .sort((a,b) => a.length-b.length)[0] || '';
        if (candidate.length > student.feedback.length) {
          student.feedback = candidate.slice(0, 30000);
          student.feedbackStatus = 'detalhado';
        }
      } catch (error) { student.errors.push(`Detalhe do feedback: ${error.message}`); }
    }
    if (!feedbackOnly && student.graderUrl) {
      try {
        const { doc } = await governor.run(() => fetchDoc(student.graderUrl));
        const online = doc.querySelector('.assignsubmission_onlinetext .no-overflow, .assignsubmission_onlinetext, [data-region="onlinetext"]');
        if (online && textWithoutWidgets(online).length > student.submissionText.length) student.submissionText = textWithoutWidgets(online).slice(0, 80000);
        if (student.feedbackStatus === 'resumido') {
          const textNode = doc.querySelector('[data-region="grade-panel"] textarea[name*="assignfeedback_comments"], #id_assignfeedbackcomments_editor, textarea[name*="assignfeedbackcomments"]');
          const txt = trim(textNode?.value);
          if (txt.length > student.feedback.length) { student.feedback = txt.slice(0, 30000); student.feedbackStatus = 'detalhado'; }
        }
      } catch (error) { student.errors.push(`Tela individual: ${error.message}`); }
    }
  }
  async function createPackage(assignments, options, { fetchDoc, governor, origin, onProgress = () => {}, batchInfo = null }) {
    if (!assignments.length) throw new Error('Nenhuma atividade para verificar.');
    if (assignments.length > MAX_ACTIVITIES_PER_PACKAGE) throw new Error('O lote excede o limite de 30 atividades.');
    const all = [], selected = [], parts = [], used = new Set(), errors = [];
    let size = 0;
    let readActivities = 0;
    const uniqueAssignments = [...new Map(assignments.map(a => [String(a.assignmentId), a])).values()];
    for (let i = 0; i < uniqueAssignments.length; i++) {
      const a = uniqueAssignments[i];
      onProgress(`Lendo notas e feedbacks: ${i + 1}/${uniqueAssignments.length} · ${a.name}`);
      let rows;
      try { rows = await collectGrades(a, { origin, fetchDoc, governor }); }
      catch (error) { errors.push(`${a.name}: ${error.message}`); continue; }
      // Todos os feedbacks abreviados recebem uma tentativa de leitura detalhada,
      // mesmo quando a entrega não passou pelo corte. Nunca declarar completo se a tela não confirmar.
      const shortened = rows.filter(s => s.feedbackStatus === 'resumido');
      for (let j=0; j<shortened.length; j++) {
        onProgress(`Conferindo feedback integral: ${j+1}/${shortened.length} · ${a.name}`);
        await fetchDetail(shortened[j], { origin, governor, fetchDoc, feedbackOnly: true });
      }
      all.push(...rows);
      readActivities += 1;
      const eligible = select(rows, options);
      if (!eligible.length) continue;
      if (selected.length + eligible.length > 400) throw new Error('Mais de 400 envios selecionados. Reduza o escopo ou a nota de corte.');
      onProgress(`Enunciado: ${a.name}`);
      let detail;
      try { detail = await IMN.enunciados.collectForAssignment(a, { origin, governor }); }
      catch (error) { detail = { files: [], warnings: [error.message], status: 'falha_na_extracao', audit: '' }; }
      for (const warning of detail.warnings || []) errors.push(`${a.name}: ${warning}`);
      const baseFolder = `Atividades/${fileName(a.name)}_${a.assignmentId}`;
      const statementPaths = [];
      for (const f of detail.files || []) {
        const path = safePath(`${baseFolder}/Enunciado`, f.filename, used);
        parts.push({ name: path, data: f.data }); statementPaths.push(path);
      }
      parts.push({ name: safePath(`${baseFolder}/Enunciado`, 'VINCULO_E_AVISOS.txt', used), data: detail.audit || `Status do enunciado: ${detail.status}` });
      for (const s of eligible) {
        s.statementStatus = detail.status;
        s.statementPaths = statementPaths;
        selected.push(s);
        const studentFolder = `${baseFolder}/Alunos/${fileName(s.name)}_${s.id}`;
        onProgress(`Resposta: ${selected.length}º aluno · ${s.name} · ${a.name}`);
        await fetchDetail(s, { origin, governor, fetchDoc });
        s.responsePaths = [];
        for (const file of s.files) {
          try {
            const blob = await getBinary(file.url, { origin, governor });
            if (size + blob.size > 400 * 1024 * 1024) throw new Error('Limite de 400 MB por pacote. Divida a seleção.');
            size += blob.size;
            const path = safePath(`${studentFolder}/Respostas`, file.filename, used);
            parts.push({ name: path, data: blob }); s.responsePaths.push(path);
          } catch (error) { s.errors.push(`${file.filename}: ${error.message}`); errors.push(`${s.name} (${a.name}): ${file.filename}: ${error.message}`); }
        }
        if (s.submissionText) {
          const path = safePath(`${studentFolder}/Respostas`, 'Texto_online.txt', used);
          parts.push({ name: path, data: s.submissionText }); s.responsePaths.push(path);
        }
        if (!s.responsePaths.length) { s.errors.push('Nenhuma resposta recuperada; conferir envio'); errors.push(`${s.name} (${a.name}): resposta não recuperada.`); }
        const contextPath = safePath(studentFolder, 'CONTEXTO_DA_CORRECAO.txt', used);
        parts.push({ name: contextPath, data: [
          `Atividade: ${a.name} (${a.assignmentId})`, `Aluno: ${s.name} (ID Moodle: ${s.id})`,
          `Nota atual: ${compact(s.grade)} / ${compact(s.max)}`, `Status: ${s.status}`, `Data da correção: ${s.gradedAt}`,
          `Enunciado: ${s.statementStatus}`, `Arquivos de resposta: ${s.responsePaths.join(' | ') || 'NÃO RECUPERADOS'}`,
          `Feedback atual (${s.feedbackStatus}):`, s.feedback || '[NÃO DISPONÍVEL]',
          '', 'Avaliar somente com base na entrega, no enunciado e nos critérios oficiais fornecidos.'
        ].join('\n') });
      }
    }
    if (!all.length) throw new Error('Nenhuma listagem foi extraída. ' + errors.join(' | '));
    const selectedIds = new Set(selected.map(s => `${s.activityId}|${s.id}`));
    const mapped = all.map(s => rowCsv(s, selectedIds.has(`${s.activityId}|${s.id}`)));
    const scoped = mapped.filter(r => r.selecionado === 'SIM');
    parts.push({ name: 'TODAS_AS_NOTAS_E_FEEDBACKS.csv', data: csv(HEADERS, mapped) });
    parts.push({ name: 'SELECIONADOS_PARA_AUDITORIA.csv', data: csv(HEADERS, scoped) });
    const importRows = selected.map(s => ({ atividade_id: s.activityId, id: s.id, nome: s.name, nota: '', feedback: '', situacao: '' }));
    parts.push({ name: 'CORRECOES_PARA_ENVIAR.csv', data: csv(['atividade_id','id','nome','nota','feedback','situacao'], importRows) });
    if (batchInfo?.allAssignments?.length) {
      parts.push({ name: 'PLANO_COMPLETO_DOS_LOTES.csv', data: csv(
        ['lote','atividade_id','curso_id','curso','atividade','neste_lote'],
        batchManifest(batchInfo.allAssignments, batchInfo.index)
      ) });
    }
    parts.push({ name: 'LEIA-ME_VERIFICACAO.txt', data: [
      'PACOTE DE VERIFICAÇÃO E RECORREÇÃO SENAI',
      batchInfo ? `LOTE ${batchInfo.index} DE ${batchInfo.total}. Os arquivos CSV deste ZIP referem-se SOMENTE às atividades deste lote.` : 'Pacote individual.',
      batchInfo ? 'PLANO_COMPLETO_DOS_LOTES.csv mostra todas as atividades identificadas, seus respectivos lotes e quais estão neste ZIP.' : '',
      `Regra de extração: notas <= ${options.cutoff} ${options.unit === 'percent' ? '% da nota máxima' : 'pontos'}; sem nota: ${options.includeUngraded ? 'incluir entregas confirmadas' : 'excluir'}.`,
      `Registros identificados: ${all.length}. Selecionados: ${selected.length}. Atividades lidas: ${readActivities}/${uniqueAssignments.length}.`,
      '', '1. TODAS_AS_NOTAS_E_FEEDBACKS.csv é o registro original, inclusive fora do corte.',
      '2. SELECIONADOS_PARA_AUDITORIA.csv indica as entregas incluídas no pacote.',
      '3. A pasta Atividades inclui materiais encontrados, respostas individuais e contexto original.',
      '4. Conferir o enunciado, a resposta e os critérios oficiais SENAI. Um alerta não prova erro de correção.',
      '5. Em CORRECOES_PARA_ENVIAR.csv, preencha APENAS as linhas com parecer revisado:',
      '   nota (0 a nota máxima), feedback individualizado, situacao (opcional). Apague linhas não aprovadas.',
      '6. No menu da extensão: Correções > Enviar. Selecione o CSV preenchido.',
      '7. Confira a prévia. Para notas/feedbacks existentes, marque explicitamente sobrescrever.',
      '8. Confirme o envio e baixe o relatório de reconciliação. Não declare sucesso sem a verificação.',
      'IMPORTANTE: o ZIP e o CSV não alteram dados no Moodle. A extensão não recorrege automaticamente.',
      'O CSV com campos em branco é um MODELO. Preenchimento humano é obrigatório.',
      'Feedback resumido ou enunciado não confirmado devem ser revisados manualmente.',
      '', 'AVISOS DA EXTRAÇÃO:', ...errors.map(x => '- ' + x)
    ].join('\n') });
    parts.push({ name: 'ROTEIRO_DE_REVISAO.txt', data: [
      'ROTEIRO DE AUDITORIA PEDAGÓGICA — SENAI',
      'Compare cada evidência com o enunciado, objetivo, critérios publicados e padrões institucionais aplicáveis.',
      '1. A nota atribuída é compatível com os critérios e os resultados demonstrados?',
      '2. Foram considerados os requisitos e as evidências, não só a aparência/formatação?',
      '3. O feedback individualiza o desempenho e menciona pontos fortes e pontos de melhoria comprovados?',
      '4. O comentário orienta como corrigir lacunas sem inventar requisitos ausentes?',
      '5. O tom é respeitoso, objetivo, construtivo e aderente à avaliação por competências?',
      '6. Há divergência entre a nota registrada, o feedback e o conteúdo entregue?',
      '7. Em reenvios, foi avaliada a versão correta da atividade?',
      '8. Havendo dúvida, marque revisão humana pendente, sem alterar nota.',
      'Resultado sugerido: manter nota / revisar feedback / alterar nota e feedback / inconclusivo.'
    ].join('\n') });
    const blob = await IMN.zip.buildStoredZip(parts);
    return { blob, all: all.length, selected: selected.length, activities: readActivities, activitiesRequested: uniqueAssignments.length, incomplete: readActivities !== uniqueAssignments.length, warnings: errors.length,
      fileCount: parts.length, details: errors };
  }
  IMN.verificacao = { number, gradeOf, select, readRows, gradingUrl, collectGrades, createPackage, planBatches, csv, rowCsv, HEADERS, MAX_ACTIVITIES_PER_PACKAGE };
})(globalThis);

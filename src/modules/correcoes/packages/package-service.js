// Caso de uso de pacotes. Não manipula DOM ou botões: pode ser testado com dependências falsas.
(function (root) {
  'use strict';
  const IMN = root.IMN;
  const ROOT_FOLDER = 'Moodle - Pendentes de correção';
  const isRecovery = name => /\b(?:reavalia[çc][aã]o|reavalia[çc][oõ]es|recupera[çc][aã]o|segunda chamada|nova tentativa|avalia[çc][aã]o substitutiva)\b/i.test(String(name || ''));

  function activityLabel(item) {
    const course = item.courseName || 'Curso não identificado';
    const activity = item.assignment.name || 'Atividade sem nome';
    const courseId = item.courseId ? ` (curso ${item.courseId})` : '';
    const activityId = item.assignment.assignmentId ? ` (atividade ${item.assignment.assignmentId})` : '';
    return `${course}${courseId} › ${activity}${activityId}`;
  }

  async function prepare(entries, { deps, origin, onProgress = () => {}, trace = () => {} }) {
    let finished = 0;
    const results = new Array(entries.length);
    let cursor = 0;
    const worker = async () => {
      for (;;) {
        const index = cursor++;
        if (index >= entries.length) return;
        const entry = entries[index];
        try {
          const info = await deps.downloads.collectPending(entry.assignment, entry.count,
            { fetchDoc: deps.fetchDoc, governor: deps.governor, origin });
          results[index] = { item: { ...entry, userIds: info.userIds, max: info.max ?? null,
            students: info.students || [], sesskey: info.sesskey, name: entry.assignment.name,
            assignmentId: entry.assignment.assignmentId } };
        } catch (error) {
          trace(entry, 'package_prepare', { outcome: 'warning', preparationFailures: 1, ...root.SenaiLog?.classify(error) });
          results[index] = { failure: `${activityLabel(entry)} — ${error.message}` };
        } finally { onProgress({ stage: 'prepare', done: ++finished, total: entries.length }); }
      }
    };
    // Start at most 2 activities; enqueue others only after a worker finishes.
    await Promise.all(Array.from({ length: Math.min(2, entries.length) }, () => worker()));
    return {
      prepared: results.filter(x => x.item).map(x => x.item),
      errors: results.filter(x => x.failure).map(x => x.failure),
    };
  }

  function packageFolder(item, sanitize) {
    const course = `Curso ${item.courseId || ''} - ${sanitize(item.courseName).slice(0,24)}`.slice(0,42).replace(/[. ]+$/g,'');
    const activity = `Atividade ${item.assignmentId} - ${sanitize(item.name).slice(0,25)}`.slice(0,46).replace(/[. ]+$/g,'');
    return `${course}/${activity}`;
  }

  function packageEntry(folder, filename, used, sanitize = value => value) {
    const extension = filename.match(/\.[a-z\d]{1,10}$/i)?.[0] || '';
    const stem = sanitize(extension ? filename.slice(0,-extension.length) : filename)
      .slice(0,52-extension.length).replace(/[. ]+$/g,'') || 'Arquivo';
    let name = `${folder}/${stem}${extension}`;
    let i = 2;
    while (used.has(name.toLowerCase())) name = `${folder}/${stem} (${i++})${extension}`;
    used.add(name.toLowerCase());
    return name;
  }

  async function build(prepared, { deps, origin, initialErrors = [], onProgress = () => {}, trace = () => {} }) {
    const D = deps.downloads;
    const used = new Set();
    const parts = [];
    const archives = [];
    const manifestRows = [];
    const errors = [...initialErrors];
    let statements = 0;
    let statementReview = 0;
    let statementUnavailable = 0;
    let materialDownloadFailures = 0;
    let submissionDownloadFailures = 0;
    let attachments = 0;
    for (let i = 0; i < prepared.length; i++) {
      const item = prepared[i];
      onProgress({ stage: 'download', done: i, total: prepared.length, name: item.name });
      try {
        let blob;
        try {
          blob = await D.requestArchive(item, { origin });
        } catch (error) {
          submissionDownloadFailures++;
          trace(item, 'submission_archive', { outcome: 'warning', submissionDownloadFailures: 1, ...root.SenaiLog?.classify(error) });
          throw error;
        }
        const folder = packageFolder(item, D.sanitizeSegment);
        const inner = packageEntry(folder,`Envios - ${item.userIds.length} pendentes.zip`,used);
        parts.push({ name: inner, data: blob });
        archives.push({ item, blob });
        let detail;
        try {
          detail = await IMN.enunciados.collectForAssignment(item.assignment,
            { origin, governor: deps.governor });
        } catch (error) {
          detail = { status: 'falha_na_extracao', files: [], warnings: [error.message],
            audit: `Atividade: ${item.name}\nEnunciado: falha na extração\n${error.message}` };
        }
        if (detail.status === 'extraido') statements++;
        if (detail.statementReview || detail.status === 'revisao_necessaria') statementReview++;
        if (['nao_localizado','falha_na_extracao'].includes(detail.status)) statementUnavailable++;
        materialDownloadFailures += detail.materialDownloadFailures || 0;
        if (detail.warnings.length) trace(item, 'statement_materials', {
          outcome: 'warning', count: detail.warnings.length,
          statementReview: Number(Boolean(detail.statementReview || detail.status === 'revisao_necessaria')),
          statementUnavailable: Number(['nao_localizado','falha_na_extracao'].includes(detail.status)),
          materialDownloadFailures: detail.materialDownloadFailures || 0
        });
        const docPaths = [];
        const roleNames = { enunciado: 'Enunciado', possivel_enunciado: 'Possivel enunciado - REVISAR',
          folha_resposta: 'Folha de resposta', orientacoes: 'Orientacoes' };
        for (const attachment of detail.files) {
          const path = packageEntry(folder,`${roleNames[attachment.role] || 'Material'} - ${attachment.filename}`,used,D.sanitizeSegment);
          parts.push({ name: path, data: attachment.data });
          docPaths.push(path);
          attachments++;
        }
        const recoveryActivity = isRecovery(item.name);
        const reassessments = item.students.filter(s => s.reavaliacao || recoveryActivity);
        let contextPath = '';
        if (reassessments.length) {
          contextPath = packageEntry(folder,'CONTEXTO-REAVALIACOES.txt',used);
          const lines = [
            'REAVALIAÇÕES — HISTÓRICO ANTERIOR',
            `Atividade: ${item.name} | ID da atividade: ${item.assignmentId}`,
            'O feedback abaixo se refere à correção ANTERIOR e serve apenas como contexto.',
            'Avalie a NOVA entrega. Não reutilize a nota ou o feedback anterior automaticamente.',
            'Quando o Moodle não mostrar feedback anterior, isso será declarado explicitamente.', ''
          ];
          for (const s of reassessments) {
            lines.push(`Aluno: ${s.name} | ID: ${s.userId}`);
            lines.push(`Identificação: ${s.reavaliacao ? 'Envio avaliado e reenviado' : 'Atividade identificada como reavaliação'}`);
            lines.push(`Situação no Moodle: ${s.status || 'Não informada'}`);
            lines.push(`Nota anterior: ${s.previousGrade || 'Não disponível'}`);
            lines.push(`Data do feedback anterior: ${s.previousFeedbackDate || 'Não disponível'}`);
            lines.push(`Feedback anterior: ${s.previousFeedback || 'Não disponível na tabela de envios'}`, '');
          }
          parts.push({ name: contextPath, data: lines.join('\n') });
        }
        parts.push({ name: packageEntry(folder,'VINCULO-E-AVISOS.txt',used),
          data: `${activityLabel(item)}\nMoodle: ${item.assignment.href || 'Link indisponível'}\n\n${detail.audit}\n\nReavaliações identificadas: ${reassessments.length}\n${contextPath ? `Contexto: ${contextPath}` : 'Nenhuma reavaliação confirmada nesta coleta.'}\n` });
        for (const message of detail.warnings) errors.push(`${activityLabel(item)} — ${message}`);
        for (const student of item.students) {
          const reavaliacao = Boolean(student.reavaliacao || recoveryActivity);
          manifestRows.push({
            courseId: item.courseId, course: item.courseName, activityId: item.assignmentId,
            activity: item.name, max: item.max, userId: student.userId, name: student.name, files: student.files,
            statementStatus: detail.status, statementFiles: docPaths.join(' | '),
            tipoAvaliacao: reavaliacao ? 'Reavaliação' : 'Regular',
            previousGrade: reavaliacao ? student.previousGrade || '' : '',
            previousFeedback: reavaliacao ? student.previousFeedback || '' : '',
            previousFeedbackDate: reavaliacao ? student.previousFeedbackDate || '' : '',
            contextFile: reavaliacao ? contextPath : ''
          });
        }
      } catch (error) { errors.push(`${activityLabel(item)} — ${error.message}`); }
      onProgress({ stage: 'download', done: i + 1, total: prepared.length, name: item.name });
    }
    const summary = { activities: archives.length, students: archives.reduce((n, a) => n + a.item.userIds.length, 0),
      reassessments: manifestRows.filter(r => r.tipoAvaliacao === 'Reavaliação').length,
      statements, statementReview, statementUnavailable, submissionDownloadFailures, materialDownloadFailures,
      preparationFailures:initialErrors.length, attachments, errors };
    if (!archives.length) return { blob: null, archives, summary, error: 'Nenhum envio foi baixado.' };
    if (IMN.batch) {
      const bom = value => `\ufeff${value}`;
      parts.push({ name: 'manifesto.csv', data: bom(IMN.batch.buildManifestCsv(manifestRows)) });
      parts.push({ name: 'LEIA-ME.txt', data: bom(IMN.batch.LEIAME_TEXT) });
      parts.push({ name: 'INSTRUCOES-PARA-CHATGPT.txt', data: bom(IMN.batch.BATCH_PROMPT) });
    }
    try {
      onProgress({ stage: 'zip', done: 0, total: 1 });
      const blob = await IMN.zip.buildStoredZip(parts);
      const name = `${ROOT_FOLDER}/Pacote_correcao_${summary.students}_envios.zip`;
      onProgress({ stage: 'zip', done: 1, total: 1 });
      return { blob, name, archives, summary };
    } catch (error) {
      return { blob: null, archives, summary, error: `Falha na montagem do ZIP único: ${error.message}` };
    }
  }
  IMN.packages = { prepare, build, activityLabel, ROOT_FOLDER };
})(globalThis);

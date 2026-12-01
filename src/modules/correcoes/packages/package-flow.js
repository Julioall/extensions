// Fluxo de interface: preparar → revisar → baixar → conferir resultado.
// Nenhuma regra de extração/ZIP aqui. O render usa textContent via IMN.dom.h.
(function (root) {
  'use strict';
  const IMN = root.IMN;
  const h = IMN.dom.h;
  const count = (n, singular, plural) => `${n} ${n === 1 ? singular : plural}`;

  function open({ doc, win, bar, deps, entries, unverified = 0, showDetail }) {
    const log = root.SenaiLog;
    const operation = log?.id();
    const trace = (item, phase, data) => log?.send('download', 'activity_result', {
      course: Number(item.courseId), activity: Number(item.assignment.assignmentId), phase, ...data
    }, operation);
    bar.download.disabled = true;
    bar.download.classList.add('imn-downloading');
    bar.download.replaceChildren(IMN.icons.make(doc, 'refresh'));
    bar.el.setAttribute('aria-busy', 'true');
    const broadcast = (stage, done, total, extra={}) => {
      doc.dispatchEvent(new CustomEvent('imn:download-progress',
        { detail: { operation, stage, done, total, active: stage !== 'done' && stage !== 'failed', indeterminate:stage==='zip', message:stage==='zip'?'Criando ZIP…':stage==='prepare'?'Preparando pacote…':'Incluindo arquivos…', ...extra } }));
    };
    broadcast('prepare', 0, entries.length);
    const metrics = { count: entries.length };
    let measuredStage = 'prepare';
    let stageStarted = performance.now();
    function measure(stage) {
      if (stage === measuredStage) return;
      const field = { prepare: 'prepareMs', download: 'downloadMs', zip: 'zipMs' }[measuredStage];
      const now = performance.now();
      if (field) metrics[field] = now - stageStarted;
      measuredStage = stage;
      stageStarted = now;
    }
    const report = (progress) => {
      measure(progress.stage);
      broadcast(progress.stage, progress.done, progress.total);
      bar.status.textContent = progress.stage === 'prepare'
        ? `Preparando: ${progress.done}/${progress.total}`
        : progress.stage === 'zip' ? 'Criando ZIP…'
          : `Incluindo arquivos: ${progress.done}/${progress.total}`;
    };
    const alertNodes = (errors) => errors.length ? [
      h(doc, 'details', { class: 'imn-warning-details' },
        h(doc, 'summary', {}, `${count(errors.length, 'aviso', 'avisos')} para conferir`),
        h(doc, 'ul', { class: 'imn-warning-list' }, ...errors.map(e => h(doc, 'li', {}, e))))
    ] : [];
    function unlock() {
      bar.download.disabled = false;
      bar.download.classList.remove('imn-downloading');
      bar.download.replaceChildren(IMN.icons.make(doc, 'download'));
      bar.el.setAttribute('aria-busy', 'false');
      bar.status.textContent = deps.lastSummaryText || 'Pronto para uma nova operação.';
    }
    function result(message, errors, tone, diagnostics = {}, downloaded = false) {
      measure('done');
      unlock();
      const { statementReview, statementUnavailable, submissionDownloadFailures, materialDownloadFailures,
        preparationFailures, saveFailures, packageBuildFailed } = diagnostics;
      const notices = [
        statementReview && count(statementReview, 'enunciado para revisar', 'enunciados para revisar'),
        statementUnavailable && count(statementUnavailable, 'enunciado indisponível', 'enunciados indisponíveis'),
        submissionDownloadFailures && count(submissionDownloadFailures, 'ZIP de envios não baixado', 'ZIPs de envios não baixados'),
        materialDownloadFailures && count(materialDownloadFailures, 'material de apoio não obtido', 'materiais de apoio não obtidos')
      ].filter(Boolean);
      if (notices.length) message = [message, ...notices].join(' · ');
      broadcast('done',0,0,{state:tone==='imn-package-danger'?'error':tone==='imn-package-attention'?'warning':'success',
        message, statementReview, statementUnavailable, submissionDownloadFailures, materialDownloadFailures,
        preparationFailures, saveFailures, packageBuildFailed, metrics });
      if (downloaded && tone === 'imn-package-success') {
        bar.download.classList.add('imn-success');
        bar.el.querySelector('.imn-batch-open')?.classList.add('imn-primary');
        bar.status.textContent = message;
        const token = (bar._imnLogToken || 0) + 1; bar._imnLogToken = token;
        win.setTimeout(() => { if (bar._imnLogToken === token) bar.status.textContent = ''; }, 5000);
        bar.detail.hidden = true;
        return;
      }
      // Somente falhas exigem uma mensagem persistente; sucesso não abre painel.
      showDetail(bar, doc, [h(doc, 'div', { class: `imn-package-outcome ${tone}`, role: 'alert' }, message), ...alertNodes(errors)]);
    }
    return IMN.packages.prepare(entries, { deps, origin: win.location.origin, onProgress: report, trace })
      .then(({ prepared, errors }) => {
        if (!prepared.length) {
          result('Nenhuma atividade pôde ser preparada.', errors, 'imn-package-danger', { preparationFailures:errors.length });
          return;
        }
        // Clique em baixar executa diretamente o preparo e a geração do ZIP.
        const downloadNow = async () => {
          measure('download');
          bar.el.setAttribute('aria-busy', 'true');
          bar.detail.hidden = true;
          const built = await IMN.packages.build(prepared,
            { deps, origin: win.location.origin, initialErrors: errors, onProgress: report, trace });
          measure('save');
          if (built.blob) {
            try {
              const { registered } = await IMN.packageSave.download(win, doc, built.blob, built.name, operation);
              const s = built.summary;
              result(`Download iniciado · ${count(s.activities, 'atividade', 'atividades')} · ${count(s.students, 'envio', 'envios')}${s.reassessments ? ` · ${count(s.reassessments, 'reavaliação', 'reavaliações')}` : ''}`,
                s.errors, s.errors.length ? 'imn-package-attention' : 'imn-package-success',
                { ...s, downloadsStarted: 1, downloadTrackingUnavailable: Number(!registered) }, true);
            } catch (error) { result(`Não foi possível iniciar o download: ${error.message}`, built.summary.errors, 'imn-package-danger', { ...built.summary, saveFailures:1 }); }
            return;
          }
          // Plano de contingência: preserva envios quando o pacote único não couber na memória.
          const failures = [...built.summary.errors, built.error || 'Não foi possível montar o ZIP único.'];
          let downloaded = 0;
          let saveFailures = 0;
          let downloadTrackingUnavailable = 0;
          for (const a of built.archives) {
            try {
              const name = deps.downloads.buildFilename([IMN.packages.ROOT_FOLDER, ...a.item.folders],
                a.item.name, a.item.userIds.length, a.item.assignmentId);
              const { registered } = await IMN.packageSave.download(win, doc, a.blob, name, operation);
              if (!registered) downloadTrackingUnavailable++;
              downloaded++;
            } catch (error) { saveFailures++; failures.push(`${IMN.packages.activityLabel(a.item)} — ${error.message}`); }
          }
          result(downloaded ? `${downloaded} ZIP(s) enviados para download separadamente. Sem manifesto e enunciados.` : (built.error || 'Nenhum ZIP pôde ser enviado para download.'),
            failures, downloaded ? 'imn-package-attention' : 'imn-package-danger',
            { ...built.summary, saveFailures, downloadsStarted: downloaded, downloadTrackingUnavailable,
              packageBuildFailed:built.archives.length > 0 });
        };
        return downloadNow();
      }).catch(error => result(`Não foi possível preparar o pacote: ${error.message}`, [], 'imn-package-danger'));
  }
  IMN.packageFlow = { open };
})(globalThis);

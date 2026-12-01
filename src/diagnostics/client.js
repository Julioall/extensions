/* Telemetria local: nunca envia conteúdo de arquivo, nomes, notas, feedbacks ou URLs completas. */
(() => {
  if (globalThis.SenaiLog) return;
  const reasons = [
    [/nenhum estudante identificado/i,'no_students'],
    [/paginação incompleta|paginação do Moodle não avançou|participante repetido entre páginas/i,'pagination_incomplete'],
    [/boletim não contém|lista de participantes não contém/i,'roster_mismatch'],
    [/recálculo.*pendente|não liberou a tabela de notas/i,'recalculation_pending'],
    [/extension context invalidated|conexão com a extensão foi encerrada/i,'context_invalidated'],
    [/sessão.*expirada|\bHTTP 401\b/i,'session_expired'], [/\bHTTP 403\b|sem permissão/i,'permission'], [/\bHTTP 404\b/i,'not_found'],
    [/tempo limite|timeout|AbortError/i,'timeout'], [/CIRCUIT_OPEN|consultas interrompidas/i,'circuit_open'], [/CANCELLED|varredura cancelada/i,'governor_cancelled'],
    [/avaliação rápida.*não encontrada/i,'quick_missing'], [/marque.*avaliação rápida/i,'quick_disabled'], [/nenhum campo.*editável/i,'no_editable_fields'],
    [/tabela.*não encontrada|não retornou a tabela/i,'missing_table'], [/redirecion|não abriu a tela|abra a tela/i,'redirect'],
    [/botão de salvar|não achei o botão/i,'save_missing'], [/não permite abrir.*extensão/i,'iframe_blocked'], [/não coincide|valores alterados|página mudou/i,'changed_since_preview'],
    [/não localizado|não localizados/i,'missing_student'], [/não foi possível reler|sem confirmação|não verificad/i,'unverified'], [/diferente após|divergent/i,'divergent'], [/não foi possível ler o arquivo/i,'file_read'], [/xlsx|csv|cabeçalho|coluna|planilha|arquivo/i,'file_format'],
    [/failed to fetch|network|rede/i,'network'], [/\bHTTP \d{3}\b/i,'http_error']
  ];
  const codeReasons = new Map([
    ['CIRCUIT_OPEN', 'circuit_open'], ['CANCELLED', 'governor_cancelled'],
    ['BUDGET', 'query_limit'], ['PARSE', 'unverified'],
    ['PARTICIPANTS_MISSING_TABLE', 'missing_table'],
    ['PARTICIPANTS_INVALID_ROW', 'invalid_participant_row']
  ]);
  const httpReasons = new Map([[401, 'session_expired'], [403, 'permission'], [404, 'not_found']]);
  const classify = error => {
    const msg = typeof error === 'string' ? error : String(error?.message || '');
    const code = error?.code;
    const status = Number(error?.status || msg.match(/\bHTTP (\d{3})\b/i)?.[1]);
    const hasHttp = Number.isInteger(status) && status >= 100 && status <= 599;
    const reason = codeReasons.get(code) || httpReasons.get(status) ||
      (error?.name === 'AbortError' ? 'timeout' : null) ||
      reasons.find(([pattern]) => pattern.test(msg))?.[1] || (hasHttp ? 'http_error' : 'unknown');
    const match = String(error?.stack || '').match(/(?:chrome-extension:\/\/[^/]+\/)?((?:src\/|radial\.js|modules-background\.js)[\w./-]*\.?(?:js|mjs)?):(\d+):(\d+)/);
    return {reason, ...(hasHttp?{http:status}:{}), ...(match?{source:match[1]+':'+match[2]+':'+match[3]}:{})};
  };
  const id = () => crypto.randomUUID();
  function mirrorToConsole(module, event, data, operation) {
    const isError = ['error', 'exception', 'submit_error'].includes(event) || data.outcome === 'error';
    const isWarning = ['retry', 'circuit_pause', 'circuit_open', 'save_missing'].includes(event) ||
      ['warning', 'divergente', 'nao_verificada', 'nao_lancada'].includes(data.outcome);
    if (!isError && !isWarning) return;
    const details = { operation, page: location.pathname };
    const packageCounts = ['statementReview','statementUnavailable','submissionDownloadFailures',
      'materialDownloadFailures','preparationFailures','saveFailures'];
    if (typeof data.packageBuildFailed === 'boolean') details.packageBuildFailed = data.packageBuildFailed;
    const verification = ['confirmed', 'divergent', 'unverified', 'gradeConfirmed', 'gradeDivergent', 'gradeUnverified',
      'feedbackConfirmed', 'feedbackDivergent', 'feedbackUnverified', 'previousValue', 'emptyValue', 'differentValue',
      'rowMissing', 'controlMissing', 'inconsistentRead', 'pagesRead', 'validTables', 'durationMs'];
    for (const key of [...packageCounts, ...verification, 'count', 'done', 'total', 'course', 'section', 'activity', 'participantCount', 'http', 'attempt', 'noControl', 'undated']) {
      if (Number.isFinite(data[key])) details[key] = data[key];
    }
    for (const key of ['reason', 'outcome', 'source', 'phase']) {
      if (typeof data[key] === 'string' && /^[\w./:-]{1,179}$/.test(data[key])) details[key] = data[key];
    }
    const summary = ['outcome', 'reason', 'phase', 'course', 'section', 'http', 'activity', 'attempt', 'count', ...verification, 'noControl', 'undated', ...packageCounts, 'packageBuildFailed']
      .filter(key => details[key] !== undefined).map(key => `${key}=${details[key]}`).join(' ');
    console[isError ? 'error' : 'warn'](`[SENAI] ${module} · ${event}${summary ? ' · ' + summary : ''}`, details);
  }
  async function send(module, event, data={}, operation) {
    mirrorToConsole(module, event, data, operation);
    let timer;
    let failure = 'worker_rejected';
    try {
      const result = await Promise.race([
        chrome.runtime.sendMessage({type:'senai:log',module,event,data,operation}),
        new Promise(resolve => { timer = setTimeout(() => resolve(null), 4000); })
      ]);
      if (result?.ok) return true;
      if (result === null) failure = 'timeout';
      else if (result === undefined) failure = 'no_response';
      else if (['invalid_event','storage_failure'].includes(result?.reason)) failure = result.reason;
    } catch (error) {
      const message = String(error?.message || '');
      failure = /context invalidated/i.test(message) ? 'context_invalidated'
        : /receiving end|message (?:port|channel) closed/i.test(message) ? 'channel_closed' : 'transport_error';
    } finally {
      clearTimeout(timer);
    }
    console.warn(`[SENAI] Registro de diagnóstico indisponível: ${module} ${event} · reason=${failure}`);
    return false;
  }
  const log = {id,send,classify};
  globalThis.SenaiLog=log;
  if (typeof document !== 'undefined') {
    addEventListener('error',e=>{if(e.error) void send('runtime','exception',classify(e.error));});
    addEventListener('unhandledrejection',e=>void send('runtime','exception',classify(e.reason)));
  }
})();

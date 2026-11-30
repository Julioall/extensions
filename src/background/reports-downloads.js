/* Independent Reports background service: validates sources, saves XLSX in
 * Downloads/Relatorios Moodle/<course>/ and notifies the originating tab. */
'use strict';
const downloadKey = id => 'modules.report.download.' + id;
const finalState = state => state === 'complete' || state === 'interrupted';

const finishingDownloads = new Map();
let creatingReportsOffscreen;

function finishDownload(id, state) {
  const existing = finishingDownloads.get(id);
  if (existing) return existing;
  const key = downloadKey(id);
  const completion = (async () => {
    const record = (await chrome.storage.session.get(key))[key];
    if (!record) return;
    await chrome.storage.session.remove(key);
    await Promise.allSettled([
      chrome.runtime.sendMessage({target:'modules.reports.offscreen',action:'release',token:record.token}),
      chrome.tabs.sendMessage(record.tabId, {
        source:'modules.reports', action:'download-state', downloadId:id, courseId:record.courseId, state
      }, {frameId:0})
    ]);
  })().finally(() => finishingDownloads.delete(id));
  finishingDownloads.set(id, completion);
  return completion;
}
function safeReportName(value, id) {
  let name = String(value || '').normalize('NFC')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').replace(/[. ]+$/g, '').trim();
  if (!name || /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(name)) name = `Curso ${id}`;
  return name.slice(0, 95).replace(/[. ]+$/g, '');
}
async function ensureReportsOffscreen() {
  if (creatingReportsOffscreen) return creatingReportsOffscreen;
  creatingReportsOffscreen = (async() => {
    const url = chrome.runtime.getURL('src/modules/relatorios/offscreen.html');
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [url]
    });
    if (!contexts.length) await chrome.offscreen.createDocument({
      url: 'src/modules/relatorios/offscreen.html', reasons: ['BLOBS'],
      justification: 'Salvar relatórios XLSX de notas e acesso em subpastas do Downloads.'
    });
  })();
  try { await creatingReportsOffscreen; }
  finally { creatingReportsOffscreen = null; }
}
function validReportSender(sender, msg) {
  try {
    if (!sender?.tab?.id || sender.frameId !== 0 || sender.id !== chrome.runtime.id) return false;
    const u = new URL(sender.url || sender.tab.url);
    if (!['https://ead.fieg.com.br','https://ead.senai.br'].includes(u.origin)) return false;
    if (!['/my/','/my/courses.php','/course/view.php','/course/index.php','/course/search.php',
      '/grade/report/grader/index.php','/user/index.php'].includes(u.pathname)) return false;
    return Number.isSafeInteger(msg.courseId) && msg.courseId > 0 &&
      (!['/course/view.php','/grade/report/grader/index.php','/user/index.php'].includes(u.pathname) ||
        Number(u.searchParams.get('id')) === msg.courseId);
  } catch (_) {return false;}
}
async function saveReport(msg, sender) {
  if (!validReportSender(sender,msg)) throw Error('Solicitação de relatório inválida.');
  if (typeof msg.data !== 'string' || msg.data.length < 120 || msg.data.length > 24*1024*1024 ||
      !/^[a-zA-Z0-9+/=]+$/.test(msg.data)) throw Error('Conteúdo XLSX fora do limite permitido.');
  const name = safeReportName(msg.courseName, msg.courseId);
  const base=typeof msg.fileName === 'string' && /^[a-zA-Z0-9À-ÿ_. -]{1,105}\.xlsx$/i.test(msg.fileName) &&
    !msg.fileName.includes('..') ? msg.fileName : `Relatorio_de_notas_${msg.courseId}.xlsx`;
  const filename = `Relatorios Moodle/${name}/${base}`;
  await ensureReportsOffscreen();
  const output = await chrome.runtime.sendMessage({
    target:'modules.reports.offscreen',action:'create',data:msg.data
  });
  if (!output?.ok || !output.url?.startsWith('blob:chrome-extension://') || !output.token)
    throw Error(output?.error || 'Não foi possível preparar a planilha XLSX.');
  let downloadId;
  try {
    downloadId = await chrome.downloads.download({
      url:output.url, filename, saveAs:false, conflictAction:'uniquify'
    });
    if (!Number.isSafeInteger(downloadId)) throw Error('Chrome não iniciou o download.');
  } catch (error) {
    await chrome.runtime.sendMessage({target:'modules.reports.offscreen',action:'release',token:output.token}).catch(()=>{});
    throw error;
  }
  try {
    await chrome.storage.session.set({
      [downloadKey(downloadId)]: {token:output.token,tabId:sender.tab.id,courseId:msg.courseId}
    });
  } catch (error) {
    console.warn('[SENAI] Acompanhamento do download indisponível:', error);
    return {ok:true,downloadId,trackingUnavailable:true};
  }
  // Um arquivo pequeno pode terminar antes de o vínculo ser gravado.
  const [item] = await chrome.downloads.search({id:downloadId}).catch(() => []);
  if (finalState(item?.state)) {
    await finishDownload(downloadId,item.state).catch(error => console.warn('[SENAI] Finalização do download:',error));
    return {ok:true,downloadId,state:item.state};
  }
  return {ok:true,downloadId};
}
chrome.runtime.onMessage.addListener((message,sender,respond) => {
  if (message?.source !== 'modules.reports' || message.action !== 'save') return false;
  saveReport(message,sender).then(respond).catch(e=>respond({ok:false,error:String(e.message||e)}));
  return true;
});
chrome.downloads.onChanged.addListener(change => {
  const state = change.state?.current;
  if (finalState(state)) {
    void finishDownload(change.id,state).catch(error => console.warn('[SENAI] Finalização do download:',error));
  }
});

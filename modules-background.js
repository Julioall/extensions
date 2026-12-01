import './src/diagnostics/store.js';
/* Catálogo fixo da extensão SENAI.
   Corrections, Dates e Reports permanecem registrados automaticamente.
   Não há popup ou controle individual de módulos. */
import './src/background/downloads.js';
import './src/background/local-ai.js';
import './src/background/dates-controller.js';
import './src/background/reports-downloads.js';
import './src/background/tab-repair.js';
import './src/background/batch-recovery.js';
import './src/background/radar-cache.js';

const STORE = 'modules.catalog.installed';
const CATALOG_FILE = 'catalog.json';
const GROUPS_FILE = 'module-script-groups.json';
const ALLOWED = new Set(['corrections', 'dates', 'reports']);
const OBSOLETE = [
  'mrm-corrections-course', 'mrm-corrections-grading',
  'mrm-dates-course', 'mrm-dates-form',
  'modules-debug-0' // Remove o botão Teste registrado por versões anteriores.
];
let serial = Promise.resolve();
const exclusive = handler => {
  const job = serial.then(handler);
  serial = job.catch(() => {});
  return job;
};

const loadData = async path => {
  const response = await fetch(chrome.runtime.getURL(path));
  if (!response.ok) throw Error('Arquivo da extensão indisponível.');
  return response.json();
};
const catalog = () => loadData(CATALOG_FILE);
const groups = () => loadData(GROUPS_FILE);

async function unregister(ids) {
  if (!ids.length) return;
  const available = await chrome.scripting.getRegisteredContentScripts({ids});
  if (available.length) {
    await chrome.scripting.unregisterContentScripts({ids: available.map(entry => entry.id)});
  }
}
async function ensureRegistered(id, scriptGroups) {
  if (!ALLOWED.has(id)) throw Error('Módulo não reconhecido.');
  const expected = scriptGroups[id];
  if (!Array.isArray(expected) || !expected.length) throw Error('Módulo incompleto: ' + id);
  const current = await chrome.scripting.getRegisteredContentScripts({ids: expected.map(entry => entry.id)});
  const registeredIds = new Set(current.map(entry => entry.id));
  const changed = expected.filter(entry => registeredIds.has(entry.id));
  const missing = expected.filter(entry => !registeredIds.has(entry.id));
  if (changed.length) await chrome.scripting.updateContentScripts(changed);
  if (missing.length) await chrome.scripting.registerContentScripts(missing);
}
async function reconcile() {
  const data = await catalog();
  const scriptGroups = await groups();
  const modules = data.modules;
  if (!Array.isArray(modules) || modules.length !== ALLOWED.size ||
      new Set(modules.map(module => module.id)).size !== ALLOWED.size ||
      modules.some(module => !ALLOWED.has(module.id))) {
    throw Error('Catálogo de módulos inválido.');
  }
  // Remove quaisquer registros antigos, inclusive o painel de testes.
  await unregister(OBSOLETE);
  // Todos os módulos do pacote são obrigatórios e sempre atualizados juntos.
  for (const module of modules) await ensureRegistered(module.id, scriptGroups);
  const next = Object.fromEntries(modules.map(module => [module.id, {version: module.version}]));
  const previous = (await chrome.storage.local.get(STORE))[STORE] || {};
  if (JSON.stringify(previous) !== JSON.stringify(next)) {
    await chrome.storage.local.set({[STORE]: next});
  }
  return {data, scriptGroups};
}
chrome.runtime.onInstalled.addListener(() => void exclusive(reconcile).catch(error => console.error('[Modules]', error)));
chrome.runtime.onStartup.addListener(() => void exclusive(reconcile).catch(error => console.error('[Modules]', error)));
// Sem popup: o botão da extensão abre/fecha o menu na aba Moodle ativa.
// Fora do Moodle não tenta executar scripts em outras páginas.
chrome.action.onClicked.addListener(tab => {
  if (!tab?.id || !/^https:\/\/(?:ead\.senai\.br|ead\.fieg\.com\.br)\//.test(tab.url || '')) return;
  // A atualização não injeta automaticamente novos content scripts em abas antigas.
  // Recupera apenas o menu nessas abas; os módulos carregam sob demanda.
  (async () => {
    try {
      const response = await chrome.tabs.sendMessage(tab.id, {type: 'senai:toggle-radial'});
      if (response?.ok) return;
    } catch (_) { /* Aba ainda não possui o menu radial. */ }
    try {
      await chrome.scripting.insertCSS({target: {tabId: tab.id}, files: ['radial.css']});
      await chrome.scripting.executeScript({target: {tabId: tab.id}, files: ['src/diagnostics/client.js','radial.js']});
      await chrome.tabs.sendMessage(tab.id, {type: 'senai:toggle-radial'});
    } catch (error) {
      console.warn('[SENAI] Não foi possível abrir o menu nessa aba:', error);
    }
  })();
});

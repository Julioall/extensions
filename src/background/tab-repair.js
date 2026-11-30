/* Recuperação sob demanda dos módulos em abas Moodle que já estavam abertas
 * antes da atualização. Não executa nada fora dos dois domínios autorizados. */
'use strict';
const SENAI_HOSTS = new Set(['https://ead.fieg.com.br', 'https://ead.senai.br']);
const SENAI_MODULES = new Set(['corrections', 'dates', 'reports']);
const inflight = new Map();

function matchesPage(pattern, url) {
  // Todos os padrões do catálogo são prefixos HTTPS terminados por '*'.
  return typeof pattern === 'string' && pattern.endsWith('*') &&
    url.startsWith(pattern.slice(0, -1));
}
async function repairModule(message, sender) {
  if (sender.id !== chrome.runtime.id || sender.frameId !== 0 ||
      !sender.tab?.id || !SENAI_MODULES.has(message.group)) {
    throw Error('Origem ou módulo não autorizado.');
  }
  const page = new URL(sender.url || sender.tab.url);
  if (!SENAI_HOSTS.has(page.origin) || page.protocol !== 'https:')
    throw Error('Somente páginas Moodle do SENAI são permitidas.');
  const currentTab = await chrome.tabs.get(sender.tab.id);
  if (!currentTab.url || currentTab.url !== page.href) throw Error('A página mudou; recarregue e tente novamente.');
  const key = `${sender.tab.id}:${page.href}:${message.group}`;
  if (inflight.has(key)) return inflight.get(key);
  const task = (async () => {
    const response = await fetch(chrome.runtime.getURL('module-script-groups.json'));
    if (!response.ok) throw Error('Catálogo de scripts indisponível.');
    const config = await response.json();
    const groups = (config[message.group] || []).filter(item =>
      item.matches?.some(pattern => matchesPage(pattern, page.href)) && !item.allFrames);
    if (!groups.length) throw Error('Esta função não está disponível nesta página.');
    for (const entry of groups) {
      // Não reexecuta scripts que já criaram a interface; evitará ouvintes duplicados.
      const detected = await chrome.scripting.executeScript({
        target: {tabId: sender.tab.id},
        func: group => group === 'dates'
          ? Boolean(document.querySelector('#mod-date-button'))
          : group === 'reports'
            ? Boolean(document.querySelector('#modules-reports-trigger, #modules-audit-trigger'))
            : Boolean(document.querySelector('.imn-root, #senai-verificacao-trigger')),
        args: [message.group]
      });
      if (detected?.[0]?.result) continue;
      if (entry.css?.length) await chrome.scripting.insertCSS({target: {tabId: sender.tab.id}, files: entry.css});
      await chrome.scripting.executeScript({target: {tabId: sender.tab.id}, files: entry.js});
    }
    return {ok: true};
  })();
  inflight.set(key, task);
  try { return await task; }
  finally { inflight.delete(key); }
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== 'senai:repair-module') return false;
  repairModule(message, sender).then(respond).catch(error => respond({ok: false, error: error.message || String(error)}));
  return true;
});

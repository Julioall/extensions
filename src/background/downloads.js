// Service worker: só define o nome/pasta dos ZIPs de pendências baixados pela extensão.
// O nome combinado fica em chrome.storage.session (o worker pode ser suspenso entre o aviso e o download).
'use strict';

const PREFIX = 'imn-pending-';
const TTL_MS = 3 * 60 * 1000;
const FILE_RE = /^imn-pending-([a-z0-9]{12,80})\.(zip|csv|txt)$/i;
const ALLOWED_EXT = /\.(zip|csv|txt)$/i;

function sanitizePath(value) {
  const segments = String(value || '')
    .split('/')
    .map(segment => segment.replace(/[<>:"\\|?*\u0000-\u001F]/g, ' ').replace(/\s+/g, ' ')
      .replace(/^\.+/, '').replace(/[. ]+$/g, '').trim().slice(0, 100))
    .filter(Boolean);
  const filename = segments.pop() || '';
  const ext = (filename.match(/\.(zip|csv|txt)$/i) || [])[0] || '';
  // Restrict folders first; do not slice the entire path and cut off .zip.
  const folders = segments.map(s => s.slice(0, 58));
  const safeFilename = ext ? `${filename.slice(0, Math.max(1, 96 - ext.length)).replace(/[. ]+$/g, '')}${ext}` : filename.slice(0, 96);
  let path = [...folders, safeFilename].filter(Boolean).join('/');
  if (path.length > 460) {
    // Keep the leaf intact. Trim parent names to fit the Chrome download limit.
    const budget = Math.max(6, Math.floor((460 - safeFilename.length - folders.length) / Math.max(1, folders.length)));
    path = [...folders.map(s => s.slice(0, budget)), safeFilename].filter(Boolean).join('/');
  }
  return path;
}

async function purgeExpired() {
  const all = await chrome.storage.session.get(null);
  const stale = Object.entries(all).filter(([k, v]) => k.startsWith(PREFIX) && (!v || Date.now() - v.createdAt > TTL_MS)).map(([k]) => k);
  if (stale.length) await chrome.storage.session.remove(stale);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== 'imn-register-download') return false;
  (async () => {
    try {
      // Só aceita mensagens vindas de páginas da própria extensão (content scripts nos dois ambientes).
      const origin = sender.url ? new URL(sender.url).origin : '';
      if (sender.id !== chrome.runtime.id || !['https://ead.senai.br', 'https://ead.fieg.com.br'].includes(origin)) throw new Error('Origem não autorizada.');
      const token = String(message.token || '').toLowerCase();
      if (!/^[a-z0-9]{12,80}$/.test(token)) throw new Error('Identificador de download inválido.');
      const filename = sanitizePath(message.filename);
      if (!filename || !ALLOWED_EXT.test(filename)) throw new Error('Nome de arquivo inválido (use .zip, .csv ou .txt).');
      await purgeExpired();
      await chrome.storage.session.set({ [PREFIX + token]: { filename, createdAt: Date.now() } });
      sendResponse({ ok: true });
    } catch (error) {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    }
  })();
  return true;
});

chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  const current = String(item.filename || '').split(/[\\/]/).pop() || '';
  const match = current.match(FILE_RE);
  if (!match) return false;
  const key = PREFIX + match[1].toLowerCase();
  chrome.storage.session.get(key).then(data => {
    const entry = data[key];
    if (entry && Date.now() - entry.createdAt <= TTL_MS) {
      chrome.storage.session.remove(key);
      suggest({ filename: entry.filename, conflictAction: 'uniquify' });
    } else {
      suggest();
    }
  }).catch(() => suggest());
  return true; // resposta assíncrona
});

// Migração única: ao atualizar a extensão, remove somente dados e aba criados
// pelo monitor geral descontinuado. Não consulta o Moodle nem abre abas.
chrome.runtime.onInstalled.addListener(() => {
  (async () => {
    const tabKey = 'imn-monitor-tab';
    const keys = [tabKey, 'imn-monitor-state'];
    const saved = await chrome.storage.local.get(keys);
    await chrome.storage.local.remove(keys);
    const oldTabId = saved[tabKey];
    if (!Number.isInteger(oldTabId)) return;
    try {
      const tab = await chrome.tabs.get(oldTabId);
      // Nunca fechar uma aba ativa ou que deixou a página controlada pelo monitor.
      if (!tab.active && /^https:\/\/ead\.fieg\.com\.br\/my\/courses\.php(?:[?#]|$)/.test(tab.url || '')) {
        await chrome.tabs.remove(oldTabId);
      }
    } catch (_) { /* A aba já foi fechada; não há ação necessária. */ }
  })().catch(() => { /* A limpeza é opcional; não afeta a importação. */ });
});

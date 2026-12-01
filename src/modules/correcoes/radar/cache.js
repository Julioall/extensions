// Cache de contagens em sessionStorage (some ao fechar a aba). Guarda só números e datas, nunca dados de alunos.
(function (root) {
  'use strict';
  const PREFIX = 'imn:pending:';
  const DEFAULT_TTL_MS = 15 * 60 * 1000; // "Atualizar" ignora o cache; este prazo só vale para continuar/repetir sem reler tudo
  const NA = -1; // atividade sem controle de avaliação

  function createCache({ storage, now = () => Date.now(), origin = () => globalThis.location?.origin || '', account = () => null } = {}) {
    const area = () => {
      try { return storage || globalThis.sessionStorage; } catch (_) { return null; }
    };
    const initialAccount = account();
    const key = id => /^[1-9]\d*$/.test(initialAccount) && account() === initialAccount
      ? `${PREFIX}${origin()}:${initialAccount}:${id}` : null;
    async function remote(action, id, data) {
      if (!key(id)) return null;
      try {
        const reply = await root.chrome.runtime.sendMessage({ type: 'senai:radar-cache', action, account: initialAccount, id, ...data });
        return key(id) ? reply : null;
      } catch (_) { return null; }
    }

    return {
      get(id, ttlMs = DEFAULT_TTL_MS) {
        try {
          const cacheKey = key(id);
          const raw = cacheKey && area()?.getItem(cacheKey);
          if (!raw) return null;
          const item = JSON.parse(raw);
          if (!Number.isFinite(item.count) || item.count < NA || !Number.isFinite(item.ts) || now() - item.ts > ttlMs) return null;
          return item;
        } catch (_) { return null; }
      },
      set(id, count, ts) {
        try { const cacheKey = key(id); if (cacheKey) area()?.setItem(cacheKey, JSON.stringify({ count, ts })); } catch (_) { /* cache é opcional */ }
      },
      remote,
      clear(ids) {
        for (const id of ids) { try { const cacheKey = key(id); if (cacheKey) area()?.removeItem(cacheKey); } catch (_) { /* ignora */ } }
      }
    };
  }

  root.IMN.cache = { createCache, NA };
})(globalThis);

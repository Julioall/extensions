const ttl = 15 * 60_000;
let database;
function openDatabase() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('senai-radar', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('counts').createIndex('expires', 'expires');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(Error('Cache do radar indisponível.'));
  }).catch(error => { database = undefined; throw error; });
  return database;
}

export async function radarCache(origin, action, id, account, started, count) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('counts', 'readwrite');
    const store = transaction.objectStore('counts');
    const now = Date.now();
    const barrierKey = [origin, id];
    const key = [origin, id, account];
    let result = {};
    transaction.oncomplete = () => resolve(result);
    transaction.onabort = () => reject(transaction.error);
    if (action === 'invalidate') {
      store.put({ at: now + 30_000, expires: now + ttl + 30_000 }, barrierKey);
      return;
    }
    if (action === 'sweep') {
      const expired = store.index('expires').openKeyCursor(IDBKeyRange.upperBound(now));
      expired.onsuccess = () => {
        const cursor = expired.result;
        if (cursor) { store.delete(cursor.primaryKey); cursor.continue(); }
      };
      return;
    }
    const barrier = store.get(barrierKey);
    barrier.onsuccess = () => {
      const invalidatedAt = barrier.result?.at || 0;
      if (action === 'read') {
        const entry = store.get(key);
        entry.onsuccess = () => {
          const row = entry.result;
          result = { invalidatedAt, latestAt: row?.at || 0,
            at: row?.zero && row.expires > now && row.at > invalidatedAt ? row.at : null };
        };
      } else if (started > invalidatedAt && started <= now && started > now - ttl) {
        const previous = store.get(key);
        previous.onsuccess = () => {
          if (started >= (previous.result?.at || 0))
            store.put({ at: started, expires: started + ttl, zero: count === 0 }, key);
        };
      }
    };
  });
}

async function sectionCache(origin, account, { action, id, section, signature, snapshot }) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('counts', action === 'section-read' ? 'readonly' : 'readwrite');
    const store = tx.objectStore('counts');
    const key = ['section', origin, account, String(id), section];
    const request = store.get(key);
    let result = null;
    request.onsuccess = () => {
      const row = request.result;
      const now = Date.now();
      if (action === 'section-read') {
        if (row?.expires > now && row.signature === signature) result = row.snapshot;
      } else if (snapshot === null) {
        store.delete(key);
      } else {
        store.put({ expires: now + 5 * 60_000, signature, snapshot }, key);
      }
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error);
  });
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type !== 'senai:radar-cache' || sender.id !== chrome.runtime.id) return false;
  const origin = sender.origin;
  const { action, id, account, started, count } = message;
  const validId = value => /^[1-9]\d{0,11}$/.test(String(value));
  if (!['https://ead.senai.br', 'https://ead.fieg.com.br'].includes(origin)) return false;
  if (action === 'section-read' || action === 'section-write') {
    const { section, signature, snapshot } = message;
    if (!validId(id) || !validId(account) || typeof section !== 'string' ||
        !/^(?:topic|tile):\d{1,12}$/.test(section) || typeof signature !== 'string' || signature.length > 128) return false;
    if (action === 'section-write' && snapshot !== null && (!Array.isArray(snapshot?.assignments) || snapshot.assignments.length > 500 ||
        !Array.isArray(snapshot.quizzes) || snapshot.quizzes.length > 500 ||
        !snapshot.quizzes.every(validId) || !snapshot.assignments.every(item =>
          validId(item?.assignmentId) && typeof item.name === 'string' && item.name.length <= 500 &&
          ['active', 'future', 'closed', 'unknown'].includes(item.cachedState)))) return false;
    sectionCache(origin, String(account), message).then(reply, () => reply(null));
    return true;
  }
  if (action === 'invalidate') {
    const url = new URL(sender.url);
    const activity = url.searchParams.get('id');
    if (url.pathname !== '/mod/assign/view.php' || !validId(activity)) return false;
    radarCache(origin, action, activity).then(reply, () => reply(null));
    return true;
  }
  if (!['read', 'write', 'sweep'].includes(action) ||
      (action !== 'sweep' && (!validId(id) || !validId(account)))) return false;
  radarCache(origin, action, String(id), String(account), started, count).then(reply, () => reply(null));
  return true;
});

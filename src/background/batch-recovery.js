import { radarCache } from './radar-cache.js';
/* Checkpoints for independent readback after a Moodle tab closes. */
const prefix = 'senai.batch.recovery.';
const expiresAfter = 8 * 60 * 60 * 1000;
const origins = new Set(['https://ead.senai.br', 'https://ead.fieg.com.br']);
const positiveId = value => /^\d{1,12}$/.test(String(value || '')) && Number(value) > 0;
const checkpointId = value => typeof value === 'string' && /^[\da-f-]{36}$/i.test(value);

async function handle(message, sender) {
  const { origin, pathname } = new URL(sender.url);
  if (!origins.has(origin) || !/^\/(?:my\/|course\/)/.test(pathname) || !positiveId(message.account)) {
    throw Error('Conta ou página do Moodle não reconhecida.');
  }
  const scope = prefix + origin + '/' + message.account + '/';
  const storage = chrome.storage.session;
  if (message.action === 'remove') {
    if (!checkpointId(message.id)) throw Error('Identificador de conferência inválido.');
    await storage.remove(scope + message.id);
    return { ok:true };
  }
  if (message.action === 'list') {
    const entries = Object.entries(await storage.get(null)).filter(([key]) => key.startsWith(prefix));
    const cutoff = Date.now() - expiresAfter;
    const expired = entries.filter(([, item]) => !item || item.at < cutoff).map(([key]) => key);
    if (expired.length) await storage.remove(expired);
    return { ok:true, records:entries.filter(([key,item]) => key.startsWith(scope) && item?.at >= cutoff)
      .map(([key,item]) => ({ ...item, id:key.slice(scope.length) })).sort((a,b) => b.at - a.at) };
  }
  if (message.action !== 'save' || !positiveId(message.cmid) || !Array.isArray(message.fields) ||
      !message.fields.length || message.fields.length > 20000) throw Error('Conferência inválida.');
  const fields = message.fields.map(field => {
    if (!positiveId(field?.userId) || !['grade','feedback'].includes(field.field) ||
        typeof field.to !== 'string' || field.to.length > 100000) throw Error('Campo de conferência inválido.');
    return { userId:String(field.userId), field:field.field, to:field.to };
  });
  const id = crypto.randomUUID();
  await radarCache(origin, 'invalidate', String(message.cmid)).catch(() => {});
  await storage.set({ [scope + id]: { at:Date.now(), cmid:Number(message.cmid), fields } });
  return { ok:true, id };
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type !== 'senai:batch-recovery' || sender.id !== chrome.runtime.id ||
      sender.frameId !== 0 || !sender.tab) return false;
  handle(message,sender).then(reply, error => reply({ ok:false, error:error.message }));
  return true;
});

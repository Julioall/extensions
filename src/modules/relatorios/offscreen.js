/* Only constructs temporary blob: URLs; downloads are performed by the master worker. */
(() => {
  'use strict';
  const blobs = new Map();
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || message?.target !== 'modules.reports.offscreen') return false;
    if (message.action === 'release') {
      const entry = blobs.get(message.token);
      if (entry) { clearTimeout(entry.timer); URL.revokeObjectURL(entry.url); blobs.delete(message.token); }
      respond({ ok: true });
      return false;
    }
    if (message.action !== 'create' || typeof message.data !== 'string' ||
        message.data.length > 24 * 1024 * 1024) return false;
    try {
      const bin = atob(message.data);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw Error('Arquivo inválido.');
      const blob = new Blob([bytes], {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
      const url = URL.createObjectURL(blob);
      const token = crypto.randomUUID();
      const timer = setTimeout(() => {
        URL.revokeObjectURL(url);
        blobs.delete(token);
      }, 15 * 60 * 1000);
      blobs.set(token, {url,timer});
      respond({ok:true,url,token});
    } catch (error) { respond({ok:false,error:String(error.message || error)}); }
    return false;
  });
})();

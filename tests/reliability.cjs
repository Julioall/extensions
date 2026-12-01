const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

test('o radar reaproveita seções com índice igual e relê após mudanças ou atualização completa', async () => {
  const origin = 'https://ead.senai.br';
  const href = origin + '/course/view.php?id=1';
  const sectionUrl = href + '&section=2';
  const IMN = {
    governor: {}, cache: { NA: -1 },
    scope: {
      activityState: (activity) => activity.cachedState || 'active',
      selectAssignments: activities => ({ active: activities, excluded: {} })
    }
  };
  vm.runInNewContext(source('src/modules/correcoes/radar/scanner.js'), {
    IMN, performance, URL, TextEncoder, crypto: require('node:crypto').webcrypto
  });
  const page = { querySelector: () => true, querySelectorAll: () => [] };
  let index = 'Introdução';
  let sectionAssignments = [{ assignmentId: '8', name: 'Entrega', href: origin + '/mod/assign/view.php?id=8' }];
  let sectionReads = 0;
  let stored;
  const scanner = IMN.scanner.createScanner({
    governor: { run: task => task() },
    cache: { set() {}, remote: async (action, id, data) => {
      if (action === 'section-write') stored = data;
      if (action === 'section-read' && stored?.signature === data.signature) return stored.snapshot;
    } },
    fetchDoc: async url => {
      if (url === sectionUrl) sectionReads++;
      return { doc: page, finalUrl: url };
    },
    pages: {
      collectAssignments: (_, url) => url === sectionUrl ? sectionAssignments : [],
      collectAssessmentSections: () => [{ href: sectionUrl, number: 2, names: [index], preferred: true }],
      parsePendingInfo: () => ({ kind: 'count', count: 1 })
    }
  });
  const course = { courseId: '1', href };
  const scan = options => { scanner.resetBudget(); return scanner.scanCourse(course, undefined, options); };
  await scan();
  assert.equal(sectionReads, 1);
  assert.equal((await scan()).assignments[0].name, 'Entrega');
  assert.equal(sectionReads, 1);
  index = 'Unidade renomeada';
  sectionAssignments = [{ ...sectionAssignments[0], name: 'Entrega renomeada' }];
  assert.equal((await scan()).assignments[0].name, 'Entrega renomeada');
  assert.equal(sectionReads, 2);
  sectionAssignments = [];
  assert.equal((await scan({ force: true })).assignments.length, 0);
  assert.equal(sectionReads, 3);
});

test('busca geral reaproveita 80 zeros e atualização completa consulta as 100 atividades', async () => {
  const IMN = { governor: {}, cache: { NA: -1 } };
  vm.runInNewContext(source('src/modules/correcoes/radar/scanner.js'), { IMN, performance });
  const records = new Map();
  const cache = { set() {}, clear() {}, remote: async (action, id, data) => {
    if (action === 'read') return { at: records.get(id) };
    if (action === 'write' && data.count === 0) records.set(id, data.started);
  } };
  let calls = 0;
  const scanner = IMN.scanner.createScanner({
    governor: { run: task => task() }, cache,
    fetchDoc: async id => { calls++; return { doc: id }; },
    pages: { parsePendingInfo: id => ({ kind: 'count', count: id < 80 ? 0 : 1 }) }
  });
  const activities = Array.from({ length: 100 }, (_, id) => ({ assignmentId: id, href: id }));
  await scanner.scanAssignments(activities);
  assert.equal(calls, 100);
  scanner.resetBudget();
  await scanner.scanAssignments(activities);
  assert.equal(calls, 120);
  assert.equal(scanner.metrics.cacheHits, 80);
  scanner.resetBudget();
  await scanner.scanAssignments(activities, undefined, { force: true });
  assert.equal(calls, 220);
});
const vm = require('node:vm');

const source = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const noListeners = { addListener() {} };
const origin = 'https://ead.senai.br';

test('a conferência de datas exige um campo explicitamente desativado', () => {
  const ctx = vm.createContext({ chrome: {
    runtime: { onMessage: noListeners },
    tabs: { onRemoved: noListeners },
    alarms: { onAlarm: noListeners }
  } });
  vm.runInContext(source('src/background/dates-controller.js'), ctx);
  const match = vm.runInContext('matchFields', ctx);
  const task = { cmid: 1, ops: { duedate: { mode: 'disable' } } };
  assert.equal(match({ moduleId: 1, dates: {} }, task), false);
  assert.equal(match({ moduleId: 1, dates: { duedate: {} } }, task), false);
  assert.equal(match({ moduleId: 1, dates: { duedate: { enabled: false } } }, task), true);
});

test('a falha ao acionar o envio de datas chega ao controlador imediatamente', () => {
  let listener;
  let onSubmit;
  let behavior;
  const checkbox = { checked: true, dispatchEvent() {} };
  const submit = {};
  const form = {
    action: origin + '/course/modedit.php',
    querySelector(selector) {
      if (selector.includes('update')) return { value: '1' };
      if (selector.includes('sesskey')) return {};
      if (selector.includes('duedate[enabled]')) return checkbox;
      if (selector === '#id_submitbutton2') return submit;
      return null;
    },
    checkValidity: () => true,
    addEventListener(type, cb) { onSubmit = cb; },
    removeEventListener() { onSubmit = null; },
    requestSubmit() { behavior(); }
  };
  const ctx = vm.createContext({
    URL, Event, location: new URL(form.action + '?update=1'),
    document: { forms: [form], querySelectorAll: () => [] },
    chrome: { runtime: {
      onMessage: { addListener(cb) { listener = cb; } },
      sendMessage: async () => {}
    } }
  });
  vm.runInContext(source('src/modules/datas/form.js'), ctx);
  const fill = () => {
    let result;
    listener({ type: 'MOD_DATE_FILL', task: {
      cmid: 1, type: 'assign', ops: { duedate: { mode: 'disable' } }
    } }, {}, value => { result = value; });
    return result;
  };
  behavior = () => { throw Error('botão inválido'); };
  assert.match(fill().reason, /Falha ao solicitar salvamento/);
  behavior = () => {};
  assert.equal(fill().ok, false);
  behavior = () => onSubmit();
  assert.equal(fill().ok, true);
});

test('downloads rápidos e downloads concluídos depois de reiniciar o worker', async () => {
  const storage = {};
  const notifications = [];
  let listener;
  let changed;
  let state = 'complete';
  let id = 1;
  const boot = () => {
    const chrome = {
      runtime: {
        id: 'extension', getURL: p => 'chrome-extension://extension/' + p,
        getContexts: async () => [{}],
        sendMessage: async () => ({ ok: true, url: 'blob:chrome-extension://extension/1', token: 'token' }),
        onMessage: { addListener(cb) { listener = cb; } }
      },
      tabs: { sendMessage: async (tab, message) => notifications.push({ tab, message }) },
      storage: { session: {
        get: async key => ({ [key]: storage[key] }),
        set: async values => Object.assign(storage, values),
        remove: async key => { delete storage[key]; }
      } },
      downloads: {
        download: async () => id,
        search: async () => [{ id, state }],
        onChanged: { addListener(cb) { changed = cb; } }
      }
    };
    vm.runInNewContext(source('src/background/reports-downloads.js'), { chrome, URL, console });
  };
  const save = () => new Promise(resolve => listener({
    source: 'modules.reports', action: 'save', courseId: 1, data: 'A'.repeat(120)
  }, { id: 'extension', tab: { id: 8 }, frameId: 0, url: origin + '/course/view.php?id=1' }, resolve));

  boot();
  assert.equal((await save()).state, 'complete');
  assert.equal(Object.keys(storage).length, 0);
  state = 'in_progress';
  id++;
  assert.equal((await save()).downloadId, id);
  boot();
  changed({ id, state: { current: 'interrupted' } });
  await new Promise(setImmediate);
  assert.equal(Object.keys(storage).length, 0);
  assert.equal(notifications.length, 2);
  assert.equal(notifications[1].tab, 8);
  assert.equal(notifications[1].message.state, 'interrupted');
});

test('a auditoria marca paginação contraditória e registros repetidos como incompletos', async () => {
  const pages = [];
  const window = { ModulesParticipants: { read: doc => doc } };
  window.top = window;
  const ctx = vm.createContext({
    window, URL, AbortController, location: new URL(origin),
    setTimeout: (fn, delay) => delay === 180 ? setImmediate(fn) : setTimeout(fn, delay),
    clearTimeout,
    fetch: async url => ({ ok: true, url, text: async () => '' }),
    DOMParser: class { parseFromString() { return pages.shift(); } },
    document: { createElement: () => ({ style: {}, setAttribute() {}, addEventListener() {} }), body: { append() {} } }
  });
  const audit = source('src/modules/relatorios/audit.js').replace(
    'window.ModulesAudit.open=createPanel;', 'window.ModulesAudit.participants=participants;'
  );
  vm.runInContext(audit, ctx);
  const page = (ids, total, next) => ({
    rows: ids.map(id => ({ id })), total,
    querySelector: () => null,
    querySelectorAll: () => next ? [{ getAttribute: () => '/user/index.php?id=1&page=1' }] : []
  });
  const run = doc => window.ModulesAudit.participants(1, 'UC', 'Turma', doc);
  assert.equal((await run(page([1], 1, true))).failed, true);
  pages.push(page([1], null, false));
  assert.equal((await run(page([1], null, true))).failed, true);
  assert.equal((await run(page([], 0, false))).failed, false);
});

test('checkpoints persistem após fechar uma aba e ficam separados por ambiente e conta', async () => {
  const { randomUUID } = require('node:crypto');
  const records = {};
  let listener;
  const sender = { id:'extension',frameId:0,tab:{id:1},url:origin+'/course/view.php?id=201' };
  const boot = () => vm.runInNewContext(source('src/background/batch-recovery.js').replace(/^import .*;\r?\n/, ''), {
    URL, crypto:{randomUUID}, radarCache: async () => {},
    chrome:{
      runtime:{ id:'extension',onMessage:{ addListener(cb){ listener=cb; } } },
      storage:{ session:{
        get:async()=>({ ...records }),
        set:async values=>Object.assign(records,values),
        remove:async keys=>{ for (const key of [].concat(keys)) delete records[key]; }
      } }
    }
  });
  const request = (action, params, from = sender) => new Promise(resolve => listener({
    type:'senai:batch-recovery',action,account:'20',...params
  },from,resolve));
  boot();
  const saved = await request('save',{ cmid:401,fields:[{userId:'501',field:'grade',to:'80',name:'omitir'}] });
  assert.equal(saved.ok,true);
  boot();
  const newTab = { ...sender, tab:{id:2} };
  const { records: pending } = await request('list',{},newTab);
  assert.equal(pending.length,1);
  assert.equal(pending[0].id,saved.id);
  assert.equal(pending[0].fields[0].to,'80');
  assert.equal(pending[0].fields[0].name,undefined);
  assert.equal((await request('list',{account:'21'},newTab)).records.length,0);
  assert.equal((await request('list',{}, {...newTab,url:'https://ead.fieg.com.br/my/'})).records.length,0);
  assert.equal((await request('remove',{id:saved.id},newTab)).ok,true);
  assert.equal((await request('list',{},newTab)).records.length,0);
});

test('diagnóstico copia o estado e diferencia canal fechado de cancelamento ao sair', async () => {
  const output = [];
  let messaging = async () => ({ok:true});
  const ctx = vm.createContext({
    setTimeout,clearTimeout, location:{pathname:'/course/view.php'},
    chrome:{runtime:{sendMessage:async msg=>messaging(msg)}},
    console:{warn:msg=>output.push(msg),error:msg=>output.push(msg)}, IMN:{}
  });
  vm.runInContext(source('src/diagnostics/client.js'),ctx);
  vm.runInContext(source('src/modules/correcoes/radar/governor.js'),ctx);
  const { SenaiLog } = ctx;
  await SenaiLog.send('scan','finish',{outcome:'warning',reason:'scan_partial',count:94});
  assert.match(output[0],/outcome=warning reason=scan_partial count=94/);
  await SenaiLog.send('download','finish',{outcome:'warning',statementReview:2,submissionDownloadFailures:1,materialDownloadFailures:0});
  assert.match(output.at(-1),/statementReview=2.*submissionDownloadFailures=1.*materialDownloadFailures=0/);
  messaging = async () => { throw Error('The message port closed before a response was received.'); };
  assert.equal(await SenaiLog.send('download','start'),false);
  assert.match(output.at(-1),/reason=channel_closed/);
  const before = output.length;
  ctx.IMN.governor.createGovernor().cancel({pageLeaving:true});
  await new Promise(setImmediate);
  assert.equal(output.length,before);
});

test('o pacote usa caminhos curtos e o manifesto aponta para os nomes finais', async () => {
  const ctx = vm.createContext({ Blob, TextEncoder, IMN:{} });
  for (const file of [
    'src/core/text.js','src/core/batch.js','src/core/zip-writer.js',
    'src/modules/correcoes/radar/downloads.js','src/modules/correcoes/packages/package-service.js'
  ]) vm.runInContext(source(file),ctx);
  let manifest;
  ctx.IMN.batch = {
    buildManifestCsv(rows){ manifest = rows[0]; return 'manifesto'; },
    LEIAME_TEXT:'teste', BATCH_PROMPT:ctx.IMN.batch.BATCH_PROMPT
  };
  ctx.IMN.enunciados = { collectForAssignment:async()=>({
    status:'extraido',warnings:[],audit:'teste',
    files:['Material','material'].map(stem=>({role:'enunciado',filename:stem+' Á'.repeat(140)+'.docx',data:new Blob(['teste'])}))
  }) };
  ctx.IMN.downloads.requestArchive = async()=>new Blob(['PK']);
  const long = 'Atividade longa '.repeat(20);
  const built = await ctx.IMN.packages.build([{
    courseId:'201',courseName:long,assignmentId:'401',name:'Recuperação '+long,
    assignment:{},folders:[long,long,long],userIds:['501'],students:[{userId:'501',name:'Estudante A'}]
  }],{ deps:{downloads:ctx.IMN.downloads},origin });
  assert.ok(built.blob,built.error);
  const zip = Buffer.from(await built.blob.arrayBuffer());
  const packageText = zip.toString('utf8');
  assert.match(packageText, /47,04 vira 47 e 47,50 vira 48/);
  assert.doesNotMatch(packageText, /até duas casas decimais/);
  const eocd = zip.length-22;
  const names = [];
  let offset = zip.readUInt32LE(eocd+16);
  for (let index=0; index<zip.readUInt16LE(eocd+10); index++) {
    assert.equal(zip.readUInt32LE(offset),0x02014b50);
    const length = zip.readUInt16LE(offset+28);
    names.push(zip.toString('utf8',offset+46,offset+46+length));
    offset += 46+length;
  }
  assert.ok(names.every(name=>name.length<=145));
  assert.equal(new Set(names.map(name=>name.toLowerCase())).size,names.length);
  for (const name of manifest.statementFiles.split(' | ')) {
    assert.ok(names.includes(name));
    assert.ok(name.endsWith('.docx'));
  }
  assert.ok(names.includes(manifest.contextFile));

  ctx.IMN.enunciados.collectForAssignment = async () => ({
    status:'revisao_necessaria',warnings:['revisar','material indisponível'],audit:'teste',
    files:[],materialDownloadFailures:1
  });
  ctx.IMN.downloads.requestArchive = async item => {
    if (item.assignmentId === '402') throw Error('Falha ao baixar envios');
    return new Blob(['PK']);
  };
  const activity = { courseId:'201',courseName:'UC',name:'Atividade',
    assignment:{},userIds:['501'],students:[] };
  const partial = await ctx.IMN.packages.build([
    {...activity,assignmentId:'401'}, {...activity,assignmentId:'402'}
  ],{deps:{downloads:ctx.IMN.downloads},origin,initialErrors:['preparo incompleto']});
  assert.ok(partial.blob);
  for (const key of ['statementReview','submissionDownloadFailures','materialDownloadFailures','preparationFailures']) {
    assert.equal(partial.summary[key],1,key);
  }
  assert.equal(partial.summary.statementUnavailable,0);
});

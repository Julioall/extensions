const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const test = require('node:test');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const candidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium', '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
].filter(Boolean);
const browser = candidates.find(file => fs.existsSync(file));

test('compatibilidade com os HTMLs Moodle FIEG e DN', { skip: !browser && 'Chrome/Chromium indisponível' }, async () => {
  const scripts = [
    'src/core/namespace.js','src/core/text.js','src/core/grade.js','src/core/match.js','src/core/plan.js',
    'src/modules/correcoes/moodle-grading.js','src/modules/correcoes/radar/moodle-pages.js',
    'src/core/limits.js','src/core/batch.js','src/ui/dom.js','src/ui/icons.js','src/ui/dialog.js',
    'src/modules/correcoes/batch/loader.js','src/modules/correcoes/batch/batch-ui.js',
    'src/modules/correcoes/batch/reconcile.js','src/shared/dashboard-scope.js',
    'src/modules/relatorios/xlsx-report.js','src/modules/relatorios/selection.js'
  ].map(read).join('\n');
  const checks = read('tests/moodle-browser-checks.js');
  const file = path.join(os.tmpdir(),'senai-compat-' + randomUUID() + '.html');
  const html = '<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'">' +
    '<body>' + read('tests/fixtures/moodle.html') + '<script>(()=>{\n' +
    'const location = { origin: "https://ead.fieg.com.br", pathname: "/my/courses.php", href: "https://ead.fieg.com.br/my/courses.php" };\n' +
    scripts + '\n' + checks + '\n})();</script></body>';
  fs.writeFileSync(file,html);
  try {
    const flags = ['--headless','--disable-gpu','--disable-background-networking','--virtual-time-budget=3000','--dump-dom'];
    if (process.getuid?.() === 0) flags.push('--no-sandbox');
    const { stdout } = await promisify(execFile)(browser,[...flags,pathToFileURL(file).href],{timeout:30000});
    const result = stdout.match(/<pre id="test-result">([^<]*)<\/pre>/)?.[1];
    assert.equal(result,'PASS',result || 'O Chrome não retornou o resultado dos seletores.');
  } finally { fs.unlinkSync(file); }
});

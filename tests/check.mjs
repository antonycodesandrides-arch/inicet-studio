import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
let failures = 0;

function checkHtml(relPath) {
  const htmlPath = path.join(root, relPath);
  const html = fs.readFileSync(htmlPath, 'utf8');
  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match;
  let checked = 0;
  while ((match = scriptRe.exec(html)) !== null) {
    const attrs = match[1] || '';
    const body = match[2] || '';
    if (/\bsrc\s*=/.test(attrs) || !body.trim()) continue;
    if (/type\s*=\s*["']application\/json["']/i.test(attrs)) {
      JSON.parse(body);
      continue;
    }
    const tmp = path.join(os.tmpdir(), `inicet-check-${process.pid}-${relPath.replace(/\W/g, '_')}-${checked}.js`);
    fs.writeFileSync(tmp, body, 'utf8');
    try {
      execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' });
    } catch (err) {
      console.error(`FAIL (${relPath}): inline script #${checked + 1} syntax error:\n${err.stderr?.toString() || err.message}`);
      failures++;
    } finally {
      fs.unlinkSync(tmp);
    }
    checked++;
  }
  const stripped = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
  const ids = [...stripped.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  const counts = new Map();
  for (const id of ids) counts.set(id, (counts.get(id) || 0) + 1);
  const dupes = [...counts.entries()].filter(([, n]) => n > 1);
  if (dupes.length > 0) {
    console.error(`FAIL (${relPath}): duplicate HTML IDs:`, dupes);
    failures++;
  } else {
    console.log(`PASS (${relPath}): ${checked} inline JS scripts valid, ${ids.length} HTML IDs unique`);
  }
}

// 1. Validate extracted causal JSON & loader
const data = JSON.parse(fs.readFileSync(path.join(root, 'data', 'v184-causal-data.json'), 'utf8'));
for (const key of ['functions', 'calls', 'state', 'contracts', 'parsers', 'provenance']) {
  if (!Array.isArray(data[key])) {
    console.error(`FAIL: data/v184-causal-data.json missing array "${key}"`);
    failures++;
  }
}
console.log(`PASS: data/v184-causal-data.json valid (${data.functions.length} functions, ${data.contracts.length} contracts)`);
execFileSync(process.execPath, ['--check', path.join(root, 'data', 'v184-causal-data.js')], { stdio: 'inherit' });

// 2. Validate PWA assets, vendored pdf.js, and src/*.js modules
JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
execFileSync(process.execPath, ['--check', path.join(root, 'sw.js')], { stdio: 'inherit' });
for (const rel of ['vendor/pdfjs/pdf.min.js', 'vendor/pdfjs/pdf.worker.min.js', 'src/storage.js', 'src/reader.js', 'src/fsrs-planner.js', 'src/pipeline-pig.js']) {
  const full = path.join(root, rel);
  if (!fs.existsSync(full)) {
    console.error(`FAIL: missing required file ${rel}`);
    failures++;
  } else if (rel.endsWith('.js')) {
    execFileSync(process.execPath, ['--check', full], { stdio: 'inherit' });
  }
}
console.log('PASS: PWA manifest, sw.js, vendored pdf.js, and src/*.js modules valid');

// 3. Unit checks for src/reader.js PDF Retirement logic & src/fsrs-planner.js Exam Ramp
const sandbox = { window: {}, localStorage: { getItem: () => '1', setItem: () => {} }, document: { getElementById: () => null, querySelectorAll: () => [] }, Date, Math, Array, Object, Map, Set, Number, String, JSON };
sandbox.window = sandbox;
vm.runInNewContext(fs.readFileSync(path.join(root, 'src/reader.js'), 'utf8'), sandbox);
vm.runInNewContext(fs.readFileSync(path.join(root, 'src/fsrs-planner.js'), 'utf8'), sandbox);

const statusRows = sandbox.INICET_READER.getSourcesStatus({
  sources: [
    { sourceId: 'S1', sourceName: 'Full.pdf', pageCoverageComplete: true, pageCount: 10 },
    { sourceId: 'S2', sourceName: 'Conflict.pdf', pageCoverageComplete: true, pageCount: 5 },
    { sourceId: 'S3', sourceName: 'Incomplete.pdf', pageCoverageComplete: false, pageCount: 8 }
  ],
  facts: [{ sourceId: 'S1' }, { sourceId: 'S1' }],
  reviewQueue: [{ sourceId: 'S2', status: 'PENDING' }]
});
if (statusRows[0].retired !== true || statusRows[1].retired !== false || statusRows[2].retired !== false) {
  console.error('FAIL: PDF retirement status logic mismatch', statusRows);
  failures++;
} else {
  console.log('PASS: PDF retirement status unit test passed');
}

const r90 = sandbox.INICET_FSRS_PLANNER.getEffectiveRetention(120);
const r60 = sandbox.INICET_FSRS_PLANNER.getEffectiveRetention(45);
const r30 = sandbox.INICET_FSRS_PLANNER.getEffectiveRetention(15);
if (r90 !== 0.88 || r60 !== 0.92 || r30 !== 0.95) {
  console.error('FAIL: Exam retention ramp mismatch', { r90, r60, r30 });
  failures++;
} else {
  console.log('PASS: Exam retention ramp unit test passed (0.88 -> 0.92 -> 0.95)');
}


// Smart Pig pipeline integrity unit check
const pigSandbox = { window: {}, localStorage: { length: 0, key: () => null, getItem: () => null }, INICET_V1650: { fsrs: { applyReview: () => {} } }, Date, Math, Array, Object, Map, Set, Number, String, JSON };
pigSandbox.window = pigSandbox;
vm.runInNewContext(fs.readFileSync(path.join(root, 'src/pipeline-pig.js'), 'utf8'), pigSandbox);
const kp = pigSandbox.INICET_PIG.checkKnowledgePipeline({ sources: [{ sourceId: 'S1', pageCoverageComplete: true }], facts: [{ id: 'F1' }], reviewQueue: [] }, []);
const fp = pigSandbox.INICET_PIG.checkFsrsPipeline([{ fsrs: { stability: 2.3, difficulty: 4.5, due: '2027-01-01T00:00:00.000Z' }, pieces: [] }]);
const fpBad = pigSandbox.INICET_PIG.checkFsrsPipeline([{ fsrs: { stability: -1, difficulty: 99, due: 'bad' }, pieces: [] }]);
if (kp.status !== 'PASS' || fp.status !== 'PASS' || fpBad.status !== 'FAIL') {
  console.error('FAIL: Smart Pig unit checks failed', { kp, fp, fpBad });
  failures++;
} else {
  console.log('PASS: Smart Pig pipeline integrity unit tests passed');
}

// 4. Validate both index.html and debug.html
checkHtml('index.html');
checkHtml('debug.html');

if (failures > 0) process.exit(1);
console.log('\nAll repository checks passed.');

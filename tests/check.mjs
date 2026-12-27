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
for (const rel of ['vendor/pdfjs/pdf.min.js', 'vendor/pdfjs/pdf.worker.min.js', 'src/storage.js', 'src/reader.js', 'src/fsrs-planner.js', 'src/pipeline-pig.js', 'src/settings-clock.js', 'src/prompts-manifest.js']) {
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

const dupRes = pigSandbox.INICET_PIG.checkPuzzleDuplicates([
  { id: 'P1', subject: 'Med', topic: 'Neuro', subtopic: 'SAH', pieces: [
    { id: 'a', cue: 'MC aneurysm', fact: 'ACom berry aneurysm ruptures most commonly in subarachnoid hemorrhage.' },
    { id: 'b', cue: 'Exact copy', fact: 'ACom berry aneurysm ruptures most commonly in subarachnoid hemorrhage.' },
    { id: 'c', cue: 'Overlap', fact: 'ACom berry aneurysm ruptures in subarachnoid hemorrhage with thunderclap headache.' },
    { id: 'd', cue: 'MC aneurysm', fact: 'PCom aneurysm causes third nerve palsy with blown pupil.' },
    { id: 'e', cue: 'Unique', fact: 'Normal pressure hydrocephalus presents with wet wobbly wacky triad.' }
  ]}
], { scope: 'active', activePuzzleId: 'P1' });
if (dupRes.exact !== 1 || dupRes.overlaps < 1 || dupRes.cueCollisions < 1) {
  console.error('FAIL: Puzzle duplicate checker unit test failed', dupRes);
  failures++;
} else {
  console.log(`PASS: Puzzle duplicate/overlap scanner unit test passed (exact=${dupRes.exact}, overlaps=${dupRes.overlaps}, sameCue=${dupRes.cueCollisions})`);
}

// 4. Strict Button Route & Cross-Pipeline Contract Matrix check
{
  const idxHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const modSrc = ['src/storage.js', 'src/reader.js', 'src/fsrs-planner.js', 'src/pipeline-pig.js', 'src/settings-clock.js', 'src/prompts-manifest.js']
    .map((f) => fs.readFileSync(path.join(root, f), 'utf8'))
    .join('\n');
  const allCode = idxHtml + '\n' + modSrc;
  const contractErrs = [];

  // 4a. No visible button routes to hidden/removed pdf or transcript tabs
  for (const m of idxHtml.matchAll(/<button\b([^>]*)>/g)) {
    const attrs = m[1];
    const hidden = /style="[^"]*display\s*:\s*none/.test(attrs);
    const onclick = (attrs.match(/onclick="([^"]*)"/) || [])[1] || '';
    if (!hidden && /switchStudioTab\(['"](pdf|transcript)['"]\)/.test(onclick)) {
      contractErrs.push(`Visible button routes to removed tab: ${onclick}`);
    }
  }

  // 4b. switchStudioTab remaps legacy pdf/transcript tabs & keeps drawer hidden
  if (!idxHtml.includes("if (tab === 'pdf') tab = 'knowledge';") || !idxHtml.includes("if (tab === 'transcript') tab = 'recall';")) {
    contractErrs.push('switchStudioTab missing legacy pdf/transcript remap');
  }

  // 4c. startNextConductorBlock never routes to removed 'transcript' tab & uses 40/35/25 Patch/Recall/FSRS
  const snbMatch = idxHtml.match(/function startNextConductorBlock\(\)\s*\{([\s\S]*?)\n\s*\}\n\s*function runDeltaAndIbqSelfTests/);
  if (!snbMatch) {
    contractErrs.push('startNextConductorBlock function boundary not found');
  } else {
    const body = snbMatch[1];
    if (body.includes("'transcript'")) contractErrs.push("startNextConductorBlock still references removed 'transcript' tab");
    if (!body.includes('switchStudioTab(nextTab)')) contractErrs.push('startNextConductorBlock must route via switchStudioTab(nextTab)');
    if (body.includes("display = activeStudioTab === 'recall' ? 'block'")) contractErrs.push('startNextConductorBlock still re-shows removed drawer-edge-handle');
  }

  // 4d. recordBlindRecall routes to Step 4 (goToStep(3))
  const rbrMatch = idxHtml.match(/function recordBlindRecall\(\)\s*\{([\s\S]*?)\n\s*\}/);
  if (!rbrMatch || !rbrMatch[1].includes('goToStep(3)')) {
    contractErrs.push('recordBlindRecall must route to goToStep(3) (4. Recall)');
  }

  // 4e. INICET_STORAGE exports cover every INICET_STORAGE.* call
  const storageCode = fs.readFileSync(path.join(root, 'src/storage.js'), 'utf8');
  const exportBlock = storageCode.match(/root\.INICET_STORAGE = Object\.freeze\(\{([\s\S]*?)\}\);/);
  const exported = new Set([...(exportBlock ? exportBlock[1].matchAll(/\b([a-zA-Z_][a-zA-Z0-9_]*)\b/g) : [])].map((x) => x[1]));
  const called = [...new Set([...allCode.matchAll(/INICET_STORAGE\??\.([a-zA-Z_][a-zA-Z0-9_]*)/g)].map((x) => x[1]))];
  const missingStorage = called.filter((c) => !exported.has(c));
  if (missingStorage.length) contractErrs.push(`Missing INICET_STORAGE exports: ${missingStorage.join(', ')}`);

  // 4f. PWC-KB-IMPORT required fields present in v11CommitImport stage call
  const stageLine = idxHtml.match(/api\.stage\('PWC-KB-IMPORT',[^\n]+/);
  if (!stageLine || !['sourceId', 'sourceHash', 'validatedImport', 'validationReportId'].every((k) => stageLine[0].includes(k))) {
    contractErrs.push('PWC-KB-IMPORT stage payload missing required contract fields');
  }

  // 4g. Recall grade enum aligned across index.html, fsrs-planner, reader, and pipeline-pig
  if (!['missed', 'partial', 'matched'].every((v) => idxHtml.includes(`value="${v}"`))) {
    contractErrs.push('Self-compare recall grade options missing missed/partial/matched');
  }

  // 4h. Phase 0 / Phase 1 safety & data-integrity invariants
  const expBkMatch = idxHtml.match(/async function exportUnifiedBackup\(\)[\s\S]*?\n  \}\n\n  async function importUnifiedBackup/);
  if (!expBkMatch) {
    contractErrs.push('exportUnifiedBackup function boundary not found');
  } else {
    const body = expBkMatch[0];
    if (!body.includes('inicet_voice_puzzle_studio_v2') || !body.includes('audio_clips')) contractErrs.push('exportUnifiedBackup must read inicet_voice_puzzle_studio_v2 / audio_clips');
    if (body.includes('audioBlobs\'')) contractErrs.push('exportUnifiedBackup still references nonexistent audioBlobs store');
    if (!body.includes("toLowerCase().startsWith('inicet_')")) contractErrs.push('exportUnifiedBackup must include both inicet_ and INICET_ keys');
    if (!body.includes('delete cfgObj.geminiKey') || !body.includes('delete cfgObj.groqKey')) contractErrs.push('exportUnifiedBackup must redact geminiKey and groqKey');
  }
  const impBkMatch = idxHtml.match(/async function importUnifiedBackup\(event\)[\s\S]*?\n  \}\n\n  if \('serviceWorker'/);
  if (!impBkMatch || !impBkMatch[0].includes('root.confirm(') || !impBkMatch[0].includes('inicet_pre_restore_safety_v1') || !impBkMatch[0].includes('INICET_PreRestore_Safety_')) {
    contractErrs.push('importUnifiedBackup must confirm(), record pre-restore safety snapshot, and auto-download safety JSON');
  }
  if (idxHtml.includes('V8_IMPORTED_MANIFEST_KEY')) {
    contractErrs.push('Undefined V8_IMPORTED_MANIFEST_KEY still present');
  }
  if (!idxHtml.includes('localStorage.removeItem(LS_IMAGE_MANIFEST_KEY)')) {
    contractErrs.push('clearImportedManifest must remove LS_IMAGE_MANIFEST_KEY');
  }
  if (!idxHtml.includes("IMAGE_MIME_NOT_ALLOWED") || !idxHtml.includes("['image/png','image/jpeg','image/webp']")) {
    contractErrs.push('Image MIME allowlist missing from validateImageStage/saveImageBlob');
  }
  if (!idxHtml.includes('v1650FsrsLocalDay') || !idxHtml.includes('sameDayDeduped')) {
    contractErrs.push('Same-day FSRS inflation guard missing from v1650FsrsApplyReview');
  }
  const delBlobMatch = idxHtml.match(/async function deleteBlobsFromIDB\([\s\S]*?\n    \}/);
  if (!delBlobMatch || !delBlobMatch[0].includes('INICET_IMAGE_VAULT_DB') || !delBlobMatch[0].includes('imageBlobs')) {
    contractErrs.push('deleteBlobsFromIDB must route image blobs to INICET_IMAGE_VAULT_DB.imageBlobs');
  }
  if (!idxHtml.includes('window.INICET_V1820 = Object.freeze') && !idxHtml.includes('root.INICET_V1820 = Object.freeze')) {
    contractErrs.push('INICET_V1820 runtime missing');
  }
  if (!idxHtml.includes('pendingOccurrences') || !idxHtml.includes("conflictStatus:'GENUINE_CONTRADICTION'") || !idxHtml.includes('v11ClinicalSig')) {
    contractErrs.push('Phase 2 reconciliation fixes (pendingOccurrences / CONFIRM_CONFLICT / v11ClinicalSig) missing');
  }
  // 4i. Phase 3 Vault CRUD, cross-PDF scoping, untangled audio DB, and mobile layout invariants
  if (!idxHtml.includes('async function replaceVaultImageBlob(') || !idxHtml.includes('promptReplaceVaultImage(')) {
    contractErrs.push('replaceVaultImageBlob / Replace UI button missing');
  }
  if (/saveBlob\('tagged_images_fallback_v1'|loadBlob\('tagged_images_fallback_v1'/.test(idxHtml)) {
    contractErrs.push('tagged_images_fallback_v1 must not be stored inside audio_clips via saveBlob/loadBlob');
  }
  if (!idxHtml.includes("SUBJECT_AND_TOPIC_REQUIRED")) {
    contractErrs.push('classifyVaultImage must reject blank subject/topic instead of stamping VERIFIED');
  }
  if (!idxHtml.includes('sharedKeepBlob')) {
    contractErrs.push('removePieceIbqImage must guard shared vault/piece blobs from over-deletion');
  }
  if (!idxHtml.includes('mobile-sidebar-toggle')) {
    contractErrs.push('Mobile collapsible sidebar toggle missing');
  }
  // 4j. Batches A+B+C (v18) wiring invariants
  for (const needle of ['id="stab-settings"', 'id="pane-settings"', 'id="subject-manifest-card"', 'id="manifest-subject-select"', 'id="vf-scope-unmatched"', 'src="./src/settings-clock.js"', 'src="./src/prompts-manifest.js"', 'parseStructuredTextToPuzzleV2']) {
    if (!idxHtml.includes(needle)) contractErrs.push(`v18 wiring missing: ${needle}`);
  }
  const swCode = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  if (!swCode.includes("CACHE_NAME = 'inicet-studio-v21.8'")) {
    contractErrs.push('sw.js CACHE_NAME must be inicet-studio-v21.8');
  }
  if (!swCode.includes("'./src/settings-clock.js'") || !swCode.includes("'./src/prompts-manifest.js'")) {
    contractErrs.push('sw.js CORE_ASSETS must include ./src/settings-clock.js and ./src/prompts-manifest.js');
  }
  const fsrsCode = fs.readFileSync(path.join(root, 'src/fsrs-planner.js'), 'utf8');
  if (!fsrsCode.includes('min-height:86px;height:auto') || !fsrsCode.includes('startRedZoneSession')) {
    contractErrs.push('src/fsrs-planner.js missing 7-day chart fix or startRedZoneSession');
  }
  if (!idxHtml.includes('review &amp; approve numbered conflicts') || !idxHtml.includes('Due: ${m.circadian_bucket')) {
    contractErrs.push('Updated V16.4.1 workflow text or Due: bucket label missing');
  }
  for (const needle of ['ibq-check-label', 'hrs-suffix', 'INICET_TOGGLE_QUARANTINE', 'INICET_OPEN_MUTANT_DRILL', 'piece-img-chips']) {
    if (!idxHtml.includes(needle)) contractErrs.push(`v20 feature missing: ${needle}`);
  }
  const scCode = fs.readFileSync(path.join(root, 'src/settings-clock.js'), 'utf8');
  if (!scCode.includes('tick({ notify: false });')) {
    contractErrs.push('startClock() must call tick({ notify: false }) immediately on boot');
  }
  const pmCode = fs.readFileSync(path.join(root, 'src/prompts-manifest.js'), 'utf8');
  if (!pmCode.includes('examArchetype') || !pmCode.includes('mutantSpec') || !pmCode.includes('vsDiscriminator')) {
    contractErrs.push('src/prompts-manifest.js missing INI-CET May 2027 enrichment fields');
  }

  if (contractErrs.length) {
    console.error('FAIL: Button & Cross-Pipeline Contract Matrix:', contractErrs);
    failures++;
  } else {
    console.log('PASS: Button routes & cross-pipeline contract matrix valid');
  }
}

// 5. Validate both index.html and debug.html
checkHtml('index.html');
checkHtml('debug.html');

if (failures > 0) process.exit(1);
console.log('\nAll repository checks passed.');

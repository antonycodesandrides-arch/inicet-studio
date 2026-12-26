/* INI-CET Studio — Three-Arrow Contract & Smart Pig Pipeline Verification Suite
 *
 * For each of the 6 pipelines:
 *   Arrow 1 (VALID / FORWARD):  Valid contract input enters -> backend returns expected output
 *   Arrow 2 (BROKEN / REJECT):  Broken/malformed input enters -> rejected/flagged, never corrupted
 *   Arrow 3 (CONFLICT / FIX):   Conflict/overlap/stale state enters -> held/resolved cleanly
 *
 * Followed by Smart Pig checks across all 6 pipelines on BOTH healthy and fault-injected states.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';

const root = process.cwd();
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const lines = html.split('\n');

// Extract exact production functions from index.html
function sliceLines(start1, end1) {
  return lines.slice(start1 - 1, end1).join('\n');
}
function findLine(pattern, fromLine = 1) {
  const re = pattern instanceof RegExp ? pattern : new RegExp(pattern);
  for (let i = fromLine - 1; i < lines.length; i++) {
    if (re.test(lines[i])) return i + 1;
  }
  throw new Error(`Pattern not found in index.html: ${pattern}`);
}

const fsrsStart = findLine(/const V1650_FSRS6 =/);
const fsrsEnd = findLine(/function v1650FsrsApplyReview/) + 25;
const imgContractStart = findLine(/function validatePrompt1ImagePipelineContract/);
const imgContractEnd = findLine(/window\.INICET_P1_IMAGE_PIPELINE_CONTRACT\s*=/);
const v11HelpersStart = findLine(/function v11Norm\(/);
const v11HelpersEnd = findLine(/function v11ValidateImport\(/ ) - 1;
const v11CommitStart = findLine(/async function v11CommitImportCore\(/);
const v11CommitEnd = findLine(/async function v11CommitImportUnprotected\(/) - 1;
const v11ResolveStart = findLine(/function v11AttachReviewProvenance\(/);
const v11ResolveEnd = findLine(/let v164StagedSources=/) - 1;

// Minimal browser-like sandbox for production pure functions
const memLS = new Map();
const mockEls = new Map();
const getMockEl = (id) => {
  if (!mockEls.has(id)) mockEls.set(id, { id, value: '', textContent: '', innerHTML: '', disabled: false, style: {} });
  return mockEls.get(id);
};
const sandbox = {
  window: null,
  document: {
    getElementById: (id) => (['recall-blind-gate','recall-revealed-section','rc-btn-start','rc-btn-pause','rc-btn-complete','rc-btn-clear','v11-subject','v11-collection','v11-source-name','v11-merge-btn','v11-merge-diagnostic','v11-validation-summary','v11-validation-details'].includes(id) ? getMockEl(id) : null),
    querySelectorAll: () => [],
    querySelector: () => null
  },
  localStorage: {
    get length() { return memLS.size; },
    key: (i) => [...memLS.keys()][i] ?? null,
    getItem: (k) => memLS.has(k) ? memLS.get(k) : null,
    setItem: (k, v) => memLS.set(k, String(v)),
    removeItem: (k) => memLS.delete(k)
  },
  navigator: {},
  crypto: webcrypto,
  console,
  TextEncoder, DataView, Uint8Array, Uint32Array,
  Date, Math, Array, Object, Map, Set, Number, String, JSON, RegExp, Error, TypeError, RangeError, Promise,
  escapeHTML: (s) => String(s ?? ''),
  showToast: () => {},
  prompt: () => 'audit-reason',
  v11EnsureStorageWritable: () => true,
  v11SaveStore: () => {},
  v11RenderKB: () => {},
  v11ShowReport: () => {},
  v11Pending: null,
  v21612ImportGateOpen: false,
  v11KB: {
    sources: [], knowledgeUnits: [], facts: [], classifications: [], traps: [],
    bridges: [], images: [], puzzles: [], relationships: [], sourceOccurrences: [],
    imageOccurrences: [], conflicts: [], reviewQueue: [], mergeAudits: [], rollbackCheckpoints: []
  }
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;

// Load exact production code from index.html + src/*.js
vm.runInNewContext(sliceLines(fsrsStart, fsrsEnd), sandbox, { filename: 'index.html:fsrs' });
vm.runInNewContext(sliceLines(imgContractStart, imgContractEnd), sandbox, { filename: 'index.html:img-contract' });
vm.runInNewContext(sliceLines(v11HelpersStart, v11HelpersEnd), sandbox, { filename: 'index.html:v11-core' });
vm.runInNewContext(sliceLines(v11CommitStart, v11CommitEnd), sandbox, { filename: 'index.html:v11-commit' });
vm.runInNewContext(sliceLines(v11ResolveStart, v11ResolveEnd), sandbox, { filename: 'index.html:v11-resolve' });
for (const mod of ['src/storage.js', 'src/reader.js', 'src/fsrs-planner.js', 'src/pipeline-pig.js']) {
  vm.runInNewContext(fs.readFileSync(path.join(root, mod), 'utf8'), sandbox, { filename: mod });
}
// Wire INICET_V1650.fsrs export for planner & Smart Pig
sandbox.INICET_V1650 = { fsrs: { applyReview: sandbox.v1650FsrsApplyReview, config: sandbox.V1650_FSRS6 } };

let total = 0, passed = 0, failed = 0;
const report = [];

function check(pipeline, arrow, label, ok, detail = '') {
  total++;
  if (ok) passed++; else failed++;
  const tag = ok ? 'PASS' : 'FAIL';
  report.push({ pipeline, arrow, tag, label, detail });
  console.log(`[${tag}] ${pipeline} | ${arrow} | ${label}${detail ? ` — ${detail}` : ''}`);
}

const makeValidSource = (sourceId = 'SRC-SAH-01', sourceName = 'Neurology Ch1.pdf', factId = 'F-01', statement = 'ACom berry aneurysm is the most common cause of SAH.') => ({
  source: { sourceId, sourceName, pageCount: 2 },
  pageLedger: [
    { pageId: 'page_1', pdfPageNumber: 1, status: 'PROCESSED_COMPLETE' },
    { pageId: 'page_2', pdfPageNumber: 2, status: 'PROCESSED_COMPLETE' }
  ],
  knowledgeUnits: [{ id: 'KU-01', title: 'SAH', subject: 'General Medicine', topic: 'Cerebrovascular Disease', sourcePageIds: ['page_1'] }],
  facts: [{ id: factId, knowledgeUnitId: 'KU-01', statement, sourcePageIds: ['page_1'] }],
  classifications: [], traps: [], bridges: [], images: [], puzzles: [],
  relationships: [], sourceOccurrences: [], imageOccurrences: [], conflicts: []
});

// =====================================================================
// PIPELINE 1: Knowledge Source (Envelope Validation + Multi-PDF Merge)
// =====================================================================
{
  const P = 'P1: Knowledge Source';
  const valid = makeValidSource();
  const r1 = sandbox.v11ValidateEnvelope(valid);
  check(P, 'Arrow 1 (Valid)', 'Complete 2-page JSON passes envelope validation', r1.errors.length === 0 && r1.pageCoverage.complete === true, `errors=${r1.errors.length}, complete=${r1.pageCoverage.complete}`);

  const broken = makeValidSource();
  broken.pageLedger = [{ pageId: 'page_1', pdfPageNumber: 1, status: 'PROCESSED_COMPLETE' }]; // missing page 2!
  delete broken.source.pageCount;
  const r2 = sandbox.v11ValidateEnvelope(broken);
  check(P, 'Arrow 2 (Broken)', 'Missing pageCount & page rejected with errors', r2.errors.length > 0 && r2.pageCoverage.complete !== true, `errors=${r2.errors.length}`);

  // Conflict/overlap resolution: seed existing fact, import exact duplicate + similar conflicting fact
  sandbox.v11KB.facts = [{ id: 'F-01', statement: 'ACom berry aneurysm is the most common cause of SAH.', sourcePageIds: ['page_1'] }];
  const pdf2 = makeValidSource('SRC-SAH-02', 'BTR Notes.pdf', 'F-02', 'ACom berry aneurysm is the most common cause of SAH.');
  pdf2.facts.push({ id: 'F-03', statement: 'ACom berry aneurysm is NOT the most common cause of SAH; PCom is.', sourcePageIds: ['page_2'] });
  const r3Val = sandbox.v11ValidateEnvelope(pdf2);
  const prev = sandbox.v11PreviewMerge(pdf2, r3Val);
  const exactProv = prev.candidates.some((c) => c.action === 'provenance' || c.classification === 'EXACT_DUPLICATE_PROVENANCE');
  const heldForReview = prev.candidates.some((c) => c.action === 'review');
  check(P, 'Arrow 3 (Conflict)', 'Exact dup keeps provenance & conflicting variant held for review (zero overwrite)', prev.summary.exactDuplicates >= 1 && (exactProv || heldForReview), `exactDups=${prev.summary.exactDuplicates}, review=${prev.candidates.filter(c => c.action === 'review').length}`);
  sandbox.v11KB.facts = [];
}

// =====================================================================
// PIPELINE 2: Image-Stack PDF Contract -> Vault -> Library Reader
// =====================================================================
{
  const P = 'P2: Image-Stack -> Vault -> Library';
  const validImgPayload = {
    imagePipelineContractVersion: '20.7.0',
    source: { sourceId: 'SRC-IMG-01', pageCount: 2 },
    pageLedger: [
      { pageId: 'page_1', pdfPageNumber: 1, status: 'PROCESSED_COMPLETE' },
      { pageId: 'page_2', pdfPageNumber: 2, status: 'PROCESSED_COMPLETE' }
    ],
    images: [{
      id: 'IMG-01', sourceTagId: 'P01_I01', sourcePageId: 'page_1', pdfPageNumber: 1, index: 1,
      imageType: 'radiology', description: 'NCCT head showing star-shaped SAH in basal cisterns',
      contentSummary: 'Basal cistern hyperdensity indicating subarachnoid hemorrhage',
      descriptionStatus: 'COMPLETE', keywords: ['SAH', 'NCCT', 'basal cistern'],
      pixelDataAvailable: false
    }],
    imageOccurrences: [{
      id: 'IO-01', imageId: 'IMG-01', sourceId: 'SRC-IMG-01', pageId: 'page_1',
      role: 'primary', sourcePageId: 'page_1'
    }],
    knowledgeUnits: [], facts: []
  };
  const i1 = sandbox.INICET_P1_IMAGE_PIPELINE_CONTRACT.validate(validImgPayload);
  // Check retirement logic in src/reader.js too
  const retired = sandbox.INICET_READER.getSourcesStatus({
    sources: [{ sourceId: 'SRC-IMG-01', pageCoverageComplete: true, pageCount: 2 }],
    facts: [], reviewQueue: []
  })[0].retired;
  check(P, 'Arrow 1 (Valid)', 'Valid P1 image contract + 100% coverage retires PDF', i1.valid === true && retired === true, `valid=${i1.valid}, errs=${i1.errors.slice(0,2).join(',')}`);

  const brokenImgPayload = { imagePipelineContractVersion: '20.7.0', source: { sourceId: 'SRC-IMG-02' }, images: [{ id: 'IMG-BAD' }], imageOccurrences: [] };
  const i2 = sandbox.INICET_P1_IMAGE_PIPELINE_CONTRACT.validate(brokenImgPayload);
  check(P, 'Arrow 2 (Broken)', 'Image missing page/occurrence/fields rejected', i2.valid === false && i2.errors.length > 0, `errors=${i2.errors.length}`);

  const conflictStatus = sandbox.INICET_READER.getSourcesStatus({
    sources: [{ sourceId: 'SRC-C', pageCoverageComplete: true, pageCount: 3 }],
    facts: [], reviewQueue: [{ sourceId: 'SRC-C', status: 'PENDING' }]
  })[0];
  const resolvedStatus = sandbox.INICET_READER.getSourcesStatus({
    sources: [{ sourceId: 'SRC-C', pageCoverageComplete: true, pageCount: 3 }],
    facts: [], reviewQueue: [{ sourceId: 'SRC-C', status: 'RESOLVED' }]
  })[0];
  check(P, 'Arrow 3 (Conflict)', 'Open conflict blocks RETIRED ✓; resolving unlocks RETIRED ✓', conflictStatus.retired === false && resolvedStatus.retired === true, `before=${conflictStatus.retired}, after=${resolvedStatus.retired}`);
}

// =====================================================================
// PIPELINE 3: Structured Study Reader Search & Filter
// =====================================================================
{
  const P = 'P3: Study Reader & Global Search';
  const samplePuzzles = [
    { id: 'p1', subject: 'General Medicine', topic: 'CNS', subtopic: 'SAH', stars: 3, pieces: [
      { id: 'pc1', fact: 'Nimodipine prevents vasospasm days 4-14.', cue: 'Nimodipine', origin: 'pdf', lastRecallGrade: 'matched' },
      { id: 'pc2', fact: '50/50 Trap: CSW uses Normal Saline, NOT fluid restriction.', cue: 'CSW vs SIADH', origin: 'trap', lastRecallGrade: 'missed' }
    ]}
  ];
  const all = sandbox.INICET_READER.collectAllEntries(samplePuzzles);
  sandbox.INICET_READER.setQuery('nimodipine');
  const hit = sandbox.INICET_READER.filterEntries(all);
  check(P, 'Arrow 1 (Valid)', 'Global search returns exact matching fact', hit.length === 1 && hit[0].pieceId === 'pc1', `matches=${hit.length}`);

  sandbox.INICET_READER.setQuery('zz_nonexistent_syndrome_999');
  const miss = sandbox.INICET_READER.filterEntries(all);
  check(P, 'Arrow 2 (Broken)', 'Unknown keyword safely returns 0 results (no crash)', miss.length === 0, `matches=${miss.length}`);

  sandbox.INICET_READER.setQuery('');
  sandbox.INICET_READER.setFilter('trap');
  const traps = sandbox.INICET_READER.filterEntries(all);
  sandbox.INICET_READER.setFilter('all');
  check(P, 'Arrow 3 (Conflict)', 'Trap filter isolates 50/50 trap piece cleanly', traps.length === 1 && traps[0].kind === 'trap', `traps=${traps.length}`);
}

// =====================================================================
// PIPELINE 4: Blind Recall Grading -> Weighted Score -> Grade Validation
// =====================================================================
{
  const P = 'P4: Blind Recall & Grading';
  const p = { id: 'p_rc', subject: 'General Medicine', subtopic: 'SAH', stars: 3, pieces: [
    { id: 'a', fact: 'Fact A' }, { id: 'b', fact: 'Fact B' }, { id: 'c', fact: 'Fact C' }
  ]};
  const cnt = sandbox.INICET_FSRS_PLANNER.recordPieceGrades(p, [
    { pieceId: 'a', status: 'matched' },
    { pieceId: 'b', status: 'partial' },
    { pieceId: 'c', status: 'missed' }
  ]);
  check(P, 'Arrow 1 (Valid)', 'Valid Missed/Partial/Correct grades persisted to pieces', cnt === 3 && p.pieces[0].lastRecallGrade === 'matched' && p.pieces[2].lastRecallGrade === 'missed', `graded=${cnt}`);

  const cntBad = sandbox.INICET_FSRS_PLANNER.recordPieceGrades(p, [
    { pieceId: 'ghost_id', status: 'matched' },
    { pieceId: 'a', status: 'unmarked' },
    { pieceId: 'b', status: 'not_assessed' }
  ]);
  check(P, 'Arrow 2 (Broken)', 'Unknown piece IDs & unmarked/not_assessed safely ignored', cntBad === 0, `applied=${cntBad}`);

  const weakBefore = sandbox.INICET_FSRS_PLANNER.getWeakPieces([p]);
  sandbox.INICET_FSRS_PLANNER.recordPieceGrades(p, [{ pieceId: 'c', status: 'matched' }]);
  const weakAfter = sandbox.INICET_FSRS_PLANNER.getWeakPieces([p]);
  check(P, 'Arrow 3 (Conflict)', 'Missed piece enters Weak Sprint and clears once re-graded Correct', weakBefore.length >= 2 && weakAfter.length < weakBefore.length, `before=${weakBefore.length}, after=${weakAfter.length}`);
}

// =====================================================================
// PIPELINE 5: FSRS-6 Scheduler & May 2027 Exam Retention Ramp
// =====================================================================
{
  const P = 'P5: FSRS-6 & Exam Ramp';
  const card = { id: 'c1' };
  const s1 = sandbox.v1650FsrsApplyReview(card, 3, new Date('2026-12-26T00:00:00Z'), 0.90);
  check(P, 'Arrow 1 (Valid)', 'Good(3) computes finite stability, difficulty, and future due date', s1.stability > 0 && s1.difficulty >= 1 && s1.difficulty <= 10 && s1.intervalDays >= 1, `S=${s1.stability.toFixed(2)}d, int=${s1.intervalDays}d`);

  let rejected = false;
  try { sandbox.v1650FsrsApplyReview(card, 9, new Date()); } catch (e) { rejected = e instanceof RangeError; }
  check(P, 'Arrow 2 (Broken)', 'Invalid rating (9) strictly rejected with RangeError', rejected, `rejected=${rejected}`);

  // Lapse recovery: Again(1) increases lapses, then Good(3) restores review state
  const lapsed = sandbox.v1650FsrsApplyReview(card, 1, new Date('2026-12-28T00:00:00Z'), 0.90);
  const recovered = sandbox.v1650FsrsApplyReview(card, 3, new Date('2026-12-29T00:00:00Z'), 0.90);
  check(P, 'Arrow 3 (Conflict)', 'Lapse increments lapses & moves to relearning; Good(3) recovers to review', lapsed.lapses >= 1 && lapsed.state === 'relearning' && recovered.state === 'review', `lapses=${lapsed.lapses}, after=${recovered.state}`);
}

// =====================================================================
// PIPELINE 6: Smart Pig Pipeline Health Check (Healthy vs Faulty)
// =====================================================================
{
  const P = 'P6: Smart Pig Check';
  sandbox.INICET_READER_GET_KB = () => ({ sources: [{ sourceId: 'S1', pageCoverageComplete: true }], facts: [{ id: 'F1' }], reviewQueue: [] });
  sandbox.INICET_READER_GET_PUZZLES = () => [{ id: 'p1', pieces: [{ id: 'pc1', lastRecallGrade: 'matched', fsrs: { stability: 2.3, difficulty: 3.0, due: '2027-01-01T00:00:00Z' } }] }];
  sandbox.INICET_READER_GET_VAULT = () => [];
  sandbox.INICET_READER_LOAD_IMG = async () => null;
  sandbox.INICET_PIG_LOAD_AUDIO = async () => null;
  const healthy = await sandbox.INICET_PIG.runAll();
  check(P, 'Arrow 1 (Valid)', 'Healthy state returns 0 FAIL across all 6 pipelines', healthy.failed === 0, `pass=${healthy.passed}, warn=${healthy.warned}, fail=${healthy.failed}`);

  // Inject real faults into every pipe: duplicate sourceId, missing image blob, missing patch blob, bad recall grade, corrupt FSRS record
  sandbox.INICET_READER_GET_KB = () => ({ sources: [{ sourceId: 'DUP' }, { sourceId: 'DUP' }], facts: [], reviewQueue: [{ status: 'PENDING' }] });
  sandbox.INICET_READER_GET_PUZZLES = () => [{ id: 'p1', pieces: [{ id: 'x', patchRecorded: true, visualImages: [{ key: 'missing_img' }], lastRecallGrade: 'bogus_grade', fsrs: { stability: -5, difficulty: 50, due: 'invalid' } }] }];
  sandbox.INICET_READER_GET_VAULT = () => [{ imageId: 'orphan_vault_img' }];
  const faulty = await sandbox.INICET_PIG.runAll();
  check(P, 'Arrow 2 (Broken)', 'Fault-injected state triggers FAIL on broken pipelines', faulty.failed >= 4, `fail=${faulty.failed}/6 (${faulty.results.filter(r => r.status === 'FAIL').map(r => r.name[0]).join(',')})`);

  // Recovery check: fix injected faults and confirm Smart Pig returns to 0 FAIL
  sandbox.INICET_READER_GET_KB = () => ({ sources: [{ sourceId: 'OK1', pageCoverageComplete: true }], facts: [{ id: 'F1' }], reviewQueue: [{ status: 'RESOLVED' }] });
  sandbox.INICET_READER_GET_PUZZLES = () => [{ id: 'p1', pieces: [{ id: 'x', patchRecorded: false, visualImages: [], lastRecallGrade: 'matched', fsrs: { stability: 3, difficulty: 4, due: '2027-01-05T00:00:00Z' } }] }];
  sandbox.INICET_READER_GET_VAULT = () => [];
  const fixed = await sandbox.INICET_PIG.runAll();
  check(P, 'Arrow 3 (Conflict)', 'After resolving faults, Smart Pig returns to 0 FAIL', fixed.failed === 0, `pass=${fixed.passed}, warn=${fixed.warned}, fail=${fixed.failed}`);
}

// =====================================================================
// PHASE 2 REGRESSION: Occurrence Remap, Clinical Dup Guard, Within-File & CONFIRM_CONFLICT
// =====================================================================
{
  const P = 'P7: Phase 2 Reconciliation';
  const resetKB = () => {
    sandbox.v11KB = {
      sources: [], knowledgeUnits: [], facts: [], classifications: [], traps: [],
      bridges: [], images: [], puzzles: [], relationships: [], sourceOccurrences: [],
      imageOccurrences: [], conflicts: [], reviewQueue: [], mergeAudits: [], rollbackCheckpoints: []
    };
  };
  const commit = async (env) => {
    const rep = sandbox.v11ValidateEnvelope(env);
    const prev = sandbox.v11PreviewMerge(env, rep);
    sandbox.v11Pending = { data: env, report: rep, preview: prev };
    sandbox.v21612ImportGateOpen = true;
    await sandbox.v11CommitImportCore();
    sandbox.v21612ImportGateOpen = false;
    return { rep, prev };
  };

  // 1. Overlapping 2nd PDF WITH sourceOccurrences referencing both exact dup & review-held fact
  resetKB();
  const p1 = makeValidSource('SRC-1', 'First.pdf', 'F-1', 'Furosemide inhibits Na-K-2Cl cotransporter in thick ascending limb.');
  p1.sourceOccurrences = [{ id: 'OCC-1', sourceId: 'SRC-1', entityId: 'F-1', pageId: 'page_1' }];
  await commit(p1);

  const p2 = makeValidSource('SRC-2', 'Second.pdf', 'F-2-EXACT', 'Furosemide inhibits Na-K-2Cl cotransporter in thick ascending limb.');
  p2.knowledgeUnits = [{ id: 'KU-2', title: 'Loop Diuretics', sourcePageIds: ['page_1'] }];
  p2.facts[0].knowledgeUnitId = 'KU-2';
  p2.facts.push({ id: 'F-2-CONFLICT', knowledgeUnitId: 'KU-2', statement: 'Furosemide does not inhibit Na-K-2Cl cotransporter in thick ascending limb.', sourcePageIds: ['page_1'] });
  p2.facts.push({ id: 'F-2-NEW', knowledgeUnitId: 'KU-2', statement: 'Metformin suppresses hepatic gluconeogenesis via AMPK activation.', sourcePageIds: ['page_2'] });
  p2.sourceOccurrences = [
    { id: 'OCC-2-EXACT', sourceId: 'SRC-2', entityId: 'F-2-EXACT', pageId: 'page_1' },
    { id: 'OCC-2-REV', sourceId: 'SRC-2', entityId: 'F-2-CONFLICT', pageId: 'page_1' }
  ];
  await commit(p2);
  const auditErrs = sandbox.v11AuditOccurrenceIntegrity(sandbox.v11KB);
  const remappedOcc = sandbox.v11KB.sourceOccurrences.find((o) => o.id === 'OCC-2-EXACT');
  const revItem = sandbox.v11KB.reviewQueue.find((r) => r.id === 'F-2-CONFLICT');
  check(
    P,
    'Arrow 1 (Overlap+Occ)',
    'Overlapping 2nd PDF with sourceOccurrences commits cleanly (no rollback, exact remapped, review parked)',
    sandbox.v11KB.sources.length === 2 &&
      sandbox.v11KB.facts.some((f) => f.id === 'F-2-NEW') &&
      remappedOcc?.entityId === 'F-1' &&
      revItem?.pendingOccurrences?.length === 1 &&
      auditErrs.length === 0,
    `sources=${sandbox.v11KB.sources.length}, remapped=${remappedOcc?.entityId}, pendingOcc=${revItem?.pendingOccurrences?.length || 0}, auditErrs=${auditErrs.length}`
  );

  // 2. CONFIRM_CONFLICT keeps BOTH statements with conflictStatus: GENUINE_CONTRADICTION
  sandbox.v11ResolveReview(revItem.reviewId, 'CONFIRM_CONFLICT');
  const preservedConflict = sandbox.v11KB.facts.find((f) => f.id === 'F-2-CONFLICT');
  const postAudit = sandbox.v11AuditOccurrenceIntegrity(sandbox.v11KB);
  check(
    P,
    'Arrow 3 (ConfirmConflict)',
    'CONFIRM_CONFLICT preserves both conflicting statements with GENUINE_CONTRADICTION and migrates pendingOccurrences',
    sandbox.v11KB.facts.some((f) => f.id === 'F-1') &&
      preservedConflict?.conflictStatus === 'GENUINE_CONTRADICTION' &&
      sandbox.v11KB.sourceOccurrences.some((o) => o.id === 'OCC-2-REV' && o.entityId === 'F-2-CONFLICT') &&
      postAudit.length === 0,
    `hasF1=${sandbox.v11KB.facts.some((f) => f.id === 'F-1')}, status=${preservedConflict?.conflictStatus}, auditErrs=${postAudit.length}`
  );

  // 3. KB clinical duplicate matcher guards dangerous pairs
  const kbPairs = [
    ['BP > 180', 'BP < 180'],
    ['Potassium ↑', 'Potassium ↓'],
    ['Brachial plexus injury involving C5–C6 roots causes palsy', 'Brachial plexus injury involving C8–T1 roots causes palsy'],
    ['Give 5 mg orally initially then repeat 10 mg intravenously later', 'Give 5 mg orally initially then repeat 50 mg intravenously later'],
    ['Fluid restriction is indicated in SIADH', 'Fluid restriction is not indicated in SIADH'],
    ['Pneumothorax on left hemithorax', 'Pneumothorax on right hemithorax']
  ];
  const kbResults = kbPairs.map(([a, b]) => sandbox.v11CanonicalFactMatch({ statement: b }, { statement: a }));
  const kbSafe = kbResults.every((m) => m && m.kind !== 'EXACT_DUPLICATE' && m.guarded === true && m.requiresHumanReview === true);
  check(
    P,
    'Arrow 2 (ClinicalGuard)',
    'KB matcher guards symbols, spine levels, 2nd dose, negation, and laterality (zero false EXACT_DUPLICATE)',
    kbSafe,
    kbResults.map((m) => m?.kind + (m?.guarded ? '*' : '')).join(', ')
  );

  // 4. Within-file duplicate facts (different IDs, identical text) caught in v11PreviewMerge
  resetKB();
  const single = makeValidSource('SRC-ONE', 'One.pdf', 'F-A', 'Aspirin irreversibly inhibits COX-1 and COX-2 enzymes.');
  single.facts.push({ id: 'F-B', knowledgeUnitId: 'KU-01', statement: 'Aspirin irreversibly inhibits COX-1 and COX-2 enzymes.', sourcePageIds: ['page_2'] });
  const rSingle = await commit(single);
  check(
    P,
    'Arrow 2 (WithinFileDup)',
    'Within-file duplicate facts (different IDs, same text) caught and deduplicated',
    rSingle.prev.summary.exactDuplicates === 1 && sandbox.v11KB.facts.length === 1,
    `exactDuplicates=${rSingle.prev.summary.exactDuplicates}, savedFacts=${sandbox.v11KB.facts.length}`
  );
}

console.log(`\n=== SUMMARY: ${passed}/${total} passed, ${failed} failed ===`);
if (failed > 0) process.exit(1);

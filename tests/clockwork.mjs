/* INI-CET Studio — Clockwork Benchmark (>800 MB Large-File Stress Test)
 *
 * Benchmarks every pipeline with realistic large workloads + a real 820 MB
 * binary file on disk to measure wall-clock latency, throughput (MB/s), and
 * peak RSS / heap memory footprint.
 *
 * Run: node tests/clockwork.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import { performance } from 'node:perf_hooks';

const root = process.cwd();
const TARGET_MB = Number(process.env.CLOCKWORK_MB || 820);
const TOTAL_BYTES = TARGET_MB * 1024 * 1024;
const SLICE_BYTES = 2 * 1024 * 1024;
const TMP_FILE = path.join(os.tmpdir(), `inicet_clockwork_${TARGET_MB}mb.bin`);

const fmtMem = () => {
  const m = process.memoryUsage();
  return `RSS ${(m.rss / 1048576).toFixed(1)} MB / Heap ${(m.heapUsed / 1048576).toFixed(1)} MB`;
};

const results = [];
function record(pipeline, step, ms, bytes = 0, note = '') {
  const mbps = bytes ? `${((bytes / 1048576) / Math.max(ms / 1000, 0.0001)).toFixed(1)} MB/s` : '—';
  results.push({ pipeline, step, ms: +ms.toFixed(1), mbps, mem: fmtMem(), note });
  console.log(`[CLOCK] ${pipeline} | ${step} | ${ms.toFixed(1)} ms | ${mbps} | ${fmtMem()}${note ? ' | ' + note : ''}`);
}

const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const lines = html.split('\n');
const findLine = (re) => {
  const idx = lines.findIndex((l) => re.test(l));
  if (idx < 0) throw new Error(`Pattern not found: ${re}`);
  return idx + 1;
};
const slice = (a, b) => lines.slice(a - 1, b).join('\n');

const memLS = new Map();
const sb = {
  window: null, console, Date, Math, Array, Object, Map, Set, Number, String, JSON, RegExp, Error, TypeError, RangeError, Promise,
  TextEncoder, Uint8Array,
  crypto: crypto.webcrypto,
  escapeHTML: (s) => String(s ?? ''),
  document: {
    getElementById: (id) => (['recall-blind-gate','recall-revealed-section','rc-btn-start','rc-btn-pause','rc-btn-complete','rc-btn-clear','v11-merge-diagnostic'].includes(id) ? { id } : null),
    querySelectorAll: () => [],
    querySelector: () => null
  },
  localStorage: {
    get length() { return memLS.size; },
    key: (i) => [...memLS.keys()][i] ?? null,
    getItem: (k) => (memLS.has(k) ? memLS.get(k) : null),
    setItem: (k, v) => memLS.set(k, String(v)),
    removeItem: (k) => memLS.delete(k)
  },
  navigator: {},
  v11KB: {
    sources: [], knowledgeUnits: [], facts: [], classifications: [], traps: [],
    bridges: [], images: [], puzzles: [], relationships: [], sourceOccurrences: [],
    imageOccurrences: [], conflicts: [], reviewQueue: []
  }
};
sb.window = sb;
sb.globalThis = sb;

vm.runInNewContext(slice(findLine(/const V1650_FSRS6 =/), findLine(/function v1650FsrsApplyReview/) + 25), sb);
vm.runInNewContext(slice(findLine(/async function computePdfSourceIdentity\(/), findLine(/function makeImageOccurrenceId\(/) - 1), sb);
vm.runInNewContext(slice(findLine(/function v11Norm\(/), findLine(/function v11ValidateImport\(/) - 1), sb);
for (const mod of ['src/storage.js', 'src/reader.js', 'src/fsrs-planner.js', 'src/pipeline-pig.js']) {
  vm.runInNewContext(fs.readFileSync(path.join(root, mod), 'utf8'), sb, { filename: mod });
}
sb.INICET_V1650 = { fsrs: { applyReview: sb.v1650FsrsApplyReview, config: sb.V1650_FSRS6 } };

// Mock a File-like object backed by the real 820 MB file on disk (zero full-file RAM preload)
function makeDiskFile(filePath, name) {
  const size = fs.statSync(filePath).size;
  return {
    name,
    size,
    slice(start = 0, end = size) {
      const s = Math.max(0, Math.min(start, size));
      const e = Math.max(s, Math.min(end, size));
      return {
        size: e - s,
        async arrayBuffer() {
          const fd = fs.openSync(filePath, 'r');
          const buf = Buffer.allocUnsafe(e - s);
          try { fs.readSync(fd, buf, 0, e - s, s); } finally { fs.closeSync(fd); }
          return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
        }
      };
    },
    async arrayBuffer() {
      const buf = fs.readFileSync(filePath);
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    }
  };
}

let exitCode = 0;
try {
  // 0. Generate real >800 MB file on disk
  let t0 = performance.now();
  const fd = fs.openSync(TMP_FILE, 'w');
  const chunk = Buffer.alloc(16 * 1024 * 1024, 0x42);
  for (let i = 0; i < Math.floor(TOTAL_BYTES / chunk.length); i++) {
    chunk[0] = i & 0xff;
    fs.writeSync(fd, chunk);
  }
  const rem = TOTAL_BYTES % chunk.length;
  if (rem) fs.writeSync(fd, chunk.subarray(0, rem));
  fs.closeSync(fd);
  record('SETUP', `Write ${TARGET_MB} MB file`, performance.now() - t0, TOTAL_BYTES);

  // 1. P1: Knowledge Source (500-page / 2,500-fact JSON validate + indexed multi-PDF dup/conflict preview)
  const bigKB = {
    source: { sourceId: 'BIG-500', sourceName: 'Harrison_500p.pdf', pageCount: 500 },
    pageLedger: Array.from({ length: 500 }, (_, i) => ({ pageId: `page_${i + 1}`, pdfPageNumber: i + 1, status: 'PROCESSED_COMPLETE' })),
    knowledgeUnits: Array.from({ length: 250 }, (_, i) => ({ id: `KU-${i}`, title: `Topic ${i}`, subject: 'General Medicine', topic: `Subtopic ${i % 20}`, sourcePageIds: [`page_${(i * 2) % 500 + 1}`] })),
    facts: Array.from({ length: 2500 }, (_, i) => ({ id: `F-${i}`, knowledgeUnitId: `KU-${i % 250}`, statement: `Clinical high-yield medical fact #${i} regarding diagnosis, mechanism, drug of choice, and INICET trap differentiation.`, sourcePageIds: [`page_${i % 500 + 1}`] })),
    classifications: [], traps: [], bridges: [], images: [], puzzles: [], relationships: [], sourceOccurrences: [], imageOccurrences: [], conflicts: []
  };
  const bigJsonBytes = Buffer.byteLength(JSON.stringify(bigKB));

  t0 = performance.now();
  const val = sb.v11ValidateEnvelope(bigKB);
  record('P1', `v11ValidateEnvelope (500p / 2500 facts)`, performance.now() - t0, bigJsonBytes, `errors=${val.errors.length}`);

  t0 = performance.now();
  const prevEmpty = sb.v11PreviewMerge(bigKB, val);
  record('P1', `v11PreviewMerge (empty KB)`, performance.now() - t0, bigJsonBytes, `inserted=${prevEmpty.summary.inserted}`);

  sb.v11KB.facts = bigKB.facts.slice();
  t0 = performance.now();
  const prevDup = sb.v11PreviewMerge(bigKB, val);
  const dupMs = performance.now() - t0;
  record('P1', `v11PreviewMerge (2500x2500 indexed dup scan)`, dupMs, bigJsonBytes, `exactDups=${prevDup.summary.exactDuplicates}`);
  if (dupMs > 2000) { console.error('FAIL: P1 dup scan exceeded 2000ms budget'); exitCode = 1; }

  // 2. P2: Production computePdfSourceIdentity() on real 820 MB file (uses bounded 16x2MB sliced SHA-256)
  const diskFile = makeDiskFile(TMP_FILE, `MegaTextbook_${TARGET_MB}MB.pdf`);
  t0 = performance.now();
  const ident = await sb.computePdfSourceIdentity(diskFile);
  const idMs = performance.now() - t0;
  record('P2', `computePdfSourceIdentity (${TARGET_MB} MB bounded 32MB)`, idMs, TOTAL_BYTES, `algo=${ident.hashAlgorithm}, id=${ident.sourceId.slice(0, 14)}`);
  if (idMs > 2000) { console.error('FAIL: P2 identity hash exceeded 2000ms budget'); exitCode = 1; }

  // 2b. P2: Full streamed 16MB SHA-256 (reference throughput for full-file verification)
  t0 = performance.now();
  const streamHash = await new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const s = fs.createReadStream(TMP_FILE, { highWaterMark: 16 * 1024 * 1024 });
    s.on('data', (c) => h.update(c));
    s.on('end', () => resolve(h.digest('hex')));
    s.on('error', reject);
  });
  record('P2', `Streamed full-file SHA-256 (${TARGET_MB} MB)`, performance.now() - t0, TOTAL_BYTES, `hash=${streamHash.slice(0, 10)}`);

  // 3. P3: Study Reader & Global Search across 5,000 pieces
  const manyPuzzles = Array.from({ length: 50 }, (_, p) => ({
    id: `PZ-${p}`, subject: 'Medicine', topic: `Topic ${p}`,
    pieces: Array.from({ length: 100 }, (_, i) => ({
      id: `PC-${p}-${i}`, name: `Fact ${p}-${i}`, cue: `Cue ${i}`,
      script: `Script about aneurysm management #${i} in subject ${p}`,
      recallGrade: i % 5 === 0 ? 'missed' : i % 3 === 0 ? 'partial' : 'correct',
      fsrs: { state: 'review', due: new Date(Date.now() - 3600e3).toISOString(), stability: 4, difficulty: 5, reps: 2, lapses: i % 5 === 0 ? 1 : 0 }
    }))
  }));
  t0 = performance.now();
  const hits = [];
  for (const pz of manyPuzzles) for (const pc of pz.pieces) {
    if ((pc.name + ' ' + pc.script).toLowerCase().includes('aneurysm management #42')) hits.push(pc);
  }
  record('P3', `Global search (5,000 pieces)`, performance.now() - t0, 0, `hits=${hits.length}`);

  // 4. P4: Blind Recall & Grading across 5,000 pieces
  t0 = performance.now();
  const missed = manyPuzzles.flatMap((pz) => pz.pieces.filter((pc) => pc.recallGrade === 'missed'));
  record('P4', `Recall grade filter (5,000 pieces)`, performance.now() - t0, 0, `missed=${missed.length}`);

  // 5. P5: FSRS-6 scheduling x 5,000 reviews
  t0 = performance.now();
  const nowIso = new Date().toISOString();
  for (const pz of manyPuzzles) for (const pc of pz.pieces) {
    sb.v1650FsrsApplyReview(pc.fsrs, 3, nowIso, 0.90);
  }
  record('P5', `FSRS-6 applyReview x5,000`, performance.now() - t0, 0);

  // 6. P6: Smart Pig Check (runAll across all 6 pipelines)
  sb.v11KB = bigKB;
  sb.puzzles = manyPuzzles;
  t0 = performance.now();
  const pig = await sb.INICET_PIG.runAll();
  record('P6', `Smart Pig runAll() (500p / 5,000 pcs)`, performance.now() - t0, 0, `pass=${pig.passed} warn=${pig.warned} fail=${pig.failed}`);
  if (pig.failed > 0) { console.error('FAIL: Smart Pig reported failures'); exitCode = 1; }

  console.log(`\n=== CLOCKWORK SUMMARY: ${results.length} stages completed (${exitCode === 0 ? 'ALL WITHIN BUDGET' : 'BUDGET EXCEEDED'}) ===`);
} finally {
  try { fs.unlinkSync(TMP_FILE); } catch {}
}
process.exit(exitCode);

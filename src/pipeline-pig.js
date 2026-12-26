/* INI-CET May 2027 — Smart Pig Pipeline Integrity Checker (src/pipeline-pig.js)
 * Read-only, zero-API diagnostic "smart pig" launched across all 6 app pipelines
 * to detect missing blobs, orphaned links, incomplete PDF coverage, stale audio
 * references, invalid FSRS-6 state, and storage/backup risks before they bite.
 */
(function (root) {
  'use strict';

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  function checkKnowledgePipeline(kb, puzzles) {
    const issues = [];
    const sources = Array.isArray(kb?.sources) ? kb.sources : [];
    const reviews = Array.isArray(kb?.reviewQueue) ? kb.reviewQueue : [];
    const openConflicts = reviews.filter((r) => String(r.status || 'PENDING') === 'PENDING').length;
    const incomplete = sources.filter((s) => !(s.pageCoverageComplete === true || s.coverageComplete === true));
    const seenIds = new Set();
    let dupSources = 0;
    for (const s of sources) {
      const sid = String(s.sourceId || '');
      if (sid && seenIds.has(sid)) dupSources++;
      seenIds.add(sid);
    }
    if (dupSources) issues.push(`${dupSources} duplicate sourceId(s) in Knowledge Base.`);
    if (incomplete.length) issues.push(`${incomplete.length} imported PDF source(s) have incomplete page coverage (not retired yet).`);
    if (openConflicts) issues.push(`${openConflicts} unresolved conflict(s) waiting in Review Queue.`);
    const status = dupSources ? 'FAIL' : (incomplete.length || openConflicts) ? 'WARN' : 'PASS';
    return {
      name: '1 · Knowledge Source & Zero-Skip Coverage',
      status,
      summary: `${sources.length} source(s) · ${Array.isArray(kb?.facts) ? kb.facts.length : 0} facts · ${openConflicts} open conflict(s)`,
      issues
    };
  }

  async function checkImagePipeline(puzzles, vault, loadImgFn) {
    const issues = [];
    let missingVaultBlobs = 0;
    let unlinkedVault = 0;
    let missingPieceBlobs = 0;
    let orphanedSignals = 0;

    const linkedKeys = new Set();
    const extractKey = (im) => {
      if (!im) return '';
      if (typeof im === 'string') return im.trim();
      return String(im.key || im.imageId || im.id || '').trim();
    };
    for (const p of (Array.isArray(puzzles) ? puzzles : [])) {
      for (const pc of (p.pieces || [])) {
        const pieceKeys = new Set();
        for (const arr of [pc.visualImages, pc.images]) {
          if (!Array.isArray(arr)) continue;
          for (const im of arr) {
            const k = extractKey(im);
            if (!k || pieceKeys.has(k)) continue;
            pieceKeys.add(k);
            linkedKeys.add(k);
            if (typeof loadImgFn === 'function') {
              try {
                const b = await loadImgFn(k);
                if (!b) missingPieceBlobs++;
              } catch { missingPieceBlobs++; }
            }
          }
        }
      }
    }

    const vaultArr = Array.isArray(vault) ? vault : [];
    const vaultIds = new Set();
    for (const v of vaultArr) {
      const id = String(v?.imageId || '').trim();
      if (!id) continue;
      vaultIds.add(id);
      if (!linkedKeys.has(id)) unlinkedVault++;
      if (typeof loadImgFn === 'function') {
        try {
          const b = await loadImgFn(id);
          if (!b) missingVaultBlobs++;
        } catch { missingVaultBlobs++; }
      }
    }

    // Flag orphaned INICET_IMAGE_SIGNAL_REGISTRY_V1 entries whose imageId is no longer in Vault
    try {
      const ls = root.localStorage;
      if (ls && typeof ls.getItem === 'function') {
        const raw = ls.getItem('INICET_IMAGE_SIGNAL_REGISTRY_V1');
        if (raw) {
          const reg = JSON.parse(raw);
          if (reg && typeof reg === 'object' && !Array.isArray(reg)) {
            for (const entry of Object.values(reg)) {
              const imgId = String(entry?.imageId || '').trim();
              if (imgId && !vaultIds.has(imgId)) orphanedSignals++;
            }
          }
        }
      }
    } catch {}

    if (missingPieceBlobs) issues.push(`${missingPieceBlobs} puzzle piece image link(s) point to a missing IndexedDB blob.`);
    if (missingVaultBlobs) issues.push(`${missingVaultBlobs} Image Vault metadata entry(ies) have missing pixel blobs.`);
    if (unlinkedVault) issues.push(`${unlinkedVault} Vault image(s) are unlinked — filter by "Unlinked" in 5. Vault or use 📎 Attach Image.`);
    if (orphanedSignals) issues.push(`${orphanedSignals} orphaned image signal registry entry(ies) reference missing/deleted Vault image(s).`);
    const status = (missingPieceBlobs || missingVaultBlobs) ? 'FAIL' : (unlinkedVault || orphanedSignals) ? 'WARN' : 'PASS';
    return {
      name: '2 · Image-Stack PDF → Vault → Puzzle Links',
      status,
      summary: `${vaultArr.length} Vault image(s) · ${linkedKeys.size} linked · ${unlinkedVault} unlinked${orphanedSignals ? ` · ${orphanedSignals} orphaned signal(s)` : ''}`,
      issues
    };
  }

  async function checkPuzzleAudioPipeline(puzzles, loadAudioFn) {
    const issues = [];
    let totalPieces = 0;
    let dupPieceIds = 0;
    let missingPatchBlobs = 0;
    let staleMasterKeys = 0;

    for (const p of puzzles) {
      const seen = new Set();
      for (const pc of (p.pieces || [])) {
        totalPieces++;
        if (seen.has(pc.id)) dupPieceIds++;
        seen.add(pc.id);
        if (pc.patchRecorded && typeof loadAudioFn === 'function') {
          try {
            const b = await loadAudioFn(`${p.id}__patch__${pc.id}`);
            if (!b) missingPatchBlobs++;
          } catch { missingPatchBlobs++; }
        }
      }
      if (Array.isArray(p.masterPatchAudioKeys) && typeof loadAudioFn === 'function') {
        for (const k of p.masterPatchAudioKeys) {
          try {
            const b = await loadAudioFn(k);
            if (!b) staleMasterKeys++;
          } catch { staleMasterKeys++; }
        }
      }
    }
    let dupContent = 0;
    let dupConflicts = 0;
    try {
      if (typeof checkPuzzleDuplicates === 'function' && Array.isArray(puzzles) && puzzles.length) {
        const dr = checkPuzzleDuplicates(puzzles, { scope: 'all' });
        dupContent = dr.exact;
        dupConflicts = dr.conflicts || 0;
      }
    } catch {}
    if (dupPieceIds) issues.push(`${dupPieceIds} duplicate piece ID(s) detected.`);
    if (missingPatchBlobs) issues.push(`${missingPatchBlobs} piece(s) marked "Patched" have missing audio blobs in IndexedDB.`);
    if (staleMasterKeys) issues.push(`${staleMasterKeys} promoted primary audio key(s) reference deleted/missing blobs.`);
    if (dupContent) issues.push(`${dupContent} exact duplicate puzzle piece(s) found — click 🔍 Check Duplicates in 3. Puzzle.`);
    if (dupConflicts) issues.push(`${dupConflicts} clinical conflict(s) detected across puzzle pieces — review before deleting (click 🔍 Check Duplicates in 3. Puzzle).`);
    const status = (dupPieceIds || missingPatchBlobs || staleMasterKeys) ? 'FAIL' : (dupContent || dupConflicts) ? 'WARN' : 'PASS';
    return {
      name: '3 · Puzzle Builder & Voice Patch Audio',
      status,
      summary: `${puzzles.length} puzzle(s) · ${totalPieces} piece(s) · ${missingPatchBlobs} missing patch blob(s)${dupContent ? ` · ${dupContent} dup(s)` : ''}${dupConflicts ? ` · ${dupConflicts} conflict(s)` : ''}`,
      issues
    };
  }

  function checkRecallPipeline(puzzles) {
    const issues = [];
    const hasGate = !root.document || !!root.document.getElementById('recall-blind-gate');
    const hasRev = !root.document || !!root.document.getElementById('recall-revealed-section');
    const hasRecBtns = !root.document || (
      !!root.document.getElementById('rc-btn-start') &&
      !!root.document.getElementById('rc-btn-pause') &&
      !!root.document.getElementById('rc-btn-complete') &&
      !!root.document.getElementById('rc-btn-clear')
    );
    if (!hasGate || !hasRev) issues.push('Blind recall gating containers missing from DOM.');
    if (!hasRecBtns) issues.push('Start/Pause/Complete/Clear recorder buttons missing.');
    const badGrades = [];
    for (const p of puzzles) {
      for (const pc of (p.pieces || [])) {
        if (pc.lastRecallGrade && !['missed', 'partial', 'matched', 'not_assessed', 'unmarked'].includes(pc.lastRecallGrade)) {
          badGrades.push(pc.id);
        }
      }
    }
    if (badGrades.length) issues.push(`${badGrades.length} piece(s) have unrecognized recall grade value.`);
    const status = issues.length ? 'FAIL' : 'PASS';
    return {
      name: '4 · Blind Recall Gate & Self-Check Grading',
      status,
      summary: hasGate && hasRecBtns ? 'Gate active · Start/Pause/Complete/Clear ready' : 'UI wiring issue',
      issues
    };
  }

  function checkFsrsPipeline(puzzles) {
    const issues = [];
    const engineOk = !!(root.INICET_V1650?.fsrs?.applyReview);
    if (!engineOk) issues.push('FSRS-6 engine (INICET_V1650.fsrs) is not loaded.');
    let invalidRecords = 0;
    let scheduled = 0;
    let overdue = 0;
    const now = Date.now();
    const checkCard = (c) => {
      if (!c?.fsrs) return;
      scheduled++;
      const s = Number(c.fsrs.stability);
      const d = Number(c.fsrs.difficulty);
      const due = Date.parse(c.fsrs.due || '');
      if (!Number.isFinite(s) || s <= 0 || !Number.isFinite(d) || d < 1 || d > 10 || !Number.isFinite(due)) {
        invalidRecords++;
      } else if (due <= now) {
        overdue++;
      }
    };
    for (const p of puzzles) {
      checkCard(p);
      for (const pc of (p.pieces || [])) checkCard(pc);
    }
    if (invalidRecords) issues.push(`${invalidRecords} FSRS-6 record(s) have invalid stability/difficulty/due values.`);
    const status = (!engineOk || invalidRecords) ? 'FAIL' : overdue > 50 ? 'WARN' : 'PASS';
    return {
      name: '5 · FSRS-6 Scheduler & Weak-Piece Sprint',
      status,
      summary: `${scheduled} scheduled card(s) · ${overdue} overdue · engine ${engineOk ? 'ready' : 'missing'}`,
      issues
    };
  }

  async function checkStorageBackupPipeline() {
    const issues = [];
    let lsBytes = 0;
    try {
      for (let i = 0; i < root.localStorage.length; i++) {
        const k = root.localStorage.key(i);
        lsBytes += (k?.length || 0) + (root.localStorage.getItem(k)?.length || 0);
      }
    } catch {}
    const lsMB = lsBytes / 1048576;
    if (lsMB > 4.0) issues.push(`localStorage is at ${lsMB.toFixed(2)} MB (close to Safari's ~5 MB cap). Export Backup All.`);

    let quotaText = '—';
    let persisted = false;
    if (root.INICET_STORAGE?.getStorageQuota) {
      const q = await root.INICET_STORAGE.getStorageQuota();
      quotaText = `${q.usageText}${q.quota ? ' / ' + q.quotaText : ''}`;
      persisted = q.persisted;
      if (!persisted) issues.push('Browser persistent storage not granted yet (Safari may evict unused sites). Export regular backups.');
    }
    const bk = root.INICET_STORAGE?.getBackupStatus?.() || { lastAt: null, stale: true, daysAgo: null };
    if (bk.stale) issues.push(bk.lastAt ? `Last Unified Backup was ${bk.daysAgo} days ago — run 💾 Backup All.` : 'No Unified Backup exported yet — run 💾 Backup All.');
    const swOk = !!(root.navigator?.serviceWorker?.controller);
    if (!swOk) issues.push('Offline Service Worker not controlling this tab yet (reload once online to activate offline mode).');

    const status = lsMB > 4.5 ? 'FAIL' : issues.length ? 'WARN' : 'PASS';
    return {
      name: '6 · Storage, Backups & Offline PWA',
      status,
      summary: `localStorage ${lsMB.toFixed(2)} MB · IDB ${quotaText}${persisted ? ' · Persisted ✓' : ''}`,
      issues
    };
  }

  async function runAll() {
    const kb = root.INICET_READER_GET_KB ? root.INICET_READER_GET_KB() : null;
    const puzzles = root.INICET_READER_GET_PUZZLES ? root.INICET_READER_GET_PUZZLES() : [];
    const vault = root.INICET_READER_GET_VAULT ? root.INICET_READER_GET_VAULT() : [];
    const loadImg = root.INICET_READER_LOAD_IMG || null;
    const loadAudio = root.INICET_PIG_LOAD_AUDIO || null;

    const results = [
      checkKnowledgePipeline(kb, puzzles),
      await checkImagePipeline(puzzles, vault, loadImg),
      await checkPuzzleAudioPipeline(puzzles, loadAudio),
      checkRecallPipeline(puzzles),
      checkFsrsPipeline(puzzles),
      await checkStorageBackupPipeline()
    ];

    const passed = results.filter((r) => r.status === 'PASS').length;
    const warned = results.filter((r) => r.status === 'WARN').length;
    const failed = results.filter((r) => r.status === 'FAIL').length;
    return { checkedAt: new Date().toISOString(), passed, warned, failed, results };
  }

  async function runAndRender(hostId = 'smart-pig-report') {
    const host = root.document?.getElementById(hostId);
    if (host) {
      host.style.display = 'block';
      host.innerHTML = `<div class="card-sub">🐖 Running Smart Pig across all 6 pipelines…</div>`;
    }
    const report = await runAll();
    if (!host) return report;
    const overallCls = report.failed ? 'pill-rose' : report.warned ? 'pill-amber' : 'pill-done';
    host.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <span class="pill-mini ${overallCls}">${report.failed ? `${report.failed} FAIL` : report.warned ? `${report.warned} WARN` : 'ALL PASS'}</span>
          <span class="pill-mini pill-done">PASS: ${report.passed}</span>
          <span class="pill-mini pill-amber">WARN: ${report.warned}</span>
          <span class="pill-mini pill-rose">FAIL: ${report.failed}</span>
        </div>
        <button type="button" class="btn" style="min-height:24px;padding:0 8px;font-size:10px;" onclick="document.getElementById('${esc(hostId)}').style.display='none'">Hide</button>
      </div>
      <div style="display:grid;gap:6px;">
        ${report.results.map((r) => {
          const cls = r.status === 'FAIL' ? 'pill-rose' : r.status === 'WARN' ? 'pill-amber' : 'pill-done';
          return `<div class="staging-row" style="flex-direction:column;align-items:stretch;gap:4px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong style="color:#f8fafc;font-size:12px;">${esc(r.name)}</strong>
              <span class="pill-mini ${cls}">${esc(r.status)}</span>
            </div>
            <div style="font-size:10.5px;color:#94a3b8;">${esc(r.summary)}</div>
            ${r.issues.length ? `<ul style="margin:2px 0 0 16px;padding:0;font-size:11px;color:${r.status === 'FAIL' ? '#fda4af' : '#fde68a'};">${r.issues.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>` : ''}
          </div>`;
        }).join('')}
      </div>
    `;
    return report;
  }

  // === Puzzle Duplicate & Overlap Scanner (Zero-API, single-pass indexed) ===
  const SYM_RE = /[><=≥≤↑↓→]/g;
  const SYM_TEST_RE = /[><=≥≤↑↓→]/;
  const normText = (s) => String(s ?? '').normalize('NFKC').toLowerCase()
    .replace(/['’‘]/g, "'")
    .replace(/>=/g, '≥')
    .replace(/<=/g, '≤')
    .replace(/[^\p{L}\p{N}%+./><=≥≤↑↓→ -]/gu, ' ')
    .replace(/([><=≥≤↑↓→])/g, ' $1 ')
    .replace(/\s+/g, ' ')
    .replace(/^[.,;:!?/ -]+|[.,;:!?/ -]+$/g, '')
    .trim();
  const baseNormText = (norm) => norm
    .replace(SYM_RE, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.,;:!?/ -]+|[.,;:!?/ -]+$/g, '')
    .trim();
  const STOP_WORDS = new Set(['the','and','for','with','from','that','this','are','was','were','have','has','had','but','into','over','under','when','what','which','while','where','then','than','also','most','more','less','very','can','may','only','its','their','been','being','used','cause','causes','common']);
  const NEG_RE = /\b(?:no|not|without|never|absent|except|contraindicated|negative|positive)\b/g;
  const NUM_RE = /\b\d+(?:\.\d+)?(?:\s*(?:%|mg|mcg|g|kg|ml|mm|cm|iu|units?|days?|hours?|hrs?|min))?\b/g;
  const CTX_RE = /\b(?:left|right|anterior|posterior|superior|inferior|upper|lower|proximal|distal|adult|adults|pediatric|paediatric|neonate|neonates|neonatal|pregnant|pregnancy)\b/g;
  const SPINE_RE = /\b[ctls]\d{1,2}\b/g;
  const ROUTE_RE = /\b(?:iv|im|po|sc|pr|sl|io)\b/g;
  const ION_RE = /\b(?:na\+|k\+|ca2\+|mg2\+|cl-|hco3-)(?=\s|$|[.,;:!?/()])/g;
  const CLINICAL_SHORT_RE = /^(?:no|not|bp|na|na\+|k|k\+|ca|ca2\+|cl|cl-|mg|mg2\+|ml|kg|iu|mm|cm|vs|iv|im|po|sc|pr|sl|io|[ctls]\d{1,2})$/;
  const clinicalSig = (norm) => ({
    neg: (norm.match(NEG_RE) || []).sort().join('|'),
    num: (norm.match(NUM_RE) || []).sort().join('|'),
    sym: (norm.match(SYM_RE) || []).sort().join('|'),
    ctx: (norm.match(CTX_RE) || []).sort().join('|'),
    spine: (norm.match(SPINE_RE) || []).sort().join('|'),
    route: (norm.match(ROUTE_RE) || []).sort().join('|'),
    ion: (norm.match(ION_RE) || []).sort().join('|')
  });
  const hasClinicalDiff = (sigA, sigB) =>
    (sigA.neg !== sigB.neg) ||
    (sigA.num !== sigB.num) ||
    (sigA.sym !== sigB.sym) ||
    (sigA.ctx !== sigB.ctx) ||
    (sigA.spine !== sigB.spine) ||
    (sigA.route !== sigB.route) ||
    (sigA.ion !== sigB.ion);
  const toTokens = (norm) => new Set(
    norm.split(' ')
      .map((w) => w.replace(/^[.,;:!?/+-]+|[.,;:!?/-]+$/g, ''))
      .filter((w) => w && !SYM_TEST_RE.test(w) && !STOP_WORDS.has(w) && (w.length >= 3 || /\d/.test(w) || CLINICAL_SHORT_RE.test(w)))
  );
  const jaccard = (a, b) => {
    if (!a.size || !b.size) return 0;
    let inter = 0;
    for (const t of a) if (b.has(t)) inter++;
    return inter / (a.size + b.size - inter);
  };

  function checkPuzzleDuplicates(puzzlesList, opts = {}) {
    const scope = opts.scope === 'all' ? 'all' : 'active';
    const activeId = opts.activePuzzleId || null;
    const targets = scope === 'all'
      ? (Array.isArray(puzzlesList) ? puzzlesList : [])
      : (Array.isArray(puzzlesList) ? puzzlesList.filter((p) => p.id === activeId) : []);

    const items = [];
    for (const p of targets) {
      for (const pc of (p.pieces || [])) {
        const raw = String(pc.fact || pc.patchScript || pc.content || '').trim();
        const norm = normText(raw);
        const baseNorm = baseNormText(norm);
        const cueRaw = String(pc.cue || '').trim();
        const cueNorm = normText(cueRaw);
        items.push({
          puzzleId: p.id,
          puzzleLabel: `${p.subject || 'Subject'} › ${p.topic || 'Topic'} › ${p.subtopic || p.id}`,
          pieceId: pc.id,
          cue: cueRaw || '(no cue)',
          cueNorm,
          raw,
          norm,
          baseNorm,
          tokens: toTokens(norm),
          clin: clinicalSig(norm)
        });
      }
    }

    const findings = [];
    const seenPairs = new Set();
    const pairKey = (a, b) => {
      const x = `${a.puzzleId}::${a.pieceId}`;
      const y = `${b.puzzleId}::${b.pieceId}`;
      return x < y ? `${x}|${y}` : `${y}|${x}`;
    };

    // 1. Exact duplicate facts (O(N)) — run clinicalSig guard before marking EXACT_DUPLICATE
    const exactMap = new Map();
    const baseMap = new Map();
    for (const it of items) {
      if (!it.norm) continue;
      if (exactMap.has(it.norm)) {
        const orig = exactMap.get(it.norm);
        const pk = pairKey(orig, it);
        if (!seenPairs.has(pk)) {
          seenPairs.add(pk);
          const clinDiff = hasClinicalDiff(orig.clin, it.clin);
          findings.push({
            kind: clinDiff ? 'CLINICAL_CONFLICT' : 'EXACT_DUPLICATE',
            score: 1,
            shared: [],
            clinicalDiff: clinDiff,
            keep: orig,
            dup: it
          });
        }
      } else {
        exactMap.set(it.norm, it);
      }
      // Symbol-stripped collision check (e.g. "BP > 180" vs "BP < 180", "Potassium ↑" vs "Potassium ↓")
      if (it.baseNorm) {
        if (baseMap.has(it.baseNorm)) {
          const orig = baseMap.get(it.baseNorm);
          const pk = pairKey(orig, it);
          if (!seenPairs.has(pk) && hasClinicalDiff(orig.clin, it.clin)) {
            seenPairs.add(pk);
            findings.push({
              kind: 'CLINICAL_CONFLICT',
              score: 1,
              shared: [],
              clinicalDiff: true,
              keep: orig,
              dup: it
            });
          }
        } else {
          baseMap.set(it.baseNorm, it);
        }
      }
    }

    // 2. Cue collisions (same normalized cue, non-exact fact)
    const cueMap = new Map();
    for (const it of items) {
      if (!it.cueNorm || it.cueNorm.length < 3) continue;
      if (cueMap.has(it.cueNorm)) {
        const orig = cueMap.get(it.cueNorm);
        const pk = pairKey(orig, it);
        if (!seenPairs.has(pk)) {
          seenPairs.add(pk);
          const sc = jaccard(orig.tokens, it.tokens);
          findings.push({ kind: 'CUE_COLLISION', score: sc, shared: [], keep: orig, dup: it });
        }
      } else {
        cueMap.set(it.cueNorm, it);
      }
    }

    // 3. Semantic / token overlap via inverted index (threshold >= 0.55)
    const tokenIndex = new Map();
    for (let i = 0; i < items.length; i++) {
      for (const tok of items[i].tokens) {
        let bucket = tokenIndex.get(tok);
        if (!bucket) { bucket = []; tokenIndex.set(tok, bucket); }
        bucket.push(i);
      }
    }
    const maxBucket = Math.max(30, Math.floor(items.length * 0.25));
    for (let i = 0; i < items.length; i++) {
      const a = items[i];
      if (a.tokens.size < 2) continue;
      const hits = new Map();
      for (const tok of a.tokens) {
        const bucket = tokenIndex.get(tok);
        if (!bucket || bucket.length > maxBucket) continue;
        for (const j of bucket) {
          if (j <= i) continue;
          hits.set(j, (hits.get(j) || 0) + 1);
        }
      }
      for (const [j, sharedCount] of hits.entries()) {
        if (sharedCount < 2) continue;
        const b = items[j];
        const pk = pairKey(a, b);
        if (seenPairs.has(pk)) continue;
        const sc = jaccard(a.tokens, b.tokens);
        if (sc >= 0.55) {
          seenPairs.add(pk);
          const shared = [...a.tokens].filter((t) => b.tokens.has(t)).slice(0, 6);
          const clinDiff = hasClinicalDiff(a.clin, b.clin);
          findings.push({
            kind: clinDiff ? 'CLINICAL_CONFLICT' : (sc >= 0.75 ? 'HIGH_OVERLAP' : 'POSSIBLE_OVERLAP'),
            score: sc,
            shared,
            clinicalDiff: clinDiff,
            keep: a,
            dup: b
          });
        }
      }
    }

    findings.sort((x, y) => {
      const rank = { CLINICAL_CONFLICT: 0, EXACT_DUPLICATE: 1, HIGH_OVERLAP: 2, CUE_COLLISION: 3, POSSIBLE_OVERLAP: 4 };
      return (rank[x.kind] - rank[y.kind]) || (y.score - x.score);
    });

    const exact = findings.filter((f) => f.kind === 'EXACT_DUPLICATE').length;
    const conflicts = findings.filter((f) => f.kind === 'CLINICAL_CONFLICT').length;
    const overlaps = findings.filter((f) => f.kind === 'HIGH_OVERLAP' || f.kind === 'POSSIBLE_OVERLAP').length;
    const cueCollisions = findings.filter((f) => f.kind === 'CUE_COLLISION').length;
    return {
      scope,
      scannedPuzzles: targets.length,
      scannedPieces: items.length,
      exact,
      conflicts,
      overlaps,
      cueCollisions,
      total: findings.length,
      findings
    };
  }

  let lastDupScope = 'active';
  function runPuzzleDupCheck(scope = lastDupScope, hostId = 'puzzle-dup-report') {
    lastDupScope = scope === 'all' ? 'all' : 'active';
    const host = root.document?.getElementById(hostId);
    const list = (typeof root.INICET_FLOW?.getPuzzlesList === 'function' ? root.INICET_FLOW.getPuzzlesList() : null)
      || (typeof puzzles !== 'undefined' && Array.isArray(puzzles) ? puzzles : []);
    const active = typeof getActivePuzzle === 'function' ? getActivePuzzle() : (typeof root.getActivePuzzle === 'function' ? root.getActivePuzzle() : null);
    const report = checkPuzzleDuplicates(list, { scope: lastDupScope, activePuzzleId: active?.id || null });
    if (!host) return report;
    host.style.display = 'block';
    const badgeCls = (report.exact || report.conflicts) ? 'pill-rose' : (report.overlaps || report.cueCollisions) ? 'pill-amber' : 'pill-done';
    const labelOf = (k) => k === 'CLINICAL_CONFLICT' ? '⚠ CONFLICT' : k === 'EXACT_DUPLICATE' ? 'EXACT DUP' : k === 'HIGH_OVERLAP' ? 'HIGH OVERLAP' : k === 'CUE_COLLISION' ? 'SAME CUE' : 'OVERLAP';
    const clsOf = (k) => (k === 'CLINICAL_CONFLICT' || k === 'EXACT_DUPLICATE') ? 'pill-rose' : k === 'HIGH_OVERLAP' ? 'pill-amber' : 'pill-patch';
    host.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <strong style="font-size:12.5px;color:#f8fafc;">🔍 Puzzle Duplicate &amp; Overlap Check</strong>
          <span class="pill-mini ${badgeCls}">${report.total ? `${report.total} flagged` : 'Clean ✓'}</span>
          <span class="pill-mini pill-rose">Exact: ${report.exact}</span>
          ${report.conflicts ? `<span class="pill-mini pill-rose">Conflict: ${report.conflicts}</span>` : ''}
          <span class="pill-mini pill-amber">Overlap: ${report.overlaps}</span>
          <span class="pill-mini pill-patch">Same Cue: ${report.cueCollisions}</span>
          <span class="pill-mini pill-empty">${report.scannedPieces} pcs · ${report.scannedPuzzles} puzzle(s)</span>
        </div>
        <div style="display:flex;gap:5px;flex-wrap:wrap;">
          <button type="button" class="btn ${lastDupScope === 'active' ? 'btn-soft-cyan' : ''}" style="min-height:24px;padding:0 8px;font-size:10px;" onclick="INICET_PIG.runPuzzleDupCheck('active')">This Puzzle</button>
          <button type="button" class="btn ${lastDupScope === 'all' ? 'btn-soft-cyan' : ''}" style="min-height:24px;padding:0 8px;font-size:10px;" onclick="INICET_PIG.runPuzzleDupCheck('all')">All Puzzles</button>
          <button type="button" class="btn" style="min-height:24px;padding:0 8px;font-size:10px;" onclick="document.getElementById('${esc(hostId)}').style.display='none'">Hide</button>
        </div>
      </div>
      ${report.total === 0
        ? `<div class="card-sub" style="color:#6ee7b7;">✅ No duplicate pieces, overlapping facts (≥55% similarity), or cue collisions found in ${lastDupScope === 'all' ? 'any puzzle' : 'this puzzle'}.</div>`
        : `<div style="display:grid;gap:7px;max-height:360px;overflow-y:auto;">
            ${report.findings.slice(0, 60).map((f) => `
              <div class="staging-row" style="flex-direction:column;align-items:stretch;gap:5px;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                  <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                    <span class="pill-mini ${clsOf(f.kind)}">${labelOf(f.kind)}</span>
                    <span style="font-size:10.5px;color:#cbd5e1;">${Math.round(f.score * 100)}% similarity${f.shared.length ? ` · shared: ${esc(f.shared.join(', '))}` : ''}${f.clinicalDiff ? ' · clinical detail differs!' : ''}</span>
                  </div>
                  <button type="button" class="btn btn-soft-rose" style="min-height:22px;padding:0 8px;font-size:10px;" onclick="INICET_PIG.removeDupPiece('${esc(f.dup.puzzleId)}','${esc(f.dup.pieceId)}')">🗑 Remove Duplicate</button>
                </div>
                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:6px;font-size:11px;">
                  <div style="background:rgba(16,185,129,0.08);border:1px solid rgba(16,185,129,0.3);border-radius:6px;padding:5px 7px;">
                    <div style="font-size:9.5px;color:#6ee7b7;font-weight:800;">KEEP · ${esc(f.keep.cue)}${lastDupScope === 'all' ? ` (${esc(f.keep.puzzleLabel)})` : ''}</div>
                    <div style="color:#e2e8f0;margin-top:2px;">${esc((f.keep.raw || '').slice(0, 180))}</div>
                  </div>
                  <div style="background:rgba(244,63,94,0.08);border:1px solid rgba(244,63,94,0.3);border-radius:6px;padding:5px 7px;">
                    <div style="font-size:9.5px;color:#fda4af;font-weight:800;">COPY · ${esc(f.dup.cue)}${lastDupScope === 'all' ? ` (${esc(f.dup.puzzleLabel)})` : ''}</div>
                    <div style="color:#e2e8f0;margin-top:2px;">${esc((f.dup.raw || '').slice(0, 180))}</div>
                  </div>
                </div>
              </div>
            `).join('')}
            ${report.total > 60 ? `<div class="card-sub">Showing first 60 of ${report.total} flagged pairs.</div>` : ''}
          </div>`}
    `;
    return report;
  }

  function removeDupPiece(puzzleId, pieceId) {
    const active = typeof getActivePuzzle === 'function' ? getActivePuzzle() : (typeof root.getActivePuzzle === 'function' ? root.getActivePuzzle() : null);
    if (active && active.id === puzzleId && typeof deletePuzzlePiece === 'function') {
      deletePuzzlePiece(pieceId);
    } else {
      const list = (typeof root.INICET_FLOW?.getPuzzlesList === 'function' ? root.INICET_FLOW.getPuzzlesList() : null)
        || (typeof puzzles !== 'undefined' && Array.isArray(puzzles) ? puzzles : []);
      const p = list.find((x) => x.id === puzzleId);
      if (!p || !Array.isArray(p.pieces)) return;
      const idx = p.pieces.findIndex((x) => x.id === pieceId);
      if (idx < 0) return;
      p.pieces.splice(idx, 1);
      if (typeof persistPuzzles === 'function') persistPuzzles();
      if (root.INICET_STORAGE?.savePuzzles) root.INICET_STORAGE.savePuzzles(list).catch(() => {});
      if (typeof renderActivePuzzle === 'function') renderActivePuzzle();
      if (typeof showToast === 'function') showToast('Removed duplicate piece.');
    }
    runPuzzleDupCheck(lastDupScope);
  }

  root.INICET_PIG = Object.freeze({
    checkKnowledgePipeline,
    checkImagePipeline,
    checkPuzzleAudioPipeline,
    checkRecallPipeline,
    checkFsrsPipeline,
    checkStorageBackupPipeline,
    checkPuzzleDuplicates,
    runPuzzleDupCheck,
    removeDupPiece,
    runAll,
    runAndRender
  });
})(window);

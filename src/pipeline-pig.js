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
  const DUP_IGNORE_KEY = 'inicet_dup_ignore_pairs_v1';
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
  // Safe medical abbreviation & synonym expansion (preserves symbols, numbers, doses, sides, levels, negations)
  const MED_SYNONYM_RULES = [
    [/\bcn\s*(?:vii|7)\b/g, 'facial nerve'],
    [/\bcn\s*(?:iii|3)\b/g, 'oculomotor nerve'],
    [/\bcn\s*(?:v|5)\b/g, 'trigeminal nerve'],
    [/\bcn\s*(?:x|10)\b/g, 'vagus nerve'],
    [/\bsphenopalatine\b/g, 'pterygopalatine'],
    [/\bant\.?(?=\s|$|[.,;:!?/()])/g, 'anterior'],
    [/\bpost\.?(?=\s|$|[.,;:!?/()])/g, 'posterior'],
    [/\bsup\.?(?=\s|$|[.,;:!?/()])/g, 'superior'],
    [/\binf\.?(?=\s|$|[.,;:!?/()])/g, 'inferior'],
    [/\bprox\.?(?=\s|$|[.,;:!?/()])/g, 'proximal'],
    [/\bdist\.?(?=\s|$|[.,;:!?/()])/g, 'distal'],
    [/\bgpn\b/g, 'greater petrosal nerve'],
    [/\bm\/c\b/g, 'most common'],
    [/\bdoc\b/g, 'drug of choice'],
    [/\bioc\b/g, 'investigation of choice'],
    [/\btx\b/g, 'treatment'],
    [/\bdx\b/g, 'diagnosis'],
    [/\bhx\b/g, 'history'],
    [/\bb\/l\b/g, 'bilateral'],
    [/\bu\/l\b/g, 'unilateral'],
    [/\bhtn\b/g, 'hypertension'],
    [/\bdm\b/g, 'diabetes mellitus'],
    [/\bsah\b/g, 'subarachnoid hemorrhage'],
    [/\bmi\b/g, 'myocardial infarction'],
    [/\btb\b/g, 'tuberculosis']
  ];
  function expandMedSynonyms(norm) {
    let out = String(norm ?? '');
    for (const [re, rep] of MED_SYNONYM_RULES) out = out.replace(re, rep);
    return out.replace(/\s+/g, ' ').trim();
  }
  const STOP_WORDS = new Set(['the','and','for','with','from','that','this','are','was','were','have','has','had','but','into','over','under','when','what','which','while','where','then','than','also','most','more','less','very','can','may','only','its','their','been','being','used','cause','causes','common']);
  const NEG_RE = /\b(?:no|not|without|never|absent|except|contraindicated|negative|positive)\b/g;
  const NUM_RE = /\b\d+(?:\.\d+)?(?:\s*(?:%|mg|mcg|g|kg|ml|mm|cm|iu|units?|days?|hours?|hrs?|min))?\b/g;
  const CTX_RE = /\b(?:left|right|anterior|posterior|superior|inferior|upper|lower|proximal|distal|bilateral|unilateral|adult|adults|pediatric|paediatric|neonate|neonates|neonatal|pregnant|pregnancy)\b/g;
  const NERVE_RE = /\b(?:facial|trigeminal|oculomotor|vagus)\s+nerve\b/g;
  const SPINE_RE = /\b[ctls]\d{1,2}\b/g;
  const ROUTE_RE = /\b(?:iv|im|po|sc|pr|sl|io)\b/g;
  const ION_RE = /\b(?:na\+|k\+|ca2\+|mg2\+|cl-|hco3-)(?=\s|$|[.,;:!?/()])/g;
  const CLINICAL_SHORT_RE = /^(?:no|not|bp|na|na\+|k|k\+|ca|ca2\+|cl|cl-|mg|mg2\+|ml|kg|iu|mm|cm|vs|iv|im|po|sc|pr|sl|io|[ctls]\d{1,2})$/;
  const clinicalSig = (norm) => ({
    neg: (norm.match(NEG_RE) || []).sort().join('|'),
    num: (norm.match(NUM_RE) || []).sort().join('|'),
    sym: (norm.match(SYM_RE) || []).sort().join('|'),
    ctx: (norm.match(CTX_RE) || []).sort().join('|'),
    nerve: (norm.match(NERVE_RE) || []).sort().join('|'),
    spine: (norm.match(SPINE_RE) || []).sort().join('|'),
    route: (norm.match(ROUTE_RE) || []).sort().join('|'),
    ion: (norm.match(ION_RE) || []).sort().join('|')
  });
  const hasClinicalDiff = (sigA, sigB) =>
    (sigA.neg !== sigB.neg) ||
    (sigA.num !== sigB.num) ||
    (sigA.sym !== sigB.sym) ||
    (sigA.ctx !== sigB.ctx) ||
    (sigA.nerve !== sigB.nerve) ||
    (sigA.spine !== sigB.spine) ||
    (sigA.route !== sigB.route) ||
    (sigA.ion !== sigB.ion);
  const toTokens = (norm) => new Set(
    expandMedSynonyms(norm).split(' ')
      .map((w) => w.replace(/^[.,;:!?/+-]+|[.,;:!?/-]+$/g, ''))
      .filter((w) => w && !SYM_TEST_RE.test(w) && !STOP_WORDS.has(w) && (w.length >= 3 || /\d/.test(w) || CLINICAL_SHORT_RE.test(w)))
  );
  const jaccard = (a, b) => {
    if (!a.size || !b.size) return 0;
    let inter = 0;
    for (const t of a) if (b.has(t)) inter++;
    return inter / (a.size + b.size - inter);
  };

  function makePairKey(puzzleIdA, pieceIdA, puzzleIdB, pieceIdB) {
    const x = `${puzzleIdA}::${pieceIdA}`;
    const y = `${puzzleIdB}::${pieceIdB}`;
    return x < y ? `${x}|${y}` : `${y}|${x}`;
  }
  function getDismissedPairs() {
    try {
      const raw = root.localStorage?.getItem(DUP_IGNORE_KEY);
      if (!raw) return new Set();
      const arr = JSON.parse(raw);
      return new Set(Array.isArray(arr) ? arr.map(String) : []);
    } catch { return new Set(); }
  }
  function saveDismissedPairs(set) {
    try { root.localStorage?.setItem(DUP_IGNORE_KEY, JSON.stringify([...set])); return true; } catch { return false; }
  }

  function renderWordDiffHtml(textA, textB) {
    const wordsA = String(textA ?? '').trim().split(/\s+/).filter(Boolean);
    const wordsB = String(textB ?? '').trim().split(/\s+/).filter(Boolean);
    const keyOf = (w) => String(w).normalize('NFKC').toLowerCase().replace(/^[.,;:!?()[\]"']+|[.,;:!?()[\]"']+$/g, '');
    const setA = new Set(wordsA.map(keyOf).filter(Boolean));
    const setB = new Set(wordsB.map(keyOf).filter(Boolean));
    const markStyleA = 'background:rgba(244,63,94,0.28);color:#ffe4e6;padding:0 3px;border-radius:3px;';
    const markStyleB = 'background:rgba(16,185,129,0.28);color:#d1fae5;padding:0 3px;border-radius:3px;';
    const renderSide = (words, otherSet, markStyle) => words.map((w) => {
      const k = keyOf(w);
      return (k && !otherSet.has(k)) ? `<mark style="${markStyle}">${esc(w)}</mark>` : esc(w);
    }).join(' ');
    return `<div class="dup-diff-grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:6px;font-size:11px;">
      <div style="background:rgba(16,185,129,0.08);border:1px solid rgba(16,185,129,0.3);border-radius:6px;padding:5px 7px;">
        <div style="font-size:9px;color:#6ee7b7;font-weight:800;margin-bottom:2px;">A</div>
        <div style="color:#e2e8f0;line-height:1.4;">${renderSide(wordsA, setB, markStyleA) || '<span style="color:#64748b;">(empty)</span>'}</div>
      </div>
      <div style="background:rgba(244,63,94,0.08);border:1px solid rgba(244,63,94,0.3);border-radius:6px;padding:5px 7px;">
        <div style="font-size:9px;color:#fda4af;font-weight:800;margin-bottom:2px;">B</div>
        <div style="color:#e2e8f0;line-height:1.4;">${renderSide(wordsB, setA, markStyleB) || '<span style="color:#64748b;">(empty)</span>'}</div>
      </div>
    </div>`;
  }

  function checkPuzzleDuplicates(puzzlesList, opts = {}) {
    const scope = opts.scope === 'all' ? 'all' : 'active';
    const activeId = opts.activePuzzleId || null;
    const targets = scope === 'all'
      ? (Array.isArray(puzzlesList) ? puzzlesList : [])
      : (Array.isArray(puzzlesList) ? puzzlesList.filter((p) => p.id === activeId) : []);
    const dismissed = opts.includeDismissed ? new Set() : getDismissedPairs();

    const items = [];
    for (const p of targets) {
      for (const pc of (p.pieces || [])) {
        const raw = String(pc.fact || pc.patchScript || pc.content || '').trim();
        const norm = normText(raw);
        const synNorm = expandMedSynonyms(norm);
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
          synNorm,
          baseNorm,
          tokens: toTokens(norm),
          clin: clinicalSig(synNorm),
          conflictFlag: !!pc.conflictFlag
        });
      }
    }

    const findings = [];
    const seenPairs = new Set();
    const pairKey = (a, b) => makePairKey(a.puzzleId, a.pieceId, b.puzzleId, b.pieceId);
    let skippedDismissed = 0;
    const isDismissed = (pk) => {
      if (dismissed.has(pk)) { skippedDismissed++; return true; }
      return false;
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
          if (!isDismissed(pk)) {
            const clinDiff = hasClinicalDiff(orig.clin, it.clin);
            findings.push({
              kind: clinDiff ? 'CLINICAL_CONFLICT' : 'EXACT_DUPLICATE',
              score: 1,
              shared: [],
              clinicalDiff: clinDiff,
              pairKey: pk,
              keep: orig,
              dup: it
            });
          }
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
            if (!isDismissed(pk)) {
              findings.push({
                kind: 'CLINICAL_CONFLICT',
                score: 1,
                shared: [],
                clinicalDiff: true,
                pairKey: pk,
                keep: orig,
                dup: it
              });
            }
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
          if (!isDismissed(pk)) {
            const sc = jaccard(orig.tokens, it.tokens);
            findings.push({ kind: 'CUE_COLLISION', score: sc, shared: [], clinicalDiff: false, pairKey: pk, keep: orig, dup: it });
          }
        }
      } else {
        cueMap.set(it.cueNorm, it);
      }
    }

    // 3. Semantic / synonym / token overlap via inverted index (threshold >= 0.55)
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
          if (!isDismissed(pk)) {
            const shared = [...a.tokens].filter((t) => b.tokens.has(t)).slice(0, 6);
            const clinDiff = hasClinicalDiff(a.clin, b.clin);
            const synonymMatch = a.norm !== b.norm && (a.synNorm === b.synNorm || (a.synNorm !== a.norm || b.synNorm !== b.norm));
            findings.push({
              kind: clinDiff ? 'CLINICAL_CONFLICT' : (sc >= 0.75 ? 'HIGH_OVERLAP' : 'POSSIBLE_OVERLAP'),
              score: sc,
              shared,
              clinicalDiff: clinDiff,
              synonymMatch,
              pairKey: pk,
              keep: a,
              dup: b
            });
          }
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
      dismissedCount: dismissed.size,
      skippedDismissed,
      total: findings.length,
      findings
    };
  }

  let lastDupScope = 'active';
  let lastUndoSnapshot = null;

  function resolvePuzzlesList(opts) {
    if (Array.isArray(opts?.puzzlesList)) return opts.puzzlesList;
    return (typeof root.INICET_FLOW?.getPuzzlesList === 'function' ? root.INICET_FLOW.getPuzzlesList() : null)
      || (Array.isArray(root.puzzles) ? root.puzzles : null)
      || (typeof puzzles !== 'undefined' && Array.isArray(puzzles) ? puzzles : []);
  }
  function resolveVaultList(opts) {
    if (Array.isArray(opts?.vault)) return opts.vault;
    return (typeof root.INICET_READER_GET_VAULT === 'function' ? root.INICET_READER_GET_VAULT() : null)
      || (Array.isArray(root.imageVaultIndex) ? root.imageVaultIndex : null)
      || (typeof imageVaultIndex !== 'undefined' && Array.isArray(imageVaultIndex) ? imageVaultIndex : []);
  }
  function notify(msg) {
    if (typeof showToast === 'function') showToast(msg);
    else if (typeof root.showToast === 'function') root.showToast(msg);
  }
  function persistAllPuzzles(list) {
    if (typeof persistPuzzles === 'function') persistPuzzles();
    else if (typeof root.persistPuzzles === 'function') root.persistPuzzles();
    if (root.INICET_STORAGE?.savePuzzles) root.INICET_STORAGE.savePuzzles(list).catch(() => {});
    if (typeof renderActivePuzzle === 'function') renderActivePuzzle();
    else if (typeof root.renderActivePuzzle === 'function') root.renderActivePuzzle();
  }
  function snapshotForUndo(list, label) {
    try {
      lastUndoSnapshot = { label, at: new Date().toISOString(), puzzles: JSON.parse(JSON.stringify(list)) };
    } catch { lastUndoSnapshot = null; }
  }
  function findPieceRef(list, puzzleId, pieceId) {
    const p = list.find((x) => String(x?.id || '') === String(puzzleId));
    if (!p || !Array.isArray(p.pieces)) return null;
    const idx = p.pieces.findIndex((x) => String(x?.id || '') === String(pieceId));
    if (idx < 0) return null;
    return { puzzle: p, idx, piece: p.pieces[idx] };
  }
  function archivePiece(puzzle, piece, reason) {
    if (!Array.isArray(puzzle.archivedPieces)) puzzle.archivedPieces = [];
    puzzle.archivedPieces.push({ ...JSON.parse(JSON.stringify(piece)), archivedAt: new Date().toISOString(), archiveReason: reason });
  }
  function unionStrings(a, b) {
    return [...new Set([...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])].map((x) => String(x ?? '').trim()).filter(Boolean))];
  }
  function unionImages(a, b) {
    const out = [];
    const seen = new Set();
    for (const raw of [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])]) {
      if (!raw) continue;
      const key = typeof raw === 'string' ? raw.trim() : String(raw.key || raw.imageId || raw.id || '').trim();
      if (!key || seen.has(key.toLowerCase())) continue;
      seen.add(key.toLowerCase());
      out.push(typeof raw === 'string' ? { key } : JSON.parse(JSON.stringify(raw)));
    }
    return out;
  }
  function unionOccurrences(a, b) {
    const out = [];
    const seen = new Set();
    for (const raw of [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])]) {
      if (raw == null) continue;
      const sig = typeof raw === 'object' ? String(raw.id || JSON.stringify(raw)) : String(raw);
      if (!sig || seen.has(sig)) continue;
      seen.add(sig);
      out.push(typeof raw === 'object' ? JSON.parse(JSON.stringify(raw)) : raw);
    }
    return out;
  }
  function pickHigherPriority(a, b) {
    const rank = { A: 3, B: 2, C: 1 };
    const pa = String(a || '').toUpperCase(), pb = String(b || '').toUpperCase();
    if ((rank[pa] || 0) >= (rank[pb] || 0)) return pa || pb || undefined;
    return pb;
  }
  function pickBestGrade(a, b) {
    const rank = { matched: 3, partial: 2, missed: 1, unreviewed: 0 };
    return (rank[a] || 0) >= (rank[b] || 0) ? (a || b) : b;
  }
  function pickBestFsrs(fa, fb) {
    if (!fa && !fb) return null;
    if (!fa) return JSON.parse(JSON.stringify(fb));
    if (!fb) return JSON.parse(JSON.stringify(fa));
    const ra = Number(fa.reps || 0), rb = Number(fb.reps || 0);
    let best = ra > rb ? fa : rb > ra ? fb : (Number(fa.stability || 0) >= Number(fb.stability || 0) ? fa : fb);
    if (String(fb.lastReview || '') > String(fa.lastReview || '') && ra === rb && Number(fb.stability || 0) === Number(fa.stability || 0)) best = fb;
    const merged = JSON.parse(JSON.stringify(best));
    merged.reps = Math.max(ra, rb);
    merged.lapses = Math.max(Number(fa.lapses || 0), Number(fb.lapses || 0));
    return merged;
  }
  function mergePieceMetadataIntoWinner(winner, loser, winPuzzle, losePuzzle) {
    winner.sourceOccurrences = unionOccurrences(winner.sourceOccurrences, loser.sourceOccurrences);
    winner.sourcePageIds = unionStrings(winner.sourcePageIds, loser.sourcePageIds);
    winner.visualImages = unionImages(winner.visualImages, loser.visualImages);
    if (Array.isArray(winner.images) || Array.isArray(loser.images)) {
      winner.images = unionImages(winner.images, loser.images);
    }
    if (Array.isArray(winner.imgIds) || Array.isArray(loser.imgIds)) {
      winner.imgIds = unionStrings(winner.imgIds, loser.imgIds);
    }
    if (winner.visualImages.length || (winner.images && winner.images.length)) winner.hasVisualImage = true;
    const pri = pickHigherPriority(winner.priority, loser.priority);
    if (pri) winner.priority = pri;
    const bestStars = Math.max(Number(winner.stars || 0), Number(loser.stars || 0));
    if (bestStars > 0) winner.stars = bestStars;
    if (losePuzzle && Number(losePuzzle.stars || 0) > Number(winPuzzle.stars || 0)) {
      winPuzzle.stars = Number(losePuzzle.stars || 0);
    }
    const mergedFsrs = pickBestFsrs(winner.fsrs, loser.fsrs);
    if (mergedFsrs) winner.fsrs = mergedFsrs;
    if (winner.lastRecallGrade || loser.lastRecallGrade) {
      winner.lastRecallGrade = pickBestGrade(winner.lastRecallGrade, loser.lastRecallGrade);
    }
    const maxStreak = Math.max(Number(winner.streak || 0), Number(loser.streak || 0));
    if (maxStreak > 0) winner.streak = maxStreak;
    const maxReps = Math.max(Number(winner.reps || 0), Number(loser.reps || 0));
    if (maxReps > 0) winner.reps = maxReps;
    const maxLapses = Math.max(Number(winner.lapses || 0), Number(loser.lapses || 0));
    if (maxLapses > 0) winner.lapses = maxLapses;
    if (!winner.cue && loser.cue) winner.cue = loser.cue;
    if (!winner.hintQ && loser.hintQ) winner.hintQ = loser.hintQ;
    if (!winner.patchScript && loser.patchScript) winner.patchScript = loser.patchScript;
    winner.mergedFromIds = unionStrings(winner.mergedFromIds, [loser.id]);
    winner.updatedAt = new Date().toISOString();
  }

  function mergeDupPair(keepPuzzleId, keepPieceId, dropPuzzleId, dropPieceId, opts = {}) {
    if (keepPuzzleId === dropPuzzleId && keepPieceId === dropPieceId) return { ok: false, reason: 'SAME_PIECE' };
    const list = resolvePuzzlesList(opts);
    const keepRef = findPieceRef(list, keepPuzzleId, keepPieceId);
    const dropRef = findPieceRef(list, dropPuzzleId, dropPieceId);
    if (!keepRef || !dropRef) return { ok: false, reason: 'PIECE_NOT_FOUND' };
    snapshotForUndo(list, 'Merge');
    mergePieceMetadataIntoWinner(keepRef.piece, dropRef.piece, keepRef.puzzle, dropRef.puzzle);
    archivePiece(dropRef.puzzle, dropRef.piece, `MERGED_INTO:${keepPieceId}`);
    dropRef.puzzle.pieces.splice(dropRef.idx, 1);
    persistAllPuzzles(list);
    notify(`Merged duplicate into "${keepRef.piece.cue || keepPieceId}". Tap Undo to revert.`);
    if (!opts.silent) runPuzzleDupCheck(lastDupScope);
    return { ok: true, keptId: keepPieceId, droppedId: dropPieceId, merged: keepRef.piece };
  }

  function extractUniqueNuance(textA, textB) {
    const a = String(textA || '').trim();
    const b = String(textB || '').trim();
    if (!b) return '';
    const normA = normText(a);
    const sentences = b.split(/(?<=[.;?!])\s+/).map((s) => s.trim()).filter(Boolean);
    const novelSentences = sentences.filter((s) => {
      const ns = normText(s);
      return ns && !normA.includes(ns);
    });
    if (novelSentences.length && novelSentences.join(' ') !== b) {
      return novelSentences.join(' ');
    }
    const toksA = new Set(a.toLowerCase().split(/\s+/).map((w) => w.replace(/^[.,;:!?()[\]"']+|[.,;:!?()[\]"']+$/g, '')).filter(Boolean));
    const novelWords = b.split(/\s+/).filter((w) => {
      const k = w.toLowerCase().replace(/^[.,;:!?()[\]"']+|[.,;:!?()[\]"']+$/g, '');
      return k && !toksA.has(k);
    });
    return novelWords.length ? novelWords.join(' ') : b;
  }

  function appendDupNuance(keepPuzzleId, keepPieceId, dropPuzzleId, dropPieceId, opts = {}) {
    if (keepPuzzleId === dropPuzzleId && keepPieceId === dropPieceId) return { ok: false, reason: 'SAME_PIECE' };
    const list = resolvePuzzlesList(opts);
    const keepRef = findPieceRef(list, keepPuzzleId, keepPieceId);
    const dropRef = findPieceRef(list, dropPuzzleId, dropPieceId);
    if (!keepRef || !dropRef) return { ok: false, reason: 'PIECE_NOT_FOUND' };
    snapshotForUndo(list, 'Append Nuance');
    const nuance = extractUniqueNuance(`${keepRef.piece.fact || ''} ${keepRef.piece.patchScript || ''}`, dropRef.piece.fact || dropRef.piece.patchScript || '');
    if (nuance) {
      const existingPatch = String(keepRef.piece.patchScript || '').trim();
      keepRef.piece.patchScript = existingPatch ? `${existingPatch}\nNuance: ${nuance}` : `Nuance: ${nuance}`;
    }
    mergePieceMetadataIntoWinner(keepRef.piece, dropRef.piece, keepRef.puzzle, dropRef.puzzle);
    archivePiece(dropRef.puzzle, dropRef.piece, `NUANCE_APPENDED_TO:${keepPieceId}`);
    dropRef.puzzle.pieces.splice(dropRef.idx, 1);
    persistAllPuzzles(list);
    notify(`Appended nuance to "${keepRef.piece.cue || keepPieceId}". Tap Undo to revert.`);
    if (!opts.silent) runPuzzleDupCheck(lastDupScope);
    return { ok: true, keptId: keepPieceId, droppedId: dropPieceId, nuance, merged: keepRef.piece };
  }

  function dismissDupPair(puzzleIdA, pieceIdA, puzzleIdB, pieceIdB, opts = {}) {
    const pk = makePairKey(puzzleIdA, pieceIdA, puzzleIdB, pieceIdB);
    const set = getDismissedPairs();
    set.add(pk);
    saveDismissedPairs(set);
    notify('Dismissed pair — remembered so it will not be flagged again.');
    if (!opts.silent) runPuzzleDupCheck(lastDupScope);
    return { ok: true, pairKey: pk, dismissedCount: set.size };
  }

  function resetDismissedPairs(opts = {}) {
    const count = getDismissedPairs().size;
    try { root.localStorage?.removeItem(DUP_IGNORE_KEY); } catch {}
    notify(`Reset ${count} dismissed pair(s).`);
    if (!opts.silent) runPuzzleDupCheck(lastDupScope);
    return { ok: true, cleared: count };
  }

  function flagDupAsConflict(puzzleIdA, pieceIdA, puzzleIdB, pieceIdB, opts = {}) {
    const list = resolvePuzzlesList(opts);
    const refA = findPieceRef(list, puzzleIdA, pieceIdA);
    const refB = findPieceRef(list, puzzleIdB, pieceIdB);
    if (!refA || !refB) return { ok: false, reason: 'PIECE_NOT_FOUND' };
    const now = new Date().toISOString();
    refA.piece.conflictFlag = true;
    refA.piece.conflictWithId = pieceIdB;
    refA.piece.conflictMarkedAt = now;
    refB.piece.conflictFlag = true;
    refB.piece.conflictWithId = pieceIdA;
    refB.piece.conflictMarkedAt = now;
    persistAllPuzzles(list);
    notify('Flagged both pieces as Conflict — neither was merged or deleted.');
    if (!opts.silent) runPuzzleDupCheck(lastDupScope);
    return { ok: true, flagged: [pieceIdA, pieceIdB] };
  }

  function undoLastDupAction(opts = {}) {
    if (!lastUndoSnapshot) return { ok: false, reason: 'NO_UNDO_SNAPSHOT' };
    const list = resolvePuzzlesList(opts);
    const { label, puzzles: restored } = lastUndoSnapshot;
    list.splice(0, list.length, ...JSON.parse(JSON.stringify(restored)));
    lastUndoSnapshot = null;
    persistAllPuzzles(list);
    notify(`Undid "${label}" — restored previous puzzle state.`);
    if (!opts.silent) runPuzzleDupCheck(lastDupScope);
    return { ok: true, action: label };
  }

  function removeAllExactDups(opts = {}) {
    const list = resolvePuzzlesList(opts);
    const active = typeof getActivePuzzle === 'function' ? getActivePuzzle() : (typeof root.getActivePuzzle === 'function' ? root.getActivePuzzle() : null);
    const scope = opts.scope || lastDupScope;
    const report = checkPuzzleDuplicates(list, { scope, activePuzzleId: active?.id || null });
    const exactPairs = report.findings.filter((f) => f.kind === 'EXACT_DUPLICATE' && !f.clinicalDiff);
    if (!exactPairs.length) {
      notify('No 100% exact duplicates (with zero clinical diff) to remove.');
      return { ok: true, removed: 0 };
    }
    if (!opts.skipConfirm && typeof root.confirm === 'function') {
      const preview = exactPairs.slice(0, 10).map((f) => `• ${(f.dup.raw || '').slice(0, 80)}`).join('\n');
      const ok = root.confirm(`Remove ${exactPairs.length} exact 100% duplicate piece(s)?\n(Only literal matches with ZERO clinical difference are included; you can Undo afterwards.)\n\n${preview}${exactPairs.length > 10 ? `\n…and ${exactPairs.length - 10} more.` : ''}`);
      if (!ok) return { ok: false, cancelled: true, removed: 0 };
    }
    snapshotForUndo(list, `Remove ${exactPairs.length} Exact Dup(s)`);
    let removed = 0;
    const droppedKeys = new Set();
    for (const f of exactPairs) {
      const dk = `${f.dup.puzzleId}::${f.dup.pieceId}`;
      if (droppedKeys.has(dk)) continue;
      const keepRef = findPieceRef(list, f.keep.puzzleId, f.keep.pieceId);
      const dropRef = findPieceRef(list, f.dup.puzzleId, f.dup.pieceId);
      if (!keepRef || !dropRef) continue;
      mergePieceMetadataIntoWinner(keepRef.piece, dropRef.piece, keepRef.puzzle, dropRef.puzzle);
      archivePiece(dropRef.puzzle, dropRef.piece, `AUTO_DEDUP_EXACT_INTO:${f.keep.pieceId}`);
      dropRef.puzzle.pieces.splice(dropRef.idx, 1);
      droppedKeys.add(dk);
      removed++;
    }
    persistAllPuzzles(list);
    notify(`Removed ${removed} exact duplicate piece(s). Tap Undo to revert.`);
    if (!opts.silent) runPuzzleDupCheck(scope);
    return { ok: true, removed };
  }

  function removeDupPiece(puzzleId, pieceId, opts = {}) {
    const list = resolvePuzzlesList(opts);
    snapshotForUndo(list, 'Delete Extra');
    const active = typeof getActivePuzzle === 'function' ? getActivePuzzle() : (typeof root.getActivePuzzle === 'function' ? root.getActivePuzzle() : null);
    if (!opts.puzzlesList && active && active.id === puzzleId && typeof deletePuzzlePiece === 'function') {
      deletePuzzlePiece(pieceId);
    } else {
      const ref = findPieceRef(list, puzzleId, pieceId);
      if (!ref) return { ok: false, reason: 'PIECE_NOT_FOUND' };
      archivePiece(ref.puzzle, ref.piece, 'DUP_DELETED');
      ref.puzzle.pieces.splice(ref.idx, 1);
      persistAllPuzzles(list);
      notify('Archived & removed duplicate piece. Tap Undo to revert.');
    }
    if (!opts.silent) runPuzzleDupCheck(lastDupScope);
    return { ok: true, removedId: pieceId };
  }

  // === Unmatched / Unclassified Image Tray Helpers ===
  function extractPieceImageKey(im) {
    if (!im) return '';
    if (typeof im === 'string') return im.trim();
    return String(im.key || im.imageId || im.id || '').trim();
  }
  function getUnmatchedVaultImages(vault, puzzlesList) {
    const vList = Array.isArray(vault) ? vault : resolveVaultList();
    const pList = Array.isArray(puzzlesList) ? puzzlesList : resolvePuzzlesList();
    const linkedLower = new Set();
    for (const p of pList) {
      for (const pc of (p?.pieces || [])) {
        for (const arr of [pc?.visualImages, pc?.images]) {
          if (!Array.isArray(arr)) continue;
          for (const im of arr) {
            const k = extractPieceImageKey(im);
            if (k) linkedLower.add(k.toLowerCase());
          }
        }
      }
    }
    const out = [];
    for (const v of vList) {
      const id = String(v?.imageId || v?.id || '').trim();
      if (!id) continue;
      const subj = String(v?.subject || '').trim().toLowerCase();
      const top = String(v?.topic || '').trim().toLowerCase();
      const sub = String(v?.subtopic || '').trim().toLowerCase();
      const isUnclassified = !subj || subj === 'unclassified' || !top || top === 'unclassified' || !sub || sub === 'unclassified';
      const isUnlinked = !linkedLower.has(id.toLowerCase());
      if (isUnclassified || isUnlinked) {
        const reasons = [];
        if (isUnclassified) reasons.push('unclassified');
        if (isUnlinked) reasons.push('unlinked');
        out.push({ ...v, imageId: id, isUnclassified, isUnlinked, reasons });
      }
    }
    return out;
  }
  function linkUnmatchedImageToPiece(imageId, puzzleId, pieceId, opts = {}) {
    const targetId = String(imageId || '').trim();
    if (!targetId) return { ok: false, reason: 'IMAGE_ID_REQUIRED' };
    const pList = resolvePuzzlesList(opts);
    const vList = resolveVaultList(opts);
    const ref = findPieceRef(pList, puzzleId, pieceId);
    if (!ref) return { ok: false, reason: 'PIECE_NOT_FOUND' };
    const meta = vList.find((x) => String(x?.imageId || x?.id || '').toLowerCase() === targetId.toLowerCase()) || null;
    if (!Array.isArray(ref.piece.visualImages)) ref.piece.visualImages = [];
    const exists = ref.piece.visualImages.some((im) => extractPieceImageKey(im).toLowerCase() === targetId.toLowerCase());
    if (!exists) {
      ref.piece.visualImages.push({
        key: meta?.imageId || targetId,
        imageId: meta?.imageId || targetId,
        sourceTagId: meta?.sourceTagId || '',
        label: meta?.label || meta?.sourceTagId || targetId,
        page: meta?.page || meta?.pdfPageNumber || 1
      });
    }
    ref.piece.hasVisualImage = true;
    if (meta?.sourceTagId) {
      if (!Array.isArray(ref.piece.imgIds)) ref.piece.imgIds = [];
      if (!ref.piece.imgIds.includes(meta.sourceTagId)) ref.piece.imgIds.push(meta.sourceTagId);
    }
    let autoClassified = false;
    if (meta) {
      const subj = String(meta.subject || '').trim().toLowerCase();
      const top = String(meta.topic || '').trim().toLowerCase();
      const sub = String(meta.subtopic || '').trim().toLowerCase();
      if (!subj || subj === 'unclassified' || !top || top === 'unclassified' || !sub || sub === 'unclassified') {
        if (ref.puzzle.subject && (!subj || subj === 'unclassified')) meta.subject = ref.puzzle.subject;
        if (ref.puzzle.topic && (!top || top === 'unclassified')) meta.topic = ref.puzzle.topic;
        if (ref.puzzle.subtopic && (!sub || sub === 'unclassified')) meta.subtopic = ref.puzzle.subtopic;
        meta.classificationStatus = 'AUTO_LINKED';
        meta.updatedAt = new Date().toISOString();
        autoClassified = true;
        if (typeof saveImageVaultIndex === 'function') saveImageVaultIndex();
        else if (typeof root.saveImageVaultIndex === 'function') root.saveImageVaultIndex();
      }
    }
    persistAllPuzzles(pList);
    notify(`Linked image ${meta?.sourceTagId || targetId} to "${ref.piece.cue || pieceId}".`);
    return { ok: true, imageId: meta?.imageId || targetId, puzzleId, pieceId, autoClassified };
  }
  function unlinkImageFromPiece(imageId, puzzleId, pieceId, opts = {}) {
    const targetLower = String(imageId || '').trim().toLowerCase();
    if (!targetLower) return { ok: false, reason: 'IMAGE_ID_REQUIRED' };
    const pList = resolvePuzzlesList(opts);
    const vList = resolveVaultList(opts);
    const ref = findPieceRef(pList, puzzleId, pieceId);
    if (!ref) return { ok: false, reason: 'PIECE_NOT_FOUND' };
    const removedTagIds = new Set();
    const filterArr = (arr) => {
      if (!Array.isArray(arr)) return arr;
      return arr.filter((im) => {
        const k = extractPieceImageKey(im).toLowerCase();
        if (k === targetLower) {
          if (im && typeof im === 'object' && im.sourceTagId) removedTagIds.add(String(im.sourceTagId));
          return false;
        }
        return true;
      });
    };
    if (Array.isArray(ref.piece.visualImages)) ref.piece.visualImages = filterArr(ref.piece.visualImages);
    if (Array.isArray(ref.piece.images)) ref.piece.images = filterArr(ref.piece.images);
    const meta = vList.find((x) => String(x?.imageId || x?.id || '').toLowerCase() === targetLower);
    if (meta?.sourceTagId) removedTagIds.add(String(meta.sourceTagId));
    if (Array.isArray(ref.piece.imgIds) && removedTagIds.size) {
      const remainingTags = new Set();
      for (const arr of [ref.piece.visualImages, ref.piece.images]) {
        for (const im of (Array.isArray(arr) ? arr : [])) {
          if (im && typeof im === 'object' && im.sourceTagId) remainingTags.add(String(im.sourceTagId));
        }
      }
      ref.piece.imgIds = ref.piece.imgIds.filter((t) => !removedTagIds.has(String(t)) || remainingTags.has(String(t)));
    }
    const remainingCount = (Array.isArray(ref.piece.visualImages) ? ref.piece.visualImages.length : 0) + (Array.isArray(ref.piece.images) ? ref.piece.images.length : 0);
    ref.piece.hasVisualImage = remainingCount > 0;
    let stillLinkedElsewhere = false;
    for (const p of pList) {
      for (const pc of (p?.pieces || [])) {
        for (const arr of [pc?.visualImages, pc?.images]) {
          if (!Array.isArray(arr)) continue;
          if (arr.some((im) => extractPieceImageKey(im).toLowerCase() === targetLower)) stillLinkedElsewhere = true;
        }
      }
    }
    persistAllPuzzles(pList);
    notify(`Unlinked image from "${ref.piece.cue || pieceId}".`);
    return { ok: true, unlinked: true, stillLinkedElsewhere, returnedToUnmatched: !stillLinkedElsewhere };
  }

  function runPuzzleDupCheck(scope = lastDupScope, hostId = 'puzzle-dup-report') {
    lastDupScope = scope === 'all' ? 'all' : 'active';
    const host = root.document?.getElementById(hostId);
    const list = resolvePuzzlesList();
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
          ${report.exact > 0 ? `<button type="button" class="btn btn-soft-rose" style="min-height:24px;padding:0 8px;font-size:10px;" onclick="INICET_PIG.removeAllExactDups()">🧹 Remove All Exact 100% Dups (${report.exact})</button>` : ''}
          ${report.dismissedCount > 0 ? `<button type="button" class="btn" style="min-height:24px;padding:0 8px;font-size:10px;" onclick="INICET_PIG.resetDismissedPairs()">Reset Dismissed (${report.dismissedCount})</button>` : ''}
          <button type="button" class="btn ${lastDupScope === 'active' ? 'btn-soft-cyan' : ''}" style="min-height:24px;padding:0 8px;font-size:10px;" onclick="INICET_PIG.runPuzzleDupCheck('active')">This Puzzle</button>
          <button type="button" class="btn ${lastDupScope === 'all' ? 'btn-soft-cyan' : ''}" style="min-height:24px;padding:0 8px;font-size:10px;" onclick="INICET_PIG.runPuzzleDupCheck('all')">All Puzzles</button>
          <button type="button" class="btn" style="min-height:24px;padding:0 8px;font-size:10px;" onclick="document.getElementById('${esc(hostId)}').style.display='none'">Hide</button>
        </div>
      </div>
      ${lastUndoSnapshot ? `<div id="puzzle-dup-undo-toast" style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;padding:6px 10px;border-radius:8px;background:rgba(56,189,248,0.12);border:1px solid rgba(56,189,248,0.35);font-size:11px;color:#e0f2fe;"><span>Last action: <b>${esc(lastUndoSnapshot.label)}</b></span><button type="button" class="btn btn-soft-cyan" style="min-height:22px;padding:0 9px;font-size:10px;" onclick="INICET_PIG.undoLastDupAction()">↩ Undo Last Merge</button></div>` : ''}
      ${report.total === 0
        ? `<div class="card-sub" style="color:#6ee7b7;">✅ No duplicate pieces, overlapping facts (≥55% similarity), or cue collisions found in ${lastDupScope === 'all' ? 'any puzzle' : 'this puzzle'}.</div>`
        : `<div style="display:grid;gap:7px;max-height:420px;overflow-y:auto;">
            ${report.findings.slice(0, 60).map((f) => {
              const aPid = esc(f.keep.puzzleId), aId = esc(f.keep.pieceId);
              const bPid = esc(f.dup.puzzleId), bId = esc(f.dup.pieceId);
              return `<div class="staging-row" style="flex-direction:column;align-items:stretch;gap:6px;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                  <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                    <span class="pill-mini ${clsOf(f.kind)}">${labelOf(f.kind)}</span>
                    <span style="font-size:10.5px;color:#cbd5e1;">${Math.round(f.score * 100)}% similarity${f.shared.length ? ` · shared: ${esc(f.shared.join(', '))}` : ''}${f.clinicalDiff ? ' · clinical detail differs!' : ''}${f.synonymMatch ? ' · synonym match' : ''}${f.keep.conflictFlag || f.dup.conflictFlag ? ' · 🚩 conflict flagged' : ''}</span>
                  </div>
                </div>
                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:6px;font-size:10px;color:#94a3b8;">
                  <div><strong style="color:#6ee7b7;">A · ${esc(f.keep.cue)}</strong>${lastDupScope === 'all' ? ` (${esc(f.keep.puzzleLabel)})` : ''}</div>
                  <div><strong style="color:#fda4af;">B · ${esc(f.dup.cue)}</strong>${lastDupScope === 'all' ? ` (${esc(f.dup.puzzleLabel)})` : ''}</div>
                </div>
                ${renderWordDiffHtml(f.keep.raw, f.dup.raw)}
                <div style="display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end;">
                  <button type="button" class="btn btn-soft-cyan" style="min-height:22px;padding:0 7px;font-size:10px;" onclick="INICET_PIG.mergeDupPair('${aPid}','${aId}','${bPid}','${bId}')">Merge (Keep A)</button>
                  <button type="button" class="btn btn-soft-cyan" style="min-height:22px;padding:0 7px;font-size:10px;" onclick="INICET_PIG.mergeDupPair('${bPid}','${bId}','${aPid}','${aId}')">Merge (Keep B)</button>
                  <button type="button" class="btn" style="min-height:22px;padding:0 7px;font-size:10px;" onclick="INICET_PIG.appendDupNuance('${aPid}','${aId}','${bPid}','${bId}')">Append Nuance</button>
                  <button type="button" class="btn" style="min-height:22px;padding:0 7px;font-size:10px;" onclick="INICET_PIG.dismissDupPair('${aPid}','${aId}','${bPid}','${bId}')">Not a Duplicate</button>
                  <button type="button" class="btn btn-soft-amber" style="min-height:22px;padding:0 7px;font-size:10px;" onclick="INICET_PIG.flagDupAsConflict('${aPid}','${aId}','${bPid}','${bId}')">🚩 Flag as Conflict</button>
                  <button type="button" class="btn btn-soft-rose" style="min-height:22px;padding:0 7px;font-size:10px;" onclick="INICET_PIG.removeDupPiece('${bPid}','${bId}')">🗑 Archive / Delete Extra</button>
                </div>
              </div>`;
            }).join('')}
            ${report.total > 60 ? `<div class="card-sub">Showing first 60 of ${report.total} flagged pairs.</div>` : ''}
          </div>`}
    `;
    return report;
  }

  root.INICET_PIG = Object.freeze({
    checkKnowledgePipeline,
    checkImagePipeline,
    checkPuzzleAudioPipeline,
    checkRecallPipeline,
    checkFsrsPipeline,
    checkStorageBackupPipeline,
    expandMedSynonyms,
    renderWordDiffHtml,
    checkPuzzleDuplicates,
    runPuzzleDupCheck,
    mergeDupPair,
    appendDupNuance,
    dismissDupPair,
    resetDismissedPairs,
    getDismissedPairs,
    flagDupAsConflict,
    undoLastDupAction,
    removeAllExactDups,
    removeDupPiece,
    getUnmatchedVaultImages,
    linkUnmatchedImageToPiece,
    unlinkImageFromPiece,
    runAll,
    runAndRender
  });
})(window);

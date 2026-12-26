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

    const linkedKeys = new Set();
    for (const p of puzzles) {
      for (const pc of (p.pieces || [])) {
        for (const im of (pc.visualImages || [])) {
          const k = String(im?.key || '');
          if (!k) continue;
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

    for (const v of vault) {
      const id = String(v?.imageId || '');
      if (!id) continue;
      if (!linkedKeys.has(id)) unlinkedVault++;
      if (typeof loadImgFn === 'function') {
        try {
          const b = await loadImgFn(id);
          if (!b) missingVaultBlobs++;
        } catch { missingVaultBlobs++; }
      }
    }

    if (missingPieceBlobs) issues.push(`${missingPieceBlobs} puzzle piece image link(s) point to a missing IndexedDB blob.`);
    if (missingVaultBlobs) issues.push(`${missingVaultBlobs} Image Vault metadata entry(ies) have missing pixel blobs.`);
    if (unlinkedVault) issues.push(`${unlinkedVault} Vault image(s) are unlinked — filter by "Unlinked" in 5. Vault or use 📎 Attach Image.`);
    const status = (missingPieceBlobs || missingVaultBlobs) ? 'FAIL' : unlinkedVault ? 'WARN' : 'PASS';
    return {
      name: '2 · Image-Stack PDF → Vault → Puzzle Links',
      status,
      summary: `${vault.length} Vault image(s) · ${linkedKeys.size} linked · ${unlinkedVault} unlinked`,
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
    if (dupPieceIds) issues.push(`${dupPieceIds} duplicate piece ID(s) detected.`);
    if (missingPatchBlobs) issues.push(`${missingPatchBlobs} piece(s) marked "Patched" have missing audio blobs in IndexedDB.`);
    if (staleMasterKeys) issues.push(`${staleMasterKeys} promoted primary audio key(s) reference deleted/missing blobs.`);
    const status = (dupPieceIds || missingPatchBlobs || staleMasterKeys) ? 'FAIL' : 'PASS';
    return {
      name: '3 · Puzzle Builder & Voice Patch Audio',
      status,
      summary: `${puzzles.length} puzzle(s) · ${totalPieces} piece(s) · ${missingPatchBlobs} missing patch blob(s)`,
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

  root.INICET_PIG = Object.freeze({
    checkKnowledgePipeline,
    checkImagePipeline,
    checkPuzzleAudioPipeline,
    checkRecallPipeline,
    checkFsrsPipeline,
    checkStorageBackupPipeline,
    runAll,
    runAndRender
  });
})(window);

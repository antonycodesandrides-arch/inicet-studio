/* INI-CET May 2027 — Per-Piece FSRS-6, Weak-Piece Sprint & Readiness Dashboard (src/fsrs-planner.js)
 * Works on top of window.INICET_V1650.fsrs (21-parameter FSRS-6).
 * Features:
 *  - Optional May 2027 Exam Retention Ramp (0.88 -> 0.92 @ <=60d -> 0.95 @ <=30d)
 *  - Per-piece FSRS-6 updates from 3. Recall (Missed/Partial/Correct)
 *  - Weak-Piece Flashcard Sprint for rapid 5-10 min targeted revision
 *  - Readiness Dashboard: days to May 22, 2027, 7-day due workload bars, 19-subject coverage
 */
(function (root) {
  'use strict';

  const LS_RAMP_KEY = 'inicet_fsrs_ramp_v1';
  const LS_CAP_KEY = 'inicet_fsrs_daily_cap_v1';
  const DEFAULT_EXAM_DATE = '2027-05-22';

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  function getExamDate() {
    const inp = root.document?.getElementById('inicet-exam-date');
    if (inp && /^\d{4}-\d{2}-\d{2}$/.test(inp.value)) return inp.value;
    try {
      const ls = localStorage.getItem('inicet_exam_date_v10');
      if (ls && /^\d{4}-\d{2}-\d{2}$/.test(ls)) return ls;
    } catch {}
    const gd = root.goalCfg?.targetDate;
    if (gd && /^\d{4}-\d{2}-\d{2}$/.test(gd)) return gd;
    return DEFAULT_EXAM_DATE;
  }

  function getDaysToExam() {
    const [y, m, d] = getExamDate().split('-').map(Number);
    const target = Date.UTC(y, m - 1, d);
    const now = new Date();
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.max(1, Math.ceil((target - today) / 86400000));
  }

  function isRampEnabled() {
    try { return localStorage.getItem(LS_RAMP_KEY) === '1'; } catch { return false; }
  }

  function setRampEnabled(on) {
    try { localStorage.setItem(LS_RAMP_KEY, on ? '1' : '0'); } catch {}
    renderDashboard();
  }

  function getDailyCap() {
    try {
      const n = Number(localStorage.getItem(LS_CAP_KEY));
      return Number.isFinite(n) && n >= 5 ? Math.round(n) : 40;
    } catch { return 40; }
  }

  function setDailyCap(val) {
    const n = Math.max(5, Math.min(300, Math.round(Number(val) || 40)));
    try { localStorage.setItem(LS_CAP_KEY, String(n)); } catch {}
    renderDashboard();
  }

  function getEffectiveRetention(daysLeft) {
    if (!isRampEnabled()) return 0.90;
    if (daysLeft <= 30) return 0.95;
    if (daysLeft <= 60) return 0.92;
    return 0.88;
  }

  // Record individual piece grades into per-piece FSRS-6 state
  function recordPieceGrades(puzzle, results) {
    const fsrs = root.INICET_V1650?.fsrs;
    if (!puzzle || !Array.isArray(results) || !fsrs?.applyReview) return 0;
    const byId = new Map((puzzle.pieces || []).map((pc) => [pc.id, pc]));
    const retention = getEffectiveRetention(getDaysToExam());
    const now = new Date();
    let updated = 0;
    for (const r of results) {
      const pc = byId.get(r.pieceId);
      if (!pc) continue;
      if (r.status !== 'missed' && r.status !== 'partial' && r.status !== 'matched') continue;
      const rating = r.status === 'missed' ? 1 : r.status === 'partial' ? 2 : 3;
      pc.lastRecallGrade = r.status;
      try {
        fsrs.applyReview(pc, rating, now, retention);
        updated++;
      } catch {}
    }
    return updated;
  }

  function getWeakPieces(puzzlesList) {
    const list = Array.isArray(puzzlesList) ? puzzlesList : [];
    const now = Date.now();
    const out = [];
    for (const p of list) {
      for (const pc of (p.pieces || [])) {
        const dueStr = pc.fsrs?.due || p.fsrs?.due;
        const due = dueStr ? Date.parse(dueStr) : null;
        const isWeakGrade = pc.lastRecallGrade === 'missed' || pc.lastRecallGrade === 'partial';
        const isOverdue = due !== null && Number.isFinite(due) && due <= now;
        const isTrap = pc.origin === 'trap' && !(pc.fsrs || p.fsrs);
        if (isWeakGrade || isOverdue || isTrap) {
          out.push({
            puzzleId: p.id,
            subject: p.subject || 'General',
            subtopic: p.subtopic || '',
            stars: Number(p.stars || 0),
            piece: pc,
            overdue: isOverdue,
            due
          });
        }
      }
    }
    out.sort((a, b) => {
      if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
      const rank = { missed: 0, partial: 1, unreviewed: 2, matched: 3 };
      const ra = rank[a.piece.lastRecallGrade || 'unreviewed'] ?? 2;
      const rb = rank[b.piece.lastRecallGrade || 'unreviewed'] ?? 2;
      if (ra !== rb) return ra - rb;
      return (b.stars - a.stars);
    });
    return out;
  }

  // Weak-Piece Flashcard Sprint state
  let sprintQueue = [];
  let sprintIdx = 0;
  let sprintRevealed = false;

  function startWeakSprint() {
    const puzzlesList = root.INICET_READER_GET_PUZZLES ? root.INICET_READER_GET_PUZZLES() : [];
    const cap = getDailyCap();
    sprintQueue = getWeakPieces(puzzlesList).slice(0, cap);
    sprintIdx = 0;
    sprintRevealed = false;
    renderSprintCard();
  }

  function revealSprintAnswer() {
    sprintRevealed = true;
    renderSprintCard();
  }

  function gradeSprintPiece(rating) {
    const item = sprintQueue[sprintIdx];
    if (!item) return;
    const fsrs = root.INICET_V1650?.fsrs;
    const retention = getEffectiveRetention(getDaysToExam());
    try {
      if (fsrs?.applyReview) fsrs.applyReview(item.piece, rating, new Date(), retention);
      item.piece.lastRecallGrade = rating === 1 ? 'missed' : rating === 2 ? 'partial' : 'matched';
      if (root.INICET_FLOW_PERSIST) root.INICET_FLOW_PERSIST();
    } catch {}
    sprintIdx++;
    sprintRevealed = false;
    renderSprintCard();
    renderDashboard();
  }

  let sprintAudioEl = null;
  let sprintAudioUrl = null;
  let sprintTimeGuard = null;

  function stopSprintClip() {
    if (sprintAudioEl) {
      if (sprintTimeGuard) {
        sprintAudioEl.removeEventListener('timeupdate', sprintTimeGuard);
        sprintTimeGuard = null;
      }
      try { sprintAudioEl.pause(); } catch {}
    }
    if (sprintAudioUrl) {
      try { URL.revokeObjectURL(sprintAudioUrl); } catch {}
      sprintAudioUrl = null;
    }
  }

  async function playSprintClip() {
    const item = sprintQueue[sprintIdx];
    if (!item) return;
    const pc = item.piece || {};
    const loadAudio = typeof root.loadBlob === 'function' ? root.loadBlob : root.INICET_PIG_LOAD_AUDIO;
    if (typeof loadAudio !== 'function') {
      root.showToast?.('Audio loader unavailable.');
      return;
    }
    stopSprintClip();
    try {
      const key = `${item.puzzleId}__primary_audio`;
      const blob = await loadAudio(key);
      if (!blob) {
        root.showToast?.('No primary audio recorded for this subtopic yet.');
        return;
      }
      if (!sprintAudioEl) {
        sprintAudioEl = root.document?.getElementById('fsrs-sprint-audio') || root.document.createElement('audio');
        sprintAudioEl.id = 'fsrs-sprint-audio';
        sprintAudioEl.style.display = 'none';
        root.document.body?.appendChild(sprintAudioEl);
      }
      sprintAudioUrl = URL.createObjectURL(blob);
      sprintAudioEl.src = sprintAudioUrl;
      const startSec = typeof pc.primaryStartSec === 'number' && Number.isFinite(pc.primaryStartSec) ? Math.max(0, pc.primaryStartSec) : null;
      const endSec = typeof pc.primaryEndSec === 'number' && Number.isFinite(pc.primaryEndSec) ? pc.primaryEndSec : null;
      const hasSegment = startSec !== null && endSec !== null && endSec > startSec;
      const begin = () => {
        if (hasSegment) {
          try { sprintAudioEl.currentTime = startSec; } catch {}
          sprintTimeGuard = () => {
            if (sprintAudioEl.currentTime >= endSec) {
              try { sprintAudioEl.pause(); } catch {}
              sprintAudioEl.removeEventListener('timeupdate', sprintTimeGuard);
              sprintTimeGuard = null;
            }
          };
          sprintAudioEl.addEventListener('timeupdate', sprintTimeGuard);
        } else if (startSec !== null) {
          try { sprintAudioEl.currentTime = startSec; } catch {}
        }
        sprintAudioEl.play?.().catch(() => {});
      };
      if (sprintAudioEl.readyState >= 1) begin();
      else sprintAudioEl.addEventListener('loadedmetadata', begin, { once: true });
      if (typeof root.showToast === 'function') {
        root.showToast(hasSegment
          ? `▶ Playing piece clip (${Math.floor(startSec)}s–${Math.ceil(endSec)}s)`
          : '▶ Playing full primary recording (no piece timestamp).');
      }
    } catch (e) {
      root.showToast?.('Could not play recording: ' + (e?.message || e));
    }
  }

  function renderSprintCard() {
    const host = root.document?.getElementById('weak-sprint-stage');
    if (!host) return;
    stopSprintClip();
    if (!sprintQueue.length) {
      const puzzlesList = root.INICET_READER_GET_PUZZLES ? root.INICET_READER_GET_PUZZLES() : [];
      const avail = getWeakPieces(puzzlesList).length;
      host.innerHTML = avail
        ? `<div class="card-sub"><b>${avail}</b> weak or overdue piece(s) ready — tap <b>▶ Start Weak-Piece Sprint</b> above to drill them.</div>`
        : `<div class="card-sub">No weak or overdue pieces right now. Grade a recall in <b>4. Recall</b> to populate your sprint.</div>`;
      return;
    }
    if (sprintIdx >= sprintQueue.length) {
      host.innerHTML = `<div style="padding:12px;border-radius:10px;background:rgba(16,185,129,0.14);border:1px solid var(--c-emerald-border);color:#d1fae5;font-weight:800;">🎉 Sprint complete! You reviewed ${sprintQueue.length} weak/overdue piece(s).</div>`;
      return;
    }
    const cur = sprintQueue[sprintIdx];
    const pc = cur.piece;
    const hasSeg = typeof pc.primaryStartSec === 'number' && typeof pc.primaryEndSec === 'number' && pc.primaryEndSec > pc.primaryStartSec;
    const segLabel = hasSeg ? ` (${Math.floor(pc.primaryStartSec)}s–${Math.ceil(pc.primaryEndSec)}s)` : '';
    host.innerHTML = `<div class="card" style="background:#090e1a;border-color:var(--c-cyan-border);gap:9px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
        <span style="font-size:10.5px;font-weight:800;color:#67e8f9;">${esc(cur.subject)} ▸ ${esc(cur.subtopic)}</span>
        <span class="pill-mini pill-amber">Card ${sprintIdx + 1} / ${sprintQueue.length}</span>
      </div>
      <div style="font-size:14px;font-weight:800;color:#fff;line-height:1.45;">${esc(pc.hintQ || pc.cue || 'Recall this fact')}</div>
      ${sprintRevealed
        ? `<div style="padding:10px;border-radius:9px;background:rgba(15,23,42,0.95);border-left:3px solid #10b981;font-size:12.5px;color:#e2e8f0;line-height:1.5;">
             <div><b style="color:#6ee7b7;">Answer:</b> ${esc(pc.fact)}</div>
             ${pc.patchScript && pc.patchScript !== pc.fact ? `<div style="margin-top:5px;color:#cbd5e1;font-size:11.5px;">${esc(pc.patchScript)}</div>` : ''}
             <div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap;">
               <button type="button" class="btn btn-soft-cyan" style="min-height:28px;font-size:11px;padding:0 10px;" onclick="INICET_FSRS_PLANNER.playSprintClip()">▶ Play Recording${segLabel}</button>
             </div>
           </div>
           <div style="display:flex;gap:6px;flex-wrap:wrap;">
             <button type="button" class="btn btn-soft-rose" style="flex:1;" onclick="INICET_FSRS_PLANNER.gradeSprintPiece(1)">1 · Again</button>
             <button type="button" class="btn btn-soft-amber" style="flex:1;" onclick="INICET_FSRS_PLANNER.gradeSprintPiece(2)">2 · Hard</button>
             <button type="button" class="btn btn-emerald" style="flex:1;" onclick="INICET_FSRS_PLANNER.gradeSprintPiece(3)">3 · Good</button>
             <button type="button" class="btn btn-cyan" style="flex:1;" onclick="INICET_FSRS_PLANNER.gradeSprintPiece(4)">4 · Easy</button>
           </div>`
        : `<button type="button" class="btn btn-indigo" style="width:100%;" onclick="INICET_FSRS_PLANNER.revealSprintAnswer()">👁 Reveal Answer</button>`}
    </div>`;
  }

  function renderDashboard() {
    const host = root.document?.getElementById('may2027-readiness-dashboard');
    if (!host) return;
    const puzzlesList = root.INICET_READER_GET_PUZZLES ? root.INICET_READER_GET_PUZZLES() : [];
    const daysLeft = getDaysToExam();
    const rampOn = isRampEnabled();
    const ret = getEffectiveRetention(daysLeft);
    const cap = getDailyCap();
    const weak = getWeakPieces(puzzlesList);

    // 7-day due workload calculation
    const now = new Date();
    const startOfToday = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const bins = [0, 0, 0, 0, 0, 0, 0];
    const labels = ['Today', 'D+1', 'D+2', 'D+3', 'D+4', 'D+5', 'D+6'];
    let totalPieces = 0, gradedPieces = 0, overdueTotal = 0;
    const subjMap = new Map();

    for (const p of puzzlesList) {
      const s = p.subject || 'Other';
      if (!subjMap.has(s)) subjMap.set(s, { subject: s, pieces: 0, graded: 0, overdue: 0 });
      const sm = subjMap.get(s);
      for (const pc of (p.pieces || [])) {
        totalPieces++; sm.pieces++;
        if (pc.fsrs || p.fsrs) { gradedPieces++; sm.graded++; }
        const dueStr = pc.fsrs?.due || p.fsrs?.due;
        if (dueStr) {
          const d = Date.parse(dueStr);
          if (Number.isFinite(d)) {
            const diff = Math.floor((d - startOfToday) / 86400000);
            if (diff <= 0) { bins[0]++; overdueTotal++; sm.overdue++; }
            else if (diff < 7) bins[diff]++;
          }
        }
      }
    }
    const maxBin = Math.max(1, ...bins);

    host.innerHTML = `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:8px;margin-bottom:10px;">
        <div class="pace-stat"><div class="pace-stat-label">INI-CET May 2027</div><div class="pace-stat-val" style="color:#fde68a;">${daysLeft} days</div></div>
        <div class="pace-stat"><div class="pace-stat-label">Desired Retention</div><div class="pace-stat-val">${Math.round(ret * 100)}%${rampOn ? ' (Ramp)' : ''}</div></div>
        <div class="pace-stat"><div class="pace-stat-label">Weak / Due Pieces</div><div class="pace-stat-val" style="color:${weak.length ? '#fda4af' : '#6ee7b7'};">${weak.length}</div></div>
        <div class="pace-stat"><div class="pace-stat-label">Pieces Graded (${[...subjMap.values()].filter(s => s.pieces > 0).length}/19 subj)</div><div class="pace-stat-val" style="color:#6ee7b7;">${gradedPieces}/${totalPieces}</div></div>
      </div>
      <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin-bottom:10px;padding:8px 10px;border-radius:10px;background:#090e1a;border:1px solid var(--border-subtle);font-size:11.5px;">
        <label style="display:flex;align-items:center;gap:6px;cursor:pointer;color:#e2e8f0;font-weight:700;">
          <input type="checkbox" ${rampOn ? 'checked' : ''} onchange="INICET_FSRS_PLANNER.setRampEnabled(this.checked)" />
          Exam Retention Ramp (88% → 92% @60d → 95% @30d)
        </label>
        <button type="button" class="btn btn-soft-rose" style="min-height:28px;font-size:11px;padding:0 10px;" onclick="INICET_FSRS_PLANNER.startRedZoneSession()">🚨 Start Red-Zone (&lt;70%)</button>
        <label style="display:flex;align-items:center;gap:6px;margin-left:auto;color:#cbd5e1;font-weight:700;">
          Daily Sprint Cap
          <input type="number" min="5" max="300" value="${cap}" class="form-control" style="width:68px;min-height:28px;padding:2px 6px;" onchange="INICET_FSRS_PLANNER.setDailyCap(this.value)" />
        </label>
      </div>
      <div style="font-size:10.5px;font-weight:800;color:#94a3b8;text-transform:uppercase;margin-bottom:5px;">7-Day Due Workload</div>
      <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:6px;align-items:end;min-height:86px;height:auto;padding:10px 8px 8px;border-radius:10px;background:#090e1a;border:1px solid var(--border-subtle);margin-bottom:10px;">
        ${bins.map((n, i) => `
          <div style="display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:3px;min-width:0;">
            <span style="font-size:9.5px;line-height:1.1;font-weight:800;color:${n ? '#a5f3fc' : '#64748b'};">${n}</span>
            <div style="width:100%;max-width:34px;height:${Math.max(4, Math.round((n / maxBin) * 34))}px;border-radius:4px;background:${i === 0 && n ? '#fb7185' : '#0891b2'};"></div>
            <span style="font-size:9.5px;line-height:1.2;color:#94a3b8;white-space:nowrap;">${labels[i]}</span>
          </div>`).join('')}
      </div>
      <div style="font-size:10.5px;font-weight:800;color:#94a3b8;text-transform:uppercase;margin-bottom:5px;">Subject Coverage &amp; Due Status</div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;">
        ${[...subjMap.values()].sort((a, b) => b.overdue - a.overdue || a.subject.localeCompare(b.subject)).map((sm) => {
          const pct = sm.pieces ? Math.round((sm.graded / sm.pieces) * 100) : 0;
          return `<span class="pill-mini ${sm.overdue ? 'pill-rose' : pct >= 70 ? 'pill-done' : 'pill-empty'}">${esc(sm.subject)}: ${pct}%${sm.overdue ? ` (${sm.overdue} due)` : ''}</span>`;
        }).join('')}
      </div>
    `;
    if (!sprintQueue.length) renderSprintCard();
  }

  function startRedZoneSession() {
    const list = (typeof root.INICET_FLOW?.getPuzzlesList === 'function' ? root.INICET_FLOW.getPuzzlesList() : null)
      || (Array.isArray(root.puzzles) ? root.puzzles : []);
    const red = list.filter((p) => p && p.lastScore != null && Number.isFinite(Number(p.lastScore)) && Number(p.lastScore) < 70);
    if (!red.length) {
      if (typeof root.showToast === 'function') root.showToast('No <70% Red-Zone topics yet — untouched (R0/Untested) topics are kept separate.');
      return { started: false, count: 0 };
    }
    const queue = [];
    for (const p of red) {
      for (const pc of (p.pieces || [])) {
        if (pc.quarantined) continue;
        queue.push({
          puzzleId: p.id,
          subject: p.subject || 'General',
          subtopic: p.subtopic || '',
          stars: Number(p.stars || 0),
          piece: pc,
          overdue: !!(pc.fsrs?.due && Date.parse(pc.fsrs.due) <= Date.now()),
          due: pc.fsrs?.due ? Date.parse(pc.fsrs.due) : null
        });
      }
    }
    if (!queue.length) {
      if (typeof root.showToast === 'function') root.showToast('Red-Zone topics have no active un-quarantined pieces.');
      return { started: false, count: 0 };
    }
    sprintQueue = queue.slice(0, getDailyCap());
    sprintIdx = 0;
    sprintRevealed = false;
    renderSprintCard();
    if (typeof root.showToast === 'function') root.showToast(`🚨 Red-Zone Session started: ${sprintQueue.length} piece(s) from ${red.length} <70% topic(s).`);
    return { started: true, count: sprintQueue.length, topics: red.length };
  }

  root.INICET_FSRS_PLANNER = Object.freeze({
    getDaysToExam,
    isRampEnabled,
    setRampEnabled,
    getDailyCap,
    setDailyCap,
    getEffectiveRetention,
    recordPieceGrades,
    getWeakPieces,
    startWeakSprint,
    startRedZoneSession,
    revealSprintAnswer,
    playSprintClip,
    stopSprintClip,
    gradeSprintPiece,
    renderSprintCard,
    renderDashboard
  });
})(window);

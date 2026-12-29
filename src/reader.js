/* INI-CET May 2027 — Source Library & Structured Study Reader (src/reader.js)
 * "Never Re-Read Any PDF Again":
 *  - Source Library shows every imported PDF with page coverage & RETIRED ✓ badge.
 *  - Global Instant Search & Tag Filters span all 19 subjects (<50ms).
 *  - Structured Study Reader renders Core Facts, Bridges, 50/50 Traps, and
 *    linked IBQ images in a clean, printable textbook-style view.
 */
(function (root) {
  'use strict';

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  let activeFilter = 'all';
  let activeSubject = 'all';
  let activeArchetype = 'all';
  let activeStage = 'all';
  let activeQuery = '';

  function getSourcesStatus(kb) {
    const sources = Array.isArray(kb?.sources) ? kb.sources : [];
    const facts = Array.isArray(kb?.facts) ? kb.facts : [];
    const reviews = Array.isArray(kb?.reviewQueue) ? kb.reviewQueue : [];
    return sources.map((s) => {
      const sid = String(s.sourceId || '');
      const linkedFacts = facts.filter((f) =>
        String(f.sourceId || '') === sid ||
        (Array.isArray(f.sourceOccurrences) && f.sourceOccurrences.some((o) => String(o.sourceId || '') === sid))
      ).length;
      const openConflicts = reviews.filter((r) => String(r.sourceId || '') === sid && String(r.status || 'PENDING') === 'PENDING').length;
      const coverageComplete = s.pageCoverageComplete === true || s.coverageComplete === true;
      const retired = coverageComplete && openConflicts === 0;
      return {
        sourceId: sid,
        sourceName: s.sourceName || sid || 'Untitled PDF',
        subject: s.subject || 'Unclassified',
        pageCount: s.pageCount || s.expectedPageCount || '?',
        coverageComplete,
        openConflicts,
        linkedFacts,
        retired,
        importedAt: s.importedAt || s.createdAt || ''
      };
    });
  }

  function classifyPiece(pc) {
    const txt = `${pc.origin || ''} ${pc.fact || ''} ${pc.cue || ''} ${pc.knowledgeType || ''}`.toLowerCase();
    if (pc.origin === 'trap' || /trap|50\/50|not |instead of/.test(txt)) return 'trap';
    if (pc.origin === 'bridge' || /mechanism|pathway|bridge|because/.test(txt)) return 'bridge';
    if (pc.clinicalCriticality === 'critical') return 'critical';
    return 'core';
  }

  function collectPieceImages(pc) {
    const out = [];
    const seen = new Set();
    const push = (raw) => {
      if (!raw) return;
      const isStr = typeof raw === 'string';
      const key = String(isStr ? raw : (raw.key || raw.imageId || raw.id || '')).trim();
      if (!key || seen.has(key)) return;
      seen.add(key);
      out.push(isStr ? { key } : { ...raw, key });
    };
    if (Array.isArray(pc?.visualImages)) pc.visualImages.forEach(push);
    if (Array.isArray(pc?.images)) pc.images.forEach(push);
    if (Array.isArray(pc?.imgIds)) pc.imgIds.forEach(push);
    return out;
  }

  function collectAllEntries(puzzlesList) {
    const list = Array.isArray(puzzlesList) ? puzzlesList : [];
    const entries = [];
    for (const p of list) {
      const gradeMap = new Map((p.selfCompareAudit?.pieceResults || []).map((r) => [r.pieceId, r.status]));
      for (const pc of (p.pieces || [])) {
        const lastGrade = pc.lastRecallGrade || gradeMap.get(pc.id) || 'unreviewed';
        const kind = classifyPiece(pc);
        const visualImages = collectPieceImages(pc);
        const hasImg = !!(pc.hasVisualImage || visualImages.length);
        entries.push({
          puzzleId: p.id,
          subject: p.subject || 'General',
          topic: p.topic || '',
          subtopic: p.subtopic || '',
          stars: Number(p.stars || 0),
          stageStatus: p.stageStatus || 'ready',
          pieceId: pc.id,
          fact: pc.fact || '',
          cue: pc.cue || '', buzzwords: Array.isArray(pc.buzzwords) ? pc.buzzwords : [],
          hintQ: pc.hintQ || '',
          patchScript: pc.patchScript || '',
          origin: pc.origin || 'pdf',
          examArchetype: String(pc.examArchetype || '').trim().toUpperCase(),
          critical: pc.clinicalCriticality === 'critical',
          kind,
          hasImg,
          visualImages,
          sourcePageIds: pc.sourcePageIds || p.sourcePageIds || [],
          lastGrade,
          fsrs: pc.fsrs || null
        });
      }
    }
    return entries;
  }

  function setFilter(f) {
    activeFilter = f || 'all';
    root.document.querySelectorAll('#lib-filter-chips .chip-btn').forEach((b) => {
      b.classList.toggle('selected', b.dataset.filter === activeFilter);
    });
    render();
  }

  function setSubject(s) {
    activeSubject = s || 'all';
    render();
  }

  function setArchetype(a) {
    activeArchetype = a || 'all';
    render();
  }

  function setStageFilter(s) {
    activeStage = s || 'all';
    render();
  }

  function setQuery(q) {
    activeQuery = String(q || '').trim().toLowerCase();
    render();
  }

  function filterEntries(entries) {
    return entries.filter((e) => {
      if (activeSubject !== 'all' && e.subject !== activeSubject) return false;
      if (activeArchetype !== 'all' && e.examArchetype !== activeArchetype) return false;
      if (activeStage === 'staged' && e.stageStatus !== 'staged') return false;
      if (activeStage === 'ready' && e.stageStatus === 'staged') return false;
      if (activeFilter === 'critical' && !e.critical && e.kind !== 'critical') return false;
      if (activeFilter === 'trap' && e.kind !== 'trap') return false;
      if (activeFilter === 'image' && !e.hasImg) return false;
      if (activeFilter === 'missed' && e.lastGrade !== 'missed' && e.lastGrade !== 'partial') return false;
      if (activeFilter === 'starred' && e.stars < 1) return false;
      if (activeFilter === 'unreviewed' && e.lastGrade !== 'unreviewed') return false;
      if (!activeQuery) return true;
      return `${e.subject} ${e.topic} ${e.subtopic} ${e.fact} ${e.cue} ${e.hintQ} ${e.patchScript}`.toLowerCase().includes(activeQuery);
    });
  }

  function render(opts) {
    const kb = opts?.kb ?? (root.INICET_READER_GET_KB ? root.INICET_READER_GET_KB() : null);
    const puzzlesList = opts?.puzzles ?? (root.INICET_READER_GET_PUZZLES ? root.INICET_READER_GET_PUZZLES() : []);

    // 1. Render Source Library ("PDF Retired ✓" Ledger)
    const srcHost = root.document.getElementById('lib-source-ledger');
    if (srcHost) {
      const rows = getSourcesStatus(kb);
      if (!rows.length) {
        srcHost.innerHTML = `<div class="card-sub" style="padding:8px 0;">No structured PDF imports recorded in the Knowledge Base yet. Import a PDF JSON in <b>1. Knowledge Source</b> to earn its <b>RETIRED ✓</b> badge.</div>`;
      } else {
        const retiredCount = rows.filter((r) => r.retired).length;
        srcHost.innerHTML =
          `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
            <span class="pill-mini pill-done">Retired (No re-read needed): ${retiredCount} / ${rows.length}</span>
            <span class="pill-mini pill-amber">Open Conflicts: ${rows.reduce((n, r) => n + r.openConflicts, 0)}</span>
          </div>` +
          rows.map((r) => `
            <div class="staging-row" style="align-items:center;">
              <div>
                <strong style="color:#f8fafc;">${esc(r.sourceName)}</strong>
                <div style="font-size:10.5px;color:#94a3b8;">${esc(r.subject)} · ${esc(r.sourceId)} · ${esc(r.pageCount)} pg · ${r.linkedFacts} facts${r.openConflicts ? ` · <b style="color:#fda4af;">${r.openConflicts} conflict(s)</b>` : ''}</div>
              </div>
              <span class="pill-mini ${r.retired ? 'pill-done' : 'pill-amber'}">${r.retired ? 'RETIRED ✓' : (r.coverageComplete ? 'REVIEW QUEUE' : 'INCOMPLETE')}</span>
            </div>
          `).join('');
      }
    }

    // 2. Populate subject dropdown once
    const allEntries = collectAllEntries(puzzlesList);
    const subjSel = root.document.getElementById('lib-subject-select');
    if (subjSel) {
      const subjects = [...new Set(allEntries.map((e) => e.subject))].sort();
      const prev = subjSel.value || activeSubject;
      subjSel.innerHTML = `<option value="all">All 19 Subjects (${allEntries.length} facts)</option>` +
        subjects.map((s) => {
          const cnt = allEntries.filter((e) => e.subject === s).length;
          return `<option value="${esc(s)}" ${prev === s ? 'selected' : ''}>${esc(s)} (${cnt})</option>`;
        }).join('');
    }

    // 3. Render categorized Study Reader cards
    const readerHost = root.document.getElementById('lib-reader-content');
    const countEl = root.document.getElementById('lib-result-count');
    if (!readerHost) return;
    const filtered = filterEntries(allEntries);
    if (countEl) countEl.textContent = `${filtered.length} / ${allEntries.length} facts`;

    if (!filtered.length) {
      readerHost.innerHTML = `<div class="card" style="text-align:center;color:#94a3b8;padding:24px;">No matching facts. Adjust filters or import a structured PDF in <b>1. Knowledge Source</b>.</div>`;
      return;
    }

    // Group by Subject -> Subtopic
    const groups = new Map();
    for (const e of filtered.slice(0, 250)) {
      const key = `${e.subject}::${e.topic}::${e.subtopic}`;
      if (!groups.has(key)) groups.set(key, { subject: e.subject, topic: e.topic, subtopic: e.subtopic, puzzleId: e.puzzleId, stars: e.stars, stageStatus: e.stageStatus || 'ready', items: [] });
      groups.get(key).items.push(e);
    }

    readerHost.innerHTML = [...groups.values()].map((g) => {
      const core = g.items.filter((x) => x.kind === 'core' || x.kind === 'critical');
      const bridges = g.items.filter((x) => x.kind === 'bridge');
      const traps = g.items.filter((x) => x.kind === 'trap');
      const renderItem = (it) => {
        const badgeCol = it.kind === 'trap' ? 'pill-rose' : it.kind === 'bridge' ? 'pill-patch' : 'pill-done';
        const gradeBadge = it.lastGrade === 'missed'
          ? '<span class="pill-mini pill-rose">Missed</span>'
          : it.lastGrade === 'partial'
            ? '<span class="pill-mini pill-amber">Partial</span>'
            : it.lastGrade === 'matched'
              ? '<span class="pill-mini pill-done">Correct</span>'
              : '';
        const imgBadge = it.hasImg ? `<span class="pill-mini pill-link">🖼️ ${it.visualImages.length || 1}</span>` : '';
        const pgTxt = it.sourcePageIds?.length ? ` · pg ${esc(it.sourcePageIds.slice(0, 3).join(', '))}` : '';
        const buzzRow = (Array.isArray(it.buzzwords) && it.buzzwords.length)
          ? `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px;align-items:center;"><span style="font-size:10px;font-weight:800;color:#fbbf24;">⚡</span>${it.buzzwords.map(b => `<span class="pill-mini" style="background:rgba(245,158,11,0.14);border:1px solid rgba(245,158,11,0.4);color:#fde68a;font-size:10px;font-weight:700;">${esc(b)}</span>`).join('')}</div>`
          : '';
        return `<div class="reader-fact-row">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
            <div style="font-size:12.5px;font-weight:700;color:#f8fafc;line-height:1.45;">${esc(it.fact)}${buzzRow}</div>
            <div style="display:flex;gap:4px;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end;">
              <span class="pill-mini ${badgeCol}">${esc(it.kind)}</span>${imgBadge}${gradeBadge}
            </div>
          </div>
          <div style="font-size:10.5px;color:#94a3b8;margin-top:3px;">Cue: <b style="color:#fde68a;">${esc(it.cue)}</b>${pgTxt}</div>
          ${it.patchScript && it.patchScript !== it.fact ? `<div style="font-size:11px;color:#cbd5e1;margin-top:3px;">↳ ${esc(it.patchScript)}</div>` : ''}
          ${it.visualImages && it.visualImages.length ? `<div class="reader-thumb-row" data-img-keys="${esc(encodeURIComponent(JSON.stringify(it.visualImages.map(v => v.key).filter(Boolean))))}" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;"></div>` : ''}
        </div>`;
      };
      const stageBadge = g.stageStatus === 'staged' ? ' <span class="pill-mini pill-amber" style="vertical-align:middle;margin-left:4px;">staged</span>' : '';
      return `<div class="card reader-group-card" data-puzzle-id="${esc(g.puzzleId)}">
        <div class="card-head">
          <div>
            <div style="font-size:10px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:#67e8f9;">${esc(g.subject)}${g.topic ? ' ▸ ' + esc(g.topic) : ''}</div>
            <div style="font-size:14px;font-weight:900;color:#fff;">${g.stars ? '★'.repeat(g.stars) + ' ' : ''}${esc(g.subtopic)}${stageBadge}</div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn" style="min-height:26px;font-size:10.5px;" onclick="INICET_READER.jumpToPuzzle('${esc(g.puzzleId)}', 1)">🧩 Puzzle</button>
            <button type="button" class="btn btn-soft-cyan" style="min-height:26px;font-size:10.5px;" onclick="INICET_READER.jumpToPuzzle('${esc(g.puzzleId)}', 3)">🙈 Recall</button>
          </div>
        </div>
        ${core.length ? `<div class="reader-section-label">Core &amp; High-Yield Facts</div>${core.map(renderItem).join('')}` : ''}
        ${bridges.length ? `<div class="reader-section-label" style="color:#67e8f9;">Mechanisms &amp; Bridges</div>${bridges.map(renderItem).join('')}` : ''}
        ${traps.length ? `<div class="reader-section-label" style="color:#fda4af;">50/50 Traps &amp; Distinctions</div>${traps.map(renderItem).join('')}` : ''}
      </div>`;
    }).join('');
    hydrateThumbnails();
  }

  let readerBlobUrls = [];
  function decodeImgKeys(raw) {
    const str = String(raw || '').trim();
    if (!str) return [];
    try {
      const parsed = JSON.parse(decodeURIComponent(str));
      if (Array.isArray(parsed)) return parsed.map((s) => String(s || '').trim()).filter(Boolean);
    } catch {}
    return str.split(',').map((s) => s.trim()).filter(Boolean);
  }
  async function hydrateThumbnails() {
    readerBlobUrls.forEach((u) => { try { URL.revokeObjectURL(u); } catch {} });
    readerBlobUrls = [];
    const loadImg = root.INICET_READER_LOAD_IMG;
    if (typeof loadImg !== 'function') return;
    const rows = root.document?.querySelectorAll('#lib-reader-content .reader-thumb-row') || [];
    for (const row of rows) {
      const keys = decodeImgKeys(row.dataset.imgKeys);
      row.replaceChildren();
      for (const k of keys) {
        try {
          const blob = await loadImg(k);
          if (!blob) continue;
          const url = URL.createObjectURL(blob);
          readerBlobUrls.push(url);
          const wrap = root.document.createElement('span');
          wrap.className = 'reader-thumb-wrap';
          wrap.style.cssText = 'position:relative;display:inline-block;line-height:0;border-radius:7px;overflow:hidden;';
          const img = root.document.createElement('img');
          img.src = url;
          img.alt = k;
          img.title = 'Tap to annotate with iPad Pen';
          img.style.cssText = 'display:block;max-height:110px;max-width:170px;object-fit:contain;border-radius:7px;border:1px solid rgba(129,140,248,.5);background:#020617;cursor:zoom-in;';
          img.addEventListener('click', () => {
            if (typeof root.openIbqSketchModal === 'function') root.openIbqSketchModal(k, k);
          });
          wrap.appendChild(img);
          try {
            const inkBlob = await loadImg(`${k}__ink`);
            if (inkBlob) {
              const inkUrl = URL.createObjectURL(inkBlob);
              readerBlobUrls.push(inkUrl);
              const inkImg = root.document.createElement('img');
              inkImg.className = 'reader-ink-overlay';
              inkImg.src = inkUrl;
              inkImg.alt = `${k} ink annotation`;
              inkImg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none;border-radius:7px;';
              wrap.appendChild(inkImg);
            }
          } catch {}
          row.appendChild(wrap);
        } catch {}
      }
    }
  }

  function jumpToPuzzle(puzzleId, stepIdx) {
    if (typeof root.selectPuzzle === 'function') root.selectPuzzle(puzzleId);
    if (root.INICET_FLOW?.goToStep) root.INICET_FLOW.goToStep(stepIdx);
  }

  function printStudySheet() {
    root.print();
  }

  root.INICET_READER = Object.freeze({
    getSourcesStatus,
    collectAllEntries,
    filterEntries,
    setFilter,
    setSubject,
    setArchetype,
    setStageFilter,
    setQuery,
    render,
    jumpToPuzzle,
    hydrateThumbnails,
    printStudySheet
  });
})(window);
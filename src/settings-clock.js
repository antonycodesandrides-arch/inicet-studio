/* INI-CET May 2027 — Single-Source Settings, 4-Session Rebalancer & Hidden Auto-Clock (src/settings-clock.js)
 * Zero external dependencies; works cleanly in both browser and Node vm.
 * Exports: window.INICET_SETTINGS_CLOCK (frozen API).
 */
(function (root) {
  'use strict';

  const STORAGE_KEY = 'inicet_settings_clock_v1';
  const SESSION_KEYS = Object.freeze([
    'session::1_morning',
    'session::2_afternoon',
    'session::3_evening',
    'session::4_night'
  ]);
  const SESSION_LABELS = Object.freeze({
    'session::1_morning': 'Morning',
    'session::2_afternoon': 'Afternoon',
    'session::3_evening': 'Evening',
    'session::4_night': 'Night'
  });
  const SESSION_ICONS = Object.freeze({
    'session::1_morning': '🌅',
    'session::2_afternoon': '☀️',
    'session::3_evening': '🌇',
    'session::4_night': '🌙'
  });
  const DEFAULT_WEIGHTS = Object.freeze({
    'session::1_morning': 0.30,
    'session::2_afternoon': 0.30,
    'session::3_evening': 0.25,
    'session::4_night': 0.15
  });
  const DEFAULT_BOUNDARIES = Object.freeze({
    'session::1_morning': 5,
    'session::2_afternoon': 12,
    'session::3_evening': 17,
    'session::4_night': 21
  });
  const DEFAULT_DAILY_HOURS = 10;

  let _intervalId = null;
  let _visBound = false;
  let _lastScheduleHostId = 'sc-full-day-schedule';
  let _lastSettingsHostId = 'sc-settings-pane-host';

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  function localDateKey(d = new Date()) {
    const dt = d instanceof Date ? d : new Date(d);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }

  function clamp(val, lo, hi) {
    return Math.min(hi, Math.max(lo, val));
  }

  function roundTo15(min) {
    return Math.max(0, Math.round(Number(min || 0) / 15) * 15);
  }

  function splitBudget(totalMin) {
    const m = Math.max(0, Math.round(Number(totalMin) || 0));
    const patch = Math.round(m * 0.40);
    const recall = Math.round(m * 0.35);
    const fsrs = Math.max(0, m - patch - recall);
    return { patch, recall, fsrs };
  }

  function normalizeBoundaries(raw) {
    const out = { ...DEFAULT_BOUNDARIES };
    if (raw && typeof raw === 'object') {
      SESSION_KEYS.forEach((k) => {
        const n = Number(raw[k]);
        if (Number.isInteger(n) && n >= 0 && n <= 23) out[k] = n;
      });
    }
    return out;
  }

  function windowForHour(hour, boundaries = DEFAULT_BOUNDARIES) {
    const b = normalizeBoundaries(boundaries);
    const h = ((Math.floor(Number(hour)) % 24) + 24) % 24;
    const sorted = SESSION_KEYS.map((key) => ({ key, start: b[key] }))
      .sort((a, c) => a.start - c.start);
    let chosen = sorted[sorted.length - 1].key;
    for (const row of sorted) {
      if (row.start <= h) chosen = row.key;
      else break;
    }
    return chosen;
  }

  function formatWindowRange(key, boundaries = DEFAULT_BOUNDARIES) {
    const b = normalizeBoundaries(boundaries);
    const sorted = SESSION_KEYS.map((k) => ({ key: k, start: b[k] }))
      .sort((a, c) => a.start - c.start);
    const idx = sorted.findIndex((x) => x.key === key);
    if (idx < 0) return '';
    const startH = sorted[idx].start;
    const nextStartH = sorted[(idx + 1) % sorted.length].start;
    const endH = (nextStartH + 23) % 24;
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(startH)}:00–${pad(endH)}:59`;
  }

  /**
   * Keep the sum of all 4 session allocations EXACTLY equal to dailyHours * 60 minutes,
   * rounded to 15-minute (0.25h) steps, distributing rounding remainders onto the
   * largest unlocked slot.
   */
  function rebalanceAllocations(dailyHours, editedKey = null, editedHours = null, lockedMap = {}, currentAllocMin = null) {
    const safeDailyHours = clamp(Number.isFinite(Number(dailyHours)) ? Number(dailyHours) : DEFAULT_DAILY_HOURS, 1, 20);
    const dailyMinutes = Math.max(60, Math.round(safeDailyHours * 4) * 15);
    const locked = {};
    SESSION_KEYS.forEach((k) => { locked[k] = !!lockedMap?.[k]; });

    const alloc = {};
    const validEdited = editedKey && SESSION_KEYS.includes(editedKey) && editedHours !== null && editedHours !== undefined && Number.isFinite(Number(editedHours));

    // Start from provided current values or default proportional split
    const base = {};
    SESSION_KEYS.forEach((k) => {
      const cur = Number(currentAllocMin?.[k]);
      base[k] = Number.isFinite(cur) && cur >= 0 ? roundTo15(cur) : roundTo15(dailyMinutes * DEFAULT_WEIGHTS[k]);
    });

    // Lock fixed entries (excluding editedKey so we can handle it cleanly)
    const fixedKeys = SESSION_KEYS.filter((k) => locked[k] && k !== (validEdited ? editedKey : null));
    let fixedSum = 0;
    fixedKeys.forEach((k) => {
      alloc[k] = clamp(base[k], 0, dailyMinutes - fixedSum);
      fixedSum += alloc[k];
    });

    if (validEdited) {
      const maxForEdited = Math.max(0, dailyMinutes - fixedSum);
      alloc[editedKey] = clamp(roundTo15(Number(editedHours) * 60), 0, maxForEdited);
      fixedSum += alloc[editedKey];
      fixedKeys.push(editedKey);
    }

    const unlocked = SESSION_KEYS.filter((k) => !fixedKeys.includes(k));
    const remaining = Math.max(0, dailyMinutes - fixedSum);

    if (!unlocked.length) {
      // All slots locked: absorb delta on editedKey (or largest slot) so sum === dailyMinutes
      const targetKey = validEdited ? editedKey : SESSION_KEYS.reduce((best, k) => (alloc[k] > alloc[best] ? k : best), SESSION_KEYS[0]);
      const sumAll = SESSION_KEYS.reduce((s, k) => s + (alloc[k] || 0), 0);
      alloc[targetKey] = Math.max(0, (alloc[targetKey] || 0) + (dailyMinutes - sumAll));
    } else {
      const wSum = unlocked.reduce((s, k) => s + DEFAULT_WEIGHTS[k], 0) || unlocked.length;
      let distributed = 0;
      unlocked.forEach((k) => {
        const raw = remaining * (DEFAULT_WEIGHTS[k] / wSum);
        alloc[k] = roundTo15(raw);
        distributed += alloc[k];
      });
      // Distribute any rounding remainder (always a multiple of 15m) onto the largest unlocked slot
      let diff = remaining - distributed;
      if (diff !== 0) {
        const bySizeDesc = [...unlocked].sort((a, b) => (alloc[b] - alloc[a]) || (DEFAULT_WEIGHTS[b] - DEFAULT_WEIGHTS[a]));
        if (diff > 0) {
          alloc[bySizeDesc[0]] += diff;
        } else {
          let guard = 0;
          while (diff < 0 && guard < 200) {
            const pick = bySizeDesc.find((k) => alloc[k] >= 15);
            if (!pick) break;
            alloc[pick] -= 15;
            diff += 15;
            guard++;
          }
        }
      }
    }

    // Final guarantee: sum === dailyMinutes
    const totalMin = SESSION_KEYS.reduce((s, k) => s + (alloc[k] || 0), 0);
    if (totalMin !== dailyMinutes) {
      const adjustKey = unlocked[0] || SESSION_KEYS[0];
      alloc[adjustKey] = Math.max(0, (alloc[adjustKey] || 0) + (dailyMinutes - totalMin));
    }

    return {
      dailyHours: dailyMinutes / 60,
      dailyMinutes,
      allocationsMin: alloc,
      locked,
      totalMin: SESSION_KEYS.reduce((s, k) => s + (alloc[k] || 0), 0)
    };
  }

  function defaultState(now = new Date()) {
    const initial = rebalanceAllocations(DEFAULT_DAILY_HOURS, null, null, {});
    return {
      dailyHours: initial.dailyHours,
      allocationsMin: initial.allocationsMin,
      locked: initial.locked,
      boundaries: { ...DEFAULT_BOUNDARIES },
      autoClockEnabled: true,
      manualOverrideWindow: null,
      manualOverrideDay: null,
      manualOverrideNaturalWindow: null,
      activeWindow: windowForHour(now.getHours(), DEFAULT_BOUNDARIES),
      lastDate: localDateKey(now)
    };
  }

  function loadState(now = new Date()) {
    const base = defaultState(now);
    try {
      const raw = root.localStorage?.getItem(STORAGE_KEY);
      if (!raw) return base;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return base;
      const dailyHours = clamp(Number(parsed.dailyHours) || DEFAULT_DAILY_HOURS, 1, 20);
      const locked = {};
      SESSION_KEYS.forEach((k) => { locked[k] = !!parsed.locked?.[k]; });
      const reb = rebalanceAllocations(dailyHours, null, null, locked, parsed.allocationsMin || base.allocationsMin);
      return {
        dailyHours: reb.dailyHours,
        allocationsMin: reb.allocationsMin,
        locked: reb.locked,
        boundaries: normalizeBoundaries(parsed.boundaries),
        autoClockEnabled: parsed.autoClockEnabled !== false,
        manualOverrideWindow: SESSION_KEYS.includes(parsed.manualOverrideWindow) ? parsed.manualOverrideWindow : null,
        manualOverrideDay: typeof parsed.manualOverrideDay === 'string' ? parsed.manualOverrideDay : null,
        manualOverrideNaturalWindow: SESSION_KEYS.includes(parsed.manualOverrideNaturalWindow) ? parsed.manualOverrideNaturalWindow : null,
        activeWindow: SESSION_KEYS.includes(parsed.activeWindow) ? parsed.activeWindow : base.activeWindow,
        lastDate: typeof parsed.lastDate === 'string' ? parsed.lastDate : base.lastDate
      };
    } catch {
      return base;
    }
  }

  let _state = loadState();

  function saveState() {
    try { root.localStorage?.setItem(STORAGE_KEY, JSON.stringify(_state)); } catch {}
    return _state;
  }

  function safeCall(fnName, ...args) {
    try {
      const fn = root[fnName];
      if (typeof fn === 'function') return fn(...args);
    } catch {}
    return undefined;
  }

  function getEl(id) {
    try { return root.document?.getElementById?.(id) || null; } catch { return null; }
  }

  function readLoggedMinutesByWindow() {
    const out = {
      'session::1_morning': 0,
      'session::2_afternoon': 0,
      'session::3_evening': 0,
      'session::4_night': 0
    };
    try {
      const clog = root.conductorLog;
      if (clog && typeof clog === 'object') {
        const totMs = (Number(clog.recallMs) || 0) + (Number(clog.patchMs) || 0) + (Number(clog.simMs) || 0);
        if (clog.windowMs && typeof clog.windowMs === 'object') {
          SESSION_KEYS.forEach((k) => { out[k] = Math.round((Number(clog.windowMs[k]) || 0) / 60000); });
          return out;
        }
        const activeKey = SESSION_KEYS.includes(root.sessionPlan?.activeWindow)
          ? root.sessionPlan.activeWindow
          : _state.activeWindow;
        out[activeKey] = Math.round(totMs / 60000);
      }
    } catch {}
    return out;
  }

  /**
   * Single-source session window synchronizer.
   * Updates sessionPlan, personaMeta, DOM controls, and records manual override
   * so the hidden auto-clock does not snap back during the same natural window.
   */
  function syncActiveSessionWindow(winKey, { manual = false, source = 'ui', now = new Date() } = {}) {
    if (!SESSION_KEYS.includes(winKey)) {
      return { ok: false, reason: 'INVALID_WINDOW_KEY', winKey };
    }
    const dt = now instanceof Date ? now : new Date(now);
    const today = localDateKey(dt);
    const prevWin = _state.activeWindow;

    // Flush outgoing conductor clock BEFORE switching windows
    safeCall('flushConductorClock');

    _state.activeWindow = winKey;
    _state.lastDate = today;
    if (manual) {
      _state.manualOverrideWindow = winKey;
      _state.manualOverrideDay = today;
      _state.manualOverrideNaturalWindow = windowForHour(dt.getHours(), _state.boundaries);
    }
    saveState();

    // Sync host app state objects safely
    try {
      if (root.sessionPlan && typeof root.sessionPlan === 'object') {
        root.sessionPlan.activeWindow = winKey;
      }
    } catch {}
    try {
      if (root.personaMeta && typeof root.personaMeta === 'object') {
        root.personaMeta.currentBucket = winKey;
      }
    } catch {}

    // Sync header & session-bar DOM selectors
    const hoursForWin = +((_state.allocationsMin[winKey] || 0) / 60).toFixed(2);
    const circSel = getEl('circadian-window-select');
    if (circSel) circSel.value = winKey;
    const sbSel = getEl('sb-window-select');
    if (sbSel) sbSel.value = winKey;
    const sbHrs = getEl('sb-hours');
    if (sbHrs) sbHrs.value = String(hoursForWin);

    safeCall('INICET_APPLY_SESSION_WINDOW', winKey, { manual: !!manual, source, hours: hoursForWin });
    safeCall('saveConductorLog');
    safeCall('saveSessionPlan');
    safeCall('savePersonaMeta');
    safeCall('renderConductorBar');
    safeCall('renderSessionBudgetBadge');
    safeCall('renderActivePuzzle');
    renderFullDaySchedule(_lastScheduleHostId);

    return {
      ok: true,
      source,
      manual: !!manual,
      from: prevWin,
      to: winKey,
      label: SESSION_LABELS[winKey],
      hours: hoursForWin,
      manualOverrideWindow: _state.manualOverrideWindow
    };
  }

  function setDailyHours(hours) {
    const h = clamp(Number(hours) || DEFAULT_DAILY_HOURS, 1, 20);
    const reb = rebalanceAllocations(h, null, null, _state.locked, _state.allocationsMin);
    _state.dailyHours = reb.dailyHours;
    _state.allocationsMin = reb.allocationsMin;
    _state.locked = reb.locked;
    saveState();
    const sbHrs = getEl('sb-hours');
    if (sbHrs) sbHrs.value = String(+((_state.allocationsMin[_state.activeWindow] || 0) / 60).toFixed(2));
    safeCall('renderSessionBudgetBadge');
    renderFullDaySchedule(_lastScheduleHostId);
    return getState();
  }

  function setSessionHours(winKey, hours) {
    if (!SESSION_KEYS.includes(winKey)) return getState();
    const nextLocked = { ..._state.locked, [winKey]: true };
    const reb = rebalanceAllocations(_state.dailyHours, winKey, Number(hours), nextLocked, _state.allocationsMin);
    _state.allocationsMin = reb.allocationsMin;
    _state.locked = reb.locked;
    saveState();
    if (winKey === _state.activeWindow) {
      const sbHrs = getEl('sb-hours');
      if (sbHrs) sbHrs.value = String(+((_state.allocationsMin[winKey] || 0) / 60).toFixed(2));
    }
    safeCall('renderSessionBudgetBadge');
    renderFullDaySchedule(_lastScheduleHostId);
    return getState();
  }

  function toggleLock(winKey) {
    if (!SESSION_KEYS.includes(winKey)) return getState();
    _state.locked[winKey] = !_state.locked[winKey];
    saveState();
    renderFullDaySchedule(_lastScheduleHostId);
    return getState();
  }

  function setBoundary(winKey, startHour) {
    if (!SESSION_KEYS.includes(winKey)) return getState();
    const h = clamp(Math.floor(Number(startHour)), 0, 23);
    if (!Number.isFinite(h)) return getState();
    _state.boundaries[winKey] = h;
    saveState();
    renderFullDaySchedule(_lastScheduleHostId);
    return getState();
  }

  function setAutoClockEnabled(on) {
    _state.autoClockEnabled = !!on;
    saveState();
    return getState();
  }

  function resetToDefaults() {
    _state = defaultState();
    saveState();
    syncActiveSessionWindow(_state.activeWindow, { manual: false, source: 'reset' });
    renderSettingsPane(_lastSettingsHostId);
    return getState();
  }

  function getState() {
    return JSON.parse(JSON.stringify(_state));
  }

  function tick({ now = new Date(), notify = true } = {}) {
    const dt = now instanceof Date ? now : new Date(now);
    const today = localDateKey(dt);
    const naturalWin = windowForHour(dt.getHours(), _state.boundaries);

    // Midnight / new-day rollover
    if (_state.lastDate && _state.lastDate !== today) {
      safeCall('flushConductorClock');
      _state.lastDate = today;
      _state.manualOverrideWindow = null;
      _state.manualOverrideDay = null;
      _state.manualOverrideNaturalWindow = null;
      saveState();
    }

    if (!_state.autoClockEnabled) {
      return { switched: false, reason: 'AUTO_CLOCK_DISABLED', window: _state.activeWindow, naturalWindow: naturalWin };
    }

    // Respect manual override inside the same natural window & day
    if (_state.manualOverrideWindow) {
      if (_state.manualOverrideDay === today && _state.manualOverrideNaturalWindow === naturalWin) {
        return {
          switched: false,
          reason: 'MANUAL_OVERRIDE_ACTIVE',
          window: _state.manualOverrideWindow,
          naturalWindow: naturalWin
        };
      }
      // Clock crossed into the next natural boundary — clear manual override
      _state.manualOverrideWindow = null;
      _state.manualOverrideDay = null;
      _state.manualOverrideNaturalWindow = null;
      saveState();
    }

    if (naturalWin !== _state.activeWindow) {
      const from = _state.activeWindow;
      syncActiveSessionWindow(naturalWin, { manual: false, source: 'auto-clock', now: dt });
      const allocMin = _state.allocationsMin[naturalWin] || 0;
      const hrs = allocMin / 60;
      const b = splitBudget(allocMin);
      const message = `Clock switched to ${SESSION_LABELS[naturalWin]} (${hrs.toFixed(1)} hrs planned — ${b.patch}m Patch · ${b.recall}m Recall · ${b.fsrs}m FSRS)`;
      if (notify) safeCall('showToast', message);
      return { switched: true, from, to: naturalWin, naturalWindow: naturalWin, message };
    }

    return { switched: false, reason: 'ALREADY_IN_WINDOW', window: naturalWin, naturalWindow: naturalWin };
  }

  function startClock() {
    if (_intervalId !== null) {
      clearInterval(_intervalId);
      _intervalId = null;
    }
    if (typeof root.setInterval === 'function') {
      _intervalId = root.setInterval(() => tick(), 30000);
    }
    if (!_visBound && root.document && typeof root.document.addEventListener === 'function') {
      _visBound = true;
      root.document.addEventListener('visibilitychange', () => {
        if (!root.document.hidden) tick();
      });
    }
    // Sync immediately on boot so top dropdown, sessionPlan, and timer pill agree from frame 0
    const tRes = tick({ notify: false });
    if (!tRes.switched) {
      syncActiveSessionWindow(_state.activeWindow, { manual: false, source: 'boot' });
    }
    return { started: _intervalId !== null, autoClockEnabled: _state.autoClockEnabled, window: _state.activeWindow };
  }

  function stopClock() {
    if (_intervalId !== null && typeof root.clearInterval === 'function') {
      root.clearInterval(_intervalId);
      _intervalId = null;
    }
    return { stopped: true };
  }

  function renderFullDaySchedule(hostId = 'sc-full-day-schedule') {
    _lastScheduleHostId = hostId;
    const host = getEl(hostId);
    if (!host) return;
    const logged = readLoggedMinutesByWindow();
    const totalMin = SESSION_KEYS.reduce((s, k) => s + (_state.allocationsMin[k] || 0), 0);
    const targetMin = Math.round(_state.dailyHours * 60);
    const exactOk = totalMin === targetMin;

    const rows = SESSION_KEYS.map((k) => {
      const m = _state.allocationsMin[k] || 0;
      const hrs = (m / 60).toFixed(2).replace(/\.00$/, '.0');
      const b = splitBudget(m);
      const isLocked = !!_state.locked[k];
      const isActive = _state.activeWindow === k;
      const logM = logged[k] || 0;
      return `<tr style="${isActive ? 'background:rgba(6,182,212,0.12);' : ''}">
        <td style="padding:7px 8px;font-weight:800;white-space:nowrap;">
          ${SESSION_ICONS[k]} ${esc(SESSION_LABELS[k])}
          ${isActive ? '<span class="pill-mini pill-done" style="margin-left:4px;">LIVE</span>' : ''}
          <div style="font-size:10px;color:var(--text-muted);font-weight:600;">${esc(formatWindowRange(k, _state.boundaries))}</div>
        </td>
        <td style="padding:7px 6px;white-space:nowrap;">
          <input type="number" step="0.25" min="0" max="${_state.dailyHours}" value="${hrs}" class="form-control" style="width:68px;min-height:28px;padding:2px 6px;display:inline-block;" onchange="INICET_SETTINGS_CLOCK.setSessionHours('${k}', this.value)" aria-label="${esc(SESSION_LABELS[k])} hours" />
          <button type="button" class="btn ${isLocked ? 'btn-soft-amber' : ''}" style="min-height:28px;padding:0 7px;font-size:11px;margin-left:4px;" onclick="INICET_SETTINGS_CLOCK.toggleLock('${k}')" title="${isLocked ? 'Locked (click to unlock)' : 'Unlocked (click to lock)'}">${isLocked ? '🔒' : '🔓'}</button>
        </td>
        <td style="padding:7px 6px;font-size:11px;color:#cbd5e1;white-space:nowrap;">
          <span style="color:#67e8f9;font-weight:700;">${b.patch}m</span> Patch ·
          <span style="color:#a7f3d0;font-weight:700;">${b.recall}m</span> Recall ·
          <span style="color:#fde68a;font-weight:700;">${b.fsrs}m</span> FSRS
        </td>
        <td style="padding:7px 6px;font-size:11px;color:var(--text-muted);text-align:right;white-space:nowrap;">${logM}m</td>
        <td style="padding:7px 6px;text-align:right;white-space:nowrap;">
          <button type="button" class="btn ${isActive ? 'btn-cyan' : ''}" style="min-height:26px;padding:0 8px;font-size:10px;" onclick="INICET_SETTINGS_CLOCK.syncActiveSessionWindow('${k}', { manual: true, source: 'settings' })">${isActive ? 'Active' : 'Switch'}</button>
        </td>
      </tr>`;
    }).join('');

    host.innerHTML = `<div style="overflow-x:auto;">
      <table style="width:100%;border-collapse:collapse;font-size:12px;">
        <thead>
          <tr style="border-bottom:1px solid var(--border-strong);color:var(--text-muted);text-align:left;font-size:10.5px;text-transform:uppercase;">
            <th style="padding:6px 8px;">Session</th>
            <th style="padding:6px 6px;">Planned Hrs</th>
            <th style="padding:6px 6px;">40 / 35 / 25 Split</th>
            <th style="padding:6px 6px;text-align:right;">Logged</th>
            <th style="padding:6px 6px;text-align:right;">Window</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
      <div style="display:flex;justify-content:space-between;align-items:center;padding:8px;border-top:1px solid var(--border-subtle);font-size:12px;font-weight:800;">
        <span style="color:${exactOk ? '#6ee7b7' : '#fda4af'};">Total: ${(totalMin / 60).toFixed(2).replace(/\.00$/, '.0')} / ${_state.dailyHours.toFixed(1)} hrs ${exactOk ? '✓' : '⚠'}</span>
        ${_state.manualOverrideWindow ? `<span style="font-size:10.5px;color:#fde68a;">Manual override: ${esc(SESSION_LABELS[_state.manualOverrideWindow])} (resets next window)</span>` : `<span style="font-size:10.5px;color:var(--text-muted);">Auto-rebalances unlocked rows</span>`}
      </div>
    </div>`;
  }

  function renderSettingsPane(hostId = 'sc-settings-pane-host') {
    _lastSettingsHostId = hostId;
    const host = getEl(hostId);
    if (!host) return;
    const rampOn = !!root.INICET_FSRS_PLANNER?.isRampEnabled?.();
    const bkStatus = root.INICET_STORAGE?.getBackupStatus?.() || { lastAt: null, daysAgo: null, stale: true };
    const bkText = bkStatus.lastAt ? `Last backup: ${bkStatus.daysAgo} day(s) ago` : 'No Unified Backup exported yet';

    const boundaryInputs = SESSION_KEYS.map((k) => `
      <label style="display:flex;flex-direction:column;gap:4px;font-size:11px;font-weight:700;color:#cbd5e1;">
        <span>${SESSION_ICONS[k]} ${esc(SESSION_LABELS[k])} starts (0–23h)</span>
        <input type="number" min="0" max="23" value="${_state.boundaries[k]}" class="form-control" style="min-height:30px;padding:4px 8px;" onchange="INICET_SETTINGS_CLOCK.setBoundary('${k}', this.value)" />
      </label>`).join('');

    host.innerHTML = `
      <div class="card">
        <div class="card-title">⏰ Daily Hours &amp; Auto-Session Planner</div>
        <div class="card-sub">Set your fixed daily target once. Adjusting or locking any session automatically rebalances the remaining unlocked sessions so your day always adds up cleanly.</div>
        <div style="display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin:10px 0;">
          <label style="display:flex;align-items:center;gap:8px;font-size:12px;font-weight:800;color:#e2e8f0;">
            Daily Study Goal (hrs)
            <input type="number" step="0.5" min="1" max="20" value="${_state.dailyHours}" class="form-control" style="width:76px;min-height:32px;padding:4px 8px;" onchange="INICET_SETTINGS_CLOCK.setDailyHours(this.value)" />
          </label>
          <label style="display:flex;align-items:center;gap:6px;font-size:12px;font-weight:700;color:#e2e8f0;cursor:pointer;">
            <input type="checkbox" ${_state.autoClockEnabled ? 'checked' : ''} onchange="INICET_SETTINGS_CLOCK.setAutoClockEnabled(this.checked)" />
            Auto-switch sessions by clock
          </label>
          <button type="button" class="btn" style="margin-left:auto;min-height:28px;font-size:11px;" onclick="INICET_SETTINGS_CLOCK.resetToDefaults()">↺ Reset Defaults</button>
        </div>
        <div id="sc-full-day-schedule"></div>
        <div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border-subtle);">
          <div style="font-size:11px;font-weight:800;color:#94a3b8;text-transform:uppercase;margin-bottom:6px;">Auto-Session Clock Boundaries</div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;">${boundaryInputs}</div>
        </div>
      </div>

      <div class="card">
        <div class="card-title">🎯 Exam Date &amp; Retention Ramp</div>
        <div class="card-sub">Tune your INI-CET May 2027 target date and optional FSRS-6 retention ramp (88% → 92% at ≤60d → 95% at ≤30d).</div>
        <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:8px;">
          <button type="button" class="btn btn-soft-cyan" onclick="typeof updateInicetExamDate==='function' && updateInicetExamDate()">🗓️ Update Exam Date</button>
          <label style="display:flex;align-items:center;gap:6px;font-size:12px;font-weight:700;color:#e2e8f0;cursor:pointer;">
            <input type="checkbox" ${rampOn ? 'checked' : ''} onchange="window.INICET_FSRS_PLANNER?.setRampEnabled?.(this.checked)" />
            Enable May 2027 Retention Ramp
          </label>
        </div>
      </div>

      <div class="card">
        <div class="card-title">💾 Backup, Restore &amp; Storage Status</div>
        <div class="card-sub" style="color:${bkStatus.stale ? '#fde68a' : '#6ee7b7'};font-weight:700;">${esc(bkText)}</div>
        <div id="settings-storage-badge" style="margin:8px 0;"></div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:6px;">
          <button type="button" class="btn btn-soft-cyan" onclick="window.INICET_FLOW?.exportUnifiedBackup?.()">💾 Backup All</button>
          <button type="button" class="btn" onclick="document.getElementById('import-json-input')?.click()">Restore</button>
          <button type="button" class="btn" onclick="window.INICET_STORAGE?.requestPersistence?.().then(()=>window.INICET_STORAGE?.renderQuotaBadge?.('settings-storage-badge'))">🛡️ Request Persistent Storage</button>
        </div>
        <div class="card-sub" style="margin-top:8px;">API keys are automatically redacted from backups and preserved locally on restore.</div>
      </div>

      <div class="card" style="background:rgba(15,23,42,0.55);">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <div>
            <div style="font-size:12px;font-weight:800;color:#6ee7b7;">🔒 Zero-API Mode Active</div>
            <div style="font-size:11px;color:var(--text-muted);">No Gemini or Groq API keys are required. All extraction and reconciliation use copy-paste external AI prompts.</div>
          </div>
          <a href="./debug.html" style="font-size:11px;color:#94a3b8;text-decoration:underline;">Advanced Diagnostics (debug.html)</a>
        </div>
      </div>
    `;

    renderFullDaySchedule('sc-full-day-schedule');
    try { root.INICET_STORAGE?.renderQuotaBadge?.('settings-storage-badge'); } catch {}
  }

  root.INICET_SETTINGS_CLOCK = Object.freeze({
    STORAGE_KEY,
    SESSION_KEYS,
    SESSION_LABELS,
    DEFAULT_WEIGHTS,
    DEFAULT_BOUNDARIES,
    DEFAULT_DAILY_HOURS,
    localDateKey,
    splitBudget,
    windowForHour,
    formatWindowRange,
    rebalanceAllocations,
    loadState,
    saveState,
    getState,
    syncActiveSessionWindow,
    setDailyHours,
    setSessionHours,
    toggleLock,
    setBoundary,
    setAutoClockEnabled,
    resetToDefaults,
    tick,
    startClock,
    stopClock,
    renderFullDaySchedule,
    renderSettingsPane
  });
})(typeof window !== 'undefined' ? window : globalThis);

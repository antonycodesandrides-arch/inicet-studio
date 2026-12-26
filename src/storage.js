/* INI-CET May 2027 — IndexedDB Course Storage Engine (src/storage.js)
 * Breaks iPad Safari's ~5 MB localStorage ceiling by persisting canonical KB,
 * puzzles (with per-piece FSRS-6 state), and settings in INICET_COURSE_DB.
 * Keeps safe localStorage read fallback & never deletes legacy keys automatically.
 */
(function (root) {
  'use strict';

  const DB_NAME = 'INICET_COURSE_DB';
  const DB_VERSION = 1;
  const STORES = ['canonical_kb', 'puzzles', 'settings'];
  const LS_BACKUP_META = 'inicet_last_backup_at_v1';

  let dbPromise = null;

  function openCourseDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!root.indexedDB) return reject(new Error('IndexedDB unavailable'));
      const req = root.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        STORES.forEach((name) => {
          if (!db.objectStoreNames.contains(name)) {
            db.createObjectStore(name, { keyPath: 'id' });
          }
        });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        reject(req.error || new Error('Failed to open INICET_COURSE_DB'));
      };
    });
    return dbPromise;
  }

  async function idbPut(store, record) {
    const db = await openCourseDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).put(record);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error(`IDB write failed: ${store}`));
    });
  }

  async function idbGet(store, id) {
    const db = await openCourseDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readonly');
      const req = tx.objectStore(store).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error || new Error(`IDB read failed: ${store}`));
    });
  }

  async function saveKB(kb) {
    if (!kb || typeof kb !== 'object') return false;
    await idbPut('canonical_kb', { id: 'main', updatedAt: new Date().toISOString(), data: kb });
    return true;
  }

  async function loadKB() {
    const row = await idbGet('canonical_kb', 'main');
    return row ? row.data : null;
  }

  async function savePuzzles(list) {
    if (!Array.isArray(list)) return false;
    await idbPut('puzzles', { id: 'main', updatedAt: new Date().toISOString(), data: list });
    return true;
  }

  async function loadPuzzles() {
    const row = await idbGet('puzzles', 'main');
    return row && Array.isArray(row.data) ? row.data : null;
  }

  async function saveSetting(key, value) {
    await idbPut('settings', { id: String(key), updatedAt: new Date().toISOString(), value });
    return true;
  }

  async function loadSetting(key, fallback = null) {
    const row = await idbGet('settings', String(key));
    return row ? row.value : fallback;
  }

  async function requestPersistence() {
    try {
      if (navigator.storage && typeof navigator.storage.persist === 'function') {
        const already = await navigator.storage.persisted?.();
        if (already) return true;
        return await navigator.storage.persist();
      }
    } catch {}
    return false;
  }

  async function getStorageQuota() {
    let usage = 0, quota = 0, persisted = false;
    try {
      if (navigator.storage?.estimate) {
        const est = await navigator.storage.estimate();
        usage = Number(est.usage || 0);
        quota = Number(est.quota || 0);
      }
      if (navigator.storage?.persisted) {
        persisted = await navigator.storage.persisted();
      }
    } catch {}
    const fmt = (b) => {
      if (b < 1024) return `${b} B`;
      if (b < 1048576) return `${(b / 1024).toFixed(1)} KB`;
      if (b < 1073741824) return `${(b / 1048576).toFixed(1)} MB`;
      return `${(b / 1073741824).toFixed(2)} GB`;
    };
    return { usage, quota, persisted, usageText: fmt(usage), quotaText: quota ? fmt(quota) : '—' };
  }

  function markBackupDone() {
    try { localStorage.setItem(LS_BACKUP_META, new Date().toISOString()); } catch {}
  }

  function getBackupStatus() {
    try {
      const iso = localStorage.getItem(LS_BACKUP_META);
      if (!iso) return { lastAt: null, daysAgo: null, stale: true };
      const daysAgo = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86400000));
      return { lastAt: iso, daysAgo, stale: daysAgo >= 7 };
    } catch {
      return { lastAt: null, daysAgo: null, stale: true };
    }
  }

  // Safe one-time migration from localStorage keys into INICET_COURSE_DB.
  // Never deletes original localStorage keys.
  async function migrateFromLocalStorage(kbObj, puzzlesArr) {
    try {
      await openCourseDB();
      const persisted = await requestPersistence();
      const existingPuz = await loadPuzzles();
      if (!existingPuz && Array.isArray(puzzlesArr) && puzzlesArr.length) {
        await savePuzzles(puzzlesArr);
      }
      const existingKB = await loadKB();
      if (!existingKB && kbObj && typeof kbObj === 'object') {
        await saveKB(kbObj);
      }
      const quota = await getStorageQuota();
      return { ok: true, persisted, quota };
    } catch (e) {
      return { ok: false, error: e?.message || String(e) };
    }
  }

  async function renderQuotaBadge(elId) {
    const el = root.document.getElementById(elId);
    if (!el) return;
    const q = await getStorageQuota();
    const bk = getBackupStatus();
    const bkTxt = bk.lastAt ? `Backup: ${bk.daysAgo}d ago` : 'Backup: not yet';
    const bkCol = bk.stale ? '#fde68a' : '#6ee7b7';
    el.innerHTML =
      `<span class="pill-mini pill-done">IDB: ${q.usageText}${q.quota ? ' / ' + q.quotaText : ''}${q.persisted ? ' · Persisted ✓' : ''}</span> ` +
      `<span class="pill-mini" style="background:rgba(15,23,42,0.85);border:1px solid ${bkCol};color:${bkCol};">${bkTxt}</span>`;
  }

  root.INICET_STORAGE = Object.freeze({
    DB_NAME,
    openCourseDB,
    saveKB,
    loadKB,
    savePuzzles,
    loadPuzzles,
    saveSetting,
    loadSetting,
    requestPersistence,
    getStorageQuota,
    markBackupDone,
    getBackupStatus,
    migrateFromLocalStorage,
    renderQuotaBadge
  });
})(window);

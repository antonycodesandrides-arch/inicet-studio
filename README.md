# INI-CET 27 · AI Voice Puzzle Studio

A **full-time, offline-first, Zero-API medical exam study studio** built for **INI-CET May 2027** (`2027-05-22`). Any PDF can be extracted once via external Gemini (Prompt 1/2), validated for zero-skip coverage, permanently **retired**, and studied inside a structured reader + FSRS-6 system.

## 6-Tab Study Workflow

1. **`📥 1. Knowledge`** — Single unified prompt bar (`Copy Prompt 1 (Zero-Skip)`, `Copy Prompt 2 (Update/Review)`, `Copy Image Manifest Prompt`), incremental multi-PDF JSON merge (`NEW` / `EXACT_DUPLICATE` skip rewrite + keep provenance / `CONFLICT` Review Queue), **Structured Text / Markdown → Puzzle Builder**, and optional local **PDF Image Extractor** (`pdf.js`, 0 AI calls).
2. **`📖 2. Library`** — **Source Library** (`RETIRED ✓` ledger showing which PDFs never need to be re-read), live **IndexedDB storage quota & backup badge**, global instant fact search + tag filters across all 19 subjects, categorized **Structured Study Reader**, and **Print Study Sheet**.
3. **`🧩 3. Puzzle`** — Build/edit puzzle pieces, **1-tap Visual Image Picker**, V2.1 structured text import (`[SRC: ...]`, `[CHECK]`, `[ADDED]`), inline **`🎙️ Record Patch`** on every piece, and **`⭐ Merge & Promote Patches to Primary`**.
4. **`🙈 4. Recall`** — Strict blind-gated recorder (**`🎙️ Start` · `⏸ Pause` · `✓ Complete` · `🗑 Clear`** — nothing saved on Clear), post-recall **1-tap grading (`❌ Missed` · `🟡 Partially Correct` · `✅ Correct`)**, and **FSRS-6 Grading Guide**.
5. **`🖼️ 5. Vault`** — Subject-scoped Image Vault (`INICET_IMAGE_VAULT_DB`) with iPad Pen sketch annotations.
6. **`📚 6. FSRS`** — **INI-CET May 2027 Readiness Dashboard** (days left, optional Exam Retention Ramp `88% → 92% @60d → 95% @30d`, 7-day workload bars, 19-subject coverage), **Weak-Piece Flashcard Sprint** (per-piece FSRS-6), live **Due Review Queue**, LMR, and GT Ledger.

## Architecture

- `index.html` — Lean offline-first study app (Zero-API).
- `debug.html` — Governance & Command Center console (49 diagnostic panels + static causal graph).
- `src/storage.js` — `INICET_COURSE_DB` (IndexedDB storage overcoming Safari's ~5 MB `localStorage` limit) + `navigator.storage.persist()` + quota meter.
- `src/reader.js` — Source Library (`RETIRED ✓` badges), global search, and printable Study Reader.
- `src/fsrs-planner.js` — Per-piece FSRS-6 scheduling, Weak-Piece Flashcard Sprint, May 2027 Readiness Dashboard, and Exam Retention Ramp.
- `vendor/pdfjs/` — Self-hosted `pdf.js` for 100% offline PDF image extraction.
- `manifest.json` & `sw.js` — Installable offline iPad PWA.
- `tests/check.mjs` — Automated syntax, ID-uniqueness, and unit checks run by GitHub Actions.

## Commands

```bash
# Run local server
python3 -m http.server 8000

# Run CI checks & unit tests
node tests/check.mjs
```

## Backups

Use **`💾 Backup All`** in the top header to export a single unified bundle (puzzles, Knowledge Base, FSRS-6 state, Image Vault blobs, and audio recordings). Restore anytime via **`Restore`**.

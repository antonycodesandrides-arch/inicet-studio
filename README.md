# INI-CET Studio (Command Center Staging)

A **local-first, AI-assisted medical exam study studio** for INI-CET 2027 preparation, combining a Command Center governance shell with a classic PDF → Knowledge → Voice Puzzle → Revision/FSRS workflow.

## Structure

- `index.html` — Refined application shell (57.6% smaller than the original 3.68 MB single-file staging build).
- `data/v184-causal-data.json` — Extracted static causal-graph JSON (454 functions, 1,497 call edges, 13,825 shared-state edges, 15 contracts, 8 parsers).
- `data/v184-causal-data.js` — Synchronous browser loader so the app works on both GitHub Pages (HTTP) and local `file://`.
- `tests/check.mjs` — Automated verification for JS syntax, causal JSON validity, and HTML ID uniqueness.
- `.github/workflows/ci-pages.yml` — Runs `node tests/check.mjs` on PRs/pushes and deploys `main` to GitHub Pages.

## Fixes Applied vs. Original Staging HTML

1. **Fixed `.app-shell` flex-collapse bug:** The 49 diagnostic `<section>` panels (`#v167-core-panel` through `V21.6.21`) are now hidden by default (`display: none !important`) while remaining in the DOM so audits, contracts, and boundary checks continue to work.
2. **Added diagnostic toggle & `?debug=1`:** Open **Settings / Processing → Show diagnostic panels** (or append `?debug=1` to the URL) to inspect the governance panels anytime.
3. **Fixed classic `.top-header` scroll offset:** Switching between Command Center and classic study views now resets scroll to `(0, 0)`.
4. **Fixed unreadable `<select>` contrast** inside Core Engine & diagnostic panels.
5. **Added inline SVG favicon** to eliminate the `/favicon.ico` 404 console error.
6. **Fixed misleading search placeholder** in Settings / Processing (`parseOcrOutput` → `openAppDB`).
7. **Extracted `v184-causal-data`** out of `index.html` into `data/`.

## Running Locally

```bash
python3 -m http.server 8000
# Open http://localhost:8000
# Or open http://localhost:8000?debug=1 to show all 49 diagnostic panels
```

## Running Checks

```bash
node tests/check.mjs
```

## Deploying to GitHub Pages

1. Push this folder to a GitHub repository on branch `main`.
2. In GitHub **Settings → Pages → Build and deployment**, set **Source** to **GitHub Actions**.
3. The included workflow will run checks and publish the app automatically.

## Known Pending Items (Governance & Future Cleanup)

- **API keys:** Never commit a Gemini API key. Keep keys user-supplied in browser settings or add a backend proxy if sharing publicly.
- **Hidden V11 controls:** `#api-status-pill`, `#token-usage-pill`, `.think-group`, `#pane-transcript`, and `#pane-recall` remain hidden by the original `v11-cleanup-css` rule. Re-enable them if you want direct access to those panes/controls.
- **Offline PDF support:** `pdfjs-dist` is currently loaded from `cdn.jsdelivr.net`; vendor it locally if full offline PDF parsing is required.
- **Governance backlog:** Browser acceptance, unmapped state actions (50), unresolved event actors (96), and legacy executable contract bindings remain tracked in **Settings / Processing**.

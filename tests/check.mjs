import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
let failures = 0;

function checkHtml(relPath) {
  const htmlPath = path.join(root, relPath);
  const html = fs.readFileSync(htmlPath, 'utf8');
  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match;
  let checked = 0;
  while ((match = scriptRe.exec(html)) !== null) {
    const attrs = match[1] || '';
    const body = match[2] || '';
    if (/\bsrc\s*=/.test(attrs) || !body.trim()) continue;
    if (/type\s*=\s*["']application\/json["']/i.test(attrs)) {
      JSON.parse(body);
      continue;
    }
    const tmp = path.join(os.tmpdir(), `inicet-check-${process.pid}-${relPath.replace(/\W/g, '_')}-${checked}.js`);
    fs.writeFileSync(tmp, body, 'utf8');
    try {
      execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' });
    } catch (err) {
      console.error(`FAIL (${relPath}): inline script #${checked + 1} syntax error:\n${err.stderr?.toString() || err.message}`);
      failures++;
    } finally {
      fs.unlinkSync(tmp);
    }
    checked++;
  }
  const stripped = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
  const ids = [...stripped.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  const counts = new Map();
  for (const id of ids) counts.set(id, (counts.get(id) || 0) + 1);
  const dupes = [...counts.entries()].filter(([, n]) => n > 1);
  if (dupes.length > 0) {
    console.error(`FAIL (${relPath}): duplicate HTML IDs:`, dupes);
    failures++;
  } else {
    console.log(`PASS (${relPath}): ${checked} inline JS scripts valid, ${ids.length} HTML IDs unique`);
  }
}

// 1. Validate extracted causal JSON & loader
const data = JSON.parse(fs.readFileSync(path.join(root, 'data', 'v184-causal-data.json'), 'utf8'));
for (const key of ['functions', 'calls', 'state', 'contracts', 'parsers', 'provenance']) {
  if (!Array.isArray(data[key])) {
    console.error(`FAIL: data/v184-causal-data.json missing array "${key}"`);
    failures++;
  }
}
console.log(`PASS: data/v184-causal-data.json valid (${data.functions.length} functions, ${data.contracts.length} contracts)`);
execFileSync(process.execPath, ['--check', path.join(root, 'data', 'v184-causal-data.js')], { stdio: 'inherit' });

// 2. Validate PWA assets & vendored pdf.js
JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
execFileSync(process.execPath, ['--check', path.join(root, 'sw.js')], { stdio: 'inherit' });
for (const rel of ['vendor/pdfjs/pdf.min.js', 'vendor/pdfjs/pdf.worker.min.js']) {
  if (!fs.existsSync(path.join(root, rel))) {
    console.error(`FAIL: missing vendored file ${rel}`);
    failures++;
  }
}
console.log('PASS: PWA manifest, sw.js, and vendored pdf.js present & valid');

// 3. Validate both index.html and debug.html
checkHtml('index.html');
checkHtml('debug.html');

if (failures > 0) process.exit(1);
console.log('\nAll repository checks passed.');

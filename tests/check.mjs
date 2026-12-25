import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const htmlPath = path.join(root, 'index.html');
const jsonPath = path.join(root, 'data', 'v184-causal-data.json');
const loaderPath = path.join(root, 'data', 'v184-causal-data.js');

const html = fs.readFileSync(htmlPath, 'utf8');
let failures = 0;

// 1. Validate extracted causal JSON
const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
for (const key of ['functions', 'calls', 'state', 'contracts', 'parsers', 'provenance']) {
  if (!Array.isArray(data[key])) {
    console.error(`FAIL: data/v184-causal-data.json missing array "${key}"`);
    failures++;
  }
}
console.log(`PASS: data/v184-causal-data.json valid (${data.functions.length} functions, ${data.contracts.length} contracts)`);

// 2. Check loader script syntax
execFileSync(process.execPath, ['--check', loaderPath], { stdio: 'inherit' });
console.log('PASS: data/v184-causal-data.js syntax valid');

// 3. Check all inline <script> tags syntax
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
  const tmp = path.join(os.tmpdir(), `inicet-check-${process.pid}-${checked}.js`);
  fs.writeFileSync(tmp, body, 'utf8');
  try {
    execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' });
  } catch (err) {
    console.error(`FAIL: inline script #${checked + 1} syntax error:\n${err.stderr?.toString() || err.message}`);
    failures++;
  } finally {
    fs.unlinkSync(tmp);
  }
  checked++;
}
console.log(`PASS: ${checked} inline JS scripts checked`);

// 4. Verify zero duplicate HTML IDs (outside script/style blocks)
const stripped = html
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
  .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
const ids = [...stripped.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
const counts = new Map();
for (const id of ids) counts.set(id, (counts.get(id) || 0) + 1);
const dupes = [...counts.entries()].filter(([, n]) => n > 1);
if (dupes.length > 0) {
  console.error('FAIL: duplicate HTML IDs:', dupes);
  failures++;
} else {
  console.log(`PASS: ${ids.length} HTML IDs unique`);
}

if (failures > 0) {
  process.exit(1);
}
console.log('\nAll repository checks passed.');

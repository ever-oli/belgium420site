import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..');

test('account page inline scripts are plain JavaScript so the age gate and forms work', () => {
  const source = readFileSync(path.join(ROOT, 'src/pages/account.astro'), 'utf8');
  const scripts = [...source.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
  assert.ok(scripts.length > 0, 'account page has a script');
  for (const [, attrs, body] of scripts) {
    if (!attrs.includes('define:vars')) continue;
    // define:vars scripts are emitted inline without TypeScript transpilation.
    assert.doesNotMatch(body, /\bas\s+[A-Z][A-Za-z]*\b/, 'no TypeScript casts in a define:vars script');
  }

  const built = path.join(ROOT, 'dist/account/index.html');
  if (!existsSync(built)) return;
  const html = readFileSync(built, 'utf8');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'b420-acct-'));
  let i = 0;
  for (const [, attrs, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    if (/\bsrc=/.test(attrs) || !body.trim() || /ld\+json/.test(attrs)) continue;
    const file = path.join(dir, `inline-${i++}.js`);
    writeFileSync(file, body);
    execFileSync(process.execPath, ['--check', file]);
  }
  assert.ok(i > 0, 'built account page has an inline script');
  assert.match(html, /ageYes/);
  void readdirSync;
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const index = readFileSync(path.join(import.meta.dirname, '../src/pages/index.astro'), 'utf8');
const heroStart = index.indexOf('<section class="hero"');
const heroEnd = index.indexOf('</section>', heroStart);
const hero = index.slice(heroStart, heroEnd);

test('homepage hero states lab results are pending', () => {
  assert.match(hero, /Lab results pending/);
  assert.doesNotMatch(hero, /Third-party tested/i);
  assert.doesNotMatch(hero, /COA on every batch/i);
  assert.doesNotMatch(hero, /Lab Tested/);
  assert.match(hero, /Ships to 48 States/);
  assert.match(hero, /2018 Farm Bill Compliant/);
});

test('the hero sentence in the page summary matches that claim', () => {
  assert.match(index, /Premium hemp-derived cannabinoids\. Lab results pending\. Ships to 48 states\./);
  assert.doesNotMatch(index.slice(0, heroStart), /COA on every batch/);
  assert.doesNotMatch(index.slice(0, heroStart), /Third-party tested/);
});

test('the homepage makes no lab-tested or COA claims while results are pending', () => {
  for (const claim of [/Lab-Backed/i, /Lab tested/i, /\bCOA\b/, /third-party/i, /Certificate of Analysis/i, /✓ PASS/, /<table class="coa-table"/]) {
    assert.doesNotMatch(index, claim);
  }
  assert.doesNotMatch(index, /thc: 'Δ9-THC/);
});

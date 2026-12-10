import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { safeDiscordInvite, validateHandles } from '../src/lib/discord-handles.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const PHP = path.join(ROOT, 'public/api/discord.php');
const INVITE = 'https://discord.gg/vwsDcH8ET';
const TEXT_EXT = new Set(['.astro', '.css', '.html', '.js', '.json', '.map', '.mjs', '.php', '.svg', '.ts', '.txt']);

function walk(dir) {
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return [];
  const out = [];
  for (const name of readdirSync(dir)) {
    const file = path.join(dir, name);
    if (statSync(file).isDirectory()) out.push(...walk(file));
    else out.push(file);
  }
  return out;
}

function phpJson(code, stdin = '') {
  const out = execFileSync('php', ['-r', code], { encoding: 'utf8', input: stdin });
  return JSON.parse(out);
}

function processJoin({ data, ip = '203.0.113.10', file, now, mailFile, mailThrows = false }) {
  const payload = { data, ip, file, mailFile, mailThrows };
  if (now !== undefined) payload.now = now;
  const runner = `require ${JSON.stringify(PHP)};
$opts = json_decode(stream_get_contents(STDIN), true);
$options = ['file' => $opts['file']];
if (array_key_exists('now', $opts)) $options['now'] = (int)$opts['now'];
$mailFile = (string)($opts['mailFile'] ?? '');
$mailThrows = !empty($opts['mailThrows']);
$options['mailer'] = function (array $entry) use ($mailFile, $mailThrows): bool {
    if ($mailFile !== '') {
        file_put_contents($mailFile, json_encode($entry, JSON_UNESCAPED_SLASHES) . "\\n", FILE_APPEND);
    }
    if ($mailThrows) throw new RuntimeException('mail failed');
    return true;
};
echo json_encode(discord_join_process(is_array($opts['data'] ?? null) ? $opts['data'] : [], (string)($opts['ip'] ?? ''), $options));
`;
  return phpJson(runner, JSON.stringify(payload));
}

describe('discord handle validation', () => {
  const cases = [
    { input: { x: '@belgium', instagram: '', discord: '' }, ok: true, fields: { x: 'belgium', instagram: '', discord: '' } },
    { input: { x: '  @Ok_Name  ', instagram: '@insta.user', discord: '@Disc.User' }, ok: true, fields: { x: 'Ok_Name', instagram: 'insta.user', discord: 'Disc.User' } },
    { input: { instagram: '@' + 'a'.repeat(30) }, ok: true, fields: { x: '', instagram: 'a'.repeat(30), discord: '' } },
    { input: { discord: '@' + 'b'.repeat(32) }, ok: true, fields: { x: '', instagram: '', discord: 'b'.repeat(32) } },
    { input: { x: '@' + 'c'.repeat(15) }, ok: true, fields: { x: 'c'.repeat(15), instagram: '', discord: '' } },
    { input: {}, ok: false, error: 'Enter at least one handle.' },
    { input: { x: '   ', instagram: '@', discord: '' }, ok: false, error: 'Enter at least one handle.' },
    { input: { x: '@@bad' }, ok: false, error: 'Check the X handle.' },
    { input: { x: 'has space' }, ok: false, error: 'Check the X handle.' },
    { input: { x: 'waytoolongname12' }, ok: false, error: 'Check the X handle.' },
    { input: { x: 'bad.name' }, ok: false, error: 'Check the X handle.' },
    { input: { instagram: '.leading' }, ok: false, error: 'Check the Instagram handle.' },
    { input: { instagram: 'trailing.' }, ok: false, error: 'Check the Instagram handle.' },
    { input: { instagram: 'double..dot' }, ok: false, error: 'Check the Instagram handle.' },
    { input: { instagram: 'a'.repeat(31) }, ok: false, error: 'Check the Instagram handle.' },
    { input: { discord: '@a' }, ok: false, error: 'Check the Discord handle.' },
    { input: { discord: 'no..pe' }, ok: false, error: 'Check the Discord handle.' },
    { input: { discord: 'd'.repeat(33) }, ok: false, error: 'Check the Discord handle.' },
    { input: { x: 'good', instagram: 'bad..ig', discord: 'no' }, ok: false, error: 'Check the Instagram handle.' },
    { input: { x: 'bad name', discord: 'n' }, ok: false, error: 'Check the X and Discord handles.' },
    { input: { x: 12, instagram: 'ok', discord: false }, ok: false, error: 'Check the X and Discord handles.' },
    { input: { x: 'bad name', instagram: '..', discord: 'nope!' }, ok: false, error: 'Check the X, Instagram, and Discord handles.' },
  ];

  for (const [index, item] of cases.entries()) {
    test(`client and php agree on case ${index}`, () => {
      const dir = mkdtempSync(path.join(os.tmpdir(), 'discord-join-case-'));
      const file = path.join(dir, 'discord-joins.jsonl');
      try {
        const js = validateHandles(item.input);
        const php = processJoin({ data: item.input, file, now: 1735689600 });
        assert.equal(js.ok, item.ok, js.error);
        if (item.fields) assert.deepEqual(js.fields, item.fields);
        if (item.error) assert.equal(js.error, item.error);
        if (!item.ok) {
          assert.equal(php.status, 400);
          assert.equal(php.body.ok, false);
          assert.equal(php.body.error, js.error);
          assert.equal(Object.hasOwn(php.body, 'invite'), false);
          assert.equal(statSync(file, { throwIfNoEntry: false }), undefined);
          return;
        }
        assert.equal(php.status, 200);
        assert.deepEqual(php.body, { ok: true, invite: INVITE });
        assert.deepEqual(
          {
            x: JSON.parse(readFileSync(file, 'utf8')).x,
            instagram: JSON.parse(readFileSync(file, 'utf8')).instagram,
            discord: JSON.parse(readFileSync(file, 'utf8')).discord,
          },
          js.fields,
        );
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  }

  test('only https discord hosts can be opened', () => {
    assert.equal(safeDiscordInvite(INVITE), INVITE);
    assert.equal(safeDiscordInvite('https://discord.com/invite/example'), 'https://discord.com/invite/example');
    assert.equal(safeDiscordInvite('https://www.discord.com/invite/example'), 'https://www.discord.com/invite/example');
    assert.equal(safeDiscordInvite('http://discord.gg/example'), '');
    assert.equal(safeDiscordInvite('https://evil.example/discord.gg/example'), '');
    assert.equal(safeDiscordInvite('javascript:alert(1)'), '');
    assert.equal(safeDiscordInvite(''), '');
  });
});

describe('discord join endpoint', () => {
  test('storage path is the same data folder as orders', () => {
    const out = execFileSync('php', ['-r', `require ${JSON.stringify(PHP)}; echo discord_join_file();`], { encoding: 'utf8' });
    const ordersPhp = readFileSync(path.join(ROOT, 'public/api/orders.php'), 'utf8');
    assert.match(ordersPhp, /return __DIR__ \. '\/\.\.\/\.\.\/\.\.\/data';/);
    assert.equal(
      path.resolve(out.trim()),
      path.resolve(path.dirname(PHP), '..', '..', '..', 'data', 'discord-joins.jsonl'),
    );
    const php = readFileSync(PHP, 'utf8');
    assert.match(php, /return __DIR__ \. '\/\.\.\/\.\.\/\.\.\/data';/);
    assert.match(php, /const DISCORD_OWNER_EMAIL = 'belgium@belgium420\.com';/);
    assert.match(php, /const DISCORD_FROM_EMAIL = 'orders@belgium420\.com';/);
    assert.match(php, /X-Mailer: Belgium420-Orders\/1\.0/);
    assert.match(php, /@mail\(\$to, \$subject, \$body, implode\("\\r\\n", \$clean\)\)/);
    assert.match(php, /fopen\(\$file, 'a\+b'\)/);
    assert.doesNotMatch(php, /['"]orders\.json['"]/);
    assert.doesNotMatch(php, /['"]referrals\.json['"]/);
    assert.equal(php.includes('unlink'), false);
    assert.equal(php.includes('rename('), false);
    assert.doesNotMatch(php, /fopen\([^)]*'w/);
  });

  test('appends a timestamped line and emails belgium@ without rewriting neighbors', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'discord-join-'));
    const file = path.join(dir, 'discord-joins.jsonl');
    const orders = path.join(dir, 'orders.json');
    const referrals = path.join(dir, 'referrals.json');
    const mailFile = path.join(dir, 'mail.log');
    writeFileSync(orders, '{"canary":"orders"}\n');
    writeFileSync(referrals, '{"canary":"referrals"}\n');
    const now = 1735689600;
    try {
      const saved = processJoin({
        data: { x: '@Xuser', instagram: ' insta.user ', discord: '@Disc.User' },
        ip: '192.0.2.8\r\nBcc: evil@example.com',
        file,
        now,
        mailFile,
      });
      assert.equal(saved.status, 200);
      assert.deepEqual(saved.body, { ok: true, invite: INVITE });
      const lines = readFileSync(file, 'utf8').trim().split('\n');
      assert.equal(lines.length, 1);
      const row = JSON.parse(lines[0]);
      assert.equal(row.x, 'Xuser');
      assert.equal(row.instagram, 'insta.user');
      assert.equal(row.discord, 'Disc.User');
      assert.equal(row.ip, '192.0.2.8Bcc: evil@example.com');
      assert.equal(row.created_at, '2025-01-01T00:00:00+00:00');
      const mailed = JSON.parse(readFileSync(mailFile, 'utf8'));
      assert.deepEqual(
        { x: mailed.x, instagram: mailed.instagram, discord: mailed.discord, ip: mailed.ip, created_at: mailed.created_at },
        row,
      );
      const message = phpJson(`require ${JSON.stringify(PHP)}; echo json_encode(discord_join_mail_message(json_decode(stream_get_contents(STDIN), true)));`, JSON.stringify(row));
      assert.equal(message.to, 'belgium@belgium420.com');
      assert.equal(message.subject, 'Discord join request (@Xuser)');
      assert.match(message.body, /Date: 2025-01-01T00:00:00\+00:00/);
      assert.match(message.body, /IP: 192\.0\.2\.8Bcc: evil@example\.com/);
      assert.match(message.body, /X: @Xuser/);
      assert.match(message.body, /Instagram: @insta\.user/);
      assert.match(message.body, /Discord: @Disc\.User/);
      assert.equal(message.body.includes(INVITE), false);
      assert.equal(message.headers[0], 'From: Belgium420 Orders <orders@belgium420.com>');
      assert.equal(readFileSync(orders, 'utf8'), '{"canary":"orders"}\n');
      assert.equal(readFileSync(referrals, 'utf8'), '{"canary":"referrals"}\n');

      const before = readFileSync(file);
      const again = processJoin({
        data: { discord: '@second' },
        ip: '192.0.2.9',
        file,
        now: now + 10,
        mailFile,
      });
      assert.equal(again.status, 200);
      const after = readFileSync(file);
      assert.equal(after.subarray(0, before.length).equals(before), true);
      assert.equal(after.length > before.length, true);
      assert.equal(readFileSync(orders, 'utf8'), '{"canary":"orders"}\n');
      assert.equal(readFileSync(referrals, 'utf8'), '{"canary":"referrals"}\n');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a missing trailing newline is preserved and the next entry is appended', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'discord-join-'));
    const file = path.join(dir, 'discord-joins.jsonl');
    const seed = '{"created_at":"2000-01-01T00:00:00+00:00","ip":"198.51.100.9","x":"seeded","instagram":"","discord":""}';
    writeFileSync(file, seed);
    try {
      const saved = processJoin({ data: { x: 'second' }, ip: '203.0.113.5', file, now: 1735689600 });
      assert.equal(saved.status, 200);
      const lines = readFileSync(file, 'utf8').trim().split('\n');
      assert.equal(lines.length, 2);
      assert.equal(lines[0], seed);
      assert.equal(JSON.parse(lines[1]).x, 'second');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('rate limit is per IP and does not write or email the blocked attempt', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'discord-join-'));
    const file = path.join(dir, 'discord-joins.jsonl');
    const mailFile = path.join(dir, 'mail.log');
    const now = 1735689600;
    const ip = '203.0.113.10';
    try {
      for (let i = 0; i < 5; i += 1) {
        const saved = processJoin({ data: { x: `name${i}` }, ip, file, now, mailFile });
        assert.equal(saved.status, 200);
      }
      const blocked = processJoin({ data: { discord: '@member' }, ip, file, now: now + 3600, mailFile });
      assert.equal(blocked.status, 429);
      assert.equal(blocked.body.error, 'Too many requests from this network. Try again later.');
      assert.equal(Object.hasOwn(blocked.body, 'invite'), false);
      const lines = readFileSync(file, 'utf8').trim().split('\n');
      assert.equal(lines.length, 5);
      assert.equal(readFileSync(mailFile, 'utf8').trim().split('\n').length, 5);
      const other = processJoin({ data: { instagram: '@shop' }, ip: '203.0.113.11', file, now: now + 3600, mailFile });
      assert.equal(other.status, 200);
      assert.equal(other.body.invite, INVITE);
      const later = processJoin({ data: { x: 'later_name' }, ip, file, now: now + 3601, mailFile });
      assert.equal(later.status, 200);
      assert.equal(readFileSync(file, 'utf8').trim().split('\n').length, 7);
      assert.equal(JSON.parse(readFileSync(file, 'utf8').trim().split('\n')[0]).x, 'name0');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a mail failure still keeps the saved line and returns the invite', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'discord-join-'));
    const file = path.join(dir, 'discord-joins.jsonl');
    try {
      const saved = processJoin({
        data: { x: '@belgium' },
        file,
        now: 1735689600,
        mailThrows: true,
      });
      assert.equal(saved.status, 200);
      assert.equal(saved.body.invite, INVITE);
      assert.equal(JSON.parse(readFileSync(file, 'utf8')).x, 'belgium');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('failed saves do not return an invite', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'discord-join-'));
    const blocker = path.join(dir, 'not-a-directory');
    writeFileSync(blocker, 'x');
    try {
      const saved = processJoin({
        data: { x: '@belgium' },
        file: path.join(blocker, 'discord-joins.jsonl'),
      });
      assert.equal(saved.status, 500);
      assert.equal(Object.hasOwn(saved.body, 'invite'), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('http returns the invite only after appending to the override file', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'discord-join-http-'));
    const file = path.join(dir, 'discord-joins.jsonl');
    const port = 18000 + (process.pid % 1000);
    const child = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', path.join(ROOT, 'public')], {
      env: { ...process.env, DISCORD_JOIN_FILE: file },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout?.on('data', () => {});
    child.stderr?.on('data', () => {});
    try {
      let ready = false;
      for (let i = 0; i < 40; i += 1) {
        try {
          const ping = await fetch(`http://127.0.0.1:${port}/api/discord.php`, { method: 'GET' });
          if (ping.status === 405) {
            ready = true;
            const body = await ping.json();
            assert.equal(body.invite, undefined);
            break;
          }
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
      }
      assert.equal(ready, true);
      const rejected = await fetch(`http://127.0.0.1:${port}/api/discord.php`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ x: 'bad name' }),
      });
      assert.equal(rejected.status, 400);
      const rejectedBody = await rejected.json();
      assert.equal(rejectedBody.error, 'Check the X handle.');
      assert.equal(rejectedBody.invite, undefined);
      assert.equal(statSync(file, { throwIfNoEntry: false }), undefined);
      const saved = await fetch(`http://127.0.0.1:${port}/api/discord.php`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://belgium420.com' },
        body: JSON.stringify({ x: '@belgium' }),
      });
      assert.equal(saved.status, 200);
      assert.equal(saved.headers.get('access-control-allow-origin'), 'https://belgium420.com');
      assert.deepEqual(await saved.json(), { ok: true, invite: INVITE });
      const row = JSON.parse(readFileSync(file, 'utf8'));
      assert.equal(row.x, 'belgium');
      assert.equal(typeof row.created_at, 'string');
      assert.equal(typeof row.ip, 'string');
      const realLog = path.resolve(path.dirname(PHP), '..', '..', '..', 'data', 'discord-joins.jsonl');
      assert.equal(statSync(realLog, { throwIfNoEntry: false }), undefined);
    } finally {
      child.kill();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('discord join is absent from the static site', () => {
  test('shopper chrome links the form from the header and the footer', () => {
    const index = readFileSync(path.join(ROOT, 'src/pages/index.astro'), 'utf8');
    const plain = readFileSync(path.join(ROOT, 'src/layouts/PlainPage.astro'), 'utf8');
    const checkout = readFileSync(path.join(ROOT, 'src/pages/checkout.astro'), 'utf8');
    for (const text of [index, plain, checkout]) {
      assert.equal(text.includes(INVITE), false);
      assert.equal(text.includes('vwsDcH8ET'), false);
    }
    assert.match(index, /<ul class="nav-links"[\s\S]*data-discord-join[\s\S]*<\/ul>/);
    assert.match(index, /<ul class="footer-links"[\s\S]*data-discord-join[\s\S]*<\/ul>/);
    assert.match(index, /<div class="hero-cta">[\s\S]*class="hero-discord discord-join-trigger" data-discord-join>Join our Discord<\/button>/);
    const dialog = readFileSync(path.join(ROOT, 'src/components/DiscordJoin.astro'), 'utf8');
    assert.match(dialog, /:global\(\.hero-discord\)\s*\{\s*display:\s*none;\s*\}/);
    assert.match(dialog, /@media \(max-width:\s*900px\)\s*\{[\s\S]*:global\(\.hero-cta\)\s+:global\(\.hero-discord\)\s*\{[\s\S]*display:\s*inline-flex;/);
    assert.equal(dialog.includes(INVITE), false);
    assert.equal(dialog.includes('vwsDcH8ET'), false);
    assert.match(plain, /<nav aria-label="Policies">[\s\S]*data-discord-join[\s\S]*<\/nav>/);
    assert.match(plain, /<footer>[\s\S]*data-discord-join[\s\S]*<\/footer>/);
    assert.match(checkout, /class="checkout-nav"[\s\S]*data-discord-join[\s\S]*<\/nav>/);
    assert.match(checkout, /class="checkout-footer"[\s\S]*data-discord-join[\s\S]*<\/footer>/);
    const htaccess = readFileSync(path.join(ROOT, 'public/.htaccess'), 'utf8');
    assert.match(htaccess, /ErrorDocument 404 \/404\.html/);
  });

  test('the invite code is only in the php endpoint', () => {
    const hits = [];
    for (const rel of ['src', 'public']) {
      for (const file of walk(path.join(ROOT, rel))) {
        const relFile = path.relative(ROOT, file);
        if (relFile === 'public/api/discord.php') continue;
        if (!TEXT_EXT.has(path.extname(file).toLowerCase())) continue;
        const text = readFileSync(file, 'utf8');
        if (text.includes('vwsDcH8ET') || text.includes('discord.gg/')) hits.push(relFile);
      }
    }
    const dist = path.join(ROOT, 'dist');
    if (statSync(dist, { throwIfNoEntry: false })?.isDirectory()) {
      for (const file of walk(dist)) {
        const relFile = path.relative(ROOT, file);
        if (relFile === path.join('dist', 'api', 'discord.php')) continue;
        if (!TEXT_EXT.has(path.extname(file).toLowerCase())) continue;
        const text = readFileSync(file, 'utf8');
        if (text.includes('vwsDcH8ET') || text.includes('discord.gg/')) hits.push(relFile);
      }
    }
    assert.deepEqual(hits, []);
    assert.equal(readFileSync(PHP, 'utf8').includes(INVITE), true);
  });
});

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..');
const LIB = path.join(ROOT, 'public/api/auth-lib.php');
const AUTH = path.join(ROOT, 'public/api/auth.php');
const DATA = path.join(ROOT, 'data');

function snapshotDir(dir) {
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return [];
  return readdirSync(dir)
    .sort()
    .map((name) => {
      const file = path.join(dir, name);
      const info = statSync(file);
      if (info.isDirectory()) return { name, kind: 'dir' };
      return { name, kind: 'file', sha: createHash('sha256').update(readFileSync(file)).digest('hex') };
    });
}

const dataBefore = snapshotDir(DATA);
after(() => {
  assert.deepEqual(snapshotDir(DATA), dataBefore);
});

function php(code, dir, stdin = '') {
  return execFileSync('php', ['-r', code], {
    encoding: 'utf8',
    input: stdin,
    env: { ...process.env, B420_DATA_DIR: dir },
  });
}

function seed(dir) {
  writeFileSync(
    path.join(dir, 'orders.json'),
    JSON.stringify([
      {
        id: 'B420-OLD-1',
        created_at: '2020-01-01T00:00:00+00:00',
        email: 'kept@example.com',
        name: 'Kept',
        total: 40,
        status: 'received',
        note: 'preserve me',
        items: [{ name: 'Old', price: 40, qty: 1 }],
      },
      {
        id: 'B420-OLD-2',
        created_at: '2020-06-01T00:00:00+00:00',
        email: 'other@example.com',
        total: 80,
        status: 'paid',
        note: 'also keep',
      },
    ]),
  );
  writeFileSync(
    path.join(dir, 'referrals.json'),
    JSON.stringify({
      version: 1,
      codes: {
        KEEPME: {
          code: 'KEEPME',
          owner_name: 'Kept',
          owner_email: 'kept@example.com',
          note: 'do not drop',
          pending: 12.5,
          available: 7.25,
          redeemed: 3,
          referred_orders: 2,
          active: true,
          created_at: '2020-01-01T00:00:00+00:00',
          updated_at: '2020-01-01T00:00:00+00:00',
        },
      },
      events: [{ id: 'EVT-KEEP', at: '2020-01-01T00:00:00+00:00', type: 'adjust', code: 'KEEPME', order_id: '', amount: 1, note: 'keep' }],
      loyalty: [{
        loyalty_id: 'B420-L-KEEP',
        email: 'kept@example.com',
        own_code: 'KEEPME',
        placed_count: 2,
        paid_count: 1,
        lifetime_spend: 250,
        order_history: [{ id: 'B420-OLD', at: '2020-01-01T00:00:00+00:00', merch: 250, status: 'paid' }],
        last_order_id: 'B420-OLD',
        last_order_at: '2020-01-01T00:00:00+00:00',
        note: 'keep',
      }],
      updated_at: '2020-01-01T00:00:00+00:00',
    }),
  );
}

function kept(dir) {
  const referrals = JSON.parse(readFileSync(path.join(dir, 'referrals.json'), 'utf8'));
  const orders = JSON.parse(readFileSync(path.join(dir, 'orders.json'), 'utf8'));
  return { code: referrals.codes.KEEPME, event: referrals.events.find((e) => e.id === 'EVT-KEEP'), loyalty: referrals.loyalty.find((r) => r.loyalty_id === 'B420-L-KEEP'), orders };
}

const runner = `
require ${JSON.stringify(LIB)};
$spec = json_decode(stream_get_contents(STDIN), true);
$mails = [];
$boom = !empty($spec['mailThrows']);
$opts = ['now' => 1735689600, 'mailer' => function ($mail) use (&$mails, $boom) {
  $mails[] = $mail;
  if ($boom) throw new RuntimeException('mail failed');
}];
function boot(array $opts): array {
  $b = b420_auth_session('', $opts);
  preg_match('/b420_sid=([a-f0-9]{64})/', $b['set_cookie'] ?? '', $m);
  return [$m[1], $b['body']['csrf'], $b];
}
$out = [];
[$sid, $csrf] = boot($opts);
$out['cookie'] = $opts ? (b420_auth_session('', $opts)['set_cookie'] ?? '') : '';
$noCsrf = b420_auth_signup(['sid' => $sid, 'csrf' => 'nope', 'ip' => '203.0.113.1', 'email' => 'ada@example.com', 'password' => 'correcthorsebattery', 'name' => 'Ada'], $opts);
$out['csrf'] = $noCsrf['status'];
$up = b420_auth_signup(['sid' => $sid, 'csrf' => $csrf, 'ip' => '203.0.113.2', 'email' => 'ada@example.com', 'password' => 'correcthorsebattery', 'name' => 'Ada Lovelace'], $opts);
preg_match('/b420_sid=([a-f0-9]{64})/', $up['set_cookie'] ?? '', $signed);
$again = b420_auth_signup(['sid' => $signed[1] ?? '', 'csrf' => $up['body']['csrf'] ?? '', 'ip' => '203.0.113.3', 'email' => 'ada@example.com', 'password' => 'correcthorsebattery', 'name' => 'Ada'], $opts);
$out['signup'] = ['status' => $up['status'], 'body' => $up['body'], 'cookie' => $up['set_cookie'] ?? ''];
$out['existing'] = ['status' => $again['status'], 'body' => $again['body'], 'cookie' => $again['set_cookie'] ?? ''];
[$sid, $csrf] = boot($opts);
$ghost = b420_auth_login(['sid' => $sid, 'csrf' => $csrf, 'ip' => '203.0.113.4', 'email' => 'ghost@example.com', 'password' => 'correcthorsebattery'], $opts);
[$sid, $csrf] = boot($opts);
$bad = b420_auth_login(['sid' => $sid, 'csrf' => $csrf, 'ip' => '203.0.113.5', 'email' => 'ada@example.com', 'password' => 'wrong-password-xx'], $opts);
$out['login_ghost'] = $ghost['body'];
$out['login_bad'] = $bad['body'];
$out['login_status'] = [$ghost['status'], $bad['status']];
[$sid, $csrf] = boot($opts);
$good = b420_auth_login(['sid' => $sid, 'csrf' => $csrf, 'ip' => '203.0.113.6', 'email' => 'Ada@Example.com', 'password' => 'correcthorsebattery'], $opts);
preg_match('/b420_sid=([a-f0-9]{64})/', $good['set_cookie'] ?? '', $m);
$ada = $m[1];
$out['login_ok'] = $good['status'];
$me = b420_auth_session($ada, $opts);
$out['me'] = $me['body']['account'];
[$sid, $csrf] = boot($opts);
$known = b420_auth_forgot(['sid' => $sid, 'csrf' => $csrf, 'ip' => '203.0.113.20', 'email' => 'ada@example.com'], $opts);
[$sid2, $csrf2] = boot($opts);
$unknown = b420_auth_forgot(['sid' => $sid2, 'csrf' => $csrf2, 'ip' => '203.0.113.21', 'email' => 'ghost@example.com'], $opts);
$out['forgot'] = [
  'known' => ['status' => $known['status'], 'message' => $known['body']['message'], 'keys' => array_keys($known['body'])],
  'unknown' => ['status' => $unknown['status'], 'message' => $unknown['body']['message'], 'keys' => array_keys($unknown['body'])],
];
$resetMail = null;
foreach ($mails as $mail) {
  if (str_contains((string)($mail['subject'] ?? ''), 'Reset your Belgium420 password') && str_contains((string)($mail['to'] ?? ''), 'ada@example.com')) {
    $resetMail = $mail;
  }
}
preg_match('/reset=([a-f0-9]{64})/', (string)($resetMail['body'] ?? ''), $tm);
$token = $tm[1] ?? '';
$out['reset_mail'] = [
  'from' => $resetMail['headers'][0] ?? '',
  'mailer' => $resetMail['headers'][2] ?? '',
  'token' => $token,
];
$reset = b420_auth_reset(['sid' => $sid2, 'csrf' => $csrf2, 'ip' => '203.0.113.22', 'token' => $token, 'password' => 'newpassword1'], $opts);
preg_match('/b420_sid=([a-f0-9]{64})/', $reset['set_cookie'] ?? '', $rm);
$ada = $rm[1] ?? '';
$me2 = b420_auth_session($ada, $opts);
$reuse = b420_auth_reset(['sid' => $rm[1] ?? $sid2, 'csrf' => $me2['body']['csrf'] ?? $csrf2, 'ip' => '203.0.113.22', 'token' => $token, 'password' => 'newpassword9'], $opts);
$out['reset'] = ['status' => $reset['status'], 'reuse' => $reuse['body']['error'] ?? ''];
$lateOpts = ['now' => 1735689600, 'mailer' => $opts['mailer']];
[$sid, $csrf] = boot($lateOpts);
b420_auth_forgot(['sid' => $sid, 'csrf' => $csrf, 'ip' => '198.51.100.2', 'email' => 'ada@example.com'], $lateOpts);
preg_match('/reset=([a-f0-9]{64})/', (string)($mails[count($mails) - 1]['body'] ?? ''), $lm);
$late = b420_auth_reset(['sid' => $sid, 'csrf' => $csrf, 'ip' => '198.51.100.2', 'token' => $lm[1] ?? '', 'password' => 'anotherpass1'], ['now' => 1735689600 + 7200, 'mailer' => $opts['mailer']]);
$out['expired'] = $late['body']['error'] ?? '';
$order = ['id' => 'B420-NEW-1', 'created_at' => '2025-01-02T00:00:00+00:00', 'name' => 'Ada', 'email' => 'ada@example.com', 'items' => [['name' => 'Big', 'price' => 2500, 'qty' => 1]], 'total' => 2500, 'discount_percent' => 0, 'loyalty_id' => 'SPOOF', 'own_referral_code' => 'SPOOF', 'account_password' => 'correcthorsebattery'];
b420_auth_prepare_checkout($order, ['sid' => $ada], $opts);
b420_on_order_created($order);
$order2 = ['id' => 'B420-NEW-2', 'created_at' => '2025-01-03T00:00:00+00:00', 'name' => 'Ada', 'email' => 'ada@example.com', 'items' => [['name' => 'Pound', 'price' => 200, 'qty' => 1, 'isPound' => true], ['name' => 'Other', 'price' => 100, 'qty' => 1]], 'total' => 300, 'discount_percent' => 0];
b420_auth_prepare_checkout($order2, ['sid' => $ada], $opts);
b420_on_order_created($order2);
$summary = b420_auth_session($ada, $opts)['body']['account'];
$friend = ['id' => 'B420-FRIEND', 'created_at' => '2025-01-04T00:00:00+00:00', 'name' => 'Bea', 'email' => 'bea@example.com', 'items' => [['name' => 'Jar', 'price' => 80, 'qty' => 1]], 'total' => 80, 'discount_percent' => 0, 'referral_code' => $summary['referral_code'], 'own_referral_code' => 'BEA'];
b420_on_order_created($friend);
$summary = b420_auth_session($ada, $opts)['body']['account'];
$out['rewards'] = [
  'spoof' => $order['loyalty_id'] === 'SPOOF',
  'password_on_order' => isset($order['account_password']) || isset($order['password']),
  'ship_big' => $order['shipping'],
  'pounds' => $order2['loyalty_amount'],
  'pounds_sub' => $order2['loyalty_pounds_subtotal'],
  'pct' => $order2['loyalty_percent'],
  'ship2' => $order2['shipping'],
  'final2' => $order2['final_total'],
  'points' => $summary['points'],
  'pending' => $summary['referral_pending'],
  'friend_ship' => $friend['shipping'],
  'self' => !empty($friend['self_referral_blocked']),
];
$guest = ['id' => 'B420-GUEST', 'created_at' => '2025-01-05T00:00:00+00:00', 'name' => 'Gus', 'email' => 'gus@example.com', 'items' => [['name' => 'Jar', 'price' => 40, 'qty' => 1]], 'total' => 40, 'discount_percent' => 0, 'loyalty_id' => 'B420-L-GUEST'];
$guestLink = b420_auth_prepare_checkout($guest, ['create_account' => false], $opts);
b420_on_order_created($guest);
$out['guest'] = ['account' => $guest['account_id'] ?? '', 'halt' => !empty($guestLink['halt']), 'ship' => $guest['shipping']];
[$sid, $csrf] = boot($opts);
$co = ['id' => 'B420-NEWACC', 'created_at' => '2025-01-06T00:00:00+00:00', 'name' => 'Cara', 'email' => 'cara@example.com', 'items' => [['name' => 'Jar', 'price' => 100, 'qty' => 1]], 'total' => 100, 'discount_percent' => 0, 'account_password' => 'checkoutpass1', 'password' => 'checkoutpass1'];
$created = b420_auth_prepare_checkout($co, ['create_account' => true, 'password' => 'checkoutpass1', 'csrf' => $csrf, 'sid' => $sid, 'name' => 'Cara', 'ip' => '203.0.113.77'], $opts);
$out['checkout_account'] = ['id' => $co['account_id'] ?? '', 'cookie' => isset($created['set_cookie']), 'leaked' => isset($co['account_password']) || isset($co['password'])];
$accountsRaw = file_get_contents(b420_auth_accounts_path());
$resetsRaw = file_get_contents(b420_auth_resets_path());
$out['stored_password'] = str_contains($accountsRaw, 'correcthorsebattery') || str_contains($accountsRaw, 'checkoutpass1') || str_contains($accountsRaw, 'newpassword1');
$out['stored_token'] = $token !== '' && str_contains($resetsRaw, $token);
$out['stored_hash'] = str_contains($resetsRaw, hash('sha256', $token));
$beforeAccounts = $accountsRaw;
$beforeOrders = file_get_contents(b420_data_dir() . '/orders.json');
$GLOBALS['failmail'] = true;
$boomOpts = ['now' => 1735689600, 'mailer' => function () { throw new RuntimeException('mail failed'); }];
[$sid, $csrf] = boot($boomOpts);
$failed = b420_auth_forgot(['sid' => $sid, 'csrf' => $csrf, 'ip' => '203.0.113.90', 'email' => 'cara@example.com'], $boomOpts);
$out['mailfail'] = [
  'status' => $failed['status'],
  'message' => $failed['body']['message'] ?? '',
  'accounts' => file_get_contents(b420_auth_accounts_path()) === $beforeAccounts,
  'orders' => file_get_contents(b420_data_dir() . '/orders.json') === $beforeOrders,
];
[$sid, $csrf] = boot($opts);
$limited = null;
for ($i = 0; $i < 9; $i++) {
  $limited = b420_auth_login(['sid' => $sid, 'csrf' => $csrf, 'ip' => '203.0.113.50', 'email' => 'ada@example.com', 'password' => 'wrong-password-xx'], $opts);
}
$out['rate'] = $limited['status'];
echo json_encode($out);
`;

describe('customer accounts', () => {
  test('storage stays beside orders and only hashes are kept', () => {
    const src = readFileSync(LIB, 'utf8');
    const auth = readFileSync(AUTH, 'utf8');
    assert.match(src, /password_hash\(\$password, PASSWORD_DEFAULT\)/);
    assert.match(src, /password_verify\(/);
    assert.match(src, /HttpOnly; Secure; SameSite=Lax/);
    assert.match(src, /hash\('sha256', \$token\)/);
    assert.match(src, /@mail\(\$to, \$subject, \$body, implode\("\\r\\n", \$clean\)\)/);
    assert.match(src, /orders@belgium420\.com/);
    assert.match(src, /X-Mailer: Belgium420-Orders\/1\.0/);
    assert.match(auth, /Cache-Control: no-store/);
    assert.match(readFileSync(path.join(ROOT, 'public/api/b420-store.php'), 'utf8'), /return __DIR__ \. '\/\.\.\/\.\.\/\.\.\/data';/);
    const env = { ...process.env };
    delete env.B420_DATA_DIR;
    const plain = execFileSync('php', ['-r', `require ${JSON.stringify(LIB)}; echo b420_data_dir();`], { encoding: 'utf8', env });
    assert.equal(path.resolve(plain.trim()), path.resolve(path.dirname(LIB), '..', '..', '..', 'data'));
  });

  test('signup, login, reset, points, and existing records', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'b420-accounts-'));
    seed(dir);
    const ordersBefore = readFileSync(path.join(dir, 'orders.json'));
    try {
      const out = JSON.parse(php(runner, dir));
      assert.equal(out.csrf, 403);
      assert.equal(out.signup.status, 200);
      assert.equal(out.signup.body.message, out.existing.body.message);
      assert.equal(out.existing.status, 200);
      assert.equal(out.existing.cookie, '');
      assert.match(out.signup.cookie, /HttpOnly/);
      assert.match(out.signup.cookie, /Secure/);
      assert.match(out.signup.cookie, /SameSite=Lax/);
      assert.deepEqual(out.login_ghost, out.login_bad);
      assert.deepEqual(out.login_status, [401, 401]);
      assert.equal(out.login_ok, 200);
      assert.equal(out.me.email, 'ada@example.com');
      assert.equal(out.me.points, 0);
      assert.equal(out.me.points_cap, 25);
      assert.equal(out.me.pounds_cap, 10);
      assert.equal(out.forgot.known.message, out.forgot.unknown.message);
      assert.deepEqual(out.forgot.known.keys, out.forgot.unknown.keys);
      assert.equal(out.forgot.known.status, 200);
      assert.equal(out.reset_mail.from, 'From: Belgium420 Orders <orders@belgium420.com>');
      assert.equal(out.reset_mail.mailer, 'X-Mailer: Belgium420-Orders/1.0');
      assert.equal(out.reset_mail.token.length, 64);
      assert.equal(out.reset.status, 200);
      assert.equal(out.reset.reuse, 'This reset link is invalid or expired.');
      assert.equal(out.expired, 'This reset link is invalid or expired.');
      assert.equal(out.stored_password, false);
      assert.equal(out.stored_token, false);
      assert.equal(out.stored_hash, true);
      assert.equal(out.rewards.spoof, false);
      assert.equal(out.rewards.password_on_order, false);
      assert.equal(out.rewards.ship_big, 0);
      assert.equal(out.rewards.pounds, 45);
      assert.equal(out.rewards.pounds_sub, 200);
      assert.equal(out.rewards.pct, 0.25);
      assert.equal(out.rewards.ship2, 0);
      assert.equal(out.rewards.final2, 255);
      assert.equal(out.rewards.points, 25);
      assert.equal(out.rewards.pending, 25);
      assert.equal(out.rewards.friend_ship, 25);
      assert.equal(out.rewards.self, false);
      assert.equal(out.guest.account, '');
      assert.equal(out.guest.halt, false);
      assert.equal(out.guest.ship, 25);
      assert.match(out.checkout_account.id, /^ACC-/);
      assert.equal(out.checkout_account.cookie, true);
      assert.equal(out.checkout_account.leaked, false);
      assert.equal(out.mailfail.status, 200);
      assert.match(out.mailfail.message, /If an account exists/);
      assert.equal(out.mailfail.accounts, true);
      assert.equal(out.mailfail.orders, true);
      assert.equal(out.rate, 429);
      const accounts = readFileSync(path.join(dir, 'accounts.json'), 'utf8');
      assert.match(accounts, /\$2y\$|\$argon2/);
      assert.equal(accounts.includes('correcthorsebattery'), false);
      const preserved = kept(dir);
      assert.equal(preserved.code.pending, 12.5);
      assert.equal(preserved.code.available, 7.25);
      assert.equal(preserved.code.redeemed, 3);
      assert.equal(preserved.code.referred_orders, 2);
      assert.equal(preserved.event.note, 'keep');
      assert.equal(preserved.loyalty.lifetime_spend, 250);
      assert.equal(preserved.loyalty.note, 'keep');
      assert.equal(preserved.orders[0].id, 'B420-OLD-1');
      assert.equal(preserved.orders[0].note, 'preserve me');
      assert.equal(preserved.orders[1].note, 'also keep');
      assert.equal(readFileSync(path.join(dir, 'orders.json')).equals(ordersBefore), true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('http signup sets a secure cookie and an order keeps existing rows', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'b420-accounts-http-'));
    seed(dir);
    const port = 23000 + (process.pid % 1000);
    const child = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', path.join(ROOT, 'public')], {
      env: { ...process.env, B420_DATA_DIR: dir },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout?.on('data', () => {});
    child.stderr?.on('data', () => {});
    const base = `http://127.0.0.1:${port}`;
    try {
      let ready = false;
      for (let i = 0; i < 40; i += 1) {
        try {
          const ping = await fetch(`${base}/api/auth.php`);
          if (ping.status === 200) {
            ready = true;
            break;
          }
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
      }
      assert.equal(ready, true);
      const forbidden = await fetch(`${base}/api/auth-lib.php`);
      assert.equal(forbidden.status, 403);
      const session = await fetch(`${base}/api/auth.php`);
      const setCookie = session.headers.get('set-cookie') || '';
      assert.match(setCookie, /b420_sid=/);
      assert.match(setCookie, /HttpOnly/i);
      assert.match(setCookie, /Secure/i);
      assert.match(setCookie, /SameSite=Lax/i);
      const sid = (setCookie.match(/b420_sid=([a-f0-9]+)/) || [])[1];
      const boot = await session.json();
      const signup = await fetch(`${base}/api/auth.php`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `b420_sid=${sid}`, 'X-CSRF-Token': boot.csrf },
        body: JSON.stringify({ action: 'signup', email: 'ada@example.com', password: 'correcthorsebattery', name: 'Ada' }),
      });
      assert.equal(signup.status, 200);
      const signed = await signup.json();
      assert.equal(signed.ok, true);
      const signedCookie = signup.headers.get('set-cookie') || '';
      const signedSid = (signedCookie.match(/b420_sid=([a-f0-9]+)/) || [])[1];
      const me = await fetch(`${base}/api/auth.php`, { headers: { Cookie: `b420_sid=${signedSid}` } });
      const account = await me.json();
      assert.equal(account.account.email, 'ada@example.com');
      const order = await fetch(`${base}/api/orders.php`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `b420_sid=${signedSid}`,
          'X-CSRF-Token': account.csrf,
        },
        body: JSON.stringify({
          name: 'Ada',
          email: 'ada@example.com',
          address1: '1 Main',
          city: 'Austin',
          state: 'TX',
          zip: '78701',
          items: [{ name: 'Jar', type: 'flower', price: 100, qty: 1 }],
          total: 100,
          create_account: true,
          account_password: 'correcthorsebattery',
        }),
      });
      const placed = await order.json();
      assert.equal(placed.ok, true);
      assert.match(placed.order_id, /^B420-/);
      const saved = JSON.parse(readFileSync(path.join(dir, 'orders.json'), 'utf8'));
      assert.equal(saved[0].id, 'B420-OLD-1');
      assert.equal(saved[0].note, 'preserve me');
      assert.equal(saved[1].note, 'also keep');
      const fresh = saved.find((row) => row.id === placed.order_id);
      assert.equal(fresh.account_id, account.account ? saved.find((row) => row.email === 'ada@example.com' && row.account_id)?.account_id : fresh.account_id);
      assert.equal(JSON.stringify(saved).includes('correcthorsebattery'), false);
      assert.equal(fresh.shipping, 25);
      const after = await fetch(`${base}/api/auth.php`, { headers: { Cookie: `b420_sid=${signedSid}` } });
      const dash = await after.json();
      assert.equal(dash.account.points, 1);
      assert.equal(dash.account.orders.some((row) => row.id === placed.order_id), true);
      const guest = await fetch(`${base}/api/orders.php`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Gus',
          email: 'gus@example.com',
          address1: '2 Main',
          city: 'Austin',
          state: 'TX',
          zip: '78701',
          items: [{ name: 'Jar', type: 'flower', price: 40, qty: 1 }],
          total: 40,
        }),
      });
      assert.equal((await guest.json()).ok, true);
      const finalOrders = JSON.parse(readFileSync(path.join(dir, 'orders.json'), 'utf8'));
      assert.equal(finalOrders[0].id, 'B420-OLD-1');
      assert.equal(finalOrders.filter((row) => row.email === 'gus@example.com')[0].account_id, undefined);
      const referrals = JSON.parse(readFileSync(path.join(dir, 'referrals.json'), 'utf8'));
      assert.equal(referrals.codes.KEEPME.pending, 12.5);
      assert.equal(referrals.loyalty.find((row) => row.loyalty_id === 'B420-L-KEEP').lifetime_spend, 250);
    } finally {
      child.kill();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a password reset signs out every existing session', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'b420-sessions-'));
    const script = `
require ${JSON.stringify(LIB)};
$opts = ['now' => 1735689600, 'mailer' => function () {}];
$boot = b420_auth_session('', $opts);
preg_match('/b420_sid=([a-f0-9]{64})/', $boot['set_cookie'], $m);
$up = b420_auth_signup([
  'sid' => $m[1], 'csrf' => $boot['body']['csrf'], 'ip' => '203.0.113.8',
  'email' => 'ada@example.com', 'password' => 'correcthorsebattery', 'name' => 'Ada',
], $opts);
preg_match('/b420_sid=([a-f0-9]{64})/', $up['set_cookie'] ?? '', $first);
$other = b420_auth_session('', $opts);
preg_match('/b420_sid=([a-f0-9]{64})/', $other['set_cookie'], $om);
$login = b420_auth_login([
  'sid' => $om[1], 'csrf' => $other['body']['csrf'], 'ip' => '203.0.113.9',
  'email' => 'ada@example.com', 'password' => 'correcthorsebattery',
], $opts);
preg_match('/b420_sid=([a-f0-9]{64})/', $login['set_cookie'] ?? '', $second);
$forgotBoot = b420_auth_session('', $opts);
preg_match('/b420_sid=([a-f0-9]{64})/', $forgotBoot['set_cookie'], $fm);
$mails = [];
$forgot = b420_auth_forgot([
  'sid' => $fm[1], 'csrf' => $forgotBoot['body']['csrf'], 'ip' => '203.0.113.10',
  'email' => 'ada@example.com',
], ['now' => 1735689600, 'mailer' => function ($mail) use (&$mails) { $mails[] = $mail; }]);
preg_match('/reset=([a-f0-9]{64})/', (string)($mails[0]['body'] ?? ''), $tm);
$reset = b420_auth_reset([
  'sid' => $fm[1], 'csrf' => $forgot['body']['csrf'], 'ip' => '203.0.113.10',
  'token' => $tm[1] ?? '', 'password' => 'newpassword1',
], $opts);
preg_match('/b420_sid=([a-f0-9]{64})/', $reset['set_cookie'] ?? '', $nm);
$oldA = b420_auth_session($first[1], $opts)['body']['account'];
$oldB = b420_auth_session($second[1], $opts)['body']['account'];
$fresh = b420_auth_session($nm[1] ?? '', $opts)['body']['account'];
echo json_encode([
  'reset' => $reset['status'],
  'old_a' => $oldA === null,
  'old_b' => $oldB === null,
  'fresh' => $fresh['email'] ?? '',
  'distinct' => count(array_unique([$first[1], $second[1], $nm[1] ?? ''])) === 3,
]);
`;
    try {
      const out = JSON.parse(php(script, dir));
      assert.equal(out.reset, 200);
      assert.equal(out.old_a, true);
      assert.equal(out.old_b, true);
      assert.equal(out.fresh, 'ada@example.com');
      assert.equal(out.distinct, true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('an unverified account cannot claim guest orders, points, or referral credit', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'b420-verify-'));
    writeFileSync(path.join(dir, 'orders.json'), JSON.stringify([
      {
        id: 'B420-GUEST-OLD',
        created_at: '2020-01-01T00:00:00+00:00',
        email: 'kept@example.com',
        name: 'Kept',
        total: 250,
        final_total: 250,
        status: 'paid',
        note: 'preserve me',
        items: [{ name: 'Old jar', price: 250, qty: 1 }],
      },
    ]));
    writeFileSync(path.join(dir, 'referrals.json'), JSON.stringify({
      version: 1,
      codes: {
        KEEPME: {
          code: 'KEEPME',
          owner_name: 'Kept',
          owner_email: 'kept@example.com',
          pending: 12.5,
          available: 40,
          redeemed: 3,
          referred_orders: 2,
          active: true,
        },
      },
      events: [{ id: 'EVT-KEEP', at: '2020-01-01T00:00:00+00:00', type: 'adjust', code: 'KEEPME', order_id: '', amount: 1, note: 'keep' }],
      loyalty: [{
        loyalty_id: 'B420-L-KEEP',
        email: 'kept@example.com',
        own_code: 'KEEPME',
        placed_count: 1,
        paid_count: 1,
        lifetime_spend: 250,
        order_history: [{ id: 'B420-GUEST-OLD', at: '2020-01-01T00:00:00+00:00', merch: 250, status: 'paid' }],
      }],
      updated_at: '2020-01-01T00:00:00+00:00',
    }));
    const script = `
require ${JSON.stringify(LIB)};
$mails = [];
$opts = ['now' => 1735689600, 'mailer' => function ($mail) use (&$mails) { $mails[] = $mail; }];
$boot = b420_auth_session('', $opts);
preg_match('/b420_sid=([a-f0-9]{64})/', $boot['set_cookie'], $m);
$up = b420_auth_signup([
  'sid' => $m[1], 'csrf' => $boot['body']['csrf'], 'ip' => '203.0.113.70',
  'email' => 'kept@example.com', 'password' => 'correcthorsebattery', 'name' => 'Kept Person',
], $opts);
preg_match('/b420_sid=([a-f0-9]{64})/', $up['set_cookie'] ?? '', $sm);
$me = b420_auth_session($sm[1], $opts)['body']['account'];
$verifyMail = null;
foreach ($mails as $mail) {
  if (($mail['subject'] ?? '') === 'Confirm your Belgium420 email') $verifyMail = $mail;
}
preg_match('/verify=([a-f0-9]{64})/', (string)($verifyMail['body'] ?? ''), $vm);
$order = [
  'id' => 'B420-NEW-UNVERIFIED', 'created_at' => '2025-01-02T00:00:00+00:00',
  'name' => 'Kept Person', 'email' => 'kept@example.com',
  'items' => [['name' => 'Jar', 'price' => 100, 'qty' => 1]],
  'total' => 100, 'discount_percent' => 0, 'loyalty_id' => 'B420-L-KEEP', 'own_referral_code' => 'KEEPME',
];
b420_auth_prepare_checkout($order, ['sid' => $sm[1]], $opts);
b420_on_order_created($order);
$afterOrder = b420_auth_session($sm[1], $opts)['body']['account'];
$ledger = json_decode(file_get_contents(b420_data_dir() . '/referrals.json'), true);
$kept = null;
foreach ($ledger['loyalty'] as $row) {
  if (($row['loyalty_id'] ?? '') === 'B420-L-KEEP') $kept = $row;
}
$boot2 = b420_auth_session('', $opts);
preg_match('/b420_sid=([a-f0-9]{64})/', $boot2['set_cookie'], $m2);
$asReset = b420_auth_reset([
  'sid' => $m2[1], 'csrf' => $boot2['body']['csrf'], 'ip' => '203.0.113.71',
  'token' => $vm[1] ?? '', 'password' => 'anotherpass1',
], $opts);
$late = b420_auth_verify([
  'sid' => $m2[1], 'csrf' => $boot2['body']['csrf'], 'ip' => '203.0.113.72', 'token' => $vm[1] ?? '', 'password' => 'ownerchosenpass'
], ['now' => 1735689600 + 90000, 'mailer' => $opts['mailer']]);
$verified = b420_auth_verify([
  'sid' => $m2[1], 'csrf' => $boot2['body']['csrf'], 'ip' => '203.0.113.71',
  'token' => $vm[1] ?? '', 'password' => 'ownerchosenpass',
], $opts);
preg_match('/b420_sid=([a-f0-9]{64})/', $verified['set_cookie'] ?? '', $vmSid);
$claimedSession = b420_auth_session($vmSid[1] ?? '', $opts);
$claimed = $claimedSession['body']['account'];
$again = b420_auth_verify([
  'sid' => $vmSid[1] ?? '', 'csrf' => $verified['body']['csrf'] ?? '',
  'ip' => '203.0.113.71', 'token' => $vm[1] ?? '', 'password' => 'ownerchosenpass',
], $opts);
$resets = file_get_contents(b420_auth_resets_path());
$checkout = [
  'id' => 'B420-CHECKOUT-TAKEOVER', 'created_at' => '2025-01-03T00:00:00+00:00',
  'name' => 'Stranger', 'email' => 'kept@example.com',
  'items' => [['name' => 'Jar', 'price' => 80, 'qty' => 1]],
  'total' => 80, 'discount_percent' => 0, 'loyalty_id' => 'B420-L-KEEP', 'own_referral_code' => 'KEEPME',
  'account_password' => 'correcthorsebattery',
];
$boot3 = b420_auth_session('', $opts);
preg_match('/b420_sid=([a-f0-9]{64})/', $boot3['set_cookie'], $m3);
$wrong = b420_auth_prepare_checkout($checkout, [
  'create_account' => true, 'password' => 'not-the-password', 'csrf' => $boot3['body']['csrf'],
  'sid' => $m3[1], 'name' => 'Stranger', 'ip' => '203.0.113.80',
], $opts);
echo json_encode([
  'verified_flag' => $me['email_verified'],
  'code' => $me['referral_code'],
  'points' => $me['points'],
  'pending' => $me['referral_pending'],
  'available' => $me['referral_available'],
  'orders' => array_column($me['orders'], 'id'),
  'mail_from' => $verifyMail['headers'][0] ?? '',
  'bind' => !empty($order['loyalty_bind_id']),
  'loyalty_email' => $order['loyalty_email'] ?? '',
  'order_loyalty' => $order['loyalty_id'],
  'kept_spend' => $kept['lifetime_spend'] ?? null,
  'kept_pending' => $ledger['codes']['KEEPME']['pending'] ?? null,
  'kept_available' => $ledger['codes']['KEEPME']['available'] ?? null,
  'after_points' => $afterOrder['points'],
  'after_orders' => array_column($afterOrder['orders'], 'id'),
  'after_code' => $afterOrder['referral_code'],
  'reset_status' => $asReset['status'],
  'verify_status' => $verified['status'],
  'claimed_verified' => $claimed['email_verified'] ?? false,
  'claimed_code' => $claimed['referral_code'] ?? '',
  'claimed_points' => $claimed['points'] ?? null,
  'claimed_pending' => $claimed['referral_pending'] ?? null,
  'claimed_available' => $claimed['referral_available'] ?? null,
  'claimed_orders' => array_column($claimed['orders'] ?? [], 'id'),
  'reuse' => $again['body']['error'] ?? '',
  'expired' => $late['body']['error'] ?? '',
  'token_stored' => str_contains($resets, $vm[1] ?? 'missing-token'),
  'checkout_halt' => !empty($wrong['halt']),
  'checkout_account' => $checkout['account_id'] ?? '',
  'checkout_bind' => !empty($checkout['loyalty_bind_id']),
]);
`;
    try {
      const out = JSON.parse(php(script, dir));
      assert.equal(out.verified_flag, false);
      assert.notEqual(out.code, 'KEEPME');
      assert.equal(out.points, 0);
      assert.equal(out.pending, 0);
      assert.equal(out.available, 0);
      assert.deepEqual(out.orders, []);
      assert.equal(out.mail_from, 'From: Belgium420 Orders <orders@belgium420.com>');
      assert.equal(out.bind, true);
      assert.equal(out.loyalty_email, '');
      assert.notEqual(out.order_loyalty, 'B420-L-KEEP');
      assert.equal(out.kept_spend, 250);
      assert.equal(out.kept_pending, 12.5);
      assert.equal(out.kept_available, 40);
      assert.equal(out.after_points, 1);
      assert.deepEqual(out.after_orders, []);
      assert.notEqual(out.after_code, 'KEEPME');
      assert.equal(out.reset_status, 400);
      assert.equal(out.verify_status, 200);
      assert.equal(out.claimed_verified, true);
      assert.equal(out.claimed_code, 'KEEPME');
      assert.equal(out.claimed_points, 3);
      assert.equal(out.claimed_pending, 12.5);
      assert.equal(out.claimed_available, 40);
      assert.deepEqual(out.claimed_orders, ['B420-GUEST-OLD']);
      assert.equal(out.reuse, 'This verification link is invalid or expired.');
      assert.equal(out.expired, 'This verification link is invalid or expired.');
      assert.equal(out.token_stored, false);
      assert.equal(out.checkout_halt, false);
      assert.equal(out.checkout_account, '');
      assert.equal(out.checkout_bind, false);
      const referrals = JSON.parse(readFileSync(path.join(dir, 'referrals.json'), 'utf8'));
      assert.equal(referrals.codes.KEEPME.pending, 12.5);
      assert.equal(referrals.codes.KEEPME.available, 40);
      assert.equal(referrals.codes.KEEPME.redeemed, 3);
      assert.equal(referrals.events.find((event) => event.id === 'EVT-KEEP').note, 'keep');
      const orders = JSON.parse(readFileSync(path.join(dir, 'orders.json'), 'utf8'));
      assert.equal(orders[0].id, 'B420-GUEST-OLD');
      assert.equal(orders[0].note, 'preserve me');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  test('confirming an email replaces the sign-up password and ends other sessions', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'b420-prehijack-'));
    seed(dir);
    const script = `
require ${JSON.stringify(LIB)};
$mails = [];
$opts = ['now' => 1735689600, 'mailer' => function ($mail) use (&$mails) { $mails[] = $mail; }];
$boot = b420_auth_session('', $opts);
preg_match('/b420_sid=([a-f0-9]{64})/', $boot['set_cookie'], $m);
$up = b420_auth_signup([
  'sid' => $m[1], 'csrf' => $boot['body']['csrf'], 'ip' => '203.0.113.90',
  'email' => 'victim@example.com', 'password' => 'attacker-password', 'name' => 'Victim',
], $opts);
preg_match('/b420_sid=([a-f0-9]{64})/', $up['set_cookie'] ?? '', $attacker);
$verifyMail = null;
foreach ($mails as $mail) {
  if (($mail['subject'] ?? '') === 'Confirm your Belgium420 email') $verifyMail = $mail;
}
preg_match('/verify=([a-f0-9]{64})/', (string)($verifyMail['body'] ?? ''), $vm);
$boot2 = b420_auth_session('', $opts);
preg_match('/b420_sid=([a-f0-9]{64})/', $boot2['set_cookie'], $m2);
$noPassword = b420_auth_verify([
  'sid' => $m2[1], 'csrf' => $boot2['body']['csrf'], 'ip' => '203.0.113.91', 'token' => $vm[1] ?? '',
], $opts);
$shortPassword = b420_auth_verify([
  'sid' => $m2[1], 'csrf' => $boot2['body']['csrf'], 'ip' => '203.0.113.91', 'token' => $vm[1] ?? '', 'password' => 'short',
], $opts);
$stillUnverified = b420_auth_session($attacker[1], $opts)['body']['account']['email_verified'] ?? null;
$verified = b420_auth_verify([
  'sid' => $m2[1], 'csrf' => $boot2['body']['csrf'], 'ip' => '203.0.113.91', 'token' => $vm[1] ?? '', 'password' => 'victim-own-password',
], $opts);
preg_match('/b420_sid=([a-f0-9]{64})/', $verified['set_cookie'] ?? '', $owner);
$ownerAccount = b420_auth_session($owner[1] ?? '', $opts)['body']['account'] ?? null;
$attackerAfter = b420_auth_session($attacker[1], $opts)['body'];
$login = function ($password, $ip) use ($opts) {
  $b = b420_auth_session('', $opts);
  preg_match('/b420_sid=([a-f0-9]{64})/', $b['set_cookie'], $mm);
  return b420_auth_login([
    'sid' => $mm[1], 'csrf' => $b['body']['csrf'], 'ip' => $ip,
    'email' => 'victim@example.com', 'password' => $password,
  ], $opts)['status'];
};
echo json_encode([
  'no_password' => $noPassword['status'],
  'short_password' => $shortPassword['status'],
  'still_unverified' => $stillUnverified,
  'verify_status' => $verified['status'],
  'owner_verified' => $ownerAccount['email_verified'] ?? null,
  'attacker_session_account' => $attackerAfter['account']['email'] ?? '',
  'attacker_login' => $login('attacker-password', '203.0.113.92'),
  'owner_login' => $login('victim-own-password', '203.0.113.93'),
]);
`;
    try {
      const out = JSON.parse(php(script, dir));
      assert.equal(out.no_password, 400);
      assert.equal(out.short_password, 400);
      assert.equal(out.still_unverified, false);
      assert.equal(out.verify_status, 200);
      assert.equal(out.owner_verified, true);
      assert.equal(out.attacker_session_account, '');
      assert.equal(out.attacker_login, 401);
      assert.equal(out.owner_login, 200);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

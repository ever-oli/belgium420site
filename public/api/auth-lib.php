<?php

declare(strict_types=1);

/**
 * Customer accounts for Belgium420.
 *
 * Storage is the same non-public data folder as orders.json and referrals.json
 * (public/api -> ../../../data, one level above the docroot after deploy).
 * Account files are new: accounts.json, auth-sessions.json, auth-resets.json,
 * and auth-rate.json. This library never unlinks orders.json or referrals.json.
 * Password hashes only. Reset tokens are stored hashed, expire, and work once.
 */

if (PHP_SAPI !== 'cli' && basename((string)($_SERVER['SCRIPT_FILENAME'] ?? '')) === basename(__FILE__)) {
    http_response_code(403);
    header('Content-Type: text/plain; charset=utf-8');
    echo 'Forbidden';
    exit;
}

require_once __DIR__ . '/b420-store.php';

const B420_AUTH_SESSION_TTL = 1209600;
const B420_AUTH_RESET_TTL = 3600;
const B420_AUTH_VERIFY_TTL = 86400;
const B420_AUTH_SIGNUP_MESSAGE = 'If this email is new, your account is ready. If you already have one, log in or reset your password.';
const B420_AUTH_RESET_MESSAGE = 'If an account exists for that email, we sent reset instructions.';
const B420_AUTH_LOGIN_ERROR = 'Invalid email or password.';
const B420_AUTH_FROM_EMAIL = 'orders@belgium420.com';
const B420_AUTH_FROM_NAME = 'Belgium420 Orders';
const B420_AUTH_REPLY_TO = 'belgium@belgium420.com';
const B420_AUTH_SUPPORT = 'support@belgium420.com';
const B420_AUTH_COOKIE = 'b420_sid';

function b420_auth_accounts_path(): string {
    return b420_data_dir() . '/accounts.json';
}

function b420_auth_sessions_path(): string {
    return b420_data_dir() . '/auth-sessions.json';
}

function b420_auth_resets_path(): string {
    return b420_data_dir() . '/auth-resets.json';
}

function b420_auth_rate_path(): string {
    return b420_data_dir() . '/auth-rate.json';
}

function b420_auth_path_for(string $key): string {
    if ($key === 'accounts') return b420_auth_accounts_path();
    if ($key === 'sessions') return b420_auth_sessions_path();
    if ($key === 'resets') return b420_auth_resets_path();
    if ($key === 'rates') return b420_auth_rate_path();
    return '';
}

function b420_auth_lock_acquire(): bool {
    $bag = &b420_lock_bag();
    if ($bag['auth_depth'] > 0) {
        $bag['auth_depth']++;
        return true;
    }
    $dir = b420_data_dir();
    if (!is_dir($dir) && !@mkdir($dir, 0775, true) && !is_dir($dir)) {
        return false;
    }
    $fh = fopen($dir . '/auth.lock', 'c');
    if ($fh === false) {
        return false;
    }
    if (!flock($fh, LOCK_EX)) {
        fclose($fh);
        return false;
    }
    $bag['auth_fh'] = $fh;
    $bag['auth_depth'] = 1;
    register_shutdown_function('b420_auth_lock_release_all');
    return true;
}

function b420_auth_lock_release_all(): void {
    $bag = &b420_lock_bag();
    while ($bag['auth_depth'] > 0) {
        b420_auth_lock_release();
    }
}

function b420_auth_lock_release(): void {
    $bag = &b420_lock_bag();
    if ($bag['auth_depth'] <= 0) {
        return;
    }
    $bag['auth_depth']--;
    if ($bag['auth_depth'] > 0) {
        return;
    }
    $fh = $bag['auth_fh'];
    $bag['auth_fh'] = null;
    if (is_resource($fh)) {
        flock($fh, LOCK_UN);
        fclose($fh);
    }
}

function b420_auth_read_json(string $path, array $fallback): array {
    if (!is_file($path)) {
        return $fallback;
    }
    $raw = file_get_contents($path);
    if ($raw === false) {
        return ['__unreadable' => true];
    }
    if (trim($raw) === '') {
        return $fallback;
    }
    $data = json_decode($raw, true);
    if (!is_array($data)) {
        return ['__unreadable' => true];
    }
    return $data;
}

function b420_auth_write_json(string $path, array $data): bool {
    $base = basename($path);
    if ($base === 'orders.json' || $base === 'referrals.json' || $base === 'discord-joins.jsonl') {
        return false;
    }
    unset($data['__unreadable']);
    $dir = dirname($path);
    if (!is_dir($dir) && !@mkdir($dir, 0775, true) && !is_dir($dir)) {
        return false;
    }
    $json = json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($json === false) {
        return false;
    }
    $tmp = $path . '.tmp.' . bin2hex(random_bytes(4));
    if (file_put_contents($tmp, $json, LOCK_EX) === false) {
        @unlink($tmp);
        return false;
    }
    if (!rename($tmp, $path)) {
        @unlink($tmp);
        return false;
    }
    return true;
}

function b420_auth_load_state(): array {
    $accounts = b420_auth_read_json(b420_auth_accounts_path(), ['version' => 1, 'accounts' => []]);
    $sessions = b420_auth_read_json(b420_auth_sessions_path(), ['version' => 1, 'sessions' => []]);
    $resets = b420_auth_read_json(b420_auth_resets_path(), ['version' => 1, 'tokens' => []]);
    $rates = b420_auth_read_json(b420_auth_rate_path(), ['version' => 1, 'buckets' => []]);
    if (empty($accounts['__unreadable']) && !isset($accounts['accounts'])) $accounts['accounts'] = [];
    if (empty($sessions['__unreadable']) && !isset($sessions['sessions'])) $sessions['sessions'] = [];
    if (empty($resets['__unreadable']) && !isset($resets['tokens'])) $resets['tokens'] = [];
    if (empty($rates['__unreadable']) && !isset($rates['buckets'])) $rates['buckets'] = [];
    return [
        'accounts' => $accounts,
        'sessions' => $sessions,
        'resets' => $resets,
        'rates' => $rates,
    ];
}

/**
 * @param array{status?:int,body?:array,set_cookie?:string,clear_cookie?:bool,write?:array,mail?:array,halt?:bool} $result
 */
function b420_auth_with_lock(callable $fn, array $opts = []): array {
    if (!b420_auth_lock_acquire()) {
        return b420_auth_result(500, ['ok' => false, 'error' => 'Could not save. Try again.']);
    }
    $result = b420_auth_result(500, ['ok' => false, 'error' => 'Could not save. Try again.']);
    try {
        $state = b420_auth_load_state();
        $result = $fn($state);
        $write = $result['write'] ?? [];
        if (is_array($write)) {
            foreach ($write as $key) {
                if (!is_string($key)) {
                    continue;
                }
                $doc = $state[$key] ?? null;
                if (!is_array($doc) || !empty($doc['__unreadable'])) {
                    return b420_auth_result(500, ['ok' => false, 'error' => 'Could not save. Try again.']);
                }
                $path = b420_auth_path_for($key);
                if ($path === '' || !b420_auth_write_json($path, $doc)) {
                    return b420_auth_result(500, ['ok' => false, 'error' => 'Could not save. Try again.']);
                }
            }
        }
    } catch (Throwable $e) {
        error_log('Belgium420 auth failed: ' . $e->getMessage());
        $result = b420_auth_result(500, ['ok' => false, 'error' => 'Could not save. Try again.']);
    } finally {
        b420_auth_lock_release();
    }
    if (!empty($result['mail']) && is_array($result['mail'])) {
        try {
            b420_auth_dispatch_mail($result['mail'], $opts);
        } catch (Throwable $e) {
            error_log('Belgium420 auth mail failed: ' . $e->getMessage());
        }
    }
    unset($result['write'], $result['mail']);
    return $result;
}

function b420_auth_result(int $status, array $body, ?string $setCookie = null, array $extra = []): array {
    $out = [
        'status' => $status,
        'body' => $body,
        'halt' => !empty($extra['halt']),
    ];
    if ($setCookie !== null && $setCookie !== '') {
        $out['set_cookie'] = $setCookie;
    }
    if (!empty($extra['clear_cookie'])) {
        $out['clear_cookie'] = true;
    }
    if (!empty($extra['write']) && is_array($extra['write'])) {
        $out['write'] = $extra['write'];
    }
    if (!empty($extra['mail']) && is_array($extra['mail'])) {
        $out['mail'] = $extra['mail'];
    }
    return $out;
}

function b420_auth_halt(int $status, array $body): array {
    $result = b420_auth_result($status, $body);
    $result['halt'] = true;
    return $result;
}

function b420_auth_cookie_header(string $sid, int $maxAge): string {
    return B420_AUTH_COOKIE . '=' . rawurlencode($sid)
        . '; Max-Age=' . max(0, $maxAge)
        . '; Path=/; HttpOnly; Secure; SameSite=Lax';
}

function b420_auth_clear_cookie(): string {
    return B420_AUTH_COOKIE . '=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax';
}

function b420_auth_valid_email(string $email): bool {
    $email = trim($email);
    if ($email === '' || strlen($email) > 200) {
        return false;
    }
    return (bool) filter_var($email, FILTER_VALIDATE_EMAIL);
}

function b420_auth_clean_name(string $name): string {
    $name = trim(preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $name) ?? '');
    if (function_exists('mb_substr') && mb_strlen($name) > 80) {
        return mb_substr($name, 0, 80);
    }
    if (strlen($name) > 80) {
        return substr($name, 0, 80);
    }
    return $name;
}

function b420_auth_clean_ip(string $ip): string {
    $ip = preg_replace('/[\x00-\x1F\x7F]/', '', trim($ip)) ?? '';
    if (strlen($ip) > 64) {
        $ip = substr($ip, 0, 64);
    }
    return $ip;
}

function b420_auth_dummy_hash(): string {
    static $hash = '';
    if ($hash === '') {
        $hash = (string) password_hash('dummy-password-not-a-secret', PASSWORD_DEFAULT);
    }
    return $hash;
}

function b420_auth_new_id(string $prefix): string {
    return $prefix . strtoupper(bin2hex(random_bytes(6)));
}

function b420_auth_new_loyalty_id(): string {
    return 'B420-L-' . strtoupper(bin2hex(random_bytes(8)));
}

function b420_auth_token_hash(string $token): string {
    return hash('sha256', $token);
}

/** @return array<int,string> */
function b420_auth_account_ids(array $state): array {
    $ids = [];
    foreach ($state['accounts']['accounts'] ?? [] as $row) {
        if (is_array($row) && !empty($row['id'])) {
            $ids[] = (string) $row['id'];
        }
    }
    return $ids;
}

/** @param array<int,string> $before */
function b420_auth_accounts_preserved(array $state, array $before): bool {
    $have = array_flip(b420_auth_account_ids($state));
    foreach ($before as $id) {
        if (!isset($have[$id])) {
            return false;
        }
    }
    return true;
}

function b420_auth_find_account(array $state, string $email): ?array {
    $email = b420_normalize_email($email);
    if ($email === '') {
        return null;
    }
    foreach ($state['accounts']['accounts'] ?? [] as $row) {
        if (is_array($row) && b420_normalize_email((string) ($row['email'] ?? '')) === $email) {
            return $row;
        }
    }
    return null;
}

function b420_auth_find_account_by_id(array $state, string $id): ?array {
    if ($id === '') {
        return null;
    }
    foreach ($state['accounts']['accounts'] ?? [] as $row) {
        if (is_array($row) && (string) ($row['id'] ?? '') === $id) {
            return $row;
        }
    }
    return null;
}

function b420_auth_find_session(array $state, string $sid, int $now): ?array {
    if (preg_match('/^[a-f0-9]{64}$/', $sid) !== 1) {
        return null;
    }
    foreach ($state['sessions']['sessions'] ?? [] as $row) {
        if (!is_array($row) || (string) ($row['id'] ?? '') !== $sid) {
            continue;
        }
        if ((int) ($row['expires_at'] ?? 0) < $now) {
            return null;
        }
        return $row;
    }
    return null;
}

function b420_auth_csrf_ok(?array $session, string $token): bool {
    if ($session === null) {
        return false;
    }
    $have = (string) ($session['csrf'] ?? '');
    if ($have === '' || $token === '') {
        return false;
    }
    return hash_equals($have, $token);
}

function b420_auth_rotate_session(array &$state, ?array $old, string $accountId, int $now): array {
    $oldId = (string) ($old['id'] ?? '');
    $kept = [];
    foreach ($state['sessions']['sessions'] ?? [] as $row) {
        if (!is_array($row)) {
            continue;
        }
        if ($oldId !== '' && (string) ($row['id'] ?? '') === $oldId) {
            continue;
        }
        if ((int) ($row['expires_at'] ?? 0) < $now) {
            continue;
        }
        $kept[] = $row;
    }
    $session = [
        'id' => bin2hex(random_bytes(32)),
        'account_id' => $accountId,
        'csrf' => bin2hex(random_bytes(32)),
        'created_at' => $now,
        'expires_at' => $now + B420_AUTH_SESSION_TTL,
    ];
    $kept[] = $session;
    $state['sessions']['sessions'] = $kept;
    $state['sessions']['version'] = 1;
    return $session;
}

function b420_auth_replace_account_sessions(array &$state, string $accountId, int $now): array {
    $kept = [];
    foreach ($state['sessions']['sessions'] ?? [] as $row) {
        if (!is_array($row)) {
            continue;
        }
        if ($accountId !== '' && (string) ($row['account_id'] ?? '') === $accountId) {
            continue;
        }
        if ((int) ($row['expires_at'] ?? 0) < $now) {
            continue;
        }
        $kept[] = $row;
    }
    $session = [
        'id' => bin2hex(random_bytes(32)),
        'account_id' => $accountId,
        'csrf' => bin2hex(random_bytes(32)),
        'created_at' => $now,
        'expires_at' => $now + B420_AUTH_SESSION_TTL,
    ];
    $kept[] = $session;
    $state['sessions']['sessions'] = $kept;
    $state['sessions']['version'] = 1;
    return $session;
}

function b420_auth_touch_session(array &$state, array $session, int $now): array {
    $id = (string) ($session['id'] ?? '');
    foreach ($state['sessions']['sessions'] as &$row) {
        if (!is_array($row) || (string) ($row['id'] ?? '') !== $id) {
            continue;
        }
        $row['expires_at'] = $now + B420_AUTH_SESSION_TTL;
        $session = $row;
        break;
    }
    unset($row);
    $state['sessions']['version'] = 1;
    return $session;
}

function b420_auth_rate_count(array $state, string $key, int $window, int $now): int {
    $hits = $state['rates']['buckets'][$key] ?? [];
    if (!is_array($hits)) {
        return 0;
    }
    $count = 0;
    $cutoff = $now - $window;
    foreach ($hits as $ts) {
        if ((int) $ts >= $cutoff) {
            $count++;
        }
    }
    return $count;
}

function b420_auth_rate_tripped(array $state, string $key, int $limit, int $window, int $now): bool {
    return b420_auth_rate_count($state, $key, $window, $now) >= $limit;
}

function b420_auth_rate_hit(array &$state, string $key, int $now): void {
    if (!isset($state['rates']['buckets']) || !is_array($state['rates']['buckets'])) {
        $state['rates']['buckets'] = [];
    }
    $hits = $state['rates']['buckets'][$key] ?? [];
    if (!is_array($hits)) {
        $hits = [];
    }
    $hits[] = $now;
    $cutoff = $now - 86400;
    $state['rates']['buckets'][$key] = array_values(array_filter(
        $hits,
        static fn($ts) => (int) $ts >= $cutoff
    ));
    $state['rates']['version'] = 1;
}

function b420_auth_rate_clear(array &$state, string $key): void {
    if (isset($state['rates']['buckets'][$key])) {
        unset($state['rates']['buckets'][$key]);
    }
}

function b420_auth_is_verified(array $account): bool {
    return !empty($account['email_verified']);
}

function b420_auth_unused_code(string $name, string $email, array $ledger): string {
    $base = b420_normalize_code((string) preg_replace('/\s+/', '', $name));
    if (strlen($base) < 3) {
        $local = explode('@', $email)[0] ?? '';
        $base = b420_normalize_code($local);
    }
    if (strlen($base) < 2) {
        $base = 'B420';
    }
    $base = substr($base, 0, 12);
    $code = $base;
    for ($n = 0; $n < 8; $n++) {
        $code = b420_normalize_code($code);
        if ($code !== '' && !isset($ledger['codes'][$code])) {
            return $code;
        }
        $code = substr($base, 0, 12) . strtoupper(substr(bin2hex(random_bytes(2)), 0, 3));
    }
    do {
        $code = b420_normalize_code('B' . strtoupper(bin2hex(random_bytes(4))));
    } while ($code === '' || isset($ledger['codes'][$code]));
    return $code;
}

/**
 * A private loyalty id and referral code. Does not read or modify an existing
 * row for this email, so an unverified signup cannot claim guest rewards.
 *
 * @return array{loyalty_id:string,referral_code:string}|null
 */
function b420_auth_provision_isolated(string $name, string $email): ?array {
    if (!b420_ledger_acquire()) {
        return null;
    }
    try {
        if (!b420_ledger_file_ok()) {
            return null;
        }
        $ledger = b420_read_ledger();
        $beforeCodes = array_keys($ledger['codes']);
        $beforeLoyalty = count($ledger['loyalty']);
        $beforeEvents = count($ledger['events']);
        $beforeRows = $ledger['codes'];
        $loyaltyId = b420_auth_new_loyalty_id();
        $code = b420_auth_unused_code($name, $email, $ledger);
        b420_ensure_code($ledger, $code, ['owner_name' => $name]);
        b420_upsert_loyalty($ledger, [
            'loyalty_id' => $loyaltyId,
            'email' => '',
            'own_code' => $code,
        ]);
        if (!b420_ledger_preserved($ledger, $beforeCodes, $beforeLoyalty, $beforeEvents)) {
            return null;
        }
        foreach ($beforeRows as $existingCode => $row) {
            if (!is_array($row) || !isset($ledger['codes'][$existingCode]) || !is_array($ledger['codes'][$existingCode])) {
                return null;
            }
            foreach (['pending', 'available', 'redeemed', 'referred_orders'] as $field) {
                if ((float) ($ledger['codes'][$existingCode][$field] ?? 0) !== (float) ($row[$field] ?? 0)) {
                    return null;
                }
            }
        }
        if (!b420_write_ledger($ledger)) {
            return null;
        }
        return ['loyalty_id' => $loyaltyId, 'referral_code' => $code];
    } finally {
        b420_ledger_release();
    }
}

/**
 * After the inbox is proven, point the account at the loyalty row and referral
 * code already stored for this email. Provisional spend is added once.
 *
 * @return array{loyalty_id:string,referral_code:string}|null
 */
function b420_auth_claim_email_rewards(array $account): ?array {
    $email = b420_normalize_email((string) ($account['email'] ?? ''));
    $name = b420_auth_clean_name((string) ($account['name'] ?? ''));
    $provisionalId = trim((string) ($account['loyalty_id'] ?? ''));
    $provisionalCode = b420_normalize_code((string) ($account['referral_code'] ?? ''));
    if ($email === '') {
        return null;
    }
    if (!b420_ledger_acquire()) {
        return null;
    }
    try {
        if (!b420_ledger_file_ok()) {
            return null;
        }
        $ledger = b420_read_ledger();
        $beforeCodes = array_keys($ledger['codes']);
        $beforeLoyalty = count($ledger['loyalty']);
        $beforeEvents = count($ledger['events']);
        $beforeRows = $ledger['codes'];
        $historical = b420_find_loyalty($ledger, '', $email);
        $provisional = $provisionalId !== '' ? b420_find_loyalty($ledger, $provisionalId, '') : null;
        $loyaltyId = $provisionalId;
        $code = $provisionalCode;
        if ($historical !== null && is_array($ledger['loyalty'][$historical])) {
            $historicalId = trim((string) ($ledger['loyalty'][$historical]['loyalty_id'] ?? ''));
            if ($historicalId !== '' && $historicalId !== $provisionalId) {
                $loyaltyId = $historicalId;
                $owned = b420_normalize_code((string) ($ledger['loyalty'][$historical]['own_code'] ?? ''));
                if ($owned !== '') {
                    $code = $owned;
                }
                $extra = 0.0;
                if ($provisional !== null && is_array($ledger['loyalty'][$provisional]) && empty($ledger['loyalty'][$provisional]['merged_into'])) {
                    $extra = b420_round_money((float) ($ledger['loyalty'][$provisional]['lifetime_spend'] ?? 0));
                    $ledger['loyalty'][$provisional]['merged_into'] = $loyaltyId;
                }
                if ($extra > 0) {
                    b420_upsert_loyalty($ledger, [
                        'loyalty_id' => $loyaltyId,
                        'email' => $email,
                        'own_code' => $code,
                        'add_spend' => $extra,
                    ]);
                }
            }
        }
        if ($loyaltyId === '') {
            $loyaltyId = b420_auth_new_loyalty_id();
        }
        if ($code === '') {
            $code = b420_auth_unused_code($name !== '' ? $name : $email, $email, $ledger);
        }
        b420_ensure_code($ledger, $code, [
            'owner_email' => $email,
            'owner_name' => $name,
        ]);
        if (isset($ledger['codes'][$code]) && is_array($ledger['codes'][$code])) {
            $owner = b420_normalize_email((string) ($ledger['codes'][$code]['owner_email'] ?? ''));
            if ($owner === '') {
                $ledger['codes'][$code]['owner_email'] = $email;
            }
        }
        b420_upsert_loyalty($ledger, [
            'loyalty_id' => $loyaltyId,
            'email' => $email,
            'own_code' => $code,
        ]);
        if (!b420_ledger_preserved($ledger, $beforeCodes, $beforeLoyalty, $beforeEvents)) {
            return null;
        }
        foreach ($beforeRows as $existingCode => $row) {
            if (!is_array($row) || !isset($ledger['codes'][$existingCode]) || !is_array($ledger['codes'][$existingCode])) {
                return null;
            }
            foreach (['pending', 'available', 'redeemed', 'referred_orders'] as $field) {
                if ((float) ($ledger['codes'][$existingCode][$field] ?? 0) < (float) ($row[$field] ?? 0)) {
                    return null;
                }
            }
        }
        if (!b420_write_ledger($ledger)) {
            return null;
        }
        return ['loyalty_id' => $loyaltyId, 'referral_code' => $code];
    } finally {
        b420_ledger_release();
    }
}

function b420_auth_insert_account(array &$state, string $email, string $password, string $name, int $now): ?array {
    if (!empty($state['accounts']['__unreadable'])) {
        return null;
    }
    $rewards = b420_auth_provision_isolated($name !== '' ? $name : $email, $email);
    if ($rewards === null) {
        return null;
    }
    try {
        $hash = password_hash($password, PASSWORD_DEFAULT);
    } catch (Throwable $e) {
        error_log('Belgium420 auth hash failed');
        return null;
    }
    if (!is_string($hash) || $hash === '' || $hash === $password) {
        return null;
    }
    $before = b420_auth_account_ids($state);
    $account = [
        'id' => b420_auth_new_id('ACC-'),
        'email' => $email,
        'password_hash' => $hash,
        'name' => $name,
        'loyalty_id' => $rewards['loyalty_id'],
        'referral_code' => $rewards['referral_code'],
        'email_verified' => false,
        'created_at' => gmdate('c', $now),
        'updated_at' => gmdate('c', $now),
    ];
    $state['accounts']['accounts'][] = $account;
    $state['accounts']['version'] = 1;
    if (!b420_auth_accounts_preserved($state, $before)) {
        array_pop($state['accounts']['accounts']);
        return null;
    }
    return $account;
}

function b420_auth_apply_account_to_order(array &$order, array $account): void {
    $order['account_id'] = (string) ($account['id'] ?? '');
    $order['loyalty_id'] = (string) ($account['loyalty_id'] ?? '');
    $order['own_referral_code'] = (string) ($account['referral_code'] ?? '');
    unset($order['password'], $order['account_password'], $order['password_hash'], $order['csrf']);
    if (b420_auth_is_verified($account)) {
        $order['loyalty_email'] = b420_normalize_email((string) ($account['email'] ?? ''));
        unset($order['loyalty_bind_id']);
    } else {
        $order['loyalty_email'] = '';
        $order['loyalty_bind_id'] = true;
    }
}

function b420_auth_token_purpose(array $row): string {
    return (string) ($row['purpose'] ?? 'reset') === 'verify' ? 'verify' : 'reset';
}

function b420_auth_push_token(array &$state, string $accountId, string $purpose, int $ttl, int $now): string {
    $token = bin2hex(random_bytes(32));
    if (!isset($state['resets']['tokens']) || !is_array($state['resets']['tokens'])) {
        $state['resets']['tokens'] = [];
    }
    $state['resets']['tokens'][] = [
        'hash' => b420_auth_token_hash($token),
        'account_id' => $accountId,
        'purpose' => $purpose,
        'expires_at' => $now + $ttl,
        'used_at' => null,
        'created_at' => gmdate('c', $now),
    ];
    $state['resets']['version'] = 1;
    return $token;
}

function b420_auth_find_token(array $state, string $token, string $purpose): ?array {
    $want = b420_auth_token_hash($token);
    foreach ($state['resets']['tokens'] ?? [] as $row) {
        if (!is_array($row) || b420_auth_token_purpose($row) !== $purpose) {
            continue;
        }
        $stored = (string) ($row['hash'] ?? '');
        if ($stored === '' || !hash_equals($stored, $want)) {
            continue;
        }
        return $row;
    }
    return null;
}

function b420_auth_mark_verified(array &$state, string $accountId, int $now): bool {
    foreach ($state['accounts']['accounts'] as &$row) {
        if (!is_array($row) || (string) ($row['id'] ?? '') !== $accountId) {
            continue;
        }
        if (b420_auth_is_verified($row)) {
            return true;
        }
        $claimed = b420_auth_claim_email_rewards($row);
        if ($claimed === null) {
            return false;
        }
        $row['loyalty_id'] = $claimed['loyalty_id'];
        $row['referral_code'] = $claimed['referral_code'];
        $row['email_verified'] = true;
        $row['email_verified_at'] = gmdate('c', $now);
        $row['updated_at'] = gmdate('c', $now);
        return true;
    }
    unset($row);
    return false;
}

/** @return array<int,array<string,mixed>> */
function b420_auth_read_orders(): array {
    $path = b420_data_dir() . '/orders.json';
    if (!is_file($path)) {
        return [];
    }
    $raw = file_get_contents($path);
    if ($raw === false || trim($raw) === '') {
        return [];
    }
    $data = json_decode($raw, true);
    return is_array($data) ? $data : [];
}

function b420_auth_public_account(array $account): array {
    $email = b420_normalize_email((string) ($account['email'] ?? ''));
    $loyaltyId = trim((string) ($account['loyalty_id'] ?? ''));
    $code = b420_normalize_code((string) ($account['referral_code'] ?? ''));
    $spend = 0.0;
    $pending = 0.0;
    $available = 0.0;
    if (b420_ledger_acquire()) {
        try {
            if (b420_ledger_file_ok()) {
                $ledger = b420_read_ledger();
                $verified = b420_auth_is_verified($account);
                $idx = b420_find_loyalty($ledger, $loyaltyId, $verified ? $email : '');
                if ($idx !== null && is_array($ledger['loyalty'][$idx])) {
                    $row = b420_loyalty_enrich($ledger['loyalty'][$idx]);
                    $spend = (float) ($row['lifetime_spend'] ?? 0);
                    if ($code === '') {
                        $code = b420_normalize_code((string) ($row['own_code'] ?? ''));
                    }
                }
                if ($code !== '' && isset($ledger['codes'][$code]) && is_array($ledger['codes'][$code])) {
                    $pending = b420_round_money((float) ($ledger['codes'][$code]['pending'] ?? 0));
                    $available = b420_round_money((float) ($ledger['codes'][$code]['available'] ?? 0));
                }
            }
        } finally {
            b420_ledger_release();
        }
    }
    $points = b420_loyalty_percent_from_spend($spend);
    $orders = [];
    $accountId = (string) ($account['id'] ?? '');
    foreach (b420_auth_read_orders() as $order) {
        if (!is_array($order)) {
            continue;
        }
        $orderAccount = (string) ($order['account_id'] ?? '');
        $orderEmail = b420_normalize_email((string) ($order['email'] ?? ''));
        $loyaltyEmail = b420_normalize_email((string) ($order['loyalty_email'] ?? ''));
        $emailMatch = b420_auth_is_verified($account) && ($orderEmail === $email || ($loyaltyEmail !== '' && $loyaltyEmail === $email));
        $match = ($accountId !== '' && $orderAccount === $accountId) || $emailMatch;
        if (!$match) {
            continue;
        }
        $items = [];
        foreach (($order['items'] ?? []) as $item) {
            if (!is_array($item)) {
                continue;
            }
            $items[] = [
                'name' => (string) ($item['name'] ?? ''),
                'qty' => max(1, (int) ($item['qty'] ?? 1)),
                'price' => b420_round_money((float) ($item['price'] ?? 0)),
            ];
        }
        $orders[] = [
            'id' => (string) ($order['id'] ?? ''),
            'created_at' => (string) ($order['created_at'] ?? ''),
            'status' => (string) ($order['status'] ?? ''),
            'total' => b420_round_money((float) ($order['total'] ?? 0)),
            'final_total' => b420_round_money((float) ($order['final_total'] ?? ($order['total'] ?? 0))),
            'shipping' => b420_round_money((float) ($order['shipping'] ?? 0)),
            'items' => $items,
        ];
    }
    usort($orders, static fn($a, $b) => strcmp((string) $b['created_at'], (string) $a['created_at']));
    return [
        'email' => $email,
        'name' => (string) ($account['name'] ?? ''),
        'points' => $points,
        'points_cap' => B420_LOYALTY_PERCENT_CAP,
        'pounds_cap' => B420_LOYALTY_POUNDS_PERCENT_CAP,
        'lifetime_spend' => b420_round_money($spend),
        'next_milestone' => b420_next_spend_milestone($spend),
        'referral_code' => $code,
        'referral_url' => $code !== '' ? 'https://belgium420.com/?ref=' . rawurlencode($code) : '',
        'referral_pending' => $pending,
        'referral_available' => $available,
        'loyalty_id' => $loyaltyId,
        'email_verified' => b420_auth_is_verified($account),
        'orders' => array_slice($orders, 0, 50),
        'shipping_fee' => B420_SHIP_FEE,
        'free_shipping_over' => B420_FREE_SHIP_OVER,
    ];
}

function b420_auth_mail_header(string $value): string {
    return trim(str_replace(["\r", "\n", "\0"], '', $value));
}

/** @return array<int,string> */
function b420_auth_message_headers(): array {
    return [
        'From: ' . b420_auth_mail_header(B420_AUTH_FROM_NAME) . ' <' . b420_auth_mail_header(B420_AUTH_FROM_EMAIL) . '>',
        'Reply-To: ' . b420_auth_mail_header(B420_AUTH_REPLY_TO),
        'X-Mailer: Belgium420-Orders/1.0',
        'Content-Type: text/plain; charset=UTF-8',
    ];
}

/** @return array{to:string,subject:string,body:string,headers:array<int,string>} */
function b420_auth_reset_message(string $email, string $token): array {
    $url = 'https://belgium420.com/account/?reset=' . rawurlencode($token);
    $body = "Hi,\n\n"
        . "We received a request to reset the Belgium420 password for this email.\n\n"
        . "Reset link (works once, expires in 60 minutes):\n"
        . $url . "\n\n"
        . "If you didn't ask for this, you can ignore the email. Your password stays the same.\n\n"
        . 'Need help? Email ' . B420_AUTH_SUPPORT . "\n\n"
        . "— Belgium420\n";
    return [
        'to' => $email,
        'subject' => 'Reset your Belgium420 password',
        'body' => $body,
        'headers' => b420_auth_message_headers(),
    ];
}

/** @return array{to:string,subject:string,body:string,headers:array<int,string>} */
function b420_auth_verify_message(string $email, string $token): array {
    $url = 'https://belgium420.com/account/?verify=' . rawurlencode($token);
    $body = "Hi,\n\n"
        . "Confirm this email for your Belgium420 account and set your password on that page. The link works once and expires in 24 hours.\n\n"
        . $url . "\n\n"
        . "Until you confirm, this account cannot see past orders, points, or referral credit for this email.\n\n"
        . "If you didn't create an account, you can ignore this email.\n\n"
        . 'Need help? Email ' . B420_AUTH_SUPPORT . "\n\n"
        . "— Belgium420\n";
    return [
        'to' => $email,
        'subject' => 'Confirm your Belgium420 email',
        'body' => $body,
        'headers' => b420_auth_message_headers(),
    ];
}

/** @return array{to:string,subject:string,body:string,headers:array<int,string>} */
function b420_auth_exists_message(string $email): array {
    $body = "Hi,\n\n"
        . "Someone tried to create a Belgium420 account with this email. You already have one.\n\n"
        . "Log in at https://belgium420.com/account/ or reset your password from that page.\n\n"
        . "If this wasn't you, you can ignore the email.\n\n"
        . 'Need help? Email ' . B420_AUTH_SUPPORT . "\n\n"
        . "— Belgium420\n";
    return [
        'to' => $email,
        'subject' => 'Your Belgium420 account',
        'body' => $body,
        'headers' => b420_auth_message_headers(),
    ];
}

function b420_auth_send_mail(string $to, string $subject, string $body, array $headers): bool {
    $to = b420_auth_mail_header($to);
    $subject = b420_auth_mail_header($subject);
    $clean = [];
    foreach ($headers as $header) {
        $line = b420_auth_mail_header((string) $header);
        if ($line !== '') {
            $clean[] = $line;
        }
    }
    if ($to === '' || !b420_auth_valid_email($to)) {
        error_log('Belgium420 auth mail failed: invalid recipient');
        return false;
    }
    try {
        $ok = @mail($to, $subject, $body, implode("\r\n", $clean));
    } catch (Throwable $e) {
        error_log('Belgium420 auth mail failed: ' . $e->getMessage());
        return false;
    }
    if (!$ok) {
        error_log('Belgium420 auth mail failed: mail() returned false');
        return false;
    }
    return true;
}

function b420_auth_dispatch_mail(array $mail, array $opts): void {
    $mailer = $opts['mailer'] ?? null;
    if (is_callable($mailer)) {
        $mailer($mail);
        return;
    }
    b420_auth_send_mail(
        (string) ($mail['to'] ?? ''),
        (string) ($mail['subject'] ?? ''),
        (string) ($mail['body'] ?? ''),
        is_array($mail['headers'] ?? null) ? $mail['headers'] : []
    );
}

function b420_auth_session(string $sid, array $opts = []): array {
    $now = (int) ($opts['now'] ?? time());
    return b420_auth_with_lock(static function (array &$state) use ($sid, $now): array {
        $session = b420_auth_find_session($state, $sid, $now);
        if ($session === null) {
            $session = b420_auth_rotate_session($state, null, '', $now);
        } else {
            $session = b420_auth_touch_session($state, $session, $now);
        }
        $account = null;
        $accountId = (string) ($session['account_id'] ?? '');
        if ($accountId !== '') {
            $account = b420_auth_find_account_by_id($state, $accountId);
        }
        return b420_auth_result(200, [
            'ok' => true,
            'csrf' => (string) ($session['csrf'] ?? ''),
            'account' => $account ? b420_auth_public_account($account) : null,
        ], b420_auth_cookie_header((string) $session['id'], B420_AUTH_SESSION_TTL), ['write' => ['sessions']]);
    }, $opts);
}

function b420_auth_signup(array $input, array $opts = []): array {
    $now = (int) ($opts['now'] ?? time());
    $ip = b420_auth_clean_ip((string) ($input['ip'] ?? ''));
    $emailRaw = trim((string) ($input['email'] ?? ''));
    $password = (string) ($input['password'] ?? '');
    $name = b420_auth_clean_name((string) ($input['name'] ?? ''));
    if (!b420_auth_valid_email($emailRaw)) {
        return b420_auth_result(400, ['ok' => false, 'error' => 'Enter a valid email address.']);
    }
    if (strlen($password) < 10 || strlen($password) > 200) {
        return b420_auth_result(400, ['ok' => false, 'error' => 'Use a password of at least 10 characters.']);
    }
    $email = b420_normalize_email($emailRaw);
    return b420_auth_with_lock(static function (array &$state) use ($input, $email, $password, $name, $ip, $now): array {
        $session = b420_auth_find_session($state, (string) ($input['sid'] ?? ''), $now);
        if (!b420_auth_csrf_ok($session, (string) ($input['csrf'] ?? ''))) {
            return b420_auth_result(403, ['ok' => false, 'error' => 'Refresh the page and try again.']);
        }
        if (b420_auth_rate_tripped($state, 'signup:ip:' . $ip, 5, 3600, $now)) {
            return b420_auth_result(429, ['ok' => false, 'error' => 'Too many attempts. Try again later.']);
        }
        b420_auth_rate_hit($state, 'signup:ip:' . $ip, $now);
        $existing = b420_auth_find_account($state, $email);
        $body = [
            'ok' => true,
            'message' => B420_AUTH_SIGNUP_MESSAGE,
            'csrf' => (string) ($session['csrf'] ?? ''),
        ];
        if ($existing !== null) {
            $hash = (string) ($existing['password_hash'] ?? '');
            if ($hash !== '') {
                password_verify($password, $hash);
            } else {
                password_verify($password, b420_auth_dummy_hash());
            }
            return b420_auth_result(200, $body, null, [
                'write' => ['rates'],
                'mail' => b420_auth_exists_message($email),
            ]);
        }
        $account = b420_auth_insert_account($state, $email, $password, $name, $now);
        if ($account === null) {
            return b420_auth_result(500, ['ok' => false, 'error' => 'Could not create your account. Try again.'], null, ['write' => ['rates']]);
        }
        $token = b420_auth_push_token($state, (string) $account['id'], 'verify', B420_AUTH_VERIFY_TTL, $now);
        $newSession = b420_auth_rotate_session($state, $session, (string) $account['id'], $now);
        $body['csrf'] = (string) $newSession['csrf'];
        return b420_auth_result(200, $body, b420_auth_cookie_header((string) $newSession['id'], B420_AUTH_SESSION_TTL), [
            'write' => ['accounts', 'sessions', 'rates', 'resets'],
            'mail' => b420_auth_verify_message($email, $token),
        ]);
    }, $opts);
}

function b420_auth_login(array $input, array $opts = []): array {
    $now = (int) ($opts['now'] ?? time());
    $ip = b420_auth_clean_ip((string) ($input['ip'] ?? ''));
    $emailRaw = trim((string) ($input['email'] ?? ''));
    $password = (string) ($input['password'] ?? '');
    $email = b420_normalize_email($emailRaw);
    return b420_auth_with_lock(static function (array &$state) use ($input, $email, $emailRaw, $password, $ip, $now): array {
        $session = b420_auth_find_session($state, (string) ($input['sid'] ?? ''), $now);
        if (!b420_auth_csrf_ok($session, (string) ($input['csrf'] ?? ''))) {
            return b420_auth_result(403, ['ok' => false, 'error' => 'Refresh the page and try again.']);
        }
        $ipKey = 'login:ip:' . $ip;
        $emailKey = 'login:email:' . $email;
        if (b420_auth_rate_tripped($state, $ipKey, 8, 900, $now) || ($email !== '' && b420_auth_rate_tripped($state, $emailKey, 8, 900, $now))) {
            return b420_auth_result(429, ['ok' => false, 'error' => 'Too many attempts. Try again later.']);
        }
        $account = b420_auth_valid_email($emailRaw) ? b420_auth_find_account($state, $email) : null;
        $hash = $account !== null ? (string) ($account['password_hash'] ?? '') : b420_auth_dummy_hash();
        if ($hash === '') {
            $hash = b420_auth_dummy_hash();
        }
        $ok = $account !== null && password_verify($password, $hash);
        if (!$ok) {
            if ($account === null) {
                password_verify($password, $hash);
            }
            b420_auth_rate_hit($state, $ipKey, $now);
            if ($email !== '') {
                b420_auth_rate_hit($state, $emailKey, $now);
            }
            return b420_auth_result(401, ['ok' => false, 'error' => B420_AUTH_LOGIN_ERROR], null, ['write' => ['rates']]);
        }
        b420_auth_rate_clear($state, $emailKey);
        $newSession = b420_auth_rotate_session($state, $session, (string) $account['id'], $now);
        return b420_auth_result(200, [
            'ok' => true,
            'csrf' => (string) $newSession['csrf'],
        ], b420_auth_cookie_header((string) $newSession['id'], B420_AUTH_SESSION_TTL), ['write' => ['sessions', 'rates']]);
    }, $opts);
}

function b420_auth_logout(array $input, array $opts = []): array {
    $now = (int) ($opts['now'] ?? time());
    return b420_auth_with_lock(static function (array &$state) use ($input, $now): array {
        $session = b420_auth_find_session($state, (string) ($input['sid'] ?? ''), $now);
        if (!b420_auth_csrf_ok($session, (string) ($input['csrf'] ?? ''))) {
            return b420_auth_result(403, ['ok' => false, 'error' => 'Refresh the page and try again.']);
        }
        $sid = (string) ($session['id'] ?? '');
        $kept = [];
        foreach ($state['sessions']['sessions'] ?? [] as $row) {
            if (!is_array($row) || (string) ($row['id'] ?? '') === $sid) {
                continue;
            }
            $kept[] = $row;
        }
        $state['sessions']['sessions'] = $kept;
        $state['sessions']['version'] = 1;
        return b420_auth_result(200, ['ok' => true], null, [
            'clear_cookie' => true,
            'write' => ['sessions'],
        ]);
    }, $opts);
}

function b420_auth_forgot(array $input, array $opts = []): array {
    $now = (int) ($opts['now'] ?? time());
    $ip = b420_auth_clean_ip((string) ($input['ip'] ?? ''));
    $emailRaw = trim((string) ($input['email'] ?? ''));
    $email = b420_normalize_email($emailRaw);
    return b420_auth_with_lock(static function (array &$state) use ($input, $email, $emailRaw, $ip, $now): array {
        $session = b420_auth_find_session($state, (string) ($input['sid'] ?? ''), $now);
        if (!b420_auth_csrf_ok($session, (string) ($input['csrf'] ?? ''))) {
            return b420_auth_result(403, ['ok' => false, 'error' => 'Refresh the page and try again.']);
        }
        if (b420_auth_rate_tripped($state, 'reset:ip:' . $ip, 5, 3600, $now) || ($email !== '' && b420_auth_rate_tripped($state, 'reset:email:' . $email, 3, 3600, $now))) {
            return b420_auth_result(429, ['ok' => false, 'error' => 'Too many attempts. Try again later.']);
        }
        b420_auth_rate_hit($state, 'reset:ip:' . $ip, $now);
        if ($email !== '') {
            b420_auth_rate_hit($state, 'reset:email:' . $email, $now);
        }
        $body = [
            'ok' => true,
            'message' => B420_AUTH_RESET_MESSAGE,
            'csrf' => (string) ($session['csrf'] ?? ''),
        ];
        $mail = null;
        if (b420_auth_valid_email($emailRaw)) {
            $account = b420_auth_find_account($state, $email);
            if ($account !== null) {
                $token = b420_auth_push_token($state, (string) $account['id'], 'reset', B420_AUTH_RESET_TTL, $now);
                $mail = b420_auth_reset_message($email, $token);
            } else {
                hash('sha256', bin2hex(random_bytes(16)));
            }
        }
        $extra = ['write' => ['rates', 'resets']];
        if ($mail !== null) {
            $extra['mail'] = $mail;
        }
        return b420_auth_result(200, $body, null, $extra);
    }, $opts);
}

function b420_auth_reset(array $input, array $opts = []): array {
    $now = (int) ($opts['now'] ?? time());
    $ip = b420_auth_clean_ip((string) ($input['ip'] ?? ''));
    $token = strtolower(trim((string) ($input['token'] ?? '')));
    $password = (string) ($input['password'] ?? '');
    if (strlen($password) < 10 || strlen($password) > 200) {
        return b420_auth_result(400, ['ok' => false, 'error' => 'Use a password of at least 10 characters.']);
    }
    if (preg_match('/^[a-f0-9]{64}$/', $token) !== 1) {
        return b420_auth_result(400, ['ok' => false, 'error' => 'This reset link is invalid or expired.']);
    }
    return b420_auth_with_lock(static function (array &$state) use ($input, $token, $password, $ip, $now): array {
        $session = b420_auth_find_session($state, (string) ($input['sid'] ?? ''), $now);
        if (!b420_auth_csrf_ok($session, (string) ($input['csrf'] ?? ''))) {
            return b420_auth_result(403, ['ok' => false, 'error' => 'Refresh the page and try again.']);
        }
        if (b420_auth_rate_tripped($state, 'reset-confirm:ip:' . $ip, 8, 900, $now)) {
            return b420_auth_result(429, ['ok' => false, 'error' => 'Too many attempts. Try again later.']);
        }
        $found = b420_auth_find_token($state, $token, 'reset');
        $invalid = $found === null || !empty($found['used_at']) || (int) ($found['expires_at'] ?? 0) < $now;
        if ($invalid) {
            b420_auth_rate_hit($state, 'reset-confirm:ip:' . $ip, $now);
            return b420_auth_result(400, ['ok' => false, 'error' => 'This reset link is invalid or expired.'], null, ['write' => ['rates']]);
        }
        $accountId = (string) ($found['account_id'] ?? '');
        try {
            $newHash = password_hash($password, PASSWORD_DEFAULT);
        } catch (Throwable $e) {
            return b420_auth_result(500, ['ok' => false, 'error' => 'Could not save. Try again.']);
        }
        if (!is_string($newHash) || $newHash === '') {
            return b420_auth_result(500, ['ok' => false, 'error' => 'Could not save. Try again.']);
        }
        $before = b420_auth_account_ids($state);
        $updated = false;
        foreach ($state['accounts']['accounts'] as &$row) {
            if (!is_array($row) || (string) ($row['id'] ?? '') !== $accountId) {
                continue;
            }
            $row['password_hash'] = $newHash;
            $row['updated_at'] = gmdate('c', $now);
            $updated = true;
        }
        unset($row);
        if (!$updated || !b420_auth_accounts_preserved($state, $before)) {
            return b420_auth_result(400, ['ok' => false, 'error' => 'This reset link is invalid or expired.']);
        }
        if (!b420_auth_mark_verified($state, $accountId, $now)) {
            return b420_auth_result(500, ['ok' => false, 'error' => 'Could not save. Try again.']);
        }
        foreach ($state['resets']['tokens'] as &$tok) {
            if (!is_array($tok) || (string) ($tok['account_id'] ?? '') !== $accountId) {
                continue;
            }
            if (empty($tok['used_at'])) {
                $tok['used_at'] = gmdate('c', $now);
            }
        }
        unset($tok);
        $newSession = b420_auth_replace_account_sessions($state, $accountId, $now);
        return b420_auth_result(200, [
            'ok' => true,
            'csrf' => (string) $newSession['csrf'],
        ], b420_auth_cookie_header((string) $newSession['id'], B420_AUTH_SESSION_TTL), [
            'write' => ['accounts', 'resets', 'sessions'],
        ]);
    }, $opts);
}

function b420_auth_prepare_checkout(array &$order, array $input, array $opts = []): array {
    unset($order['password'], $order['account_password'], $order['password_hash'], $order['csrf']);
    $create = !empty($input['create_account']);
    $password = (string) ($input['password'] ?? '');
    $now = (int) ($opts['now'] ?? time());
    $ip = b420_auth_clean_ip((string) ($input['ip'] ?? ''));
    $name = b420_auth_clean_name((string) ($input['name'] ?? ($order['name'] ?? '')));
    $result = b420_auth_with_lock(static function (array &$state) use (&$order, $create, $password, $input, $now, $ip, $name): array {
        $session = b420_auth_find_session($state, (string) ($input['sid'] ?? ''), $now);
        if ($session !== null && (string) ($session['account_id'] ?? '') !== '') {
            $account = b420_auth_find_account_by_id($state, (string) $session['account_id']);
            if ($account !== null) {
                b420_auth_apply_account_to_order($order, $account);
                $session = b420_auth_touch_session($state, $session, $now);
                return b420_auth_result(200, ['ok' => true], b420_auth_cookie_header((string) $session['id'], B420_AUTH_SESSION_TTL), [
                    'write' => ['sessions'],
                ]);
            }
        }
        if (!$create) {
            return b420_auth_result(200, ['ok' => true]);
        }
        if (!b420_auth_csrf_ok($session, (string) ($input['csrf'] ?? ''))) {
            return b420_auth_halt(403, ['ok' => false, 'error' => 'Refresh the page and try again.']);
        }
        if (strlen($password) < 10 || strlen($password) > 200) {
            return b420_auth_halt(400, ['ok' => false, 'error' => 'Use a password of at least 10 characters, or leave account creation unchecked to check out as a guest.']);
        }
        $email = b420_normalize_email((string) ($order['email'] ?? ''));
        if (!b420_auth_valid_email($email)) {
            return b420_auth_halt(400, ['ok' => false, 'error' => 'Enter a valid email address.']);
        }
        if (b420_auth_rate_tripped($state, 'signup:ip:' . $ip, 5, 3600, $now) || b420_auth_rate_tripped($state, 'login:email:' . $email, 8, 900, $now)) {
            return b420_auth_halt(429, ['ok' => false, 'error' => 'Too many attempts. Try again later.']);
        }
        $existing = b420_auth_find_account($state, $email);
        if ($existing !== null) {
            $hash = (string) ($existing['password_hash'] ?? '');
            $matches = $hash !== '' && password_verify($password, $hash);
            if (!$matches) {
                password_verify($password, b420_auth_dummy_hash());
                b420_auth_rate_hit($state, 'login:ip:' . $ip, $now);
                b420_auth_rate_hit($state, 'login:email:' . $email, $now);
                return b420_auth_result(200, ['ok' => true], null, ['write' => ['rates']]);
            }
            b420_auth_apply_account_to_order($order, $existing);
            $newSession = b420_auth_rotate_session($state, $session, (string) $existing['id'], $now);
            return b420_auth_result(200, ['ok' => true], b420_auth_cookie_header((string) $newSession['id'], B420_AUTH_SESSION_TTL), [
                'write' => ['sessions'],
            ]);
        }
        b420_auth_rate_hit($state, 'signup:ip:' . $ip, $now);
        $account = b420_auth_insert_account($state, $email, $password, $name, $now);
        if ($account === null) {
            return b420_auth_halt(500, ['ok' => false, 'error' => 'Could not create your account. Try again or check out as a guest.']);
        }
        $token = b420_auth_push_token($state, (string) $account['id'], 'verify', B420_AUTH_VERIFY_TTL, $now);
        b420_auth_apply_account_to_order($order, $account);
        $newSession = b420_auth_rotate_session($state, $session, (string) $account['id'], $now);
        return b420_auth_result(200, ['ok' => true], b420_auth_cookie_header((string) $newSession['id'], B420_AUTH_SESSION_TTL), [
            'write' => ['accounts', 'sessions', 'rates', 'resets'],
            'mail' => b420_auth_verify_message($email, $token),
        ]);
    }, $opts);
    unset($order['password'], $order['account_password'], $order['password_hash'], $order['csrf']);
    return $result;
}

function b420_auth_verify(array $input, array $opts = []): array {
    $now = (int) ($opts['now'] ?? time());
    $ip = b420_auth_clean_ip((string) ($input['ip'] ?? ''));
    $token = strtolower(trim((string) ($input['token'] ?? '')));
    $password = (string) ($input['password'] ?? '');
    if (preg_match('/^[a-f0-9]{64}$/', $token) !== 1) {
        return b420_auth_result(400, ['ok' => false, 'error' => 'This verification link is invalid or expired.']);
    }
    // The person confirming the email sets the password, so a password chosen
    // earlier by someone who signed up with this email stops working.
    if (strlen($password) < 10 || strlen($password) > 200) {
        return b420_auth_result(400, ['ok' => false, 'error' => 'Choose a password of at least 10 characters to confirm your email.']);
    }
    return b420_auth_with_lock(static function (array &$state) use ($input, $token, $password, $ip, $now): array {
        $session = b420_auth_find_session($state, (string) ($input['sid'] ?? ''), $now);
        if (!b420_auth_csrf_ok($session, (string) ($input['csrf'] ?? ''))) {
            return b420_auth_result(403, ['ok' => false, 'error' => 'Refresh the page and try again.']);
        }
        if (b420_auth_rate_tripped($state, 'verify:ip:' . $ip, 8, 900, $now)) {
            return b420_auth_result(429, ['ok' => false, 'error' => 'Too many attempts. Try again later.']);
        }
        $found = b420_auth_find_token($state, $token, 'verify');
        $invalid = $found === null || !empty($found['used_at']) || (int) ($found['expires_at'] ?? 0) < $now;
        if ($invalid) {
            b420_auth_rate_hit($state, 'verify:ip:' . $ip, $now);
            return b420_auth_result(400, ['ok' => false, 'error' => 'This verification link is invalid or expired.'], null, ['write' => ['rates']]);
        }
        $accountId = (string) ($found['account_id'] ?? '');
        $account = $accountId !== '' ? b420_auth_find_account_by_id($state, $accountId) : null;
        if ($account === null) {
            return b420_auth_result(400, ['ok' => false, 'error' => 'This verification link is invalid or expired.']);
        }
        $wasVerified = b420_auth_is_verified($account);
        if (!$wasVerified) {
            try {
                $newHash = password_hash($password, PASSWORD_DEFAULT);
            } catch (Throwable $e) {
                return b420_auth_result(500, ['ok' => false, 'error' => 'Could not save. Try again.']);
            }
            if (!is_string($newHash) || $newHash === '' || $newHash === $password) {
                return b420_auth_result(500, ['ok' => false, 'error' => 'Could not save. Try again.']);
            }
            foreach ($state['accounts']['accounts'] as &$row) {
                if (is_array($row) && (string) ($row['id'] ?? '') === $accountId) {
                    $row['password_hash'] = $newHash;
                    $row['updated_at'] = gmdate('c', $now);
                }
            }
            unset($row);
        }
        $before = b420_auth_account_ids($state);
        if (!b420_auth_mark_verified($state, $accountId, $now) || !b420_auth_accounts_preserved($state, $before)) {
            return b420_auth_result(500, ['ok' => false, 'error' => 'Could not save. Try again.']);
        }
        foreach ($state['resets']['tokens'] as &$tok) {
            if (!is_array($tok) || (string) ($tok['account_id'] ?? '') !== $accountId) {
                continue;
            }
            if (empty($tok['used_at']) && (!$wasVerified || b420_auth_token_purpose($tok) === 'verify')) {
                $tok['used_at'] = gmdate('c', $now);
            }
        }
        unset($tok);
        $newSession = b420_auth_replace_account_sessions($state, $accountId, $now);
        return b420_auth_result(200, [
            'ok' => true,
            'csrf' => (string) $newSession['csrf'],
        ], b420_auth_cookie_header((string) $newSession['id'], B420_AUTH_SESSION_TTL), [
            'write' => ['accounts', 'resets', 'sessions'],
        ]);
    }, $opts);
}

function b420_auth_resend(array $input, array $opts = []): array {
    $now = (int) ($opts['now'] ?? time());
    $ip = b420_auth_clean_ip((string) ($input['ip'] ?? ''));
    return b420_auth_with_lock(static function (array &$state) use ($input, $ip, $now): array {
        $session = b420_auth_find_session($state, (string) ($input['sid'] ?? ''), $now);
        if (!b420_auth_csrf_ok($session, (string) ($input['csrf'] ?? ''))) {
            return b420_auth_result(403, ['ok' => false, 'error' => 'Refresh the page and try again.']);
        }
        $body = [
            'ok' => true,
            'message' => 'If this account still needs verification, we sent another link.',
            'csrf' => (string) ($session['csrf'] ?? ''),
        ];
        if (b420_auth_rate_tripped($state, 'verify-resend:ip:' . $ip, 5, 3600, $now)) {
            return b420_auth_result(429, ['ok' => false, 'error' => 'Too many attempts. Try again later.']);
        }
        b420_auth_rate_hit($state, 'verify-resend:ip:' . $ip, $now);
        $accountId = (string) ($session['account_id'] ?? '');
        $account = $accountId !== '' ? b420_auth_find_account_by_id($state, $accountId) : null;
        if ($account === null || b420_auth_is_verified($account)) {
            return b420_auth_result(200, $body, null, ['write' => ['rates']]);
        }
        $token = b420_auth_push_token($state, $accountId, 'verify', B420_AUTH_VERIFY_TTL, $now);
        return b420_auth_result(200, $body, null, [
            'write' => ['rates', 'resets'],
            'mail' => b420_auth_verify_message((string) $account['email'], $token),
        ]);
    }, $opts);
}

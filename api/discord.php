<?php

declare(strict_types=1);

/**
 * Public Discord-join requests.
 *
 * Storage lives OUTSIDE the served web root, in the same data folder as
 * orders.json and referrals.json. This file is at <docroot>/dist/api/discord.php
 * after the Astro build, so __DIR__/../../../data is one level above the
 * docroot. On local dev (__DIR__ is <project>/public/api/) that resolves to
 * <project>/data.
 *
 * discord-joins.jsonl is append-only. This endpoint never rewrites, truncates,
 * or deletes that file, and it never touches the rest of the data folder.
 */

const DISCORD_OWNER_EMAIL = 'belgium@belgium420.com';
const DISCORD_FROM_EMAIL = 'orders@belgium420.com';
const DISCORD_FROM_NAME = 'Belgium420 Orders';
const DISCORD_ALLOWED_ORIGIN = 'https://belgium420.com';
const DISCORD_INVITE = 'https://discord.gg/vwsDcH8ET';
const DISCORD_JOIN_RATE_LIMIT = 5;
const DISCORD_JOIN_RATE_WINDOW = 3600;
const DISCORD_JOIN_MAX_BODY = 8192;

function discord_join_dir(): string {
    return __DIR__ . '/../../../data';
}

function discord_join_file(): string {
    // CLI and the built-in server only. Production php-fpm keeps the data folder.
    if (PHP_SAPI === 'cli' || PHP_SAPI === 'cli-server') {
        $override = getenv('DISCORD_JOIN_FILE');
        if (is_string($override) && $override !== '') {
            return $override;
        }
    }
    return discord_join_dir() . '/discord-joins.jsonl';
}

function discord_join_respond(int $status, array $body): void {
    http_response_code($status);
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function discord_mail_header(string $value): string {
    return trim(str_replace(["\r", "\n", "\0"], '', $value));
}

function discord_valid_email(string $email): bool {
    return (bool) filter_var($email, FILTER_VALIDATE_EMAIL);
}

function discord_strip_handle(string $raw): string {
    $value = trim($raw);
    if (str_starts_with($value, '@')) {
        $value = trim(substr($value, 1));
    }
    return $value;
}

function discord_valid_x(string $value): bool {
    return preg_match('/^[A-Za-z0-9_]{1,15}$/', $value) === 1;
}

function discord_valid_dotted(string $value, int $min, int $max): bool {
    if (preg_match('/^[A-Za-z0-9._]{' . $min . ',' . $max . '}$/', $value) !== 1) {
        return false;
    }
    if (str_starts_with($value, '.') || str_ends_with($value, '.') || str_contains($value, '..')) {
        return false;
    }
    return true;
}

function discord_handle_error(array $bad): string {
    $labels = ['x' => 'X', 'instagram' => 'Instagram', 'discord' => 'Discord'];
    $names = [];
    foreach ($bad as $key) {
        $names[] = $labels[$key];
    }
    $count = count($names);
    if ($count === 1) {
        $list = $names[0];
    } elseif ($count === 2) {
        $list = $names[0] . ' and ' . $names[1];
    } else {
        $list = $names[0] . ', ' . $names[1] . ', and ' . $names[2];
    }
    $noun = $count === 1 ? 'handle' : 'handles';
    return 'Check the ' . $list . ' ' . $noun . '.';
}

/**
 * @return array{ok:bool,error:string,fields:array{x:string,instagram:string,discord:string}}
 */
function discord_validate_handles(array $input): array {
    $fields = ['x' => '', 'instagram' => '', 'discord' => ''];
    $bad = [];
    foreach (array_keys($fields) as $key) {
        if (!array_key_exists($key, $input) || $input[$key] === null || $input[$key] === '') {
            continue;
        }
        if (!is_string($input[$key])) {
            $bad[] = $key;
            continue;
        }
        $value = discord_strip_handle($input[$key]);
        $fields[$key] = $value;
        if ($value === '') {
            continue;
        }
        $valid = $key === 'x'
            ? discord_valid_x($value)
            : discord_valid_dotted($value, $key === 'discord' ? 2 : 1, $key === 'discord' ? 32 : 30);
        if (!$valid) {
            $bad[] = $key;
        }
    }
    $any = $fields['x'] !== '' || $fields['instagram'] !== '' || $fields['discord'] !== '';
    if (!$any && $bad === []) {
        return ['ok' => false, 'error' => 'Enter at least one handle.', 'fields' => $fields];
    }
    if ($bad !== []) {
        return ['ok' => false, 'error' => discord_handle_error($bad), 'fields' => $fields];
    }
    return ['ok' => true, 'error' => '', 'fields' => $fields];
}

function discord_clean_ip(string $ip): string {
    $ip = preg_replace('/[\x00-\x1F\x7F]/', '', trim($ip)) ?? '';
    if (strlen($ip) > 64) {
        $ip = substr($ip, 0, 64);
    }
    return $ip;
}

function discord_join_ensure_dir(string $file): bool {
    $dir = dirname($file);
    if (is_dir($dir)) {
        return true;
    }
    return @mkdir($dir, 0775, true);
}

/**
 * Append one JSON line under an exclusive lock.
 * Returns ok, rate, or fail. Never rewrites earlier bytes.
 *
 * @param array{created_at:string,ip:string,x:string,instagram:string,discord:string} $entry
 */
function discord_join_append(string $file, array $entry, int $now): string {
    if (!discord_join_ensure_dir($file)) {
        return 'fail';
    }
    $fh = fopen($file, 'a+b');
    if ($fh === false) {
        return 'fail';
    }
    if (!flock($fh, LOCK_EX)) {
        fclose($fh);
        return 'fail';
    }
    $status = 'fail';
    try {
        rewind($fh);
        $count = 0;
        $cutoff = $now - DISCORD_JOIN_RATE_WINDOW;
        while (($line = fgets($fh)) !== false) {
            $line = trim($line);
            if ($line === '') {
                continue;
            }
            $row = json_decode($line, true);
            if (!is_array($row) || (string)($row['ip'] ?? '') !== $entry['ip']) {
                continue;
            }
            $ts = strtotime((string)($row['created_at'] ?? ''));
            if ($ts !== false && $ts >= $cutoff) {
                $count++;
            }
        }
        if ($count >= DISCORD_JOIN_RATE_LIMIT) {
            $status = 'rate';
        } else {
            $json = json_encode($entry, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            if ($json === false) {
                $status = 'fail';
            } else {
                $prefix = '';
                $stat = fstat($fh);
                $size = is_array($stat) ? (int)($stat['size'] ?? 0) : 0;
                if ($size > 0) {
                    fseek($fh, -1, SEEK_END);
                    $last = fread($fh, 1);
                    if ($last !== "\n") {
                        $prefix = "\n";
                    }
                }
                $written = fwrite($fh, $prefix . $json . "\n");
                if ($written === false) {
                    $status = 'fail';
                } else {
                    fflush($fh);
                    $status = 'ok';
                }
            }
        }
    } finally {
        flock($fh, LOCK_UN);
        fclose($fh);
    }
    return $status;
}

/**
 * @param array{created_at?:string,ip?:string,x?:string,instagram?:string,discord?:string} $entry
 * @return array{to:string,subject:string,body:string,headers:array<int,string>}
 */
function discord_join_mail_message(array $entry): array {
    $show = static function (string $value): string {
        return $value !== '' ? '@' . $value : '(none)';
    };
    $x = (string)($entry['x'] ?? '');
    $instagram = (string)($entry['instagram'] ?? '');
    $discord = (string)($entry['discord'] ?? '');
    $named = $x !== '' ? $x : ($instagram !== '' ? $instagram : $discord);
    $subject = 'Discord join request';
    if ($named !== '') {
        $subject .= ' (@' . $named . ')';
    }
    $ip = (string)($entry['ip'] ?? '');
    $body = "Discord join request\n\n"
        . 'Date: ' . (string)($entry['created_at'] ?? '') . "\n"
        . 'IP: ' . ($ip !== '' ? $ip : '(unknown)') . "\n\n"
        . 'X: ' . $show($x) . "\n"
        . 'Instagram: ' . $show($instagram) . "\n"
        . 'Discord: ' . $show($discord) . "\n";
    $headers = [
        'From: ' . discord_mail_header(DISCORD_FROM_NAME) . ' <' . discord_mail_header(DISCORD_FROM_EMAIL) . '>',
        'Reply-To: ' . discord_mail_header(DISCORD_OWNER_EMAIL),
        'X-Mailer: Belgium420-Orders/1.0',
        'Content-Type: text/plain; charset=UTF-8',
    ];
    return [
        'to' => DISCORD_OWNER_EMAIL,
        'subject' => $subject,
        'body' => $body,
        'headers' => $headers,
    ];
}

function discord_join_send_mail(string $to, string $subject, string $body, array $headers): bool {
    $to = discord_mail_header($to);
    $subject = discord_mail_header($subject);
    $clean = [];
    foreach ($headers as $header) {
        $line = discord_mail_header((string)$header);
        if ($line !== '') {
            $clean[] = $line;
        }
    }
    if ($to === '' || !discord_valid_email($to)) {
        error_log('Belgium420 discord notify failed: invalid recipient');
        return false;
    }
    try {
        $ok = @mail($to, $subject, $body, implode("\r\n", $clean));
    } catch (Throwable $e) {
        error_log('Belgium420 discord notify failed: ' . $e->getMessage());
        return false;
    }
    if (!$ok) {
        error_log('Belgium420 discord notify failed: mail() returned false');
        return false;
    }
    return true;
}

/** @param array{created_at?:string,ip?:string,x?:string,instagram?:string,discord?:string} $entry */
function discord_join_send_owner(array $entry): bool {
    $message = discord_join_mail_message($entry);
    return discord_join_send_mail($message['to'], $message['subject'], $message['body'], $message['headers']);
}

/**
 * Validate, rate-limit, append, then email. The invite is included only after
 * the line is appended. $options['mailer'] and $options['file'] exist so tests
 * can avoid the live mailbox and the real data folder.
 *
 * @param array<string,mixed> $data
 * @param array{file?:string,now?:int,mailer?:callable} $options
 * @return array{status:int,body:array<string,mixed>}
 */
function discord_join_process(array $data, string $ip, array $options = []): array {
    $checked = discord_validate_handles($data);
    if (!$checked['ok']) {
        return ['status' => 400, 'body' => ['ok' => false, 'error' => $checked['error']]];
    }

    $now = isset($options['now']) ? (int)$options['now'] : time();
    $file = isset($options['file']) && is_string($options['file']) && $options['file'] !== ''
        ? $options['file']
        : discord_join_file();
    $entry = [
        'created_at' => gmdate('c', $now),
        'ip' => discord_clean_ip($ip),
        'x' => $checked['fields']['x'],
        'instagram' => $checked['fields']['instagram'],
        'discord' => $checked['fields']['discord'],
    ];
    $saved = discord_join_append($file, $entry, $now);
    if ($saved === 'rate') {
        return ['status' => 429, 'body' => ['ok' => false, 'error' => 'Too many requests from this network. Try again later.']];
    }
    if ($saved !== 'ok') {
        return ['status' => 500, 'body' => ['ok' => false, 'error' => 'Could not save. Try again or email us directly.']];
    }

    $mailer = $options['mailer'] ?? 'discord_join_send_owner';
    try {
        if (is_callable($mailer)) {
            $mailer($entry);
        }
    } catch (Throwable $e) {
        error_log('Belgium420 discord notify failed: ' . $e->getMessage());
    }

    return ['status' => 200, 'body' => ['ok' => true, 'invite' => DISCORD_INVITE]];
}

function discord_join_http(): void {
    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: no-referrer');
    header('Cache-Control: no-store');

    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($origin === DISCORD_ALLOWED_ORIGIN || $origin === 'http://localhost:4321') {
        header('Access-Control-Allow-Origin: ' . $origin);
        header('Access-Control-Allow-Credentials: true');
        header('Vary: Origin');
    }
    header('Access-Control-Allow-Methods: POST, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type');

    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
        http_response_code(204);
        exit;
    }

    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
        discord_join_respond(405, ['ok' => false, 'error' => 'Method not allowed.']);
    }

    $raw = file_get_contents('php://input');
    if (!is_string($raw) || strlen($raw) > DISCORD_JOIN_MAX_BODY) {
        discord_join_respond(400, ['ok' => false, 'error' => 'Invalid JSON body.']);
    }
    $data = json_decode($raw === '' ? '' : $raw, true);
    if (!is_array($data)) {
        discord_join_respond(400, ['ok' => false, 'error' => 'Invalid JSON body.']);
    }

    $ip = $_SERVER['REMOTE_ADDR'] ?? '';
    $result = discord_join_process($data, is_string($ip) ? $ip : '');
    discord_join_respond($result['status'], $result['body']);
}

$discordJoinScript = $_SERVER['SCRIPT_FILENAME'] ?? '';
if (PHP_SAPI !== 'cli' && is_string($discordJoinScript) && $discordJoinScript !== '' && realpath($discordJoinScript) === realpath(__FILE__)) {
    discord_join_http();
}

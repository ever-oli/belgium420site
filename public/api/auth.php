<?php

declare(strict_types=1);

require_once __DIR__ . '/auth-lib.php';

function b420_auth_emit(int $status, array $body): void {
    http_response_code($status);
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

/** @param array{status?:int,body?:array,set_cookie?:string,clear_cookie?:bool} $result */
function b420_auth_emit_result(array $result): void {
    if (!empty($result['set_cookie']) && is_string($result['set_cookie'])) {
        header('Set-Cookie: ' . $result['set_cookie'], false);
    }
    if (!empty($result['clear_cookie'])) {
        header('Set-Cookie: ' . b420_auth_clear_cookie(), false);
    }
    $body = $result['body'] ?? null;
    b420_auth_emit(
        (int) ($result['status'] ?? 500),
        is_array($body) ? $body : ['ok' => false, 'error' => 'Could not save. Try again.']
    );
}

function b420_auth_http(): void {
    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: no-referrer');
    header('Cache-Control: no-store');

    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($origin === 'https://belgium420.com' || $origin === 'http://localhost:4321') {
        header('Access-Control-Allow-Origin: ' . $origin);
        header('Access-Control-Allow-Credentials: true');
        header('Vary: Origin');
    }
    header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type, X-CSRF-Token');

    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
        http_response_code(204);
        exit;
    }

    $sid = '';
    if (isset($_COOKIE['b420_sid']) && is_string($_COOKIE['b420_sid'])) {
        $sid = strtolower(trim($_COOKIE['b420_sid']));
    }
    $ip = (isset($_SERVER['REMOTE_ADDR']) && is_string($_SERVER['REMOTE_ADDR'])) ? $_SERVER['REMOTE_ADDR'] : '';
    $csrf = '';
    if (isset($_SERVER['HTTP_X_CSRF_TOKEN']) && is_string($_SERVER['HTTP_X_CSRF_TOKEN'])) {
        $csrf = trim($_SERVER['HTTP_X_CSRF_TOKEN']);
    }

    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if ($method === 'GET') {
        b420_auth_emit_result(b420_auth_session($sid));
    }
    if ($method !== 'POST') {
        b420_auth_emit(405, ['ok' => false, 'error' => 'Method not allowed.']);
    }

    $raw = file_get_contents('php://input');
    if (!is_string($raw) || strlen($raw) > 20000) {
        b420_auth_emit(400, ['ok' => false, 'error' => 'Invalid JSON body.']);
    }
    $data = json_decode($raw === '' ? '' : $raw, true);
    if (!is_array($data)) {
        b420_auth_emit(400, ['ok' => false, 'error' => 'Invalid JSON body.']);
    }
    $action = strtolower(trim((string) ($data['action'] ?? '')));
    $input = [
        'email' => is_string($data['email'] ?? null) ? $data['email'] : '',
        'password' => is_string($data['password'] ?? null) ? $data['password'] : '',
        'name' => is_string($data['name'] ?? null) ? $data['name'] : '',
        'token' => is_string($data['token'] ?? null) ? $data['token'] : '',
        'csrf' => $csrf !== '' ? $csrf : (is_string($data['csrf'] ?? null) ? $data['csrf'] : ''),
        'sid' => $sid,
        'ip' => $ip,
    ];
    if ($action === 'signup') {
        b420_auth_emit_result(b420_auth_signup($input));
    } elseif ($action === 'login') {
        b420_auth_emit_result(b420_auth_login($input));
    } elseif ($action === 'logout') {
        b420_auth_emit_result(b420_auth_logout($input));
    } elseif ($action === 'forgot') {
        b420_auth_emit_result(b420_auth_forgot($input));
    } elseif ($action === 'reset') {
        b420_auth_emit_result(b420_auth_reset($input));
    } elseif ($action === 'verify') {
        b420_auth_emit_result(b420_auth_verify($input));
    } elseif ($action === 'resend') {
        b420_auth_emit_result(b420_auth_resend($input));
    }
    b420_auth_emit(400, ['ok' => false, 'error' => 'Unknown action.']);
}

$b420AuthScript = $_SERVER['SCRIPT_FILENAME'] ?? '';
if (PHP_SAPI !== 'cli' && is_string($b420AuthScript) && $b420AuthScript !== '' && realpath($b420AuthScript) === realpath(__FILE__)) {
    b420_auth_http();
}

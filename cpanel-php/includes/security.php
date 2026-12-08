<?php
declare(strict_types=1);

require_once __DIR__ . '/db.php';

function start_secure_session(): void {
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    $cfg = get_app_config();
    $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');

    session_name($cfg['session_name'] ?? 'SG_ATTENDANCE_SESS');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'secure' => $isHttps,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    session_start();

    // Enforce configurable session timeout
    $pdo = get_pdo();
    $stmt = $pdo->query("SELECT session_timeout_minutes, timezone FROM institute_settings WHERE id = 1");
    $settings = $stmt->fetch();
    date_default_timezone_set($settings['timezone'] ?? ($cfg['default_timezone'] ?? 'Asia/Karachi'));

    $timeoutSec = max(900, ((int)($settings['session_timeout_minutes'] ?? 120)) * 60);
    if (isset($_SESSION['last_activity']) && (time() - (int)$_SESSION['last_activity']) > $timeoutSec) {
        session_unset();
        session_destroy();
        session_start();
        $_SESSION['timeout_notice'] = 'Your session timed out due to inactivity.';
    }
    $_SESSION['last_activity'] = time();
}

function e(?string $str): string {
    return htmlspecialchars((string)$str, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function csrf_token(): string {
    start_secure_session();
    if (empty($_SESSION['csrf_token'])) {
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['csrf_token'];
}

function csrf_field(): string {
    return '<input type="hidden" name="csrf_token" value="' . e(csrf_token()) . '">';
}

function verify_csrf(): void {
    start_secure_session();
    $token = $_POST['csrf_token'] ?? ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
    if (empty($_SESSION['csrf_token']) || !is_string($token) || !hash_equals($_SESSION['csrf_token'], $token)) {
        http_response_code(403);
        exit('Security verification failed (invalid CSRF token). Please refresh and try again.');
    }
}

function current_user(): ?array {
    start_secure_session();
    if (empty($_SESSION['user_id'])) {
        return null;
    }
    $pdo = get_pdo();
    $stmt = $pdo->prepare("SELECT id, staff_code, full_name, username, email, phone, designation, role, whatsapp_permission, is_active FROM users WHERE id = ?");
    $stmt->execute([(int)$_SESSION['user_id']]);
    $user = $stmt->fetch();
    if (!$user || (int)$user['is_active'] !== 1) {
        session_unset();
        session_destroy();
        return null;
    }
    return $user;
}

function require_login(): array {
    $user = current_user();
    if (!$user) {
        header('Location: index.php');
        exit;
    }
    return $user;
}

function is_admin(array $user): bool {
    return in_array($user['role'], ['admin', 'sub_admin'], true);
}

function require_admin(): array {
    $user = require_login();
    if (!is_admin($user)) {
        http_response_code(403);
        exit('Access Denied: Administrator privileges required.');
    }
    return $user;
}

function current_parent(): ?array {
    start_secure_session();
    if (empty($_SESSION['parent_id'])) {
        return null;
    }
    $pdo = get_pdo();
    $stmt = $pdo->prepare("SELECT id, phone_key, display_phone, parent_name, must_change_passcode, is_active FROM parent_accounts WHERE id = ?");
    $stmt->execute([(int)$_SESSION['parent_id']]);
    $parent = $stmt->fetch();
    if (!$parent || (int)$parent['is_active'] !== 1) {
        unset($_SESSION['parent_id']);
        return null;
    }
    return $parent;
}

function require_parent_login(): array {
    $parent = current_parent();
    if (!$parent) {
        header('Location: index.php?portal=parent');
        exit;
    }
    return $parent;
}

function teacher_has_class_access(int $teacherId, int $classId, ?int $sectionId = null, ?int $sessionId = null): bool {
    $pdo = get_pdo();
    $sql = "SELECT 1 FROM teacher_class_assignments WHERE teacher_id = ? AND class_id = ?";
    $params = [$teacherId, $classId];
    if ($sessionId !== null) {
        $sql .= " AND academic_session_id = ?";
        $params[] = $sessionId;
    }
    if ($sectionId !== null) {
        $sql .= " AND (section_id IS NULL OR section_id = ?)";
        $params[] = $sectionId;
    }
    $sql .= " LIMIT 1";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    return (bool)$stmt->fetchColumn();
}

function log_activity(?int $userId, string $action, string $entityType = '', string $entityId = '', string $details = ''): void {
    $pdo = get_pdo();
    $ip = $_SERVER['REMOTE_ADDR'] ?? '';
    $stmt = $pdo->prepare("INSERT INTO system_activity_logs (user_id, action, entity_type, entity_id, details, ip_address) VALUES (?, ?, ?, ?, ?, ?)");
    $stmt->execute([$userId, $action, $entityType, $entityId, $details, $ip]);
}

function handle_safe_image_upload(array $file, string $subdir = 'logos'): ?string {
    if (empty($file['tmp_name']) || ($file['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) {
        return null;
    }
    if ($file['error'] !== UPLOAD_ERR_OK) {
        throw new RuntimeException('File upload failed with error code ' . $file['error']);
    }
    if ($file['size'] > 2 * 1024 * 1024) {
        throw new RuntimeException('Uploaded image must be smaller than 2 MB.');
    }
    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $mime = $finfo->file($file['tmp_name']);
    $extMap = [
        'image/png' => 'png',
        'image/jpeg' => 'jpg',
        'image/webp' => 'webp',
    ];
    if (!isset($extMap[$mime])) {
        throw new RuntimeException('Only PNG, JPG, and WEBP images are permitted.');
    }
    $uploadBase = __DIR__ . '/../uploads/' . $subdir;
    if (!is_dir($uploadBase)) {
        mkdir($uploadBase, 0755, true);
    }
    $filename = bin2hex(random_bytes(12)) . '.' . $extMap[$mime];
    $dest = $uploadBase . '/' . $filename;
    if (!move_uploaded_file($file['tmp_name'], $dest)) {
        throw new RuntimeException('Could not save uploaded image.');
    }
    return 'uploads/' . $subdir . '/' . $filename;
}

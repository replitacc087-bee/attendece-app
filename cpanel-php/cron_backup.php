<?php
declare(strict_types=1);
/**
 * Automated cPanel Cron Job Backup Script
 * Run via cPanel Cron Jobs (e.g. daily at 02:00):
 * /usr/local/bin/php /home/cpaneluser/public_html/cron_backup.php >/dev/null 2>&1
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('CLI execution only.');
}
require_once __DIR__ . '/includes/db.php';
$pdo = get_pdo();
$cfg = get_app_config();

$backupDir = __DIR__ . '/backups';
if (!is_dir($backupDir)) {
    mkdir($backupDir, 0750, true);
}

$tables = $pdo->query("SHOW TABLES")->fetchAll(PDO::FETCH_COLUMN);
$dump = ['generated_at' => date('c'), 'tables' => []];
foreach ($tables as $t) {
    $dump['tables'][$t] = $pdo->query("SELECT * FROM `" . str_replace('`', '', $t) . "`")->fetchAll();
}
$plain = json_encode($dump);
$key = hex2bin(substr($cfg['backup_encryption_key'], 0, 64)) ?: hash('sha256', $cfg['backup_encryption_key'], true);
$iv = random_bytes(16);
$cipher = openssl_encrypt($plain, 'aes-256-cbc', $key, OPENSSL_RAW_DATA, $iv);

$file = $backupDir . '/auto-backup-' . date('Ymd-His') . '.sgbak';
file_put_contents($file, json_encode([
    'format' => 'ScholarGate-PHP-Encrypted-v1',
    'iv' => base64_encode($iv),
    'ciphertext' => base64_encode($cipher),
]));
echo "Backup created: $file\n";

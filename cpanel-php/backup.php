<?php
declare(strict_types=1);
require_once __DIR__ . '/includes/security.php';
require_once __DIR__ . '/includes/functions.php';

$user = require_admin();
$pdo = get_pdo();
$cfg = get_app_config();

if (isset($_GET['download']) && $_GET['download'] === 'encrypted') {
    $tables = $pdo->query("SHOW TABLES")->fetchAll(PDO::FETCH_COLUMN);
    $dump = ['generated_at' => date('c'), 'tables' => []];
    foreach ($tables as $t) {
        $dump['tables'][$t] = $pdo->query("SELECT * FROM `" . str_replace('`', '', $t) . "`")->fetchAll();
    }
    $plain = json_encode($dump);
    $key = hex2bin(substr($cfg['backup_encryption_key'], 0, 64)) ?: hash('sha256', $cfg['backup_encryption_key'], true);
    $iv = random_bytes(16);
    $cipher = openssl_encrypt($plain, 'aes-256-cbc', $key, OPENSSL_RAW_DATA, $iv);
    $envelope = json_encode([
        'format' => 'ScholarGate-PHP-Encrypted-v1',
        'iv' => base64_encode($iv),
        'ciphertext' => base64_encode($cipher),
    ]);
    log_activity((int)$user['id'], 'DOWNLOAD_ENCRYPTED_BACKUP', 'backup');
    header('Content-Type: application/octet-stream');
    header('Content-Disposition: attachment; filename="scholargate-backup-' . date('Ymd-His') . '.sgbak"');
    echo $envelope;
    exit;
}

$pageTitle = 'Database Backups';
include __DIR__ . '/includes/header.php';
?>
<div class="card border p-4" style="max-width:720px;">
  <h5 class="fw-bold mb-2">Encrypted Database Backups</h5>
  <p class="small text-muted">Download an AES-256-CBC encrypted database backup encrypted with your server key in <code>config/config.php</code>, or schedule <code>cron_backup.php</code> inside cPanel Cron Jobs.</p>
  <a href="backup.php?download=encrypted" class="btn btn-dark btn-sm">Download Encrypted Backup (.sgbak)</a>
</div>
<?php include __DIR__ . '/includes/footer.php'; ?>

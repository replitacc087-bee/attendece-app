<?php
declare(strict_types=1);
/**
 * ScholarGate cPanel Guided Installer
 * Automatically locks itself once database and initial administrator are created.
 */
$lockFile = __DIR__ . '/config/install.lock';
if (file_exists($lockFile)) {
    http_response_code(403);
    exit('Installer is locked. Remove or rename install.php on your cPanel server for security.');
}

$error = '';
$success = '';

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $dbHost = trim($_POST['db_host'] ?? 'localhost');
    $dbName = trim($_POST['db_name'] ?? '');
    $dbUser = trim($_POST['db_user'] ?? '');
    $dbPass = (string)($_POST['db_pass'] ?? '');
    $appUrl = trim($_POST['app_url'] ?? '');

    $adminName = trim($_POST['admin_name'] ?? '');
    $adminUser = strtolower(trim($_POST['admin_username'] ?? ''));
    $adminEmail = strtolower(trim($_POST['admin_email'] ?? ''));
    $adminPass = (string)($_POST['admin_password'] ?? '');

    if ($dbName === '' || $dbUser === '' || $adminName === '' || $adminUser === '' || $adminEmail === '' || strlen($adminPass) < 8) {
        $error = 'All database fields and an administrator password of at least 8 characters are required.';
    } else {
        try {
            $dsn = sprintf('mysql:host=%s;dbname=%s;charset=utf8mb4', $dbHost, $dbName);
            $pdo = new PDO($dsn, $dbUser, $dbPass, [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_EMULATE_PREPARES => false,
            ]);

            $sql = file_get_contents(__DIR__ . '/database.sql');
            $pdo->exec($sql);

            $encKey = bin2hex(random_bytes(32));
            $cfgExport = "<?php\nreturn " . var_export([
                'db_host' => $dbHost,
                'db_name' => $dbName,
                'db_user' => $dbUser,
                'db_pass' => $dbPass,
                'db_charset' => 'utf8mb4',
                'app_url' => $appUrl,
                'backup_encryption_key' => $encKey,
                'default_timezone' => 'Asia/Karachi',
                'session_name' => 'SG_ATTENDANCE_SESS',
            ], true) . ";\n";

            if (!is_dir(__DIR__ . '/config')) {
                mkdir(__DIR__ . '/config', 0755, true);
            }
            file_put_contents(__DIR__ . '/config/config.php', $cfgExport);

            $hash = password_hash($adminPass, PASSWORD_DEFAULT);
            $stmt = $pdo->prepare("INSERT INTO users (staff_code, full_name, username, email, designation, password_hash, role, whatsapp_permission, is_active) VALUES ('ADM-001', ?, ?, ?, 'Principal / Administrator', ?, 'admin', 1, 1)");
            $stmt->execute([$adminName, $adminUser, $adminEmail, $hash]);

            file_put_contents($lockFile, 'Installed on ' . date('c'));
            $success = 'Installation completed! Delete install.php from your cPanel File Manager, then sign in at index.php.';
        } catch (Throwable $ex) {
            $error = 'Installation error: ' . $ex->getMessage();
        }
    }
}
?>
<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>cPanel Installer — ScholarGate Attendance</title>
  <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet">
</head>
<body class="bg-light py-5">
<div class="container" style="max-width:640px;">
  <div class="card shadow-sm border-0">
    <div class="card-body p-4 p-md-5">
      <h3 class="fw-bold mb-1">Institute Attendance System Installer</h3>
      <p class="text-muted small mb-4">PHP <?= PHP_VERSION ?> &middot; cPanel MySQL Setup &amp; Initial Administrator</p>

      <?php if ($error): ?><div class="alert alert-danger"><?= htmlspecialchars($error) ?></div><?php endif; ?>
      <?php if ($success): ?>
        <div class="alert alert-success"><?= htmlspecialchars($success) ?></div>
        <a href="index.php" class="btn btn-dark w-100">Go to Login</a>
      <?php else: ?>
      <form method="post" class="row g-3">
        <div class="col-12"><h6 class="fw-bold border-bottom pb-2">1. MySQL Database Connection</h6></div>
        <div class="col-md-6"><label class="form-label small">DB Host</label><input name="db_host" class="form-control" value="localhost" required></div>
        <div class="col-md-6"><label class="form-label small">DB Name</label><input name="db_name" class="form-control" placeholder="cpaneluser_attendance" required></div>
        <div class="col-md-6"><label class="form-label small">DB Username</label><input name="db_user" class="form-control" required></div>
        <div class="col-md-6"><label class="form-label small">DB Password</label><input type="password" name="db_pass" class="form-control"></div>
        <div class="col-12"><label class="form-label small">HTTPS Application URL</label><input name="app_url" class="form-control" placeholder="https://attendance.yourdomain.com"></div>

        <div class="col-12 mt-4"><h6 class="fw-bold border-bottom pb-2">2. Initial Administrator Account</h6></div>
        <div class="col-md-6"><label class="form-label small">Full Name</label><input name="admin_name" class="form-control" required></div>
        <div class="col-md-6"><label class="form-label small">Username</label><input name="admin_username" class="form-control" required></div>
        <div class="col-md-6"><label class="form-label small">Email</label><input type="email" name="admin_email" class="form-control" required></div>
        <div class="col-md-6"><label class="form-label small">Password (8+ chars)</label><input type="password" name="admin_password" minlength="8" class="form-control" required></div>
        <div class="col-12 mt-4"><button class="btn btn-dark w-100 py-2 fw-semibold">Install Database &amp; Create Admin</button></div>
      </form>
      <?php endif; ?>
    </div>
  </div>
</div>
</body>
</html>

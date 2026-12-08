<?php
declare(strict_types=1);
require_once __DIR__ . '/security.php';
require_once __DIR__ . '/functions.php';

$settings = get_institute_settings();
$instName = $settings['institute_name'] ?? 'ScholarGate Institute';
$ver = (int)($settings['logo_version'] ?? 1);
$logoUrl = !empty($settings['logo_path']) ? ($settings['logo_path'] . '?v=' . $ver) : 'assets/icons/pwa-512.png';
$user = current_user();
$activePage = basename($_SERVER['PHP_SELF'] ?? 'dashboard.php');
?>
<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title><?= e($pageTitle ?? $instName) ?> — <?= e($instName) ?></title>
  <meta name="theme-color" content="#0F172A">
  <meta name="mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <link rel="manifest" href="manifest.php?v=<?= $ver ?>">
  <link rel="icon" href="<?= e($logoUrl) ?>">
  <link rel="apple-touch-icon" href="<?= e($logoUrl) ?>">
  <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet">
  <link href="assets/css/app.css" rel="stylesheet">
</head>
<body class="bg-light">
<!-- Application Loading Screen -->
<div id="app-loader" class="app-loader">
  <div class="text-center p-4">
    <img src="<?= e($logoUrl) ?>" alt="<?= e($instName) ?>" class="loader-logo mb-3">
    <h5 class="fw-bold text-dark mb-2"><?= e($instName) ?></h5>
    <div class="spinner-border spinner-border-sm text-success mb-2" role="status"></div>
    <div id="loader-error" class="d-none mt-3">
      <p class="text-danger small mb-2">Application initialization timed out.</p>
      <button class="btn btn-sm btn-dark" onclick="location.reload()">Retry</button>
    </div>
  </div>
</div>

<?php if ($user): ?>
<div class="d-flex min-vh-100">
  <aside class="sidebar bg-slate-900 text-white d-none d-lg-flex flex-column p-3 no-print" style="width:260px;flex-shrink:0;">
    <div class="d-flex align-items-center gap-2 pb-3 mb-3 border-bottom border-secondary">
      <img src="<?= e($logoUrl) ?>" alt="Logo" class="rounded bg-white p-1" style="width:40px;height:40px;object-fit:contain;">
      <div class="text-truncate">
        <div class="fw-bold small text-truncate"><?= e($instName) ?></div>
        <div class="text-secondary" style="font-size:11px;"><?= e($settings['academic_session'] ?? '') ?></div>
      </div>
    </div>
    <nav class="nav flex-column gap-1 flex-grow-1">
      <a class="nav-link text-white <?= $activePage==='dashboard.php'?'bg-success rounded':'' ?>" href="dashboard.php">Dashboard</a>
      <a class="nav-link text-white <?= $activePage==='attendance.php'?'bg-success rounded':'' ?>" href="attendance.php">Attendance</a>
      <a class="nav-link text-white <?= $activePage==='staff_attendance.php'?'bg-success rounded':'' ?>" href="staff_attendance.php">Staff Attendance</a>
      <a class="nav-link text-white <?= $activePage==='students.php'?'bg-success rounded':'' ?>" href="students.php">Students</a>
      <a class="nav-link text-white <?= $activePage==='reports.php'?'bg-success rounded':'' ?>" href="reports.php">Reports</a>
      <?php if (is_admin($user) || (int)$user['whatsapp_permission'] === 1): ?>
      <a class="nav-link text-white <?= $activePage==='whatsapp.php'?'bg-success rounded':'' ?>" href="whatsapp.php">WhatsApp Messaging</a>
      <?php endif; ?>
      <?php if (is_admin($user)): ?>
      <hr class="border-secondary my-2">
      <a class="nav-link text-white <?= $activePage==='classes.php'?'bg-success rounded':'' ?>" href="classes.php">Classes &amp; Assignments</a>
      <a class="nav-link text-white <?= $activePage==='promotions.php'?'bg-success rounded':'' ?>" href="promotions.php">Class Promotion</a>
      <a class="nav-link text-white <?= $activePage==='offdays.php'?'bg-success rounded':'' ?>" href="offdays.php">Off Days &amp; Holidays</a>
      <a class="nav-link text-white <?= $activePage==='staff.php'?'bg-success rounded':'' ?>" href="staff.php">Teachers &amp; Admins</a>
      <a class="nav-link text-white <?= $activePage==='parents.php'?'bg-success rounded':'' ?>" href="parents.php">Parent Accounts</a>
      <a class="nav-link text-white <?= $activePage==='institute_settings.php'?'bg-success rounded':'' ?>" href="institute_settings.php">Institute Settings</a>
      <a class="nav-link text-white <?= $activePage==='backup.php'?'bg-success rounded':'' ?>" href="backup.php">Backups</a>
      <?php endif; ?>
    </nav>
    <div class="pt-3 border-top border-secondary">
      <div class="small fw-semibold text-truncate"><?= e($user['full_name']) ?></div>
      <div class="text-secondary small mb-2"><?= e(strtoupper($user['role'])) ?></div>
      <a href="logout.php" class="btn btn-outline-light btn-sm w-100">Sign Out</a>
    </div>
  </aside>
  <div class="flex-grow-1 d-flex flex-column min-w-0">
    <header class="bg-white border-bottom px-4 py-2 d-flex align-items-center justify-content-between no-print">
      <div class="d-flex align-items-center gap-2">
        <button class="btn btn-outline-secondary btn-sm d-lg-none" type="button" data-bs-toggle="offcanvas" data-bs-target="#mobileNav">Menu</button>
        <span class="fw-semibold text-dark"><?= e($pageTitle ?? 'Dashboard') ?></span>
      </div>
      <div class="d-flex align-items-center gap-2">
        <button id="pwa-install-btn" class="btn btn-success btn-sm d-none">Install App</button>
        <span id="pwa-installed-badge" class="text-success small fw-semibold d-none">Installed App</span>
      </div>
    </header>
    <main class="p-3 p-md-4 flex-grow-1">
<?php endif; ?>

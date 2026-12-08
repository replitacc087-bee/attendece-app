<?php
declare(strict_types=1);
require_once __DIR__ . '/includes/security.php';
require_once __DIR__ . '/includes/functions.php';

$user = require_admin();
$pdo = get_pdo();
$msg = '';
$err = '';

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    verify_csrf();
    try {
        $current = get_institute_settings();
        $logoPath = $current['logo_path'] ?? null;
        $logoVersion = (int)($current['logo_version'] ?? 1);
        if (!empty($_FILES['logo']['tmp_name'])) {
            $uploaded = handle_safe_image_upload($_FILES['logo'], 'logos');
            if ($uploaded) {
                $logoPath = $uploaded;
                $logoVersion++;
            }
        }
        $workingDays = isset($_POST['working_days']) && is_array($_POST['working_days'])
            ? implode(',', $_POST['working_days'])
            : 'Monday,Tuesday,Wednesday,Thursday,Friday,Saturday';

        $stmt = $pdo->prepare("
            UPDATE institute_settings
            SET institute_name = ?, logo_path = ?, logo_version = ?, address = ?, contact_number = ?, email = ?, website = ?,
                principal_name = ?, academic_session = ?, working_days = ?, timezone = ?, attendance_edit_hours = ?,
                session_timeout_minutes = ?, is_configured = 1
            WHERE id = 1
        ");
        $stmt->execute([
            trim($_POST['institute_name'] ?? 'ScholarGate Institute'),
            $logoPath,
            $logoVersion,
            trim($_POST['address'] ?? ''),
            trim($_POST['contact_number'] ?? ''),
            trim($_POST['email'] ?? ''),
            trim($_POST['website'] ?? ''),
            trim($_POST['principal_name'] ?? ''),
            trim($_POST['academic_session'] ?? '2026-2027'),
            $workingDays,
            trim($_POST['timezone'] ?? 'Asia/Karachi'),
            max(1, (int)($_POST['attendance_edit_hours'] ?? 24)),
            max(15, (int)($_POST['session_timeout_minutes'] ?? 120)),
        ]);
        log_activity((int)$user['id'], 'UPDATE_INSTITUTE', 'institute', '1', 'Updated institute settings and branding');
        $msg = 'Institute settings and PWA branding updated successfully.';
    } catch (Throwable $ex) {
        $err = $ex->getMessage();
    }
}

$settings = get_institute_settings();
$selectedDays = array_map('trim', explode(',', $settings['working_days'] ?? ''));
$allDays = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
$pageTitle = 'Institute Settings';
include __DIR__ . '/includes/header.php';
?>
<div class="card border p-4" style="max-width:860px;">
  <h5 class="fw-bold mb-3">Institute Profile &amp; PWA Branding</h5>
  <?php if ($msg): ?><div class="alert alert-success small"><?= e($msg) ?></div><?php endif; ?>
  <?php if ($err): ?><div class="alert alert-danger small"><?= e($err) ?></div><?php endif; ?>
  <form method="post" enctype="multipart/form-data" class="row g-3">
    <?= csrf_field() ?>
    <div class="col-md-6"><label class="form-label small fw-semibold">Institute Name</label><input name="institute_name" class="form-control" value="<?= e($settings['institute_name']) ?>" required></div>
    <div class="col-md-6"><label class="form-label small fw-semibold">Principal / Director Name</label><input name="principal_name" class="form-control" value="<?= e($settings['principal_name'] ?? '') ?>"></div>
    <div class="col-md-6"><label class="form-label small fw-semibold">Contact Number</label><input name="contact_number" class="form-control" value="<?= e($settings['contact_number'] ?? '') ?>"></div>
    <div class="col-md-6"><label class="form-label small fw-semibold">Email Address</label><input type="email" name="email" class="form-control" value="<?= e($settings['email'] ?? '') ?>"></div>
    <div class="col-md-6"><label class="form-label small fw-semibold">Website</label><input name="website" class="form-control" value="<?= e($settings['website'] ?? '') ?>"></div>
    <div class="col-md-6"><label class="form-label small fw-semibold">Academic Session</label><input name="academic_session" class="form-control" value="<?= e($settings['academic_session'] ?? '2026-2027') ?>"></div>
    <div class="col-12"><label class="form-label small fw-semibold">Address</label><input name="address" class="form-control" value="<?= e($settings['address'] ?? '') ?>"></div>
    <div class="col-md-4"><label class="form-label small fw-semibold">Time Zone</label><input name="timezone" class="form-control" value="<?= e($settings['timezone'] ?? 'Asia/Karachi') ?>"></div>
    <div class="col-md-4"><label class="form-label small fw-semibold">Teacher Edit Limit (Hours)</label><input type="number" name="attendance_edit_hours" class="form-control" value="<?= (int)($settings['attendance_edit_hours'] ?? 24) ?>"></div>
    <div class="col-md-4"><label class="form-label small fw-semibold">Session Timeout (Minutes)</label><input type="number" name="session_timeout_minutes" class="form-control" value="<?= (int)($settings['session_timeout_minutes'] ?? 120) ?>"></div>
    <div class="col-12">
      <label class="form-label small fw-semibold d-block">Working Days</label>
      <?php foreach ($allDays as $day): ?>
      <div class="form-check form-check-inline">
        <input class="form-check-input" type="checkbox" name="working_days[]" value="<?= e($day) ?>" <?= in_array($day, $selectedDays, true) ? 'checked' : '' ?>>
        <label class="form-check-label small"><?= e($day) ?></label>
      </div>
      <?php endforeach; ?>
    </div>
    <div class="col-12">
      <label class="form-label small fw-semibold">Institute Logo (PNG/JPG/WEBP, max 2MB)</label>
      <input type="file" name="logo" accept="image/png,image/jpeg,image/webp" class="form-control">
    </div>
    <div class="col-12"><button class="btn btn-dark px-4">Save Institute Settings</button></div>
  </form>
</div>
<?php include __DIR__ . '/includes/footer.php'; ?>

<?php
declare(strict_types=1);
require_once __DIR__ . '/includes/security.php';
require_once __DIR__ . '/includes/functions.php';

$parent = require_parent_login();
$pdo = get_pdo();
$settings = get_institute_settings();
$msg = '';
$err = '';

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    verify_csrf();
    $action = $_POST['action'] ?? '';
    if ($action === 'change_passcode') {
        $curr = (string)($_POST['current_passcode'] ?? '');
        $next = trim((string)($_POST['new_passcode'] ?? ''));
        $confirm = trim((string)($_POST['confirm_passcode'] ?? ''));
        if (strlen($next) < 4 || strlen($next) > 64) {
            $err = 'New passcode must be between 4 and 64 characters.';
        } elseif ($next !== $confirm) {
            $err = 'New passcodes do not match.';
        } else {
            $pRow = $pdo->prepare("SELECT passcode_hash FROM parent_accounts WHERE id = ?");
            $pRow->execute([(int)$parent['id']]);
            $hash = (string)$pRow->fetchColumn();
            if (!password_verify($curr, $hash)) {
                $err = 'Current passcode is incorrect.';
            } else {
                $pdo->prepare("UPDATE parent_accounts SET passcode_hash = ?, must_change_passcode = 0 WHERE id = ?")
                    ->execute([password_hash($next, PASSWORD_DEFAULT), (int)$parent['id']]);
                log_activity(null, 'PARENT_PASSCODE_CHANGED', 'parent', (string)$parent['id']);
                $parent['must_change_passcode'] = 0;
                $msg = 'Parent portal passcode updated successfully.';
            }
        }
    }
}

$today = date('Y-m-d');
$month = preg_match('/^\d{4}-\d{2}$/', (string)($_GET['month'] ?? '')) ? $_GET['month'] : date('Y-m');
$offDay = get_off_day_status($today);

$stmt = $pdo->prepare("
    SELECT s.*, c.name AS class_name, sec.name AS section_name, ses.name AS session_name
    FROM parent_student_links psl
    JOIN students s ON s.id = psl.student_id
    JOIN classes c ON c.id = s.class_id
    JOIN sections sec ON sec.id = s.section_id
    JOIN academic_sessions ses ON ses.id = s.academic_session_id
    WHERE psl.parent_id = ?
    ORDER BY c.sort_order ASC, s.full_name ASC
");
$stmt->execute([(int)$parent['id']]);
$children = $stmt->fetchAll();

$selectedId = isset($_GET['child']) ? (int)$_GET['child'] : ($children[0]['id'] ?? 0);
$activeChild = null;
foreach ($children as $idx => $ch) {
    $todayStmt = $pdo->prepare("SELECT status FROM attendance WHERE student_id = ? AND attendance_date = ? LIMIT 1");
    $todayStmt->execute([(int)$ch['id'], $today]);
    $tStatus = $todayStmt->fetchColumn();
    $children[$idx]['today_status'] = $tStatus ?: ($offDay['is_off_day'] ? 'Off Day' : 'No Mark');

    $sumStmt = $pdo->prepare("
        SELECT
          SUM(status = 'Present') AS present_days,
          SUM(status = 'Absent') AS absent_days,
          SUM(status = 'Leave') AS leave_days
        FROM attendance
        WHERE student_id = ? AND academic_session_id = ?
    ");
    $sumStmt->execute([(int)$ch['id'], (int)$ch['academic_session_id']]);
    $sum = $sumStmt->fetch() ?: ['present_days' => 0, 'absent_days' => 0, 'leave_days' => 0];
    $pDays = (int)($sum['present_days'] ?? 0);
    $aDays = (int)($sum['absent_days'] ?? 0);
    $lDays = (int)($sum['leave_days'] ?? 0);
    $marked = $pDays + $aDays + $lDays;
    $children[$idx]['summary'] = [
        'present' => $pDays,
        'absent' => $aDays,
        'leave' => $lDays,
        'pct' => $marked > 0 ? round(($pDays / $marked) * 100, 1) : 0,
    ];
    if ((int)$ch['id'] === $selectedId) {
        $activeChild = $children[$idx];
    }
}
if (!$activeChild && !empty($children)) {
    $activeChild = $children[0];
}

$monthRows = [];
if ($activeChild) {
    $mStmt = $pdo->prepare("SELECT attendance_date, status FROM attendance WHERE student_id = ? AND DATE_FORMAT(attendance_date, '%Y-%m') = ? ORDER BY attendance_date DESC");
    $mStmt->execute([(int)$activeChild['id'], $month]);
    $monthRows = $mStmt->fetchAll();
}

$pageTitle = 'Parent Portal';
include __DIR__ . '/includes/header.php';
?>
<header class="bg-white border-bottom px-3 px-md-4 py-2 d-flex align-items-center justify-content-between sticky-top">
  <div class="d-flex align-items-center gap-2">
    <img src="<?= e($logoUrl) ?>" alt="Logo" class="rounded bg-white border p-1" style="width:36px;height:36px;object-fit:contain;">
    <div>
      <div class="fw-bold small text-dark"><?= e($instName) ?></div>
      <div class="text-muted" style="font-size:11px;">Parent Portal &middot; <span class="font-monospace"><?= e($parent['display_phone']) ?></span></div>
    </div>
  </div>
  <a href="logout.php" class="btn btn-outline-dark btn-sm">Sign Out</a>
</header>

<div class="container py-4" style="max-width:1080px;">
  <?php if ($msg): ?><div class="alert alert-success small"><?= e($msg) ?></div><?php endif; ?>
  <?php if ($err): ?><div class="alert alert-danger small"><?= e($err) ?></div><?php endif; ?>
  <?php if ((int)$parent['must_change_passcode'] === 1): ?>
    <div class="alert alert-warning small">You are using the default passcode (<strong>123456</strong>). Update your passcode below to keep family records private.</div>
  <?php endif; ?>

  <?php if (empty($children)): ?>
    <div class="card border p-4 text-center text-muted small">No students linked to this phone number yet.</div>
  <?php else: ?>
    <?php if (count($children) > 1): ?>
    <div class="mb-3">
      <div class="small fw-semibold text-muted mb-2">Linked Children (<?= count($children) ?>)</div>
      <div class="d-flex flex-wrap gap-2">
        <?php foreach ($children as $ch): ?>
          <a href="parent_portal.php?child=<?= (int)$ch['id'] ?>&month=<?= e($month) ?>" class="btn btn-sm <?= (int)$ch['id'] === (int)$activeChild['id'] ? 'btn-dark' : 'btn-outline-secondary' ?>">
            <?= e($ch['full_name']) ?> &middot; <?= e($ch['class_name']) ?> (Roll <?= e($ch['roll_number']) ?>)
          </a>
        <?php endforeach; ?>
      </div>
    </div>
    <?php endif; ?>

    <div class="card border p-3 p-md-4 mb-4">
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-3">
        <div>
          <h5 class="fw-bold mb-1"><?= e($activeChild['full_name']) ?></h5>
          <div class="small text-muted">
            <?= e($activeChild['class_name']) ?> (<?= e($activeChild['section_name']) ?>) &middot;
            Roll <span class="font-monospace"><?= e($activeChild['roll_number']) ?></span> &middot;
            Admission <span class="font-monospace"><?= e($activeChild['admission_number']) ?></span>
          </div>
        </div>
        <div class="border rounded px-3 py-2 text-end bg-light">
          <div class="text-muted" style="font-size:11px;">Today (<?= e($today) ?>)</div>
          <div class="fw-bold"><?= e($activeChild['today_status']) ?></div>
        </div>
      </div>
    </div>

    <div class="row g-3 mb-4">
      <div class="col-6 col-md-3"><div class="card border p-3"><div class="small text-muted">Attendance %</div><div class="fs-4 fw-bold"><?= $activeChild['summary']['pct'] ?>%</div></div></div>
      <div class="col-6 col-md-3"><div class="card border p-3"><div class="small text-muted">Present Days</div><div class="fs-4 fw-bold text-success"><?= (int)$activeChild['summary']['present'] ?></div></div></div>
      <div class="col-6 col-md-3"><div class="card border p-3"><div class="small text-muted">Absent Days</div><div class="fs-4 fw-bold text-danger"><?= (int)$activeChild['summary']['absent'] ?></div></div></div>
      <div class="col-6 col-md-3"><div class="card border p-3"><div class="small text-muted">Leave Days</div><div class="fs-4 fw-bold text-warning"><?= (int)$activeChild['summary']['leave'] ?></div></div></div>
    </div>

    <?php if (count($children) > 1): ?>
    <div class="card border mb-4">
      <div class="card-header bg-white fw-bold small">All Linked Siblings Today</div>
      <div class="table-responsive">
        <table class="table table-sm align-middle mb-0 small">
          <thead class="table-light"><tr><th>Student</th><th>Class</th><th>Roll #</th><th>Rate</th><th>Today</th></tr></thead>
          <tbody>
            <?php foreach ($children as $ch): ?>
            <tr>
              <td class="fw-semibold"><?= e($ch['full_name']) ?></td>
              <td><?= e($ch['class_name']) ?> (<?= e($ch['section_name']) ?>)</td>
              <td class="font-monospace"><?= e($ch['roll_number']) ?></td>
              <td class="font-monospace"><?= $ch['summary']['pct'] ?>%</td>
              <td class="fw-semibold"><?= e($ch['today_status']) ?></td>
            </tr>
            <?php endforeach; ?>
          </tbody>
        </table>
      </div>
    </div>
    <?php endif; ?>

    <div class="row g-4">
      <div class="col-lg-7">
        <div class="card border">
          <div class="card-header bg-white d-flex justify-content-between align-items-center">
            <span class="fw-bold small">Monthly Attendance (<?= e($month) ?>)</span>
            <form class="d-flex gap-2">
              <input type="hidden" name="child" value="<?= (int)$activeChild['id'] ?>">
              <input type="month" name="month" value="<?= e($month) ?>" class="form-control form-control-sm">
              <button class="btn btn-dark btn-sm">Go</button>
            </form>
          </div>
          <div class="table-responsive">
            <table class="table table-sm mb-0 small">
              <thead class="table-light"><tr><th>Date</th><th>Status</th></tr></thead>
              <tbody>
                <?php if (empty($monthRows)): ?>
                  <tr><td colspan="2" class="text-center text-muted py-3">No attendance records marked for <?= e($month) ?>.</td></tr>
                <?php else: foreach ($monthRows as $mr): ?>
                  <tr><td class="font-monospace"><?= e($mr['attendance_date']) ?></td><td class="fw-semibold"><?= e($mr['status']) ?></td></tr>
                <?php endforeach; endif; ?>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div class="col-lg-5">
        <div class="card border p-3">
          <h6 class="fw-bold mb-2">Update Passcode</h6>
          <form method="post">
            <?= csrf_field() ?>
            <input type="hidden" name="action" value="change_passcode">
            <div class="mb-2"><label class="form-label small">Current Passcode</label><input type="password" name="current_passcode" class="form-control form-control-sm" required></div>
            <div class="mb-2"><label class="form-label small">New Passcode (4+ chars)</label><input type="password" name="new_passcode" minlength="4" class="form-control form-control-sm" required></div>
            <div class="mb-3"><label class="form-label small">Confirm New Passcode</label><input type="password" name="confirm_passcode" minlength="4" class="form-control form-control-sm" required></div>
            <button class="btn btn-dark btn-sm w-100">Save Passcode</button>
          </form>
        </div>
      </div>
    </div>
  <?php endif; ?>
</div>
<?php include __DIR__ . '/includes/footer.php'; ?>

<?php
declare(strict_types=1);
require_once __DIR__ . '/includes/security.php';
require_once __DIR__ . '/includes/functions.php';

$user = require_login();
$pdo = get_pdo();
$isAdmin = is_admin($user);
$msg = '';
$err = '';

$today = date('Y-m-d');
$nowTime = date('H:i:s');
$filterDate = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($_GET['date'] ?? '')) ? $_GET['date'] : $today;
$month = preg_match('/^\d{4}-\d{2}$/', (string)($_GET['month'] ?? '')) ? $_GET['month'] : substr($filterDate, 0, 7);

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    verify_csrf();
    $action = $_POST['action'] ?? '';
    try {
        if ($action === 'check_in') {
            $notes = trim((string)($_POST['notes'] ?? ''));
            $ex = $pdo->prepare("SELECT id, check_in_time FROM staff_attendance_logs WHERE user_id = ? AND work_date = ?");
            $ex->execute([(int)$user['id'], $today]);
            $row = $ex->fetch();
            if ($row && !empty($row['check_in_time'])) {
                $err = 'You already checked in today at ' . $row['check_in_time'] . '.';
            } elseif ($row) {
                $pdo->prepare("UPDATE staff_attendance_logs SET check_in_time = ?, status = 'Present', notes = ? WHERE id = ?")
                    ->execute([$nowTime, $notes, $row['id']]);
                $msg = 'Checked in at ' . $nowTime . '.';
            } else {
                $pdo->prepare("INSERT INTO staff_attendance_logs (user_id, work_date, check_in_time, status, notes, marked_by) VALUES (?, ?, ?, 'Present', ?, ?)")
                    ->execute([(int)$user['id'], $today, $nowTime, $notes, (int)$user['id']]);
                log_activity((int)$user['id'], 'STAFF_CHECK_IN', 'staff_attendance', $today);
                $msg = 'Checked in at ' . $nowTime . '.';
            }
        } elseif ($action === 'check_out') {
            $notes = trim((string)($_POST['notes'] ?? ''));
            $ex = $pdo->prepare("SELECT id, check_in_time, check_out_time, notes FROM staff_attendance_logs WHERE user_id = ? AND work_date = ?");
            $ex->execute([(int)$user['id'], $today]);
            $row = $ex->fetch();
            if (!$row || empty($row['check_in_time'])) {
                $err = 'Please check in first before checking out.';
            } elseif (!empty($row['check_out_time'])) {
                $err = 'You already checked out today at ' . $row['check_out_time'] . '.';
            } else {
                $merged = $notes !== '' ? $notes : ($row['notes'] ?? '');
                $pdo->prepare("UPDATE staff_attendance_logs SET check_out_time = ?, notes = ? WHERE id = ?")
                    ->execute([$nowTime, $merged, $row['id']]);
                log_activity((int)$user['id'], 'STAFF_CHECK_OUT', 'staff_attendance', $today);
                $msg = 'Checked out at ' . $nowTime . '.';
            }
        } elseif ($action === 'admin_mark' && $isAdmin) {
            $targetId = (int)$_POST['target_user_id'];
            $workDate = trim((string)$_POST['work_date']);
            $status = trim((string)$_POST['status']);
            $inTime = trim((string)($_POST['check_in_time'] ?? '')) ?: null;
            $outTime = trim((string)($_POST['check_out_time'] ?? '')) ?: null;
            $notes = trim((string)($_POST['notes'] ?? ''));
            if (in_array($status, ['Present', 'Late', 'Half Day', 'Leave', 'Absent'], true)) {
                $pdo->prepare("
                    INSERT INTO staff_attendance_logs (user_id, work_date, check_in_time, check_out_time, status, notes, marked_by)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    ON DUPLICATE KEY UPDATE
                      check_in_time = COALESCE(VALUES(check_in_time), check_in_time),
                      check_out_time = COALESCE(VALUES(check_out_time), check_out_time),
                      status = VALUES(status),
                      notes = VALUES(notes),
                      marked_by = VALUES(marked_by)
                ")->execute([$targetId, $workDate, $inTime, $outTime, $status, $notes, (int)$user['id']]);
                log_activity((int)$user['id'], 'STAFF_ATTENDANCE_ADMIN_MARK', 'staff_attendance', $workDate, 'User #' . $targetId . ' -> ' . $status);
                $msg = 'Staff attendance record saved.';
            }
        }
    } catch (Throwable $ex) {
        $err = $ex->getMessage();
    }
}

$todayStmt = $pdo->prepare("SELECT * FROM staff_attendance_logs WHERE user_id = ? AND work_date = ?");
$todayStmt->execute([(int)$user['id'], $today]);
$myToday = $todayStmt->fetch();

$myLogsStmt = $pdo->prepare("SELECT * FROM staff_attendance_logs WHERE user_id = ? AND DATE_FORMAT(work_date, '%Y-%m') = ? ORDER BY work_date DESC");
$myLogsStmt->execute([(int)$user['id'], $month]);
$myLogs = $myLogsStmt->fetchAll();

$dailyRoster = [];
if ($isAdmin) {
    $rStmt = $pdo->prepare("
        SELECT u.id AS user_id, u.staff_code, u.full_name, u.designation, u.role,
               sal.check_in_time, sal.check_out_time, sal.status, sal.notes
        FROM users u
        LEFT JOIN staff_attendance_logs sal ON sal.user_id = u.id AND sal.work_date = ?
        WHERE u.is_active = 1
        ORDER BY u.role ASC, u.full_name ASC
    ");
    $rStmt->execute([$filterDate]);
    $dailyRoster = $rStmt->fetchAll();
}

$pageTitle = 'Staff Attendance';
include __DIR__ . '/includes/header.php';
?>
<?php if ($msg): ?><div class="alert alert-success small"><?= e($msg) ?></div><?php endif; ?>
<?php if ($err): ?><div class="alert alert-danger small"><?= e($err) ?></div><?php endif; ?>

<div class="card border p-3 p-md-4 mb-4">
  <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-3">
    <div>
      <h5 class="fw-bold mb-1">My Daily Shift Attendance</h5>
      <div class="text-muted small"><?= e($user['full_name']) ?> &middot; Date: <span class="font-monospace"><?= e($today) ?></span> &middot; Time: <span class="font-monospace"><?= e($nowTime) ?></span></div>
    </div>
    <div class="d-flex gap-2">
      <form method="post">
        <?= csrf_field() ?>
        <input type="hidden" name="action" value="check_in">
        <button class="btn btn-success btn-sm" <?= !empty($myToday['check_in_time']) ? 'disabled' : '' ?>>
          <?= !empty($myToday['check_in_time']) ? 'Checked In (' . e($myToday['check_in_time']) . ')' : 'Check In' ?>
        </button>
      </form>
      <form method="post">
        <?= csrf_field() ?>
        <input type="hidden" name="action" value="check_out">
        <button class="btn btn-dark btn-sm" <?= empty($myToday['check_in_time']) || !empty($myToday['check_out_time']) ? 'disabled' : '' ?>>
          <?= !empty($myToday['check_out_time']) ? 'Checked Out (' . e($myToday['check_out_time']) . ')' : 'Check Out' ?>
        </button>
      </form>
    </div>
  </div>
  <div class="table-responsive">
    <table class="table table-sm mb-0 small">
      <thead class="table-light"><tr><th>Date</th><th>Status</th><th>Check In</th><th>Check Out</th><th>Notes</th></tr></thead>
      <tbody>
        <?php if (empty($myLogs)): ?>
          <tr><td colspan="5" class="text-center text-muted py-3">No staff attendance entries for <?= e($month) ?>.</td></tr>
        <?php else: foreach ($myLogs as $lg): ?>
          <tr>
            <td class="font-monospace"><?= e($lg['work_date']) ?></td>
            <td class="fw-semibold"><?= e($lg['status']) ?></td>
            <td class="font-monospace"><?= e($lg['check_in_time'] ?? '—') ?></td>
            <td class="font-monospace"><?= e($lg['check_out_time'] ?? '—') ?></td>
            <td><?= e($lg['notes'] ?? '') ?></td>
          </tr>
        <?php endforeach; endif; ?>
      </tbody>
    </table>
  </div>
</div>

<?php if ($isAdmin): ?>
<div class="card border">
  <div class="card-header bg-white d-flex flex-wrap justify-content-between align-items-center gap-2">
    <span class="fw-bold small">Daily Staff Roster (<?= e($filterDate) ?>)</span>
    <form class="d-flex gap-2">
      <input type="date" name="date" value="<?= e($filterDate) ?>" class="form-control form-control-sm">
      <button class="btn btn-dark btn-sm">Filter</button>
    </form>
  </div>
  <div class="table-responsive">
    <table class="table table-hover align-middle mb-0 small">
      <thead class="table-light">
        <tr><th>Staff</th><th>Role</th><th>Check In</th><th>Check Out</th><th>Status</th><th>Update</th></tr>
      </thead>
      <tbody>
        <?php foreach ($dailyRoster as $r): ?>
        <tr>
          <td><div class="fw-semibold"><?= e($r['full_name']) ?></div><div class="text-muted font-monospace" style="font-size:11px;"><?= e($r['staff_code'] ?? '') ?></div></td>
          <td><?= e($r['designation']) ?></td>
          <td class="font-monospace"><?= e($r['check_in_time'] ?? '—') ?></td>
          <td class="font-monospace"><?= e($r['check_out_time'] ?? '—') ?></td>
          <td class="fw-semibold"><?= e($r['status'] ?? 'Not Marked') ?></td>
          <td>
            <form method="post" class="d-flex gap-1">
              <?= csrf_field() ?>
              <input type="hidden" name="action" value="admin_mark">
              <input type="hidden" name="target_user_id" value="<?= (int)$r['user_id'] ?>">
              <input type="hidden" name="work_date" value="<?= e($filterDate) ?>">
              <select name="status" class="form-select form-select-sm" style="width:auto;">
                <?php foreach (['Present','Late','Half Day','Leave','Absent'] as $opt): ?>
                  <option value="<?= $opt ?>" <?= ($r['status'] ?? 'Present') === $opt ? 'selected' : '' ?>><?= $opt ?></option>
                <?php endforeach; ?>
              </select>
              <button class="btn btn-outline-dark btn-sm">Save</button>
            </form>
          </td>
        </tr>
        <?php endforeach; ?>
      </tbody>
    </table>
  </div>
</div>
<?php endif; ?>
<?php include __DIR__ . '/includes/footer.php'; ?>

<?php
declare(strict_types=1);
require_once __DIR__ . '/includes/security.php';
require_once __DIR__ . '/includes/functions.php';

$user = require_login();
$pdo = get_pdo();
$isAdmin = is_admin($user);
$settings = get_institute_settings();
$msg = '';
$err = '';

$sessions = $pdo->query("SELECT * FROM academic_sessions ORDER BY is_active DESC, id DESC")->fetchAll();
$classes = $isAdmin
    ? $pdo->query("SELECT * FROM classes ORDER BY sort_order ASC")->fetchAll()
    : $pdo->query("SELECT DISTINCT c.* FROM classes c JOIN teacher_class_assignments tca ON tca.class_id=c.id WHERE tca.teacher_id=".(int)$user['id']." ORDER BY c.sort_order ASC")->fetchAll();
$sections = $pdo->query("SELECT * FROM sections ORDER BY name ASC")->fetchAll();

$sessionId = (int)($_REQUEST['session_id'] ?? ($sessions[0]['id'] ?? 1));
$classId = (int)($_REQUEST['class_id'] ?? ($classes[0]['id'] ?? 0));
$sectionId = (int)($_REQUEST['section_id'] ?? ($sections[0]['id'] ?? 0));
$date = $_REQUEST['date'] ?? date('Y-m-d');
$offDay = get_off_day_status($date);

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    verify_csrf();
    try {
        if (!$isAdmin && !teacher_has_class_access((int)$user['id'], $classId, $sectionId, $sessionId)) {
            throw new RuntimeException('Access Denied: You are not assigned to this class.');
        }
        if ($offDay['is_off_day']) {
            throw new RuntimeException('Attendance cannot be marked on an off day: ' . $offDay['reason']);
        }
        $editHours = (int)($settings['attendance_edit_hours'] ?? 24);
        $hoursOld = (time() - strtotime($date . ' 23:59:59')) / 3600;
        if (!$isAdmin && $hoursOld > $editHours) {
            throw new RuntimeException("Editing window ($editHours hours) expired for $date.");
        }

        $statuses = $_POST['status'] ?? [];
        $reason = trim($_POST['reason'] ?? 'Daily attendance update');
        $finalize = ($isAdmin && !empty($_POST['finalize'])) ? 1 : 0;

        $pdo->beginTransaction();
        foreach ($statuses as $stuId => $stStatus) {
            $sid = (int)$stuId;
            if (!in_array($stStatus, ['Present', 'Absent', 'Leave', 'No Mark'], true)) continue;
            $curStmt = $pdo->prepare("SELECT id, status, is_finalized FROM attendance WHERE student_id=? AND academic_session_id=? AND attendance_date=?");
            $curStmt->execute([$sid, $sessionId, $date]);
            $existing = $curStmt->fetch();
            if ($existing) {
                if ((int)$existing['is_finalized'] === 1 && !$isAdmin) {
                    throw new RuntimeException('Attendance sheet is finalized and locked.');
                }
                if ($existing['status'] !== $stStatus) {
                    $pdo->prepare("INSERT INTO attendance_audit_history (attendance_id, student_id, attendance_date, previous_status, new_status, changed_by, reason) VALUES (?, ?, ?, ?, ?, ?, ?)")
                        ->execute([$existing['id'], $sid, $date, $existing['status'], $stStatus, (int)$user['id'], $reason]);
                }
                $pdo->prepare("UPDATE attendance SET status=?, marked_by=?, is_finalized=? WHERE id=?")
                    ->execute([$stStatus, (int)$user['id'], $finalize ?: (int)$existing['is_finalized'], $existing['id']]);
            } else {
                $pdo->prepare("INSERT INTO attendance (student_id, class_id, section_id, academic_session_id, attendance_date, status, marked_by, is_finalized) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
                    ->execute([$sid, $classId, $sectionId, $sessionId, $date, $stStatus, (int)$user['id'], $finalize]);
            }
        }
        $pdo->commit();
        $msg = 'Attendance saved successfully.';
    } catch (Throwable $ex) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        $err = $ex->getMessage();
    }
}

$sheet = [];
if ($classId && $sectionId) {
    $stStmt = $pdo->prepare("
        SELECT st.id, st.roll_number, st.full_name, st.father_name, COALESCE(a.status, 'No Mark') AS attendance_status
        FROM students st
        LEFT JOIN attendance a ON a.student_id = st.id AND a.academic_session_id = ? AND a.attendance_date = ?
        WHERE st.class_id = ? AND st.section_id = ? AND st.academic_session_id = ? AND st.status = 'Active'
        ORDER BY CAST(st.roll_number AS UNSIGNED), st.full_name
    ");
    $stStmt->execute([$sessionId, $date, $classId, $sectionId, $sessionId]);
    $sheet = $stStmt->fetchAll();
}

$pageTitle = 'Daily Attendance';
include __DIR__ . '/includes/header.php';
?>
<?php if ($msg): ?><div class="alert alert-success small"><?= e($msg) ?></div><?php endif; ?>
<?php if ($err): ?><div class="alert alert-danger small"><?= e($err) ?></div><?php endif; ?>

<form class="card border p-3 mb-3 row g-2 align-items-end">
  <div class="col-md-3"><label class="form-label small">Session</label><select name="session_id" class="form-select form-select-sm"><?php foreach ($sessions as $s): ?><option value="<?= (int)$s['id'] ?>" <?= $sessionId===(int)$s['id']?'selected':'' ?>><?= e($s['name']) ?></option><?php endforeach; ?></select></div>
  <div class="col-md-3"><label class="form-label small">Class</label><select name="class_id" class="form-select form-select-sm"><?php foreach ($classes as $c): ?><option value="<?= (int)$c['id'] ?>" <?= $classId===(int)$c['id']?'selected':'' ?>><?= e($c['name']) ?></option><?php endforeach; ?></select></div>
  <div class="col-md-2"><label class="form-label small">Section</label><select name="section_id" class="form-select form-select-sm"><?php foreach ($sections as $sec): ?><option value="<?= (int)$sec['id'] ?>" <?= $sectionId===(int)$sec['id']?'selected':'' ?>><?= e($sec['name']) ?></option><?php endforeach; ?></select></div>
  <div class="col-md-2"><label class="form-label small">Date</label><input type="date" name="date" value="<?= e($date) ?>" class="form-control form-control-sm"></div>
  <div class="col-md-2"><button class="btn btn-dark btn-sm w-100">Load Sheet</button></div>
</form>

<?php if ($offDay['is_off_day']): ?>
  <div class="alert alert-warning fw-semibold">Off Day: <?= e($offDay['reason']) ?> — Attendance cannot be marked on off days.</div>
<?php else: ?>
<form method="post" class="card border p-3">
  <?= csrf_field() ?>
  <input type="hidden" name="session_id" value="<?= $sessionId ?>">
  <input type="hidden" name="class_id" value="<?= $classId ?>">
  <input type="hidden" name="section_id" value="<?= $sectionId ?>">
  <input type="hidden" name="date" value="<?= e($date) ?>">
  <div class="d-flex flex-wrap gap-2 mb-3">
    <button type="button" class="btn btn-outline-success btn-sm" onclick="setAll('Present')">Mark All Present</button>
    <button type="button" class="btn btn-outline-danger btn-sm" onclick="setAll('Absent')">Mark All Absent</button>
    <button type="button" class="btn btn-outline-secondary btn-sm" onclick="setAll('No Mark')">Reset to No Mark</button>
  </div>
  <div class="table-responsive">
    <table class="table table-sm align-middle">
      <thead><tr><th>Roll #</th><th>Student Name</th><th>Father Name</th><th>Status</th></tr></thead>
      <tbody>
      <?php foreach ($sheet as $row): ?>
        <tr>
          <td class="font-monospace"><?= e($row['roll_number']) ?></td>
          <td class="fw-semibold"><?= e($row['full_name']) ?></td>
          <td><?= e($row['father_name']) ?></td>
          <td>
            <select name="status[<?= (int)$row['id'] ?>]" class="form-select form-select-sm att-select" style="width:140px;">
              <?php foreach (['No Mark','Present','Absent','Leave'] as $stOpt): ?>
                <option value="<?= $stOpt ?>" <?= $row['attendance_status']===$stOpt?'selected':'' ?>><?= $stOpt ?></option>
              <?php endforeach; ?>
            </select>
          </td>
        </tr>
      <?php endforeach; ?>
      </tbody>
    </table>
  </div>
  <div class="row g-2 mt-2 align-items-center">
    <div class="col-md-6"><input name="reason" class="form-control form-control-sm" placeholder="Audit note (optional)"></div>
    <?php if ($isAdmin): ?><div class="col-md-3"><div class="form-check"><input type="checkbox" name="finalize" value="1" class="form-check-input" id="fin"><label class="form-check-label small" for="fin">Finalize &amp; Lock Day</label></div></div><?php endif; ?>
    <div class="col-md-3 ms-auto"><button class="btn btn-dark btn-sm w-100">Save Attendance</button></div>
  </div>
</form>
<script>function setAll(val){document.querySelectorAll('.att-select').forEach(s=>s.value=val);}</script>
<?php endif; ?>
<?php include __DIR__ . '/includes/footer.php'; ?>

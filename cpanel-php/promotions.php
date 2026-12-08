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
    $mode = $_POST['mode'] ?? 'promote';
    $srcClassId = (int)$_POST['source_class_id'];
    $sessionId = (int)$_POST['academic_session_id'];
    $destClassId = !empty($_POST['destination_class_id']) ? (int)$_POST['destination_class_id'] : null;
    $destSectionId = !empty($_POST['destination_section_id']) ? (int)$_POST['destination_section_id'] : null;
    $studentIds = array_map('intval', $_POST['student_ids'] ?? []);
    $today = date('Y-m-d');

    if (empty($studentIds)) {
        $err = 'Select at least one active student to process.';
    } else {
        try {
            $pdo->beginTransaction();
            if ($mode === 'auto_next') {
                $cur = $pdo->prepare("SELECT * FROM classes WHERE id = ?");
                $cur->execute([$srcClassId]);
                $curClass = $cur->fetch();
                if ($curClass && (int)$curClass['is_final_class'] === 1) {
                    $mode = 'complete';
                } else {
                    $nxt = $pdo->prepare("SELECT id FROM classes WHERE sort_order > ? ORDER BY sort_order ASC LIMIT 1");
                    $nxt->execute([(int)$curClass['sort_order']]);
                    $nxtClass = $nxt->fetch();
                    if (!$nxtClass) {
                        $mode = 'complete';
                    } else {
                        $destClassId = (int)$nxtClass['id'];
                        $secStmt = $pdo->prepare("SELECT id FROM sections WHERE class_id = ? ORDER BY name ASC LIMIT 1");
                        $secStmt->execute([$destClassId]);
                        $destSectionId = (int)($secStmt->fetchColumn() ?: 0);
                    }
                }
            }

            $processed = 0;
            foreach ($studentIds as $sid) {
                $stStmt = $pdo->prepare("SELECT * FROM students WHERE id = ? AND status = 'Active'");
                $stStmt->execute([$sid]);
                $st = $stStmt->fetch();
                if (!$st) continue;

                if ($mode === 'complete') {
                    $pdo->prepare("UPDATE students SET status = 'Completed' WHERE id = ?")->execute([$sid]);
                    $pdo->prepare("UPDATE student_class_enrollments SET status = 'Completed', ended_at = NOW() WHERE student_id = ? AND ended_at IS NULL")->execute([$sid]);
                    $pdo->prepare("INSERT INTO student_progression_history (student_id, previous_class_id, previous_section_id, new_class_id, new_section_id, academic_session_id, promotion_date, promotion_type, outcome_status, performed_by, notes) VALUES (?, ?, ?, NULL, NULL, ?, ?, 'Final Class Completion', 'Completed', ?, 'Graduated final class')")
                        ->execute([$sid, $st['class_id'], $st['section_id'], $sessionId, $today, (int)$user['id']]);
                } else {
                    if (!$destClassId || !$destSectionId) throw new RuntimeException('Destination class and section are required.');
                    $pdo->prepare("UPDATE students SET class_id = ?, section_id = ?, academic_session_id = ? WHERE id = ?")
                        ->execute([$destClassId, $destSectionId, $sessionId, $sid]);
                    $pdo->prepare("UPDATE student_class_enrollments SET status = 'Promoted', ended_at = NOW() WHERE student_id = ? AND ended_at IS NULL")->execute([$sid]);
                    $pdo->prepare("INSERT INTO student_class_enrollments (student_id, class_id, section_id, academic_session_id, roll_number, status) VALUES (?, ?, ?, ?, ?, 'Active')")
                        ->execute([$sid, $destClassId, $destSectionId, $sessionId, $st['roll_number']]);
                    $pdo->prepare("INSERT INTO student_progression_history (student_id, previous_class_id, previous_section_id, new_class_id, new_section_id, academic_session_id, promotion_date, promotion_type, outcome_status, performed_by, notes) VALUES (?, ?, ?, ?, ?, ?, ?, 'Whole Class', 'Promoted', ?, '')")
                        ->execute([$sid, $st['class_id'], $st['section_id'], $destClassId, $destSectionId, $sessionId, $today, (int)$user['id']]);
                }
                $processed++;
            }
            $pdo->commit();
            log_activity((int)$user['id'], 'PROMOTION_PROCESSED', 'class', (string)$srcClassId, "Processed $processed students ($mode)");
            $msg = "Processed $processed student(s) successfully without altering historical attendance.";
        } catch (Throwable $ex) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            $err = $ex->getMessage();
        }
    }
}

$classes = $pdo->query("SELECT * FROM classes ORDER BY sort_order ASC")->fetchAll();
$sections = $pdo->query("SELECT s.*, c.name AS class_name FROM sections s JOIN classes c ON c.id=s.class_id ORDER BY c.sort_order, s.name")->fetchAll();
$sessions = $pdo->query("SELECT * FROM academic_sessions ORDER BY is_active DESC, id DESC")->fetchAll();
$selClass = (int)($_GET['class_id'] ?? ($classes[0]['id'] ?? 0));
$eligible = [];
if ($selClass) {
    $sStmt = $pdo->prepare("SELECT s.*, sec.name AS section_name FROM students s JOIN sections sec ON sec.id=s.section_id WHERE s.class_id = ? AND s.status = 'Active' ORDER BY s.roll_number");
    $sStmt->execute([$selClass]);
    $eligible = $sStmt->fetchAll();
}
$history = $pdo->query("SELECT sph.*, st.full_name AS student_name, pc.name AS prev_class, nc.name AS next_class, u.full_name AS admin_name FROM student_progression_history sph JOIN students st ON st.id=sph.student_id JOIN classes pc ON pc.id=sph.previous_class_id LEFT JOIN classes nc ON nc.id=sph.new_class_id JOIN users u ON u.id=sph.performed_by ORDER BY sph.id DESC LIMIT 50")->fetchAll();

$pageTitle = 'Class Promotion & Completion';
include __DIR__ . '/includes/header.php';
?>
<?php if ($msg): ?><div class="alert alert-success small"><?= e($msg) ?></div><?php endif; ?>
<?php if ($err): ?><div class="alert alert-danger small"><?= e($err) ?></div><?php endif; ?>

<div class="card border p-3 mb-4">
  <form class="row g-2 align-items-end mb-3">
    <div class="col-md-4"><label class="form-label small">Source Class</label><select name="class_id" class="form-select form-select-sm" onchange="this.form.submit()"><?php foreach ($classes as $c): ?><option value="<?= (int)$c['id'] ?>" <?= $selClass===(int)$c['id']?'selected':'' ?>><?= e($c['name']) ?><?= $c['is_final_class']?' (Final Class)':'' ?></option><?php endforeach; ?></select></div>
  </form>

  <form method="post" onsubmit="return confirm('Confirm processing selected students? Historical attendance remains untouched.');">
    <?= csrf_field() ?>
    <input type="hidden" name="source_class_id" value="<?= $selClass ?>">
    <div class="row g-2 mb-3">
      <div class="col-md-3"><label class="form-label small">Action Mode</label><select name="mode" class="form-select form-select-sm"><option value="promote">Promote to Selected Class</option><option value="auto_next">Automatic Next Class</option><option value="complete">Mark Final Class Completed</option></select></div>
      <div class="col-md-3"><label class="form-label small">Target Academic Session</label><select name="academic_session_id" class="form-select form-select-sm"><?php foreach ($sessions as $s): ?><option value="<?= (int)$s['id'] ?>"><?= e($s['name']) ?></option><?php endforeach; ?></select></div>
      <div class="col-md-3"><label class="form-label small">Destination Class</label><select name="destination_class_id" class="form-select form-select-sm"><option value="">-- Select --</option><?php foreach ($classes as $c): ?><option value="<?= (int)$c['id'] ?>"><?= e($c['name']) ?></option><?php endforeach; ?></select></div>
      <div class="col-md-3"><label class="form-label small">Destination Section</label><select name="destination_section_id" class="form-select form-select-sm"><option value="">-- Select --</option><?php foreach ($sections as $sec): ?><option value="<?= (int)$sec['id'] ?>"><?= e($sec['class_name']) ?> - <?= e($sec['name']) ?></option><?php endforeach; ?></select></div>
    </div>
    <table class="table table-sm small">
      <thead><tr><th><input type="checkbox" checked onclick="document.querySelectorAll('.promo-chk').forEach(c=>c.checked=this.checked)"></th><th>Roll #</th><th>Student</th><th>Section</th></tr></thead>
      <tbody>
      <?php foreach ($eligible as $st): ?>
        <tr><td><input type="checkbox" class="promo-chk" name="student_ids[]" value="<?= (int)$st['id'] ?>" checked></td><td><?= e($st['roll_number']) ?></td><td><?= e($st['full_name']) ?></td><td><?= e($st['section_name']) ?></td></tr>
      <?php endforeach; ?>
      </tbody>
    </table>
    <button class="btn btn-dark btn-sm">Confirm &amp; Process Promotion</button>
  </form>
</div>

<div class="card border p-3">
  <h6 class="fw-bold">Progression History</h6>
  <table class="table table-sm small mb-0">
    <thead><tr><th>Date</th><th>Student</th><th>From</th><th>To</th><th>Outcome</th><th>By</th></tr></thead>
    <tbody>
    <?php foreach ($history as $h): ?>
      <tr><td><?= e($h['promotion_date']) ?></td><td><?= e($h['student_name']) ?></td><td><?= e($h['prev_class']) ?></td><td><?= e($h['next_class'] ?? 'Graduated / Completed') ?></td><td><?= e($h['outcome_status']) ?></td><td><?= e($h['admin_name']) ?></td></tr>
    <?php endforeach; ?>
    </tbody>
  </table>
</div>
<?php include __DIR__ . '/includes/footer.php'; ?>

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
    $action = $_POST['action'] ?? '';
    try {
        if ($action === 'add_class') {
            $pdo->beginTransaction();
            $isFinal = !empty($_POST['is_final_class']) ? 1 : 0;
            if ($isFinal) {
                $pdo->exec("UPDATE classes SET is_final_class = 0");
            }
            $pdo->prepare("INSERT INTO classes (name, sort_order, is_final_class, subjects) VALUES (?, ?, ?, ?)")
                ->execute([trim($_POST['name']), (int)$_POST['sort_order'], $isFinal, trim($_POST['subjects'] ?? '')]);
            $cid = (int)$pdo->lastInsertId();
            $pdo->prepare("INSERT INTO sections (class_id, name) VALUES (?, 'A')")->execute([$cid]);
            $pdo->commit();
            $msg = 'Class created.';
        } elseif ($action === 'add_section') {
            $pdo->prepare("INSERT INTO sections (class_id, name) VALUES (?, ?)")->execute([(int)$_POST['class_id'], trim($_POST['name'])]);
            $msg = 'Section added.';
        } elseif ($action === 'assign_teacher') {
            $sec = !empty($_POST['section_id']) ? (int)$_POST['section_id'] : null;
            $pdo->prepare("INSERT IGNORE INTO teacher_class_assignments (teacher_id, class_id, section_id, academic_session_id) VALUES (?, ?, ?, ?)")
                ->execute([(int)$_POST['teacher_id'], (int)$_POST['class_id'], $sec, (int)$_POST['academic_session_id']]);
            $msg = 'Teacher assigned to class.';
        } elseif ($action === 'remove_assignment') {
            $pdo->prepare("DELETE FROM teacher_class_assignments WHERE id = ?")->execute([(int)$_POST['assignment_id']]);
            $msg = 'Assignment removed.';
        }
    } catch (Throwable $ex) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        $err = $ex->getMessage();
    }
}

$classes = $pdo->query("SELECT * FROM classes ORDER BY sort_order ASC")->fetchAll();
$sections = $pdo->query("SELECT s.*, c.name AS class_name FROM sections s JOIN classes c ON c.id=s.class_id ORDER BY c.sort_order, s.name")->fetchAll();
$teachers = $pdo->query("SELECT id, full_name FROM users WHERE role='teacher' AND is_active=1 ORDER BY full_name")->fetchAll();
$sessions = $pdo->query("SELECT * FROM academic_sessions ORDER BY is_active DESC, id DESC")->fetchAll();
$assignments = $pdo->query("SELECT tca.*, u.full_name AS teacher_name, c.name AS class_name, s.name AS section_name, ses.name AS session_name FROM teacher_class_assignments tca JOIN users u ON u.id=tca.teacher_id JOIN classes c ON c.id=tca.class_id LEFT JOIN sections s ON s.id=tca.section_id JOIN academic_sessions ses ON ses.id=tca.academic_session_id ORDER BY c.sort_order ASC")->fetchAll();

$pageTitle = 'Classes & Assignments';
include __DIR__ . '/includes/header.php';
?>
<?php if ($msg): ?><div class="alert alert-success small"><?= e($msg) ?></div><?php endif; ?>
<?php if ($err): ?><div class="alert alert-danger small"><?= e($err) ?></div><?php endif; ?>
<div class="row g-3">
  <div class="col-lg-6">
    <div class="card border p-3">
      <h6 class="fw-bold">Add Class</h6>
      <form method="post" class="row g-2">
        <?= csrf_field() ?><input type="hidden" name="action" value="add_class">
        <div class="col-6"><input name="name" class="form-control form-control-sm" placeholder="e.g. Nursery, Grade 1" required></div>
        <div class="col-3"><input type="number" name="sort_order" class="form-control form-control-sm" placeholder="Order" value="1" required></div>
        <div class="col-3 d-flex align-items-center"><div class="form-check"><input type="checkbox" name="is_final_class" class="form-check-input" id="fc"><label class="form-check-label small" for="fc">Final</label></div></div>
        <div class="col-9"><input name="subjects" class="form-control form-control-sm" placeholder="Subjects (optional)"></div>
        <div class="col-3"><button class="btn btn-dark btn-sm w-100">Add</button></div>
      </form>
      <hr>
      <h6 class="fw-bold">Add Section</h6>
      <form method="post" class="row g-2">
        <?= csrf_field() ?><input type="hidden" name="action" value="add_section">
        <div class="col-6"><select name="class_id" class="form-select form-select-sm"><?php foreach ($classes as $c): ?><option value="<?= (int)$c['id'] ?>"><?= e($c['name']) ?></option><?php endforeach; ?></select></div>
        <div class="col-3"><input name="name" class="form-control form-control-sm" placeholder="B" required></div>
        <div class="col-3"><button class="btn btn-outline-dark btn-sm w-100">Add</button></div>
      </form>
    </div>
  </div>
  <div class="col-lg-6">
    <div class="card border p-3">
      <h6 class="fw-bold">Assign Teacher to Class</h6>
      <form method="post" class="row g-2 mb-3">
        <?= csrf_field() ?><input type="hidden" name="action" value="assign_teacher">
        <div class="col-md-4"><select name="teacher_id" class="form-select form-select-sm"><?php foreach ($teachers as $t): ?><option value="<?= (int)$t['id'] ?>"><?= e($t['full_name']) ?></option><?php endforeach; ?></select></div>
        <div class="col-md-4"><select name="class_id" class="form-select form-select-sm"><?php foreach ($classes as $c): ?><option value="<?= (int)$c['id'] ?>"><?= e($c['name']) ?></option><?php endforeach; ?></select></div>
        <div class="col-md-4"><select name="academic_session_id" class="form-select form-select-sm"><?php foreach ($sessions as $s): ?><option value="<?= (int)$s['id'] ?>"><?= e($s['name']) ?></option><?php endforeach; ?></select></div>
        <div class="col-12"><button class="btn btn-success btn-sm">Assign Teacher</button></div>
      </form>
      <table class="table table-sm small mb-0">
        <thead><tr><th>Teacher</th><th>Class</th><th>Session</th><th></th></tr></thead>
        <tbody>
        <?php foreach ($assignments as $a): ?>
          <tr>
            <td><?= e($a['teacher_name']) ?></td>
            <td><?= e($a['class_name']) ?><?= $a['section_name'] ? ' ('.e($a['section_name']).')' : '' ?></td>
            <td><?= e($a['session_name']) ?></td>
            <td><form method="post"><?= csrf_field() ?><input type="hidden" name="action" value="remove_assignment"><input type="hidden" name="assignment_id" value="<?= (int)$a['id'] ?>"><button class="btn btn-link btn-sm text-danger p-0">Remove</button></form></td>
          </tr>
        <?php endforeach; ?>
        </tbody>
      </table>
    </div>
  </div>
</div>
<?php include __DIR__ . '/includes/footer.php'; ?>

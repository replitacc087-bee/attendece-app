<?php
declare(strict_types=1);
require_once __DIR__ . '/includes/security.php';
require_once __DIR__ . '/includes/functions.php';

$user = require_login();
$pdo = get_pdo();
$msg = '';
$err = '';
$isAdmin = is_admin($user);

if ($_SERVER['REQUEST_METHOD'] === 'POST' && $isAdmin) {
    verify_csrf();
    $action = $_POST['action'] ?? '';
    try {
        if ($action === 'create') {
            $photo = !empty($_FILES['photo']['tmp_name']) ? handle_safe_image_upload($_FILES['photo'], 'students') : null;
            $code = 'STU-' . substr((string)time(), -6) . '-' . random_int(10, 99);
            $pdo->beginTransaction();
            $stmt = $pdo->prepare("
                INSERT INTO students (student_code, full_name, father_name, class_id, section_id, roll_number, admission_number, dob, gender, guardian_contact, whatsapp_number, address, admission_date, photo_path, academic_session_id, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active')
            ");
            $stmt->execute([
                $code,
                trim($_POST['full_name']),
                trim($_POST['father_name'] ?? ''),
                (int)$_POST['class_id'],
                (int)$_POST['section_id'],
                trim($_POST['roll_number']),
                trim($_POST['admission_number']),
                !empty($_POST['dob']) ? $_POST['dob'] : null,
                trim($_POST['gender'] ?? 'Male'),
                trim($_POST['guardian_contact'] ?? ''),
                trim($_POST['whatsapp_number'] ?? ''),
                trim($_POST['address'] ?? ''),
                $_POST['admission_date'] ?: date('Y-m-d'),
                $photo,
                (int)$_POST['academic_session_id'],
            ]);
            $sid = (int)$pdo->lastInsertId();
            $pdo->prepare("INSERT INTO student_class_enrollments (student_id, class_id, section_id, academic_session_id, roll_number, status) VALUES (?, ?, ?, ?, ?, 'Active')")
                ->execute([$sid, (int)$_POST['class_id'], (int)$_POST['section_id'], (int)$_POST['academic_session_id'], trim($_POST['roll_number'])]);
            $linkedCount = sync_student_parent_account($pdo, $sid);
            $pdo->commit();
            log_activity((int)$user['id'], 'CREATE_STUDENT', 'student', (string)$sid, trim($_POST['full_name']));
            $msg = $linkedCount > 0
                ? 'Student added and Parent Portal auto-linked (default passcode: 123456).'
                : 'Student added successfully.';
        } elseif ($action === 'status_change') {
            $sid = (int)$_POST['student_id'];
            $newStatus = $_POST['status'];
            if (in_array($newStatus, ['Active', 'Inactive', 'Completed', 'Transferred'], true)) {
                $pdo->prepare("UPDATE students SET status = ? WHERE id = ?")->execute([$newStatus, $sid]);
                log_activity((int)$user['id'], 'STUDENT_STATUS', 'student', (string)$sid, $newStatus);
                $msg = 'Student status updated to ' . $newStatus . '.';
            }
        }
    } catch (Throwable $ex) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        $err = $ex->getMessage();
    }
}

$classes = $pdo->query("SELECT * FROM classes ORDER BY sort_order ASC")->fetchAll();
$sections = $pdo->query("SELECT * FROM sections ORDER BY name ASC")->fetchAll();
$sessions = $pdo->query("SELECT * FROM academic_sessions ORDER BY is_active DESC, id DESC")->fetchAll();

$search = trim($_GET['q'] ?? '');
$sql = "SELECT s.*, c.name AS class_name, sec.name AS section_name FROM students s JOIN classes c ON c.id=s.class_id JOIN sections sec ON sec.id=s.section_id WHERE 1=1";
$params = [];
if (!$isAdmin) {
    $sql .= " AND EXISTS (SELECT 1 FROM teacher_class_assignments tca WHERE tca.teacher_id=? AND tca.class_id=s.class_id AND (tca.section_id IS NULL OR tca.section_id=s.section_id))";
    $params[] = (int)$user['id'];
}
if ($search !== '') {
    $sql .= " AND (s.full_name LIKE ? OR s.roll_number LIKE ? OR s.admission_number LIKE ?)";
    $q = '%' . $search . '%';
    array_push($params, $q, $q, $q);
}
$sql .= " ORDER BY c.sort_order ASC, s.roll_number ASC LIMIT 250";
$stmt = $pdo->prepare($sql);
$stmt->execute($params);
$students = $stmt->fetchAll();

$pageTitle = 'Student Directory';
include __DIR__ . '/includes/header.php';
?>
<?php if ($msg): ?><div class="alert alert-success small"><?= e($msg) ?></div><?php endif; ?>
<?php if ($err): ?><div class="alert alert-danger small"><?= e($err) ?></div><?php endif; ?>

<div class="d-flex flex-wrap justify-content-between align-items-center mb-3 gap-2">
  <form class="d-flex gap-2">
    <input name="q" value="<?= e($search) ?>" class="form-control form-control-sm" placeholder="Search name, roll no, admission #">
    <button class="btn btn-dark btn-sm">Search</button>
  </form>
  <?php if ($isAdmin): ?>
  <button class="btn btn-success btn-sm" data-bs-toggle="modal" data-bs-target="#addStudentModal">Add Student</button>
  <?php endif; ?>
</div>

<div class="card border">
  <div class="table-responsive">
    <table class="table table-hover align-middle mb-0 small">
      <thead class="table-light">
        <tr><th>Roll #</th><th>Admission #</th><th>Name</th><th>Father Name</th><th>Class</th><th>Status</th><?php if ($isAdmin): ?><th>Lifecycle</th><?php endif; ?></tr>
      </thead>
      <tbody>
      <?php foreach ($students as $st): ?>
        <tr>
          <td class="font-monospace"><?= e($st['roll_number']) ?></td>
          <td class="font-monospace"><?= e($st['admission_number']) ?></td>
          <td class="fw-semibold"><?= e($st['full_name']) ?></td>
          <td><?= e($st['father_name']) ?></td>
          <td><?= e($st['class_name']) ?> (<?= e($st['section_name']) ?>)</td>
          <td><?= e($st['status']) ?></td>
          <?php if ($isAdmin): ?>
          <td>
            <form method="post" class="d-flex gap-1">
              <?= csrf_field() ?>
              <input type="hidden" name="action" value="status_change">
              <input type="hidden" name="student_id" value="<?= (int)$st['id'] ?>">
              <select name="status" class="form-select form-select-sm" style="width:auto;">
                <?php foreach (['Active','Inactive','Completed','Transferred'] as $opt): ?>
                  <option value="<?= $opt ?>" <?= $st['status']===$opt?'selected':'' ?>><?= $opt ?></option>
                <?php endforeach; ?>
              </select>
              <button class="btn btn-outline-dark btn-sm">Apply</button>
            </form>
          </td>
          <?php endif; ?>
        </tr>
      <?php endforeach; ?>
      </tbody>
    </table>
  </div>
</div>

<?php if ($isAdmin): ?>
<div class="modal fade" id="addStudentModal" tabindex="-1">
  <div class="modal-dialog modal-lg">
    <form method="post" enctype="multipart/form-data" class="modal-content">
      <?= csrf_field() ?>
      <input type="hidden" name="action" value="create">
      <div class="modal-header"><h6 class="modal-title fw-bold">Enroll New Student</h6><button type="button" class="btn-close" data-bs-dismiss="modal"></button></div>
      <div class="modal-body row g-3">
        <div class="col-md-6"><label class="form-label small">Student Name</label><input name="full_name" class="form-control" required></div>
        <div class="col-md-6"><label class="form-label small">Father's Name</label><input name="father_name" class="form-control"></div>
        <div class="col-md-4"><label class="form-label small">Roll Number</label><input name="roll_number" class="form-control" required></div>
        <div class="col-md-4"><label class="form-label small">Admission Number</label><input name="admission_number" class="form-control" required></div>
        <div class="col-md-4"><label class="form-label small">Session</label><select name="academic_session_id" class="form-select"><?php foreach ($sessions as $s): ?><option value="<?= (int)$s['id'] ?>"><?= e($s['name']) ?></option><?php endforeach; ?></select></div>
        <div class="col-md-6"><label class="form-label small">Class</label><select name="class_id" class="form-select"><?php foreach ($classes as $c): ?><option value="<?= (int)$c['id'] ?>"><?= e($c['name']) ?></option><?php endforeach; ?></select></div>
        <div class="col-md-6"><label class="form-label small">Section</label><select name="section_id" class="form-select"><?php foreach ($sections as $sec): ?><option value="<?= (int)$sec['id'] ?>"><?= e($sec['name']) ?></option><?php endforeach; ?></select></div>
        <div class="col-md-6"><label class="form-label small">Guardian Contact</label><input name="guardian_contact" class="form-control"></div>
        <div class="col-md-6"><label class="form-label small">WhatsApp Number</label><input name="whatsapp_number" class="form-control"></div>
        <div class="col-md-6"><label class="form-label small">Admission Date</label><input type="date" name="admission_date" value="<?= date('Y-m-d') ?>" class="form-control"></div>
        <div class="col-md-6"><label class="form-label small">Photograph</label><input type="file" name="photo" accept="image/png,image/jpeg,image/webp" class="form-control"></div>
      </div>
      <div class="modal-footer"><button class="btn btn-dark">Save Student</button></div>
    </form>
  </div>
</div>
<?php endif; ?>
<?php include __DIR__ . '/includes/footer.php'; ?>

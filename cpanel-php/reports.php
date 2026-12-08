<?php
declare(strict_types=1);
require_once __DIR__ . '/includes/security.php';
require_once __DIR__ . '/includes/functions.php';

$user = require_login();
$pdo = get_pdo();
$isAdmin = is_admin($user);
$settings = get_institute_settings();

$classes = $isAdmin
    ? $pdo->query("SELECT * FROM classes ORDER BY sort_order ASC")->fetchAll()
    : $pdo->query("SELECT DISTINCT c.* FROM classes c JOIN teacher_class_assignments tca ON tca.class_id=c.id WHERE tca.teacher_id=".(int)$user['id']." ORDER BY c.sort_order ASC")->fetchAll();
$classId = (int)($_GET['class_id'] ?? ($classes[0]['id'] ?? 0));
$start = $_GET['start'] ?? date('Y-m-01');
$end = $_GET['end'] ?? date('Y-m-d');

$rows = [];
if ($classId) {
    if (!$isAdmin && !teacher_has_class_access((int)$user['id'], $classId)) {
        http_response_code(403);
        exit('Access Denied');
    }
    $stmt = $pdo->prepare("
        SELECT s.roll_number, s.full_name, s.status AS student_status,
          SUM(CASE WHEN a.status='Present' THEN 1 ELSE 0 END) AS present_cnt,
          SUM(CASE WHEN a.status='Absent' THEN 1 ELSE 0 END) AS absent_cnt,
          SUM(CASE WHEN a.status='Leave' THEN 1 ELSE 0 END) AS leave_cnt,
          SUM(CASE WHEN a.status='No Mark' THEN 1 ELSE 0 END) AS nomark_cnt
        FROM students s
        LEFT JOIN attendance a ON a.student_id=s.id AND a.attendance_date BETWEEN ? AND ?
        WHERE s.class_id = ?
        GROUP BY s.id, s.roll_number, s.full_name, s.status
        ORDER BY CAST(s.roll_number AS UNSIGNED), s.full_name
    ");
    $stmt->execute([$start, $end, $classId]);
    $rows = $stmt->fetchAll();
}

if (isset($_GET['export']) && $_GET['export'] === 'csv') {
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="attendance-report-' . $start . '-to-' . $end . '.csv"');
    $out = fopen('php://output', 'w');
    fputcsv($out, ['Roll No', 'Student Name', 'Status', 'Present', 'Absent', 'Leave', 'No Mark', 'Attendance %']);
    foreach ($rows as $r) {
        $denom = (int)$r['present_cnt'] + (int)$r['absent_cnt'] + (int)$r['leave_cnt'];
        $pct = $denom > 0 ? round(((int)$r['present_cnt'] / $denom) * 100, 1) : 0;
        fputcsv($out, [$r['roll_number'], $r['full_name'], $r['student_status'], $r['present_cnt'], $r['absent_cnt'], $r['leave_cnt'], $r['nomark_cnt'], $pct . '%']);
    }
    fclose($out);
    exit;
}

$pageTitle = 'Attendance Reports';
include __DIR__ . '/includes/header.php';
?>
<form class="card border p-3 mb-3 row g-2 align-items-end no-print">
  <div class="col-md-3"><label class="form-label small">Class</label><select name="class_id" class="form-select form-select-sm"><?php foreach ($classes as $c): ?><option value="<?= (int)$c['id'] ?>" <?= $classId===(int)$c['id']?'selected':'' ?>><?= e($c['name']) ?></option><?php endforeach; ?></select></div>
  <div class="col-md-3"><label class="form-label small">Start Date</label><input type="date" name="start" value="<?= e($start) ?>" class="form-control form-control-sm"></div>
  <div class="col-md-3"><label class="form-label small">End Date</label><input type="date" name="end" value="<?= e($end) ?>" class="form-control form-control-sm"></div>
  <div class="col-md-3 d-flex gap-2">
    <button class="btn btn-dark btn-sm">Generate</button>
    <a href="?class_id=<?= $classId ?>&start=<?= e($start) ?>&end=<?= e($end) ?>&export=csv" class="btn btn-outline-success btn-sm">CSV</a>
    <button type="button" onclick="window.print()" class="btn btn-outline-dark btn-sm">Print / PDF</button>
  </div>
</form>

<div class="card border p-4">
  <div class="d-flex align-items-center gap-3 pb-3 mb-3 border-bottom">
    <img src="<?= e($logoUrl) ?>" style="width:54px;height:54px;object-fit:contain;">
    <div>
      <h5 class="fw-bold mb-0"><?= e($settings['institute_name']) ?></h5>
      <div class="small text-muted">Attendance Report &middot; <?= e($start) ?> to <?= e($end) ?></div>
    </div>
  </div>
  <table class="table table-sm small mb-0">
    <thead><tr><th>Roll #</th><th>Student</th><th>Status</th><th>Present</th><th>Absent</th><th>Leave</th><th>No Mark</th><th>%</th></tr></thead>
    <tbody>
    <?php foreach ($rows as $r):
      $denom = (int)$r['present_cnt'] + (int)$r['absent_cnt'] + (int)$r['leave_cnt'];
      $pct = $denom > 0 ? round(((int)$r['present_cnt'] / $denom) * 100, 1) : 0;
    ?>
      <tr>
        <td class="font-monospace"><?= e($r['roll_number']) ?></td>
        <td class="fw-semibold"><?= e($r['full_name']) ?></td>
        <td><?= e($r['student_status']) ?></td>
        <td><?= (int)$r['present_cnt'] ?></td>
        <td><?= (int)$r['absent_cnt'] ?></td>
        <td><?= (int)$r['leave_cnt'] ?></td>
        <td><?= (int)$r['nomark_cnt'] ?></td>
        <td class="fw-bold"><?= $pct ?>%</td>
      </tr>
    <?php endforeach; ?>
    </tbody>
  </table>
</div>
<?php include __DIR__ . '/includes/footer.php'; ?>

<?php
declare(strict_types=1);
require_once __DIR__ . '/includes/security.php';
require_once __DIR__ . '/includes/functions.php';

$user = require_login();
$pdo = get_pdo();
$pageTitle = is_admin($user) ? 'Administrator Dashboard' : 'Teacher Dashboard';
$date = $_GET['date'] ?? date('Y-m-d');
$offDay = get_off_day_status($date);

$stats = $pdo->query("
  SELECT
    SUM(status='Active') AS active_students,
    SUM(status='Completed') AS completed_students,
    SUM(status='Inactive') AS inactive_students
  FROM students
")->fetch();

$todayAtt = $pdo->prepare("
  SELECT
    SUM(a.status='Present') AS present_cnt,
    SUM(a.status='Absent') AS absent_cnt,
    SUM(a.status='Leave') AS leave_cnt,
    SUM(a.status='No Mark') AS nomark_cnt
  FROM attendance a
  JOIN students s ON s.id = a.student_id
  WHERE a.attendance_date = ? AND s.status = 'Active'
");
$todayAtt->execute([$date]);
$att = $todayAtt->fetch();
$recorded = (int)$att['present_cnt'] + (int)$att['absent_cnt'] + (int)$att['leave_cnt'];
$pct = $recorded > 0 ? round(((int)$att['present_cnt'] / $recorded) * 100, 1) : 0;

$classSummary = $pdo->prepare("
  SELECT c.name,
    SUM(a.status='Present') AS present_cnt,
    SUM(a.status='Absent') AS absent_cnt
  FROM classes c
  LEFT JOIN students s ON s.class_id = c.id AND s.status = 'Active'
  LEFT JOIN attendance a ON a.student_id = s.id AND a.attendance_date = ?
  GROUP BY c.id, c.name
  ORDER BY c.sort_order ASC
");
$classSummary->execute([$date]);
$classRows = $classSummary->fetchAll();

include __DIR__ . '/includes/header.php';
?>
<div class="d-flex flex-wrap justify-content-between align-items-center mb-4 gap-2">
  <div>
    <h4 class="fw-bold mb-0"><?= e($pageTitle) ?></h4>
    <div class="text-muted small">Date: <?= e($date) ?> &middot; <?= $offDay['is_off_day'] ? 'Off Day: ' . e($offDay['reason']) : 'Regular Working Day' ?></div>
  </div>
  <form class="d-flex gap-2">
    <input type="date" name="date" value="<?= e($date) ?>" class="form-control form-control-sm">
    <button class="btn btn-dark btn-sm">Filter</button>
  </form>
</div>

<div class="row g-3 mb-4">
  <div class="col-6 col-md-3"><div class="card border p-3"><div class="small text-muted">Active Students</div><div class="fs-4 fw-bold"><?= (int)($stats['active_students'] ?? 0) ?></div></div></div>
  <div class="col-6 col-md-3"><div class="card border p-3"><div class="small text-muted">Completed Students</div><div class="fs-4 fw-bold"><?= (int)($stats['completed_students'] ?? 0) ?></div></div></div>
  <div class="col-6 col-md-3"><div class="card border p-3"><div class="small text-muted">Today's Present</div><div class="fs-4 fw-bold text-success"><?= (int)($att['present_cnt'] ?? 0) ?></div></div></div>
  <div class="col-6 col-md-3"><div class="card border p-3"><div class="small text-muted">Attendance Rate</div><div class="fs-4 fw-bold"><?= $pct ?>%</div></div></div>
</div>

<div class="row g-3">
  <div class="col-lg-5">
    <div class="card border p-3 h-100">
      <h6 class="fw-bold mb-3">Attendance Distribution</h6>
      <canvas id="distChart" height="220"></canvas>
    </div>
  </div>
  <div class="col-lg-7">
    <div class="card border p-3 h-100">
      <h6 class="fw-bold mb-3">Class-wise Attendance</h6>
      <canvas id="classChart" height="220"></canvas>
    </div>
  </div>
</div>

<script>
document.addEventListener('DOMContentLoaded', function () {
  new Chart(document.getElementById('distChart'), {
    type: 'doughnut',
    data: {
      labels: ['Present', 'Absent', 'Leave', 'No Mark'],
      datasets: [{
        data: [<?= (int)($att['present_cnt'] ?? 0) ?>, <?= (int)($att['absent_cnt'] ?? 0) ?>, <?= (int)($att['leave_cnt'] ?? 0) ?>, <?= (int)($att['nomark_cnt'] ?? 0) ?>],
        backgroundColor: ['#16A34A', '#DC2626', '#D97706', '#94A3B8']
      }]
    }
  });
  new Chart(document.getElementById('classChart'), {
    type: 'bar',
    data: {
      labels: <?= json_encode(array_column($classRows, 'name')) ?>,
      datasets: [
        { label: 'Present', data: <?= json_encode(array_map('intval', array_column($classRows, 'present_cnt'))) ?>, backgroundColor: '#16A34A' },
        { label: 'Absent', data: <?= json_encode(array_map('intval', array_column($classRows, 'absent_cnt'))) ?>, backgroundColor: '#DC2626' }
      ]
    },
    options: { responsive: true, scales: { y: { beginAtZero: true } } }
  });
});
</script>
<?php include __DIR__ . '/includes/footer.php'; ?>

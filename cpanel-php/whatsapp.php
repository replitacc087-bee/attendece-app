<?php
declare(strict_types=1);
require_once __DIR__ . '/includes/security.php';
require_once __DIR__ . '/includes/functions.php';

$user = require_login();
if (!is_admin($user) && (int)$user['whatsapp_permission'] !== 1) {
    http_response_code(403);
    exit('WhatsApp messaging permission is disabled for your account.');
}
$pdo = get_pdo();
$settings = get_institute_settings();

if ($_SERVER['REQUEST_METHOD'] === 'POST' && is_admin($user)) {
    verify_csrf();
    $pdo->prepare("INSERT INTO whatsapp_templates (name, body, is_default, created_by) VALUES (?, ?, 0, ?) ON DUPLICATE KEY UPDATE body = VALUES(body)")
        ->execute([trim($_POST['name']), trim($_POST['body']), (int)$user['id']]);
}

$templates = $pdo->query("SELECT * FROM whatsapp_templates ORDER BY is_default DESC, id ASC")->fetchAll();
$tplBody = $templates[0]['body'] ?? '';
$date = $_GET['date'] ?? date('Y-m-d');
$filterStatus = $_GET['status'] ?? 'Absent';

$sql = "SELECT st.full_name, st.father_name, st.roll_number, st.whatsapp_number, c.name AS class_name, COALESCE(a.status,'No Mark') AS att_status
        FROM students st
        JOIN classes c ON c.id=st.class_id
        LEFT JOIN attendance a ON a.student_id=st.id AND a.attendance_date=?
        WHERE st.status='Active'";
$params = [$date];
if (!is_admin($user)) {
    $sql .= " AND EXISTS (SELECT 1 FROM teacher_class_assignments tca WHERE tca.teacher_id=? AND tca.class_id=st.class_id)";
    $params[] = (int)$user['id'];
}
if ($filterStatus !== 'All') {
    $sql .= " AND COALESCE(a.status,'No Mark') = ?";
    $params[] = $filterStatus;
}
$stmt = $pdo->prepare($sql);
$stmt->execute($params);
$students = $stmt->fetchAll();

$pageTitle = 'WhatsApp Messaging';
include __DIR__ . '/includes/header.php';
?>
<div class="alert alert-info small">Pre-filled WhatsApp links open in WhatsApp for manual sending. Messages are never auto-sent.</div>

<form class="row g-2 mb-3">
  <div class="col-md-3"><input type="date" name="date" value="<?= e($date) ?>" class="form-control form-control-sm"></div>
  <div class="col-md-3"><select name="status" class="form-select form-select-sm"><option value="Absent" <?= $filterStatus==='Absent'?'selected':'' ?>>Absent Students</option><option value="Leave" <?= $filterStatus==='Leave'?'selected':'' ?>>Leave Students</option><option value="All" <?= $filterStatus==='All'?'selected':'' ?>>All Active Students</option></select></div>
  <div class="col-md-2"><button class="btn btn-dark btn-sm">Filter</button></div>
</form>

<div class="card border">
  <table class="table table-sm small mb-0">
    <thead><tr><th>Roll #</th><th>Student</th><th>Class</th><th>Status</th><th>WhatsApp</th><th>Message Preview &amp; Action</th></tr></thead>
    <tbody>
    <?php foreach ($students as $st):
      $msgText = render_whatsapp_template($tplBody, [
          'student_name' => $st['full_name'],
          'father_name' => $st['father_name'],
          'roll_number' => $st['roll_number'],
          'class_name' => $st['class_name'],
          'status' => $st['att_status'],
          'date' => $date,
          'institute_name' => $settings['institute_name'],
          'contact_number' => $settings['contact_number'] ?? '',
      ]);
      $phone = preg_replace('/[^0-9]/', '', $st['whatsapp_number'] ?? '');
      $waUrl = 'https://wa.me/' . $phone . '?text=' . rawurlencode($msgText);
    ?>
      <tr>
        <td><?= e($st['roll_number']) ?></td>
        <td class="fw-semibold"><?= e($st['full_name']) ?></td>
        <td><?= e($st['class_name']) ?></td>
        <td><?= e($st['att_status']) ?></td>
        <td class="font-monospace"><?= e($st['whatsapp_number']) ?></td>
        <td>
          <details class="mb-1"><summary class="text-muted">Preview message</summary><pre class="small mb-0 mt-1"><?= e($msgText) ?></pre></details>
          <?php if ($phone): ?><a href="<?= e($waUrl) ?>" target="_blank" rel="noopener" class="btn btn-success btn-sm">Open in WhatsApp</a><?php else: ?><span class="text-muted">No WhatsApp number</span><?php endif; ?>
        </td>
      </tr>
    <?php endforeach; ?>
    </tbody>
  </table>
</div>
<?php include __DIR__ . '/includes/footer.php'; ?>

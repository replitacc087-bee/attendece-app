<?php
declare(strict_types=1);
require_once __DIR__ . '/includes/security.php';
require_once __DIR__ . '/includes/functions.php';

$user = require_admin();
$pdo = get_pdo();

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    verify_csrf();
    if (($_POST['action'] ?? '') === 'create') {
        $pdo->prepare("INSERT INTO off_days (title, off_type, start_date, end_date, weekdays, description, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)")
            ->execute([trim($_POST['title']), $_POST['off_type'], $_POST['start_date'], $_POST['end_date'] ?: $_POST['start_date'], trim($_POST['weekdays'] ?? ''), trim($_POST['description'] ?? ''), (int)$user['id']]);
    } elseif (($_POST['action'] ?? '') === 'delete') {
        $pdo->prepare("DELETE FROM off_days WHERE id = ?")->execute([(int)$_POST['id']]);
    }
}

$offdays = $pdo->query("SELECT * FROM off_days ORDER BY start_date DESC")->fetchAll();
$pageTitle = 'Off Days & Holidays';
include __DIR__ . '/includes/header.php';
?>
<div class="card border p-3 mb-4">
  <h6 class="fw-bold">Add Off Day / Holiday</h6>
  <form method="post" class="row g-2">
    <?= csrf_field() ?><input type="hidden" name="action" value="create">
    <div class="col-md-3"><input name="title" class="form-control form-control-sm" placeholder="Holiday Title" required></div>
    <div class="col-md-3"><select name="off_type" class="form-select form-select-sm"><option>Public Holiday</option><option>Institute Holiday</option><option>Special Off Day</option><option>Weekly Holiday</option></select></div>
    <div class="col-md-2"><input type="date" name="start_date" value="<?= date('Y-m-d') ?>" class="form-control form-control-sm" required></div>
    <div class="col-md-2"><input type="date" name="end_date" value="<?= date('Y-m-d') ?>" class="form-control form-control-sm"></div>
    <div class="col-md-2"><button class="btn btn-dark btn-sm w-100">Add Off Day</button></div>
  </form>
</div>
<div class="card border">
  <table class="table table-sm small mb-0">
    <thead><tr><th>Title</th><th>Type</th><th>Start</th><th>End</th><th></th></tr></thead>
    <tbody>
    <?php foreach ($offdays as $od): ?>
      <tr><td><?= e($od['title']) ?></td><td><?= e($od['off_type']) ?></td><td><?= e($od['start_date']) ?></td><td><?= e($od['end_date']) ?></td>
      <td><form method="post"><?= csrf_field() ?><input type="hidden" name="action" value="delete"><input type="hidden" name="id" value="<?= (int)$od['id'] ?>"><button class="btn btn-link btn-sm text-danger p-0">Delete</button></form></td></tr>
    <?php endforeach; ?>
    </tbody>
  </table>
</div>
<?php include __DIR__ . '/includes/footer.php'; ?>

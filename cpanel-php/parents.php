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
        if ($action === 'sync_all') {
            $res = backfill_all_parent_accounts($pdo);
            log_activity((int)$user['id'], 'SYNC_PARENT_ACCOUNTS', 'parent', '', $res['studentsSynced'] . ' students synced');
            $msg = 'Synced ' . $res['studentsSynced'] . ' students across ' . $res['totalParents'] . ' parent accounts.';
        } elseif ($action === 'reset_passcode') {
            $pid = (int)$_POST['parent_id'];
            $pdo->prepare("UPDATE parent_accounts SET passcode_hash = ?, must_change_passcode = 1, failed_attempts = 0, locked_until = NULL WHERE id = ?")
                ->execute([password_hash('123456', PASSWORD_DEFAULT), $pid]);
            log_activity((int)$user['id'], 'RESET_PARENT_PASSCODE', 'parent', (string)$pid);
            $msg = 'Parent passcode reset to 123456.';
        } elseif ($action === 'toggle_status') {
            $pid = (int)$_POST['parent_id'];
            $next = (int)$_POST['next_active'] === 1 ? 1 : 0;
            $pdo->prepare("UPDATE parent_accounts SET is_active = ? WHERE id = ?")->execute([$next, $pid]);
            log_activity((int)$user['id'], 'PARENT_STATUS_CHANGE', 'parent', (string)$pid, 'active=' . $next);
            $msg = 'Parent portal status updated.';
        }
    } catch (Throwable $ex) {
        $err = $ex->getMessage();
    }
}

$search = trim($_GET['q'] ?? '');
$parents = $pdo->query("SELECT * FROM parent_accounts ORDER BY id DESC LIMIT 300")->fetchAll();
$linkStmt = $pdo->prepare("
    SELECT s.full_name, s.roll_number, c.name AS class_name, sec.name AS section_name
    FROM parent_student_links psl
    JOIN students s ON s.id = psl.student_id
    JOIN classes c ON c.id = s.class_id
    JOIN sections sec ON sec.id = s.section_id
    WHERE psl.parent_id = ?
    ORDER BY c.sort_order ASC, s.full_name ASC
");

$filtered = [];
foreach ($parents as $p) {
    $linkStmt->execute([(int)$p['id']]);
    $p['children'] = $linkStmt->fetchAll();
    if ($search !== '') {
        $q = strtolower($search);
        $matched = str_contains(strtolower($p['display_phone']), $q) || str_contains(strtolower($p['parent_name']), $q);
        foreach ($p['children'] as $ch) {
            if (str_contains(strtolower($ch['full_name']), $q) || str_contains(strtolower($ch['roll_number']), $q)) {
                $matched = true;
            }
        }
        if (!$matched) continue;
    }
    $filtered[] = $p;
}

$pageTitle = 'Parent Portal Accounts';
include __DIR__ . '/includes/header.php';
?>
<?php if ($msg): ?><div class="alert alert-success small"><?= e($msg) ?></div><?php endif; ?>
<?php if ($err): ?><div class="alert alert-danger small"><?= e($err) ?></div><?php endif; ?>

<div class="d-flex flex-wrap justify-content-between align-items-center mb-3 gap-2">
  <form class="d-flex gap-2">
    <input name="q" value="<?= e($search) ?>" class="form-control form-control-sm" placeholder="Search phone, student, or roll #">
    <button class="btn btn-dark btn-sm">Search</button>
  </form>
  <form method="post">
    <?= csrf_field() ?>
    <input type="hidden" name="action" value="sync_all">
    <button class="btn btn-dark btn-sm">Sync All Students</button>
  </form>
</div>

<div class="card border">
  <div class="table-responsive">
    <table class="table table-hover align-middle mb-0 small">
      <thead class="table-light">
        <tr><th>Phone Login</th><th>Linked Children</th><th>Passcode</th><th>Access</th><th>Actions</th></tr>
      </thead>
      <tbody>
        <?php foreach ($filtered as $p): ?>
        <tr>
          <td>
            <div class="fw-semibold font-monospace"><?= e($p['display_phone']) ?></div>
            <div class="text-muted" style="font-size:11px;"><?= e($p['parent_name']) ?></div>
          </td>
          <td>
            <?php foreach ($p['children'] as $ch): ?>
              <div><?= e($ch['full_name']) ?> &middot; <?= e($ch['class_name']) ?> (<?= e($ch['section_name']) ?>) &middot; Roll <span class="font-monospace"><?= e($ch['roll_number']) ?></span></div>
            <?php endforeach; ?>
          </td>
          <td><?= (int)$p['must_change_passcode'] === 1 ? 'Default (123456)' : 'Custom Set' ?></td>
          <td><?= (int)$p['is_active'] === 1 ? '<span class="text-success fw-semibold">Active</span>' : '<span class="text-danger fw-semibold">Disabled</span>' ?></td>
          <td>
            <div class="d-flex gap-1">
              <form method="post">
                <?= csrf_field() ?>
                <input type="hidden" name="action" value="reset_passcode">
                <input type="hidden" name="parent_id" value="<?= (int)$p['id'] ?>">
                <button class="btn btn-outline-dark btn-sm">Reset 123456</button>
              </form>
              <form method="post">
                <?= csrf_field() ?>
                <input type="hidden" name="action" value="toggle_status">
                <input type="hidden" name="parent_id" value="<?= (int)$p['id'] ?>">
                <input type="hidden" name="next_active" value="<?= (int)$p['is_active'] === 1 ? 0 : 1 ?>">
                <button class="btn btn-outline-secondary btn-sm"><?= (int)$p['is_active'] === 1 ? 'Disable' : 'Enable' ?></button>
              </form>
            </div>
          </td>
        </tr>
        <?php endforeach; ?>
      </tbody>
    </table>
  </div>
</div>
<?php include __DIR__ . '/includes/footer.php'; ?>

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
        if ($action === 'create') {
            $role = $_POST['role'] ?? 'teacher';
            if ($role === 'admin' && $user['role'] !== 'admin') {
                throw new RuntimeException('Only the main administrator can create primary administrator accounts.');
            }
            $pass = (string)($_POST['password'] ?? '');
            if (strlen($pass) < 8) throw new RuntimeException('Password must be at least 8 characters.');
            $code = 'STF-' . substr((string)time(), -5);
            $pdo->prepare("INSERT INTO users (staff_code, full_name, username, email, phone, designation, password_hash, role, whatsapp_permission, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
                ->execute([
                    $code,
                    trim($_POST['full_name']),
                    strtolower(trim($_POST['username'])),
                    strtolower(trim($_POST['email'])),
                    trim($_POST['phone'] ?? ''),
                    trim($_POST['designation'] ?? 'Teacher'),
                    password_hash($pass, PASSWORD_DEFAULT),
                    $role,
                    !empty($_POST['whatsapp_permission']) ? 1 : 0,
                    !empty($_POST['is_active']) ? 1 : 0,
                ]);
            $msg = 'Staff account created.';
        } elseif ($action === 'toggle_active') {
            $tid = (int)$_POST['staff_id'];
            if ($tid !== (int)$user['id']) {
                $pdo->prepare("UPDATE users SET is_active = NOT is_active WHERE id = ?")->execute([$tid]);
                $msg = 'Account status updated.';
            }
        }
    } catch (Throwable $ex) {
        $err = $ex->getMessage();
    }
}

$staff = $pdo->query("SELECT id, staff_code, full_name, username, email, phone, designation, role, whatsapp_permission, is_active FROM users ORDER BY role ASC, full_name ASC")->fetchAll();
$pageTitle = 'Teachers & Administrators';
include __DIR__ . '/includes/header.php';
?>
<?php if ($msg): ?><div class="alert alert-success small"><?= e($msg) ?></div><?php endif; ?>
<?php if ($err): ?><div class="alert alert-danger small"><?= e($err) ?></div><?php endif; ?>

<div class="card border p-3 mb-4">
  <h6 class="fw-bold">Add Teacher / Administrator</h6>
  <form method="post" class="row g-2">
    <?= csrf_field() ?><input type="hidden" name="action" value="create">
    <div class="col-md-3"><input name="full_name" class="form-control form-control-sm" placeholder="Full Name" required></div>
    <div class="col-md-2"><input name="username" class="form-control form-control-sm" placeholder="Username" required></div>
    <div class="col-md-3"><input type="email" name="email" class="form-control form-control-sm" placeholder="Email" required></div>
    <div class="col-md-2"><input name="phone" class="form-control form-control-sm" placeholder="Phone"></div>
    <div class="col-md-2"><input type="password" name="password" minlength="8" class="form-control form-control-sm" placeholder="Password (8+)" required></div>
    <div class="col-md-3"><select name="role" class="form-select form-select-sm"><option value="teacher">Teacher / Staff</option><option value="sub_admin">Additional Administrator</option><option value="admin">Administrator</option></select></div>
    <div class="col-md-3"><input name="designation" class="form-control form-control-sm" placeholder="Designation" value="Teacher"></div>
    <div class="col-md-2 d-flex align-items-center"><div class="form-check"><input type="checkbox" name="whatsapp_permission" value="1" class="form-check-input" checked id="wa"><label class="form-check-label small" for="wa">WhatsApp</label></div></div>
    <div class="col-md-2 d-flex align-items-center"><div class="form-check"><input type="checkbox" name="is_active" value="1" class="form-check-input" checked id="act"><label class="form-check-label small" for="act">Active</label></div></div>
    <div class="col-md-2"><button class="btn btn-dark btn-sm w-100">Create Account</button></div>
  </form>
</div>

<div class="card border">
  <table class="table table-sm small mb-0">
    <thead class="table-light"><tr><th>Code</th><th>Name</th><th>Role</th><th>Email</th><th>WhatsApp</th><th>Status</th><th></th></tr></thead>
    <tbody>
    <?php foreach ($staff as $s): ?>
      <tr>
        <td class="font-monospace"><?= e($s['staff_code']) ?></td>
        <td class="fw-semibold"><?= e($s['full_name']) ?></td>
        <td><?= e($s['role']) ?></td>
        <td><?= e($s['email']) ?></td>
        <td><?= $s['whatsapp_permission'] ? 'Allowed' : 'Disabled' ?></td>
        <td><?= $s['is_active'] ? 'Active' : 'Inactive' ?></td>
        <td><?php if ((int)$s['id'] !== (int)$user['id']): ?><form method="post"><?= csrf_field() ?><input type="hidden" name="action" value="toggle_active"><input type="hidden" name="staff_id" value="<?= (int)$s['id'] ?>"><button class="btn btn-outline-secondary btn-sm">Toggle Active</button></form><?php endif; ?></td>
      </tr>
    <?php endforeach; ?>
    </tbody>
  </table>
</div>
<?php include __DIR__ . '/includes/footer.php'; ?>

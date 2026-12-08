<?php
declare(strict_types=1);
require_once __DIR__ . '/includes/security.php';
require_once __DIR__ . '/includes/functions.php';

if (current_user()) {
    header('Location: dashboard.php');
    exit;
}
if (current_parent()) {
    header('Location: parent_portal.php');
    exit;
}

$pdo = get_pdo();
$error = $_SESSION['timeout_notice'] ?? '';
unset($_SESSION['timeout_notice']);
$success = '';
$mode = $_GET['mode'] ?? 'login';
$portal = $_GET['portal'] ?? ($_POST['portal'] ?? 'staff');

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    verify_csrf();
    $action = $_POST['action'] ?? 'login';

    if ($action === 'login') {
        $identifier = strtolower(trim($_POST['identifier'] ?? ''));
        $password = (string)($_POST['password'] ?? '');
        $stmt = $pdo->prepare("SELECT * FROM users WHERE LOWER(username) = ? OR LOWER(email) = ? LIMIT 1");
        $stmt->execute([$identifier, $identifier]);
        $u = $stmt->fetch();

        if (!$u) {
            $error = 'Invalid username/email or password.';
        } elseif (!empty($u['locked_until']) && strtotime($u['locked_until']) > time()) {
            $error = 'Too many failed attempts. Account temporarily locked.';
        } elseif ((int)$u['is_active'] !== 1) {
            $error = 'Account is deactivated. Contact your administrator.';
        } elseif (!password_verify($password, $u['password_hash'])) {
            $attempts = (int)$u['failed_attempts'] + 1;
            $lockedUntil = $attempts >= 5 ? date('Y-m-d H:i:s', time() + 900) : null;
            $pdo->prepare("UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?")
                ->execute([$attempts, $lockedUntil, $u['id']]);
            log_activity((int)$u['id'], 'LOGIN_FAILED', 'user', (string)$u['id'], 'Attempt #' . $attempts);
            $error = $lockedUntil ? 'Account locked for 15 minutes due to repeated failed attempts.' : 'Invalid credentials.';
        } else {
            $pdo->prepare("UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?")->execute([$u['id']]);
            session_regenerate_id(true);
            $_SESSION['user_id'] = (int)$u['id'];
            $_SESSION['last_activity'] = time();
            log_activity((int)$u['id'], 'LOGIN_SUCCESS', 'user', (string)$u['id'], 'Authenticated');
            $settings = get_institute_settings();
            if (is_admin($u) && (int)$settings['is_configured'] === 0) {
                header('Location: institute_settings.php?first_run=1');
            } else {
                header('Location: dashboard.php');
            }
            exit;
        }
    } elseif ($action === 'parent_login') {
        $portal = 'parent';
        $phoneKey = normalize_phone_key($_POST['phone'] ?? '');
        $passcode = (string)($_POST['passcode'] ?? '');
        if ($phoneKey === '' || $passcode === '') {
            $error = 'Parent phone number and passcode are required.';
        } else {
            $stmt = $pdo->prepare("SELECT * FROM parent_accounts WHERE phone_key = ? LIMIT 1");
            $stmt->execute([$phoneKey]);
            $p = $stmt->fetch();
            if (!$p) {
                $error = 'No parent portal account found for that phone number.';
            } elseif (!empty($p['locked_until']) && strtotime($p['locked_until']) > time()) {
                $error = 'Too many failed attempts. Account temporarily locked.';
            } elseif ((int)$p['is_active'] !== 1) {
                $error = 'Parent portal access is deactivated. Contact the institute.';
            } elseif (!password_verify($passcode, $p['passcode_hash'])) {
                $attempts = (int)$p['failed_attempts'] + 1;
                $lockedUntil = $attempts >= 5 ? date('Y-m-d H:i:s', time() + 900) : null;
                $pdo->prepare("UPDATE parent_accounts SET failed_attempts = ?, locked_until = ? WHERE id = ?")
                    ->execute([$attempts, $lockedUntil, $p['id']]);
                log_activity(null, 'PARENT_LOGIN_FAILED', 'parent', (string)$p['id'], 'Attempt #' . $attempts);
                $error = $lockedUntil ? 'Account locked for 15 minutes due to repeated failed passcodes.' : 'Incorrect passcode.';
            } else {
                $pdo->prepare("UPDATE parent_accounts SET failed_attempts = 0, locked_until = NULL, last_login_at = NOW() WHERE id = ?")->execute([$p['id']]);
                session_regenerate_id(true);
                $_SESSION['parent_id'] = (int)$p['id'];
                $_SESSION['last_activity'] = time();
                log_activity(null, 'PARENT_LOGIN_SUCCESS', 'parent', (string)$p['id'], 'Phone ' . $p['display_phone']);
                header('Location: parent_portal.php');
                exit;
            }
        }
    } elseif ($action === 'forgot') {
        $email = strtolower(trim($_POST['email'] ?? ''));
        $stmt = $pdo->prepare("SELECT id, email, full_name FROM users WHERE LOWER(email) = ? LIMIT 1");
        $stmt->execute([$email]);
        $u = $stmt->fetch();
        if ($u) {
            $rawToken = bin2hex(random_bytes(16));
            $hash = hash('sha256', $rawToken);
            $exp = date('Y-m-d H:i:s', time() + 1800);
            $pdo->prepare("INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)")
                ->execute([$u['id'], $hash, $exp]);
            $cfg = get_app_config();
            $resetLink = rtrim($cfg['app_url'], '/') . '/index.php?mode=reset&token=' . urlencode($rawToken) . '&email=' . urlencode($email);
            @mail($u['email'], 'Password Reset Request', "Reset your password using this 30-minute link:\n" . $resetLink);
            log_activity((int)$u['id'], 'PASSWORD_RESET_REQUESTED', 'user', (string)$u['id']);
        }
        $success = 'If that email exists, password reset instructions have been sent.';
    } elseif ($action === 'reset') {
        $email = strtolower(trim($_POST['email'] ?? ''));
        $token = trim($_POST['token'] ?? '');
        $newPass = (string)($_POST['new_password'] ?? '');
        if (strlen($newPass) < 8) {
            $error = 'New password must be at least 8 characters.';
        } else {
            $stmt = $pdo->prepare("SELECT id FROM users WHERE LOWER(email) = ?");
            $stmt->execute([$email]);
            $u = $stmt->fetch();
            if ($u) {
                $hash = hash('sha256', $token);
                $tStmt = $pdo->prepare("SELECT * FROM password_reset_tokens WHERE user_id = ? AND token_hash = ? AND used_at IS NULL AND expires_at > NOW() ORDER BY id DESC LIMIT 1");
                $tStmt->execute([$u['id'], $hash]);
                $tok = $tStmt->fetch();
                if ($tok) {
                    $pdo->prepare("UPDATE users SET password_hash = ?, failed_attempts = 0, locked_until = NULL WHERE id = ?")
                        ->execute([password_hash($newPass, PASSWORD_DEFAULT), $u['id']]);
                    $pdo->prepare("UPDATE password_reset_tokens SET used_at = NOW() WHERE id = ?")->execute([$tok['id']]);
                    $success = 'Password updated successfully. You may now sign in.';
                    $mode = 'login';
                } else {
                    $error = 'Invalid or expired reset token.';
                }
            } else {
                $error = 'Invalid reset request.';
            }
        }
    }
}

$pageTitle = 'Sign In';
include __DIR__ . '/includes/header.php';
?>
<div class="container min-vh-100 d-flex align-items-center justify-content-center py-5">
  <div class="card border shadow-sm" style="max-width:440px;width:100%;">
    <div class="card-body p-4 p-md-5">
      <div class="text-center mb-4">
        <img src="<?= e($logoUrl) ?>" alt="Logo" style="width:68px;height:68px;object-fit:contain;" class="mb-2">
        <h4 class="fw-bold mb-1"><?= e($instName) ?></h4>
        <p class="text-muted small mb-0">Institute Attendance Management Portal</p>
      </div>
      <?php if ($error): ?><div class="alert alert-danger small"><?= e($error) ?></div><?php endif; ?>
      <?php if ($success): ?><div class="alert alert-success small"><?= e($success) ?></div><?php endif; ?>

      <?php if ($mode === 'forgot'): ?>
        <form method="post">
          <?= csrf_field() ?>
          <input type="hidden" name="action" value="forgot">
          <div class="mb-3"><label class="form-label small fw-semibold">Registered Email</label><input type="email" name="email" class="form-control" required></div>
          <button class="btn btn-dark w-100 mb-3">Send Reset Link</button>
          <div class="text-center"><a href="index.php" class="small">Back to Sign In</a></div>
        </form>
      <?php elseif ($mode === 'reset'): ?>
        <form method="post">
          <?= csrf_field() ?>
          <input type="hidden" name="action" value="reset">
          <div class="mb-3"><label class="form-label small fw-semibold">Email</label><input type="email" name="email" value="<?= e($_GET['email'] ?? '') ?>" class="form-control" required></div>
          <div class="mb-3"><label class="form-label small fw-semibold">Reset Token</label><input type="text" name="token" value="<?= e($_GET['token'] ?? '') ?>" class="form-control" required></div>
          <div class="mb-3"><label class="form-label small fw-semibold">New Password (8+ chars)</label><input type="password" name="new_password" minlength="8" class="form-control" required></div>
          <button class="btn btn-dark w-100 mb-3">Reset Password</button>
          <div class="text-center"><a href="index.php" class="small">Back to Sign In</a></div>
        </form>
      <?php else: ?>
        <ul class="nav nav-pills nav-fill bg-light p-1 rounded mb-3 small">
          <li class="nav-item">
            <a class="nav-link <?= $portal !== 'parent' ? 'active bg-dark text-white' : 'text-dark' ?>" href="index.php?portal=staff">Staff / Admin</a>
          </li>
          <li class="nav-item">
            <a class="nav-link <?= $portal === 'parent' ? 'active bg-dark text-white' : 'text-dark' ?>" href="index.php?portal=parent">Parent / Guardian</a>
          </li>
        </ul>

        <?php if ($portal === 'parent'): ?>
        <form method="post">
          <?= csrf_field() ?>
          <input type="hidden" name="action" value="parent_login">
          <input type="hidden" name="portal" value="parent">
          <div class="mb-3"><label class="form-label small fw-semibold">Parent Phone Number</label><input type="tel" name="phone" class="form-control font-monospace" placeholder="0300-1234567" required autofocus></div>
          <div class="mb-3"><label class="form-label small fw-semibold">Passcode</label><input type="password" name="passcode" class="form-control font-monospace" placeholder="Default: 123456" required></div>
          <div class="alert alert-light border small text-muted py-2 mb-3">
            First-time parent sign-in uses passcode <strong>123456</strong>. Multiple siblings registered under the same number appear together in one portal.
          </div>
          <button class="btn btn-dark w-100 py-2 fw-semibold">Open Parent Portal</button>
        </form>
        <?php else: ?>
        <form method="post">
          <?= csrf_field() ?>
          <input type="hidden" name="action" value="login">
          <input type="hidden" name="portal" value="staff">
          <div class="mb-3"><label class="form-label small fw-semibold">Username or Email</label><input type="text" name="identifier" class="form-control" required autofocus></div>
          <div class="mb-3"><label class="form-label small fw-semibold">Password</label><input type="password" name="password" class="form-control" required></div>
          <button class="btn btn-dark w-100 py-2 fw-semibold mb-3">Sign In</button>
          <div class="text-center"><a href="index.php?mode=forgot" class="small text-muted">Forgot Password?</a></div>
        </form>
        <?php endif; ?>
      <?php endif; ?>
    </div>
  </div>
</div>
<?php include __DIR__ . '/includes/footer.php'; ?>

<?php
declare(strict_types=1);
require_once __DIR__ . '/includes/security.php';
$user = current_user();
$parent = current_parent();
if ($user) {
    log_activity((int)$user['id'], 'LOGOUT', 'user', (string)$user['id']);
} elseif ($parent) {
    log_activity(null, 'PARENT_LOGOUT', 'parent', (string)$parent['id']);
}
session_unset();
session_destroy();
header('Location: index.php');
exit;

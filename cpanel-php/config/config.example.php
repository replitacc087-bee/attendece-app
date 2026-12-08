<?php
/**
 * Copy this file to config.php (or run install.php) and fill in your cPanel MySQL credentials.
 */
return [
    'db_host' => 'localhost',
    'db_name' => 'cpaneluser_attendance',
    'db_user' => 'cpaneluser_dbadmin',
    'db_pass' => 'REPLACE_WITH_STRONG_PASSWORD',
    'db_charset' => 'utf8mb4',
    'app_url' => 'https://attendance.yourdomain.com',
    'backup_encryption_key' => 'REPLACE_WITH_64_HEX_CHARACTER_SECRET_KEY',
    'default_timezone' => 'Asia/Karachi',
    'session_name' => 'SG_ATTENDANCE_SESS',
];

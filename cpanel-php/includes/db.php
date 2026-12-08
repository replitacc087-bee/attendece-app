<?php
declare(strict_types=1);

function get_app_config(): array {
    static $config = null;
    if ($config !== null) {
        return $config;
    }
    $configFile = __DIR__ . '/../config/config.php';
    if (!file_exists($configFile)) {
        header('Location: install.php');
        exit;
    }
    $config = require $configFile;
    return $config;
}

function get_pdo(): PDO {
    static $pdo = null;
    if ($pdo !== null) {
        return $pdo;
    }
    $cfg = get_app_config();
    $dsn = sprintf(
        'mysql:host=%s;dbname=%s;charset=%s',
        $cfg['db_host'],
        $cfg['db_name'],
        $cfg['db_charset'] ?? 'utf8mb4'
    );
    $pdo = new PDO($dsn, $cfg['db_user'], $cfg['db_pass'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    return $pdo;
}

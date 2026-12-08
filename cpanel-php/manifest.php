<?php
declare(strict_types=1);
require_once __DIR__ . '/includes/functions.php';

$settings = get_institute_settings();
$name = $settings['institute_name'] ?? 'ScholarGate Institute';
$shortName = mb_strlen($name) > 12 ? trim(mb_substr($name, 0, 12)) : $name;
$ver = (int)($settings['logo_version'] ?? 1);
$logoSrc = !empty($settings['logo_path']) ? $settings['logo_path'] . '?v=' . $ver : 'assets/icons/pwa-512.png';
$logo192 = !empty($settings['logo_path']) ? $settings['logo_path'] . '?v=' . $ver : 'assets/icons/pwa-192.png';

header('Content-Type: application/manifest+json; charset=utf-8');
echo json_encode([
    'id' => './',
    'name' => $name,
    'short_name' => $shortName,
    'description' => $name . ' — Institute Attendance Management System',
    'start_url' => './dashboard.php',
    'scope' => './',
    'display' => 'standalone',
    'theme_color' => '#0F172A',
    'background_color' => '#F8FAFC',
    'icons' => [
        ['src' => $logo192, 'sizes' => '192x192', 'type' => 'image/png', 'purpose' => 'any'],
        ['src' => $logoSrc, 'sizes' => '512x512', 'type' => 'image/png', 'purpose' => 'any'],
        ['src' => 'assets/icons/pwa-maskable-512.png', 'sizes' => '512x512', 'type' => 'image/png', 'purpose' => 'maskable'],
    ],
], JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);

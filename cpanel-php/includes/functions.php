<?php
declare(strict_types=1);

require_once __DIR__ . '/db.php';

function get_institute_settings(): array {
    $pdo = get_pdo();
    $row = $pdo->query("SELECT * FROM institute_settings WHERE id = 1")->fetch();
    return $row ?: [
        'institute_name' => 'ScholarGate Institute',
        'logo_path' => null,
        'logo_version' => 1,
        'timezone' => 'Asia/Karachi',
        'working_days' => 'Monday,Tuesday,Wednesday,Thursday,Friday,Saturday',
        'academic_session' => '2026-2027',
        'attendance_edit_hours' => 24,
        'is_configured' => 0,
    ];
}

function get_off_day_status(string $dateStr): array {
    $pdo = get_pdo();
    $settings = get_institute_settings();
    $workingDays = array_filter(array_map('trim', explode(',', $settings['working_days'] ?? 'Monday,Tuesday,Wednesday,Thursday,Friday,Saturday')));
    $weekday = date('l', strtotime($dateStr));

    $stmt = $pdo->prepare("
        SELECT id, title, off_type FROM off_days
        WHERE (off_type != 'Weekly Holiday' AND start_date <= ? AND end_date >= ?)
           OR (off_type = 'Weekly Holiday' AND weekdays LIKE ?)
        LIMIT 1
    ");
    $stmt->execute([$dateStr, $dateStr, '%' . $weekday . '%']);
    $row = $stmt->fetch();
    if ($row) {
        return ['is_off_day' => true, 'reason' => $row['title'] . ' (' . $row['off_type'] . ')'];
    }
    if (!in_array($weekday, $workingDays, true)) {
        return ['is_off_day' => true, 'reason' => 'Non-working day (' . $weekday . ')'];
    }
    return ['is_off_day' => false, 'reason' => ''];
}

function render_whatsapp_template(string $template, array $vars): string {
    $map = [
        '[Student Name]' => $vars['student_name'] ?? '',
        '[Father Name]' => $vars['father_name'] ?? '',
        '[Roll Number]' => $vars['roll_number'] ?? '',
        '[Class]' => $vars['class_name'] ?? '',
        '[Attendance Status]' => $vars['status'] ?? '',
        '[Date]' => $vars['date'] ?? '',
        '[Institute Name]' => $vars['institute_name'] ?? '',
        '[Contact Number]' => $vars['contact_number'] ?? '',
    ];
    return strtr($template, $map);
}

function normalize_phone_key(?string $raw): string {
    if ($raw === null) {
        return '';
    }
    $digits = preg_replace('/\D+/', '', $raw) ?? '';
    if ($digits === '') {
        return '';
    }
    if (str_starts_with($digits, '00')) {
        $digits = substr($digits, 2);
    }
    if (str_starts_with($digits, '92') && strlen($digits) === 12) {
        $digits = substr($digits, 2);
    }
    if (str_starts_with($digits, '0') && strlen($digits) >= 10) {
        $digits = ltrim($digits, '0');
    }
    return strlen($digits) >= 7 ? $digits : '';
}

function sync_student_parent_account(PDO $pdo, int $studentId): int {
    $stmt = $pdo->prepare("SELECT id, father_name, full_name, guardian_contact, whatsapp_number FROM students WHERE id = ?");
    $stmt->execute([$studentId]);
    $student = $stmt->fetch();
    if (!$student) {
        return 0;
    }

    $candidates = [];
    $seen = [];

    $wpRaw = trim((string)($student['whatsapp_number'] ?? ''));
    $wpKey = normalize_phone_key($wpRaw);
    if ($wpKey !== '') {
        $seen[$wpKey] = true;
        $candidates[] = ['key' => $wpKey, 'raw' => $wpRaw, 'source' => 'whatsapp'];
    }

    $gcRaw = trim((string)($student['guardian_contact'] ?? ''));
    $gcKey = normalize_phone_key($gcRaw);
    if ($gcKey !== '' && !isset($seen[$gcKey])) {
        $seen[$gcKey] = true;
        $candidates[] = ['key' => $gcKey, 'raw' => $gcRaw, 'source' => 'guardian'];
    }

    if (count($candidates) === 0) {
        $pdo->prepare("DELETE FROM parent_student_links WHERE student_id = ?")->execute([$studentId]);
        return 0;
    }

    $father = trim((string)($student['father_name'] ?? ''));
    $parentLabel = $father !== '' ? ('Parent / ' . $father) : ('Guardian of ' . $student['full_name']);
    $defaultHash = null;
    $activeParentIds = [];

    foreach ($candidates as $item) {
        $find = $pdo->prepare("SELECT id FROM parent_accounts WHERE phone_key = ?");
        $find->execute([$item['key']]);
        $parentId = $find->fetchColumn();
        if (!$parentId) {
            if ($defaultHash === null) {
                $defaultHash = password_hash('123456', PASSWORD_DEFAULT);
            }
            $ins = $pdo->prepare("
                INSERT INTO parent_accounts (phone_key, display_phone, parent_name, passcode_hash, must_change_passcode, is_active)
                VALUES (?, ?, ?, ?, 1, 1)
            ");
            $ins->execute([$item['key'], $item['raw'], $parentLabel, $defaultHash]);
            $parentId = (int)$pdo->lastInsertId();
        } else {
            $parentId = (int)$parentId;
        }

        $activeParentIds[] = $parentId;
        $link = $pdo->prepare("
            INSERT INTO parent_student_links (parent_id, student_id, source_field)
            VALUES (?, ?, ?)
            ON DUPLICATE KEY UPDATE source_field = VALUES(source_field)
        ");
        $link->execute([$parentId, $studentId, $item['source']]);
    }

    $placeholders = implode(',', array_fill(0, count($activeParentIds), '?'));
    $del = $pdo->prepare("DELETE FROM parent_student_links WHERE student_id = ? AND parent_id NOT IN ($placeholders)");
    $del->execute(array_merge([$studentId], $activeParentIds));

    return count($activeParentIds);
}

function backfill_all_parent_accounts(PDO $pdo): array {
    $ids = $pdo->query("SELECT id FROM students")->fetchAll(PDO::FETCH_COLUMN);
    $synced = 0;
    foreach ($ids as $sid) {
        if (sync_student_parent_account($pdo, (int)$sid) > 0) {
            $synced++;
        }
    }
    $total = (int)$pdo->query("SELECT COUNT(*) FROM parent_accounts")->fetchColumn();
    return ['studentsSynced' => $synced, 'totalParents' => $total];
}

import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const backupsDir = path.resolve(process.cwd(), 'backups');
if (!fs.existsSync(backupsDir)) {
  fs.mkdirSync(backupsDir, { recursive: true });
}

export const db = new DatabaseSync(path.join(dataDir, 'scholargate.sqlite'));

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
`);

export function initializeDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS permissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS role_permissions (
      role_id INTEGER NOT NULL,
      permission_id INTEGER NOT NULL,
      PRIMARY KEY (role_id, permission_id),
      FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
      FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      staff_code TEXT UNIQUE,
      full_name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      phone TEXT DEFAULT '',
      designation TEXT DEFAULT 'Administrator',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'sub_admin', 'teacher')),
      whatsapp_permission INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      last_active_at TEXT NOT NULL DEFAULT (datetime('now')),
      ip_address TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      used_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS institute_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      institute_name TEXT NOT NULL DEFAULT 'ScholarGate Institute',
      logo_data_url TEXT DEFAULT NULL,
      logo_version INTEGER NOT NULL DEFAULT 1,
      address TEXT DEFAULT '',
      contact_number TEXT DEFAULT '',
      email TEXT DEFAULT '',
      website TEXT DEFAULT '',
      principal_name TEXT DEFAULT '',
      academic_session TEXT NOT NULL DEFAULT '2026-2027',
      working_days TEXT NOT NULL DEFAULT 'Monday,Tuesday,Wednesday,Thursday,Friday,Saturday',
      timezone TEXT NOT NULL DEFAULT 'Asia/Karachi',
      attendance_edit_hours INTEGER NOT NULL DEFAULT 24,
      session_timeout_minutes INTEGER NOT NULL DEFAULT 120,
      is_configured INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS academic_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS classes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      sort_order INTEGER NOT NULL DEFAULT 1,
      is_final_class INTEGER NOT NULL DEFAULT 0,
      subjects TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(class_id, name),
      FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS teacher_class_assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL,
      class_id INTEGER NOT NULL,
      section_id INTEGER DEFAULT NULL,
      academic_session_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(teacher_id, class_id, section_id, academic_session_id),
      FOREIGN KEY (teacher_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE,
      FOREIGN KEY (section_id) REFERENCES sections(id) ON DELETE CASCADE,
      FOREIGN KEY (academic_session_id) REFERENCES academic_sessions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_code TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      father_name TEXT NOT NULL DEFAULT '',
      class_id INTEGER NOT NULL,
      section_id INTEGER NOT NULL,
      roll_number TEXT NOT NULL,
      admission_number TEXT NOT NULL UNIQUE,
      dob TEXT DEFAULT '',
      gender TEXT DEFAULT 'Male',
      guardian_contact TEXT DEFAULT '',
      whatsapp_number TEXT DEFAULT '',
      address TEXT DEFAULT '',
      admission_date TEXT NOT NULL DEFAULT (date('now')),
      photo_data_url TEXT DEFAULT NULL,
      academic_session_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active', 'Inactive', 'Completed', 'Transferred')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (class_id) REFERENCES classes(id),
      FOREIGN KEY (section_id) REFERENCES sections(id),
      FOREIGN KEY (academic_session_id) REFERENCES academic_sessions(id)
    );

    CREATE INDEX IF NOT EXISTS idx_students_class_sec ON students(class_id, section_id, status);
    CREATE INDEX IF NOT EXISTS idx_students_session ON students(academic_session_id);

    CREATE TABLE IF NOT EXISTS student_class_enrollments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      class_id INTEGER NOT NULL,
      section_id INTEGER NOT NULL,
      academic_session_id INTEGER NOT NULL,
      roll_number TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Active',
      enrolled_at TEXT NOT NULL DEFAULT (datetime('now')),
      ended_at TEXT DEFAULT NULL,
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
      FOREIGN KEY (class_id) REFERENCES classes(id),
      FOREIGN KEY (section_id) REFERENCES sections(id),
      FOREIGN KEY (academic_session_id) REFERENCES academic_sessions(id)
    );

    CREATE TABLE IF NOT EXISTS student_progression_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      previous_class_id INTEGER NOT NULL,
      previous_section_id INTEGER NOT NULL,
      new_class_id INTEGER DEFAULT NULL,
      new_section_id INTEGER DEFAULT NULL,
      academic_session_id INTEGER NOT NULL,
      promotion_date TEXT NOT NULL DEFAULT (date('now')),
      promotion_type TEXT NOT NULL CHECK(promotion_type IN ('Whole Class', 'Selected Students', 'Individual', 'Automatic Next Class', 'Final Class Completion')),
      outcome_status TEXT NOT NULL CHECK(outcome_status IN ('Promoted', 'Completed', 'Transferred', 'Reactivated', 'Deactivated')),
      performed_by INTEGER NOT NULL,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
      FOREIGN KEY (previous_class_id) REFERENCES classes(id),
      FOREIGN KEY (previous_section_id) REFERENCES sections(id),
      FOREIGN KEY (new_class_id) REFERENCES classes(id),
      FOREIGN KEY (new_section_id) REFERENCES sections(id),
      FOREIGN KEY (academic_session_id) REFERENCES academic_sessions(id),
      FOREIGN KEY (performed_by) REFERENCES users(id)
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_progression
      ON student_progression_history(student_id, previous_class_id, IFNULL(new_class_id, 0), academic_session_id, outcome_status, promotion_date);

    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      class_id INTEGER NOT NULL,
      section_id INTEGER NOT NULL,
      academic_session_id INTEGER NOT NULL,
      attendance_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'No Mark' CHECK(status IN ('Present', 'Absent', 'Leave', 'No Mark')),
      marked_by INTEGER NOT NULL,
      is_finalized INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(student_id, academic_session_id, attendance_date),
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
      FOREIGN KEY (class_id) REFERENCES classes(id),
      FOREIGN KEY (section_id) REFERENCES sections(id),
      FOREIGN KEY (academic_session_id) REFERENCES academic_sessions(id),
      FOREIGN KEY (marked_by) REFERENCES users(id)
    );

    CREATE INDEX IF NOT EXISTS idx_attendance_lookup ON attendance(attendance_date, class_id, section_id, academic_session_id);

    CREATE TABLE IF NOT EXISTS attendance_audit_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      attendance_id INTEGER NOT NULL,
      student_id INTEGER NOT NULL,
      attendance_date TEXT NOT NULL,
      previous_status TEXT NOT NULL,
      new_status TEXT NOT NULL,
      changed_by INTEGER NOT NULL,
      changed_at TEXT NOT NULL DEFAULT (datetime('now')),
      reason TEXT NOT NULL DEFAULT '',
      FOREIGN KEY (attendance_id) REFERENCES attendance(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
      FOREIGN KEY (changed_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS off_days (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      off_type TEXT NOT NULL CHECK(off_type IN ('Weekly Holiday', 'Public Holiday', 'Institute Holiday', 'Special Off Day')),
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      weekdays TEXT DEFAULT '',
      description TEXT DEFAULT '',
      created_by INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (created_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS whatsapp_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      body TEXT NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0,
      created_by INTEGER DEFAULT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS system_activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER DEFAULT NULL,
      action TEXT NOT NULL,
      entity_type TEXT DEFAULT '',
      entity_id TEXT DEFAULT '',
      details TEXT DEFAULT '',
      ip_address TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS parent_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      phone_key TEXT NOT NULL UNIQUE,
      display_phone TEXT NOT NULL,
      parent_name TEXT NOT NULL DEFAULT 'Parent / Guardian',
      passcode_hash TEXT NOT NULL,
      must_change_passcode INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT DEFAULT NULL,
      last_login_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS parent_student_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      parent_id INTEGER NOT NULL,
      student_id INTEGER NOT NULL,
      source_field TEXT NOT NULL DEFAULT 'whatsapp',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(parent_id, student_id),
      FOREIGN KEY (parent_id) REFERENCES parent_accounts(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_parent_links_parent ON parent_student_links(parent_id);
    CREATE INDEX IF NOT EXISTS idx_parent_links_student ON parent_student_links(student_id);

    CREATE TABLE IF NOT EXISTS parent_sessions (
      token_hash TEXT PRIMARY KEY,
      parent_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      last_active_at TEXT NOT NULL DEFAULT (datetime('now')),
      ip_address TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (parent_id) REFERENCES parent_accounts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS staff_attendance_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      work_date TEXT NOT NULL,
      check_in_time TEXT DEFAULT NULL,
      check_out_time TEXT DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'Present' CHECK(status IN ('Present', 'Late', 'Half Day', 'Leave', 'Absent')),
      notes TEXT DEFAULT '',
      marked_by INTEGER DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, work_date),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (marked_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_staff_att_date ON staff_attendance_logs(work_date, user_id);
  `);

  // Seed roles and permissions
  const insertRole = db.prepare(`INSERT OR IGNORE INTO roles (name, label) VALUES (?, ?)`);
  insertRole.run('admin', 'Administrator');
  insertRole.run('sub_admin', 'Additional Administrator');
  insertRole.run('teacher', 'Teacher / Staff');

  const perms: [string, string][] = [
    ['manage_institute', 'Configure institute settings and branding'],
    ['manage_users', 'Create and manage administrators and teachers'],
    ['manage_students', 'Add, edit, import, and manage student lifecycle'],
    ['manage_classes', 'Create classes, sections, sessions, and teacher assignments'],
    ['manage_promotions', 'Promote classes and complete graduating students'],
    ['mark_attendance', 'Record daily attendance'],
    ['edit_attendance', 'Modify attendance records within permitted window'],
    ['manage_offdays', 'Configure holidays and off days'],
    ['view_reports', 'View and export attendance reports'],
    ['send_whatsapp', 'Access pre-filled WhatsApp parent notifications'],
    ['manage_backups', 'Create encrypted backups and export cPanel package'],
  ];
  const insertPerm = db.prepare(`INSERT OR IGNORE INTO permissions (code, description) VALUES (?, ?)`);
  for (const [code, desc] of perms) {
    insertPerm.run(code, desc);
  }

  // Seed default institute settings row if missing
  db.prepare(`INSERT OR IGNORE INTO institute_settings (id, institute_name) VALUES (1, 'ScholarGate Institute')`).run();

  // Seed default academic session if empty
  const sessionCount = db.prepare(`SELECT COUNT(*) AS cnt FROM academic_sessions`).get() as { cnt: number };
  if (sessionCount.cnt === 0) {
    db.prepare(`INSERT INTO academic_sessions (name, start_date, end_date, is_active) VALUES (?, ?, ?, 1)`).run(
      '2026-2027',
      '2026-04-01',
      '2027-03-31'
    );
  }

  // Seed default WhatsApp template from specification
  const tplCount = db.prepare(`SELECT COUNT(*) AS cnt FROM whatsapp_templates`).get() as { cnt: number };
  if (tplCount.cnt === 0) {
    db.prepare(`INSERT INTO whatsapp_templates (name, body, is_default) VALUES (?, ?, 1)`).run(
      'Daily Attendance Notice',
      `Dear Parent/Guardian,\n\nThis is to inform you that [Student Name], Roll No. [Roll Number], of [Class] was marked [Attendance Status] on [Date].\n\nRegards,\n[Institute Name]`
    );
    db.prepare(`INSERT INTO whatsapp_templates (name, body, is_default) VALUES (?, ?, 0)`).run(
      'Absence Follow-Up',
      `Dear [Father Name],\n\nYour ward [Student Name] (Roll No. [Roll Number], [Class]) was marked [Attendance Status] on [Date]. Please contact [Contact Number] for any leave update.\n\nRegards,\n[Institute Name]`
    );
  }
}

export function logActivity(
  userId: number | null,
  action: string,
  entityType = '',
  entityId = '',
  details = '',
  ipAddress = ''
): void {
  db.prepare(
    `INSERT INTO system_activity_logs (user_id, action, entity_type, entity_id, details, ip_address) VALUES (?, ?, ?, ?, ?, ?)`
  ).run(userId, action, entityType, entityId, details, ipAddress);
}

initializeDatabase();

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import JSZip from 'jszip';
import { db, logActivity } from './db.ts';
import {
  type AuthedRequest,
  backfillAllParentAccounts,
  createParentSession,
  createSession,
  DEFAULT_PARENT_PASSCODE,
  hashPassword,
  hashToken,
  isAdminRole,
  normalizePhoneKey,
  type ParentAuthedRequest,
  requireAdmin,
  requireAuth,
  requireParentAuth,
  syncStudentParentAccount,
  teacherHasClassAccess,
  verifyPassword,
} from './auth.ts';

const MAX_IMAGE_DATA_URL_LEN = 2_800_000; // ~2MB binary image

function validateSafeImageDataUrl(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length > MAX_IMAGE_DATA_URL_LEN) {
    throw new Error('Image exceeds maximum 2MB size limit');
  }
  const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(trimmed);
  if (!match) {
    throw new Error('Only PNG, JPG, and WEBP image uploads are permitted');
  }
  return trimmed;
}

function getWeekdayName(dateStr: string, timezone = 'Asia/Karachi'): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: timezone }).format(dt);
}

function getTodayInTimezone(timezone = 'Asia/Karachi'): string {
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return fmt.format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function getCurrentTimeInTimezone(timezone = 'Asia/Karachi'): string {
  try {
    const fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    return fmt.format(new Date());
  } catch {
    return new Date().toISOString().slice(11, 19);
  }
}

export function getOffDayStatus(dateStr: string): { isOffDay: boolean; reason: string; offDayId: number | null } {
  const settings = db.prepare(`SELECT working_days, timezone FROM institute_settings WHERE id = 1`).get() as
    | { working_days: string; timezone: string }
    | undefined;
  const timezone = settings?.timezone || 'Asia/Karachi';
  const workingDays = (settings?.working_days || 'Monday,Tuesday,Wednesday,Thursday,Friday,Saturday')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const weekday = getWeekdayName(dateStr, timezone);

  // Explicit off day range or holiday
  const explicit = db
    .prepare(
      `SELECT id, title, off_type, weekdays
       FROM off_days
       WHERE (off_type != 'Weekly Holiday' AND start_date <= ? AND end_date >= ?)
          OR (off_type = 'Weekly Holiday' AND weekdays LIKE ?)`
    )
    .get(dateStr, dateStr, `%${weekday}%`) as
    | { id: number; title: string; off_type: string; weekdays: string }
    | undefined;

  if (explicit) {
    return { isOffDay: true, reason: `${explicit.title} (${explicit.off_type})`, offDayId: explicit.id };
  }

  if (!workingDays.includes(weekday)) {
    return { isOffDay: true, reason: `Non-working day (${weekday})`, offDayId: null };
  }

  return { isOffDay: false, reason: '', offDayId: null };
}

function buildDateRange(startDate: string, endDate: string): string[] {
  const result: string[] = [];
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return result;
  const cursor = new Date(start);
  let safety = 0;
  while (cursor <= end && safety < 370) {
    result.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    safety++;
  }
  return result;
}

function addFilesToZip(zip: JSZip, dirPath: string, zipFolderPath = ''): void {
  if (!fs.existsSync(dirPath)) return;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    const relPath = zipFolderPath ? `${zipFolderPath}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      addFilesToZip(zip, fullPath, relPath);
    } else if (entry.isFile()) {
      zip.file(relPath, fs.readFileSync(fullPath));
    }
  }
}

export function createAutomatedBackupSnapshot(label = 'auto'): string {
  const backupsDir = path.resolve(process.cwd(), 'backups');
  if (!fs.existsSync(backupsDir)) {
    fs.mkdirSync(backupsDir, { recursive: true });
  }
  const tables = [
    'institute_settings',
    'academic_sessions',
    'classes',
    'sections',
    'users',
    'teacher_class_assignments',
    'students',
    'student_class_enrollments',
    'student_progression_history',
    'attendance',
    'attendance_audit_history',
    'off_days',
    'whatsapp_templates',
    'parent_accounts',
    'parent_student_links',
    'staff_attendance_logs',
  ];
  const snapshot: Record<string, unknown> = {
    generated_at: new Date().toISOString(),
    version: '1.0',
    tables: {},
  };
  const tableData: Record<string, unknown[]> = {};
  for (const tbl of tables) {
    tableData[tbl] = db.prepare(`SELECT * FROM ${tbl}`).all();
  }
  snapshot.tables = tableData;

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `backup-${label}-${stamp}.json`;
  const targetPath = path.join(backupsDir, filename);
  fs.writeFileSync(targetPath, JSON.stringify(snapshot, null, 2), 'utf8');

  // Keep only latest 10 backup files
  const files = fs
    .readdirSync(backupsDir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .reverse();
  for (const old of files.slice(10)) {
    try {
      fs.unlinkSync(path.join(backupsDir, old));
    } catch {
      // ignore cleanup error
    }
  }
  return filename;
}

export function registerApiRoutes(app: express.Application): void {
  const router = express.Router();
  try {
    backfillAllParentAccounts();
  } catch {
    // ignore startup backfill errors if schema is busy
  }

  // ==================== PUBLIC / BRANDING / PWA ====================

  router.get('/public/branding', (_req, res) => {
    const settings = db
      .prepare(
        `SELECT institute_name, logo_data_url, logo_version, address, contact_number, email, website, principal_name, academic_session, working_days, timezone, is_configured
         FROM institute_settings WHERE id = 1`
      )
      .get() as Record<string, unknown>;
    const adminRow = db.prepare(`SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin'`).get() as { cnt: number };
    res.json({
      branding: settings,
      needsInitialAdmin: adminRow.cnt === 0,
    });
  });

  router.get('/public/logo.png', (_req, res) => {
    const settings = db.prepare(`SELECT logo_data_url FROM institute_settings WHERE id = 1`).get() as
      | { logo_data_url: string | null }
      | undefined;
    if (settings?.logo_data_url) {
      const match = /^data:image\/([a-zA-Z0-9]+);base64,(.+)$/.exec(settings.logo_data_url);
      if (match) {
        const mime = match[1] === 'jpg' ? 'jpeg' : match[1];
        res.setHeader('Content-Type', `image/${mime}`);
        res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        res.send(Buffer.from(match[2], 'base64'));
        return;
      }
    }
    const fallbackPath = path.resolve(process.cwd(), 'public', 'pwa-512x512.png');
    res.setHeader('Content-Type', 'image/png');
    res.sendFile(fallbackPath);
  });

  // Dynamic manifest reflecting uploaded institute name and logo
  app.get('/manifest.webmanifest', (_req, res) => {
    const settings = db.prepare(`SELECT institute_name, logo_data_url, logo_version FROM institute_settings WHERE id = 1`).get() as
      | { institute_name: string; logo_data_url: string | null; logo_version: number }
      | undefined;
    const name = settings?.institute_name || 'ScholarGate Attendance';
    const shortName = name.length > 12 ? name.slice(0, 12).trim() : name;
    const ver = settings?.logo_version || 1;
    const hasCustomLogo = Boolean(settings?.logo_data_url);

    res.setHeader('Content-Type', 'application/manifest+json');
    res.json({
      id: '/',
      name,
      short_name: shortName,
      description: `${name} — Institute Attendance Management System`,
      theme_color: '#0F172A',
      background_color: '#F8FAFC',
      display: 'standalone',
      start_url: '/',
      scope: '/',
      icons: hasCustomLogo
        ? [
            { src: `/api/public/logo.png?v=${ver}`, sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: `/api/public/logo.png?v=${ver}`, sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: `/pwa-maskable-512x512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ]
        : [
            { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
    });
  });

  // ==================== AUTHENTICATION ====================

  router.post('/auth/bootstrap-admin', (req, res) => {
    const existing = db.prepare(`SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin'`).get() as { cnt: number };
    if (existing.cnt > 0) {
      res.status(403).json({ error: 'Initial administrator has already been created.' });
      return;
    }
    const { full_name, username, email, password, phone } = req.body as Record<string, string>;
    if (!full_name?.trim() || !username?.trim() || !email?.trim() || !password || password.length < 8) {
      res.status(400).json({ error: 'Full name, username, email, and an 8+ character password are required.' });
      return;
    }

    const cleanUser = username.trim().toLowerCase();
    const cleanEmail = email.trim().toLowerCase();
    const passwordHash = hashPassword(password);

    const result = db
      .prepare(
        `INSERT INTO users (staff_code, full_name, username, email, phone, designation, password_hash, role, whatsapp_permission, is_active)
         VALUES ('ADM-001', ?, ?, ?, ?, 'Principal / Main Administrator', ?, 'admin', 1, 1)`
      )
      .run(full_name.trim(), cleanUser, cleanEmail, (phone || '').trim(), passwordHash);

    const userId = Number(result.lastInsertRowid);
    const token = createSession(userId, req.ip || '');
    logActivity(userId, 'BOOTSTRAP_ADMIN', 'user', String(userId), 'Created initial administrator account', req.ip || '');

    const user = db
      .prepare(`SELECT id, staff_code, full_name, username, email, phone, designation, role, whatsapp_permission, is_active FROM users WHERE id = ?`)
      .get(userId);
    res.status(201).json({ token, user });
  });

  router.post('/auth/login', (req, res) => {
    const { identifier, password } = req.body as { identifier?: string; password?: string };
    if (!identifier?.trim() || !password) {
      res.status(400).json({ error: 'Username/email and password are required.' });
      return;
    }
    const lookup = identifier.trim().toLowerCase();
    const user = db
      .prepare(
        `SELECT id, staff_code, full_name, username, email, phone, designation, password_hash, role, whatsapp_permission, is_active, failed_attempts, locked_until
         FROM users WHERE LOWER(username) = ? OR LOWER(email) = ?`
      )
      .get(lookup, lookup) as
      | (Record<string, unknown> & {
          id: number;
          password_hash: string;
          is_active: number;
          failed_attempts: number;
          locked_until: string | null;
        })
      | undefined;

    if (!user) {
      res.status(401).json({ error: 'Invalid username/email or password.' });
      return;
    }

    if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
      const minsLeft = Math.ceil((new Date(user.locked_until).getTime() - Date.now()) / 60000);
      res.status(429).json({
        error: `Too many failed login attempts. Account locked for ${minsLeft} minute(s).`,
      });
      return;
    }

    if (user.is_active !== 1) {
      res.status(403).json({ error: 'This account is inactive. Please contact your administrator.' });
      return;
    }

    if (!verifyPassword(password, user.password_hash)) {
      const attempts = (user.failed_attempts || 0) + 1;
      let lockedUntil: string | null = null;
      if (attempts >= 5) {
        lockedUntil = new Date(Date.now() + 15 * 60 * 1000).toISOString();
      }
      db.prepare(`UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?`).run(
        attempts,
        lockedUntil,
        user.id
      );
      logActivity(user.id, 'LOGIN_FAILED', 'user', String(user.id), `Failed attempt #${attempts}`, req.ip || '');
      res.status(401).json({
        error: lockedUntil
          ? 'Too many failed attempts. Account temporarily locked for 15 minutes.'
          : `Invalid credentials (${5 - attempts} attempt(s) remaining before temporary lock).`,
      });
      return;
    }

    // Reset lockout and regenerate fresh session token
    db.prepare(`UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?`).run(user.id);
    const token = createSession(user.id, req.ip || '');
    logActivity(user.id, 'LOGIN_SUCCESS', 'user', String(user.id), 'Signed in', req.ip || '');

    const safeUser = {
      id: user.id,
      staff_code: user.staff_code,
      full_name: user.full_name,
      username: user.username,
      email: user.email,
      phone: user.phone,
      designation: user.designation,
      role: user.role,
      whatsapp_permission: user.whatsapp_permission,
      is_active: user.is_active,
    };
    res.json({ token, user: safeUser });
  });

  router.post('/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    if (req.sessionTokenHash) {
      db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(req.sessionTokenHash);
    }
    if (req.user) {
      logActivity(req.user.id, 'LOGOUT', 'user', String(req.user.id), 'Signed out', req.ip || '');
    }
    res.json({ ok: true });
  });

  router.get('/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const assignments = db
      .prepare(
        `SELECT tca.id, tca.class_id, c.name AS class_name, tca.section_id, s.name AS section_name, tca.academic_session_id, ses.name AS session_name
         FROM teacher_class_assignments tca
         JOIN classes c ON c.id = tca.class_id
         LEFT JOIN sections s ON s.id = tca.section_id
         JOIN academic_sessions ses ON ses.id = tca.academic_session_id
         WHERE tca.teacher_id = ?`
      )
      .all(req.user!.id);
    res.json({ user: req.user, assignments });
  });

  router.post('/auth/forgot-password', (req, res) => {
    const { email } = req.body as { email?: string };
    if (!email?.trim()) {
      res.status(400).json({ error: 'Email address is required.' });
      return;
    }
    const user = db.prepare(`SELECT id, email, full_name FROM users WHERE LOWER(email) = ?`).get(email.trim().toLowerCase()) as
      | { id: number; email: string; full_name: string }
      | undefined;

    if (!user) {
      // Return generic success to avoid account enumeration, without leaking token
      res.json({
        ok: true,
        message: 'If that email exists in our records, a password reset token has been generated.',
      });
      return;
    }

    const rawCode = crypto.randomBytes(4).toString('hex').toUpperCase();
    const tokenHash = hashToken(rawCode);
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    db.prepare(`INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)`).run(
      user.id,
      tokenHash,
      expiresAt
    );
    logActivity(user.id, 'PASSWORD_RESET_REQUESTED', 'user', String(user.id), 'Generated password reset code', req.ip || '');

    // In cPanel PHP, this token is emailed via SMTP/mail(). In local preview without SMTP, return the verification notice cleanly.
    res.json({
      ok: true,
      message: 'A 30-minute reset code has been generated. For preview testing without SMTP, use the verification code below.',
      previewResetCode: rawCode,
    });
  });

  router.post('/auth/reset-password', (req, res) => {
    const { email, code, newPassword } = req.body as { email?: string; code?: string; newPassword?: string };
    if (!email?.trim() || !code?.trim() || !newPassword || newPassword.length < 8) {
      res.status(400).json({ error: 'Email, reset code, and a new password (8+ characters) are required.' });
      return;
    }
    const user = db.prepare(`SELECT id FROM users WHERE LOWER(email) = ?`).get(email.trim().toLowerCase()) as
      | { id: number }
      | undefined;
    if (!user) {
      res.status(400).json({ error: 'Invalid reset code or email.' });
      return;
    }
    const tokenHash = hashToken(code.trim().toUpperCase());
    const tokenRow = db
      .prepare(
        `SELECT id, expires_at, used_at FROM password_reset_tokens WHERE user_id = ? AND token_hash = ? ORDER BY id DESC LIMIT 1`
      )
      .get(user.id, tokenHash) as { id: number; expires_at: string; used_at: string | null } | undefined;

    if (!tokenRow || tokenRow.used_at || new Date(tokenRow.expires_at).getTime() < Date.now()) {
      res.status(400).json({ error: 'Reset code is invalid or has expired.' });
      return;
    }

    const newHash = hashPassword(newPassword);
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(`UPDATE users SET password_hash = ?, failed_attempts = 0, locked_until = NULL, updated_at = datetime('now') WHERE id = ?`).run(
        newHash,
        user.id
      );
      db.prepare(`UPDATE password_reset_tokens SET used_at = datetime('now') WHERE id = ?`).run(tokenRow.id);
      db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(user.id);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    logActivity(user.id, 'PASSWORD_RESET_COMPLETED', 'user', String(user.id), 'Password updated via reset token', req.ip || '');
    res.json({ ok: true, message: 'Password updated successfully. You may now sign in.' });
  });

  // ==================== INSTITUTE SETTINGS ====================

  router.get('/institute', requireAuth, (_req, res) => {
    const settings = db.prepare(`SELECT * FROM institute_settings WHERE id = 1`).get();
    res.json({ settings });
  });

  router.put('/institute', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const body = req.body as Record<string, unknown>;
    const current = db.prepare(`SELECT logo_data_url, logo_version FROM institute_settings WHERE id = 1`).get() as {
      logo_data_url: string | null;
      logo_version: number;
    };

    let nextLogo = current.logo_data_url;
    let nextLogoVer = current.logo_version || 1;
    if (body.logo_data_url !== undefined) {
      try {
        const validated = validateSafeImageDataUrl(body.logo_data_url);
        if (validated !== current.logo_data_url) {
          nextLogo = validated;
          nextLogoVer += 1;
        }
      } catch (e) {
        res.status(400).json({ error: (e as Error).message });
        return;
      }
    }

    const instituteName = String(body.institute_name || '').trim();
    if (!instituteName) {
      res.status(400).json({ error: 'Institute name is required.' });
      return;
    }

    const timezone = String(body.timezone || 'Asia/Karachi').trim() || 'Asia/Karachi';
    const academicSession = String(body.academic_session || '2026-2027').trim();
    const workingDays = Array.isArray(body.working_days)
      ? body.working_days.join(',')
      : String(body.working_days || 'Monday,Tuesday,Wednesday,Thursday,Friday,Saturday');

    db.prepare(
      `UPDATE institute_settings
       SET institute_name = ?, logo_data_url = ?, logo_version = ?, address = ?, contact_number = ?, email = ?, website = ?, principal_name = ?, academic_session = ?, working_days = ?, timezone = ?, attendance_edit_hours = ?, session_timeout_minutes = ?, is_configured = 1, updated_at = datetime('now')
       WHERE id = 1`
    ).run(
      instituteName,
      nextLogo,
      nextLogoVer,
      String(body.address || '').trim(),
      String(body.contact_number || '').trim(),
      String(body.email || '').trim(),
      String(body.website || '').trim(),
      String(body.principal_name || '').trim(),
      academicSession,
      workingDays,
      timezone,
      Math.max(1, Math.min(720, Number(body.attendance_edit_hours || 24))),
      Math.max(15, Math.min(1440, Number(body.session_timeout_minutes || 120)))
    );

    // Ensure the configured academic session exists and is marked active if requested
    if (academicSession) {
      const exists = db.prepare(`SELECT id FROM academic_sessions WHERE name = ?`).get(academicSession);
      if (!exists) {
        db.prepare(`INSERT INTO academic_sessions (name, start_date, end_date, is_active) VALUES (?, date('now'), date('now', '+1 year'), 0)`).run(
          academicSession
        );
      }
    }

    // Optionally seed starter classes if admin requested quick initialization during first setup
    if (body.initializeStandardClasses === true) {
      const clsCount = db.prepare(`SELECT COUNT(*) AS cnt FROM classes`).get() as { cnt: number };
      if (clsCount.cnt === 0) {
        const starterClasses = [
          'Nursery',
          'KG',
          'Prep',
          'Grade 1',
          'Grade 2',
          'Grade 3',
          'Grade 4',
          'Grade 5',
          'Grade 6',
          'Grade 7',
          'Grade 8',
          'Grade 9',
          'Grade 10',
        ];
        starterClasses.forEach((clsName, index) => {
          const isFinal = index === starterClasses.length - 1 ? 1 : 0;
          const r = db
            .prepare(`INSERT INTO classes (name, sort_order, is_final_class, subjects) VALUES (?, ?, ?, ?)`)
            .run(clsName, index + 1, isFinal, 'English, Mathematics, Science, Computer Studies');
          const cid = Number(r.lastInsertRowid);
          db.prepare(`INSERT INTO sections (class_id, name) VALUES (?, 'A')`).run(cid);
          db.prepare(`INSERT INTO sections (class_id, name) VALUES (?, 'B')`).run(cid);
        });
      }
    }

    logActivity(req.user!.id, 'UPDATE_INSTITUTE_SETTINGS', 'institute', '1', `Updated institute settings (${instituteName})`, req.ip || '');
    const updated = db.prepare(`SELECT * FROM institute_settings WHERE id = 1`).get();
    res.json({ settings: updated });
  });

  // ==================== ACADEMIC SESSIONS, CLASSES, SECTIONS & TEACHER ASSIGNMENTS ====================

  router.get('/academic/overview', requireAuth, (req: AuthedRequest, res) => {
    const sessions = db.prepare(`SELECT * FROM academic_sessions ORDER BY is_active DESC, id DESC`).all();
    let classes: Record<string, unknown>[];

    if (isAdminRole(req.user!)) {
      classes = db.prepare(`SELECT * FROM classes ORDER BY sort_order ASC, id ASC`).all() as Record<string, unknown>[];
    } else {
      classes = db
        .prepare(
          `SELECT DISTINCT c.*
           FROM classes c
           JOIN teacher_class_assignments tca ON tca.class_id = c.id
           WHERE tca.teacher_id = ?
           ORDER BY c.sort_order ASC, c.id ASC`
        )
        .all(req.user!.id) as Record<string, unknown>[];
    }

    const sections = db.prepare(`SELECT * FROM sections ORDER BY class_id ASC, name ASC`).all();
    const assignments = isAdminRole(req.user!)
      ? db
          .prepare(
            `SELECT tca.*, u.full_name AS teacher_name, u.username AS teacher_username, c.name AS class_name, s.name AS section_name, ses.name AS session_name
             FROM teacher_class_assignments tca
             JOIN users u ON u.id = tca.teacher_id
             JOIN classes c ON c.id = tca.class_id
             LEFT JOIN sections s ON s.id = tca.section_id
             JOIN academic_sessions ses ON ses.id = tca.academic_session_id
             ORDER BY c.sort_order ASC, u.full_name ASC`
          )
          .all()
      : db
          .prepare(
            `SELECT tca.*, u.full_name AS teacher_name, u.username AS teacher_username, c.name AS class_name, s.name AS section_name, ses.name AS session_name
             FROM teacher_class_assignments tca
             JOIN users u ON u.id = tca.teacher_id
             JOIN classes c ON c.id = tca.class_id
             LEFT JOIN sections s ON s.id = tca.section_id
             JOIN academic_sessions ses ON ses.id = tca.academic_session_id
             WHERE tca.teacher_id = ?
             ORDER BY c.sort_order ASC`
          )
          .all(req.user!.id);

    res.json({ sessions, classes, sections, assignments });
  });

  router.post('/academic/sessions', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { name, start_date, end_date, is_active } = req.body as Record<string, unknown>;
    if (!String(name || '').trim() || !start_date || !end_date) {
      res.status(400).json({ error: 'Session name, start date, and end date are required.' });
      return;
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      if (is_active) {
        db.prepare(`UPDATE academic_sessions SET is_active = 0`).run();
      }
      const r = db
        .prepare(`INSERT INTO academic_sessions (name, start_date, end_date, is_active) VALUES (?, ?, ?, ?)`)
        .run(String(name).trim(), String(start_date), String(end_date), is_active ? 1 : 0);
      if (is_active) {
        db.prepare(`UPDATE institute_settings SET academic_session = ? WHERE id = 1`).run(String(name).trim());
      }
      db.exec('COMMIT');
      logActivity(req.user!.id, 'CREATE_SESSION', 'academic_session', String(r.lastInsertRowid), String(name), req.ip || '');
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.patch('/academic/sessions/:id/activate', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const ses = db.prepare(`SELECT id, name FROM academic_sessions WHERE id = ?`).get(id) as { id: number; name: string } | undefined;
    if (!ses) {
      res.status(404).json({ error: 'Academic session not found.' });
      return;
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(`UPDATE academic_sessions SET is_active = 0`).run();
      db.prepare(`UPDATE academic_sessions SET is_active = 1 WHERE id = ?`).run(id);
      db.prepare(`UPDATE institute_settings SET academic_session = ? WHERE id = 1`).run(ses.name);
      db.exec('COMMIT');
      logActivity(req.user!.id, 'ACTIVATE_SESSION', 'academic_session', String(id), ses.name, req.ip || '');
      res.json({ ok: true });
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  });

  router.post('/academic/classes', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { name, sort_order, is_final_class, subjects, initial_sections } = req.body as Record<string, unknown>;
    if (!String(name || '').trim()) {
      res.status(400).json({ error: 'Class name is required.' });
      return;
    }
    const maxOrder = db.prepare(`SELECT COALESCE(MAX(sort_order), 0) AS m FROM classes`).get() as { m: number };
    const orderVal = Number(sort_order) > 0 ? Number(sort_order) : maxOrder.m + 1;

    db.exec('BEGIN IMMEDIATE');
    try {
      if (is_final_class) {
        db.prepare(`UPDATE classes SET is_final_class = 0`).run();
      }
      const r = db
        .prepare(`INSERT INTO classes (name, sort_order, is_final_class, subjects) VALUES (?, ?, ?, ?)`)
        .run(String(name).trim(), orderVal, is_final_class ? 1 : 0, String(subjects || '').trim());
      const classId = Number(r.lastInsertRowid);
      const secNames = Array.isArray(initial_sections) && initial_sections.length > 0 ? initial_sections : ['A'];
      for (const sec of secNames) {
        if (String(sec).trim()) {
          db.prepare(`INSERT OR IGNORE INTO sections (class_id, name) VALUES (?, ?)`).run(classId, String(sec).trim());
        }
      }
      db.exec('COMMIT');
      logActivity(req.user!.id, 'CREATE_CLASS', 'class', String(classId), String(name), req.ip || '');
      res.status(201).json({ id: classId });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.put('/academic/classes/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { name, sort_order, is_final_class, subjects } = req.body as Record<string, unknown>;
    if (!String(name || '').trim()) {
      res.status(400).json({ error: 'Class name is required.' });
      return;
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      if (is_final_class) {
        db.prepare(`UPDATE classes SET is_final_class = 0 WHERE id != ?`).run(id);
      }
      db.prepare(`UPDATE classes SET name = ?, sort_order = ?, is_final_class = ?, subjects = ? WHERE id = ?`).run(
        String(name).trim(),
        Number(sort_order || 1),
        is_final_class ? 1 : 0,
        String(subjects || '').trim(),
        id
      );
      db.exec('COMMIT');
      logActivity(req.user!.id, 'UPDATE_CLASS', 'class', String(id), String(name), req.ip || '');
      res.json({ ok: true });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.delete('/academic/classes/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const stuCount = db.prepare(`SELECT COUNT(*) AS cnt FROM students WHERE class_id = ?`).get(id) as { cnt: number };
    const attCount = db.prepare(`SELECT COUNT(*) AS cnt FROM attendance WHERE class_id = ?`).get(id) as { cnt: number };
    if (stuCount.cnt > 0 || attCount.cnt > 0) {
      res.status(400).json({ error: 'Cannot delete a class that has students or historical attendance records.' });
      return;
    }
    db.prepare(`DELETE FROM classes WHERE id = ?`).run(id);
    logActivity(req.user!.id, 'DELETE_CLASS', 'class', String(id), 'Deleted empty class', req.ip || '');
    res.json({ ok: true });
  });

  router.post('/academic/sections', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { class_id, name } = req.body as { class_id?: number; name?: string };
    if (!class_id || !name?.trim()) {
      res.status(400).json({ error: 'Class and section name are required.' });
      return;
    }
    try {
      const r = db.prepare(`INSERT INTO sections (class_id, name) VALUES (?, ?)`).run(Number(class_id), name.trim());
      logActivity(req.user!.id, 'CREATE_SECTION', 'section', String(r.lastInsertRowid), name.trim(), req.ip || '');
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.delete('/academic/sections/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const stuCount = db.prepare(`SELECT COUNT(*) AS cnt FROM students WHERE section_id = ?`).get(id) as { cnt: number };
    const attCount = db.prepare(`SELECT COUNT(*) AS cnt FROM attendance WHERE section_id = ?`).get(id) as { cnt: number };
    if (stuCount.cnt > 0 || attCount.cnt > 0) {
      res.status(400).json({ error: 'Cannot delete section with enrolled students or attendance history.' });
      return;
    }
    db.prepare(`DELETE FROM sections WHERE id = ?`).run(id);
    res.json({ ok: true });
  });

  router.post('/academic/assignments', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { teacher_id, class_id, section_id, academic_session_id } = req.body as Record<string, unknown>;
    if (!teacher_id || !class_id || !academic_session_id) {
      res.status(400).json({ error: 'Teacher, class, and academic session are required.' });
      return;
    }
    try {
      const r = db
        .prepare(
          `INSERT INTO teacher_class_assignments (teacher_id, class_id, section_id, academic_session_id)
           VALUES (?, ?, ?, ?)`
        )
        .run(Number(teacher_id), Number(class_id), section_id ? Number(section_id) : null, Number(academic_session_id));
      logActivity(
        req.user!.id,
        'ASSIGN_TEACHER_CLASS',
        'assignment',
        String(r.lastInsertRowid),
        `Teacher ${teacher_id} -> Class ${class_id}`,
        req.ip || ''
      );
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      res.status(400).json({ error: 'This teacher-class assignment already exists or is invalid: ' + (err as Error).message });
    }
  });

  router.delete('/academic/assignments/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    db.prepare(`DELETE FROM teacher_class_assignments WHERE id = ?`).run(id);
    logActivity(req.user!.id, 'REMOVE_TEACHER_ASSIGNMENT', 'assignment', String(id), 'Removed teacher assignment', req.ip || '');
    res.json({ ok: true });
  });

  // ==================== TEACHER & STAFF MANAGEMENT ====================

  router.get('/staff', requireAuth, requireAdmin, (_req, res) => {
    const staff = db
      .prepare(
        `SELECT id, staff_code, full_name, username, email, phone, designation, role, whatsapp_permission, is_active, failed_attempts, locked_until, created_at
         FROM users ORDER BY role ASC, full_name ASC`
      )
      .all();
    res.json({ staff });
  });

  router.post('/staff', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const body = req.body as Record<string, unknown>;
    const fullName = String(body.full_name || '').trim();
    const username = String(body.username || '').trim().toLowerCase();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const role = String(body.role || 'teacher');

    if (!fullName || !username || !email || password.length < 8) {
      res.status(400).json({ error: 'Full name, username, email, and password (8+ chars) are required.' });
      return;
    }
    if (!['admin', 'sub_admin', 'teacher'].includes(role)) {
      res.status(400).json({ error: 'Invalid role selected.' });
      return;
    }
    // Only main admin can create another main admin; sub_admins can create sub_admins or teachers
    if (role === 'admin' && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'Only the main administrator can create primary administrator accounts.' });
      return;
    }

    const staffCode = String(body.staff_code || `STF-${Date.now().toString().slice(-5)}`).trim();
    const passwordHash = hashPassword(password);
    const whatsappPerm = body.whatsapp_permission ? 1 : 0;
    const isActive = body.is_active === false ? 0 : 1;

    db.exec('BEGIN IMMEDIATE');
    try {
      const r = db
        .prepare(
          `INSERT INTO users (staff_code, full_name, username, email, phone, designation, password_hash, role, whatsapp_permission, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          staffCode,
          fullName,
          username,
          email,
          String(body.phone || '').trim(),
          String(body.designation || (role === 'teacher' ? 'Teacher' : 'Administrator')).trim(),
          passwordHash,
          role,
          whatsappPerm,
          isActive
        );
      const staffId = Number(r.lastInsertRowid);

      // Assign classes if provided
      if (Array.isArray(body.assigned_classes) && body.assigned_classes.length > 0) {
        const activeSession = db.prepare(`SELECT id FROM academic_sessions WHERE is_active = 1 LIMIT 1`).get() as
          | { id: number }
          | undefined;
        const sessionId = Number(body.academic_session_id || activeSession?.id || 1);
        for (const item of body.assigned_classes as Array<{ class_id: number; section_id?: number | null }>) {
          if (item.class_id) {
            db.prepare(
              `INSERT OR IGNORE INTO teacher_class_assignments (teacher_id, class_id, section_id, academic_session_id)
               VALUES (?, ?, ?, ?)`
            ).run(staffId, Number(item.class_id), item.section_id ? Number(item.section_id) : null, sessionId);
          }
        }
      }

      db.exec('COMMIT');
      logActivity(req.user!.id, 'CREATE_STAFF', 'user', String(staffId), `Created ${role} account: ${username}`, req.ip || '');
      res.status(201).json({ id: staffId });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.put('/staff/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const body = req.body as Record<string, unknown>;
    const target = db.prepare(`SELECT id, role FROM users WHERE id = ?`).get(id) as { id: number; role: string } | undefined;
    if (!target) {
      res.status(404).json({ error: 'Staff member not found.' });
      return;
    }
    if (id === req.user!.id && body.is_active === false) {
      res.status(400).json({ error: 'You cannot deactivate your own active administrator account.' });
      return;
    }

    const role = String(body.role || target.role);
    if (!['admin', 'sub_admin', 'teacher'].includes(role)) {
      res.status(400).json({ error: 'Invalid role.' });
      return;
    }

    db.prepare(
      `UPDATE users
       SET full_name = ?, email = ?, phone = ?, designation = ?, role = ?, whatsapp_permission = ?, is_active = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      String(body.full_name || '').trim(),
      String(body.email || '').trim().toLowerCase(),
      String(body.phone || '').trim(),
      String(body.designation || '').trim(),
      role,
      body.whatsapp_permission ? 1 : 0,
      body.is_active === false ? 0 : 1,
      id
    );

    if (body.new_password && String(body.new_password).length >= 8) {
      db.prepare(`UPDATE users SET password_hash = ?, failed_attempts = 0, locked_until = NULL WHERE id = ?`).run(
        hashPassword(String(body.new_password)),
        id
      );
    }

    if (body.is_active === false) {
      db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(id);
    }

    logActivity(req.user!.id, 'UPDATE_STAFF', 'user', String(id), `Updated staff account #${id}`, req.ip || '');
    res.json({ ok: true });
  });

  // ==================== STUDENTS & LIFECYCLE ====================

  router.get('/students', requireAuth, (req: AuthedRequest, res) => {
    const { class_id, section_id, status, session_id, search } = req.query as Record<string, string | undefined>;
    let sql = `
      SELECT st.*, c.name AS class_name, sec.name AS section_name, ses.name AS session_name
      FROM students st
      JOIN classes c ON c.id = st.class_id
      JOIN sections sec ON sec.id = st.section_id
      JOIN academic_sessions ses ON ses.id = st.academic_session_id
      WHERE 1=1
    `;
    const params: (string | number)[] = [];

    if (!isAdminRole(req.user!)) {
      sql += `
        AND EXISTS (
          SELECT 1 FROM teacher_class_assignments tca
          WHERE tca.teacher_id = ?
            AND tca.class_id = st.class_id
            AND tca.academic_session_id = st.academic_session_id
            AND (tca.section_id IS NULL OR tca.section_id = st.section_id)
        )
      `;
      params.push(req.user!.id);
    }

    if (class_id) {
      sql += ` AND st.class_id = ?`;
      params.push(Number(class_id));
    }
    if (section_id) {
      sql += ` AND st.section_id = ?`;
      params.push(Number(section_id));
    }
    if (status && status !== 'All') {
      sql += ` AND st.status = ?`;
      params.push(status);
    }
    if (session_id) {
      sql += ` AND st.academic_session_id = ?`;
      params.push(Number(session_id));
    }
    if (search?.trim()) {
      const q = `%${search.trim()}%`;
      sql += ` AND (st.full_name LIKE ? OR st.father_name LIKE ? OR st.roll_number LIKE ? OR st.admission_number LIKE ? OR st.student_code LIKE ?)`;
      params.push(q, q, q, q, q);
    }

    sql += ` ORDER BY c.sort_order ASC, sec.name ASC, CAST(st.roll_number AS INTEGER) ASC, st.roll_number ASC, st.full_name ASC`;
    const students = db.prepare(sql).all(...params);
    res.json({ students });
  });

  router.get('/students/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const student = db
      .prepare(
        `SELECT st.*, c.name AS class_name, sec.name AS section_name, ses.name AS session_name
         FROM students st
         JOIN classes c ON c.id = st.class_id
         JOIN sections sec ON sec.id = st.section_id
         JOIN academic_sessions ses ON ses.id = st.academic_session_id
         WHERE st.id = ?`
      )
      .get(id) as (Record<string, unknown> & { class_id: number; section_id: number; academic_session_id: number }) | undefined;

    if (!student) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }

    if (
      !isAdminRole(req.user!) &&
      !teacherHasClassAccess(req.user!.id, student.class_id, student.section_id, student.academic_session_id)
    ) {
      res.status(403).json({ error: 'You do not have permission to view this student.' });
      return;
    }

    const progressionHistory = db
      .prepare(
        `SELECT sph.*, pc.name AS previous_class_name, ps.name AS previous_section_name,
                nc.name AS new_class_name, ns.name AS new_section_name,
                ses.name AS session_name, u.full_name AS performed_by_name
         FROM student_progression_history sph
         JOIN classes pc ON pc.id = sph.previous_class_id
         JOIN sections ps ON ps.id = sph.previous_section_id
         LEFT JOIN classes nc ON nc.id = sph.new_class_id
         LEFT JOIN sections ns ON ns.id = sph.new_section_id
         JOIN academic_sessions ses ON ses.id = sph.academic_session_id
         JOIN users u ON u.id = sph.performed_by
         WHERE sph.student_id = ?
         ORDER BY sph.id DESC`
      )
      .all(id);

    const enrollmentHistory = db
      .prepare(
        `SELECT sce.*, c.name AS class_name, sec.name AS section_name, ses.name AS session_name
         FROM student_class_enrollments sce
         JOIN classes c ON c.id = sce.class_id
         JOIN sections sec ON sec.id = sce.section_id
         JOIN academic_sessions ses ON ses.id = sce.academic_session_id
         WHERE sce.student_id = ?
         ORDER BY sce.id DESC`
      )
      .all(id);

    const attendanceSummary = db
      .prepare(
        `SELECT
           SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) AS present_days,
           SUM(CASE WHEN status = 'Absent' THEN 1 ELSE 0 END) AS absent_days,
           SUM(CASE WHEN status = 'Leave' THEN 1 ELSE 0 END) AS leave_days,
           SUM(CASE WHEN status = 'No Mark' THEN 1 ELSE 0 END) AS no_mark_days
         FROM attendance WHERE student_id = ?`
      )
      .get(id);

    const recentAttendance = db
      .prepare(
        `SELECT a.*, c.name AS class_name, sec.name AS section_name, ses.name AS session_name
         FROM attendance a
         JOIN classes c ON c.id = a.class_id
         JOIN sections sec ON sec.id = a.section_id
         JOIN academic_sessions ses ON ses.id = a.academic_session_id
         WHERE a.student_id = ?
         ORDER BY a.attendance_date DESC LIMIT 120`
      )
      .all(id);

    res.json({ student, progressionHistory, enrollmentHistory, attendanceSummary, recentAttendance });
  });

  router.post('/students', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const b = req.body as Record<string, unknown>;
    const fullName = String(b.full_name || '').trim();
    const classId = Number(b.class_id);
    const sectionId = Number(b.section_id);
    const rollNumber = String(b.roll_number || '').trim();
    const admissionNumber = String(b.admission_number || '').trim();
    const sessionId = Number(b.academic_session_id);

    if (!fullName || !classId || !sectionId || !rollNumber || !admissionNumber || !sessionId) {
      res.status(400).json({ error: 'Student name, class, section, roll number, admission number, and academic session are required.' });
      return;
    }

    let photoUrl: string | null = null;
    try {
      photoUrl = validateSafeImageDataUrl(b.photo_data_url);
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
      return;
    }

    const studentCode = String(b.student_code || `STU-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`).trim();

    db.exec('BEGIN IMMEDIATE');
    try {
      const r = db
        .prepare(
          `INSERT INTO students (student_code, full_name, father_name, class_id, section_id, roll_number, admission_number, dob, gender, guardian_contact, whatsapp_number, address, admission_date, photo_data_url, academic_session_id, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          studentCode,
          fullName,
          String(b.father_name || '').trim(),
          classId,
          sectionId,
          rollNumber,
          admissionNumber,
          String(b.dob || '').trim(),
          String(b.gender || 'Male').trim(),
          String(b.guardian_contact || '').trim(),
          String(b.whatsapp_number || b.guardian_contact || '').trim(),
          String(b.address || '').trim(),
          String(b.admission_date || getTodayInTimezone()).trim(),
          photoUrl,
          sessionId,
          String(b.status || 'Active')
        );
      const studentId = Number(r.lastInsertRowid);
      db.prepare(
        `INSERT INTO student_class_enrollments (student_id, class_id, section_id, academic_session_id, roll_number, status)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(studentId, classId, sectionId, sessionId, rollNumber, String(b.status || 'Active'));
      const linkedParents = syncStudentParentAccount(studentId);
      db.exec('COMMIT');

      logActivity(req.user!.id, 'CREATE_STUDENT', 'student', String(studentId), `${fullName} (${admissionNumber})`, req.ip || '');
      res.status(201).json({ id: studentId, parentLinked: linkedParents > 0 });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.put('/students/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const b = req.body as Record<string, unknown>;
    const existing = db.prepare(`SELECT * FROM students WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }

    let photoUrl = existing.photo_data_url as string | null;
    if (b.photo_data_url !== undefined) {
      try {
        photoUrl = validateSafeImageDataUrl(b.photo_data_url);
      } catch (e) {
        res.status(400).json({ error: (e as Error).message });
        return;
      }
    }

    db.prepare(
      `UPDATE students
       SET full_name = ?, father_name = ?, class_id = ?, section_id = ?, roll_number = ?, admission_number = ?, dob = ?, gender = ?, guardian_contact = ?, whatsapp_number = ?, address = ?, admission_date = ?, photo_data_url = ?, academic_session_id = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      String(b.full_name || existing.full_name).trim(),
      String(b.father_name ?? existing.father_name ?? '').trim(),
      Number(b.class_id || existing.class_id),
      Number(b.section_id || existing.section_id),
      String(b.roll_number || existing.roll_number).trim(),
      String(b.admission_number || existing.admission_number).trim(),
      String(b.dob ?? existing.dob ?? '').trim(),
      String(b.gender || existing.gender || 'Male').trim(),
      String(b.guardian_contact ?? existing.guardian_contact ?? '').trim(),
      String(b.whatsapp_number ?? existing.whatsapp_number ?? '').trim(),
      String(b.address ?? existing.address ?? '').trim(),
      String(b.admission_date || existing.admission_date).trim(),
      photoUrl,
      Number(b.academic_session_id || existing.academic_session_id),
      id
    );

    syncStudentParentAccount(id);
    logActivity(req.user!.id, 'UPDATE_STUDENT', 'student', String(id), `Updated profile #${id}`, req.ip || '');
    res.json({ ok: true });
  });

  // Bulk CSV Import
  router.post('/students/import-csv', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { rows, class_id, section_id, academic_session_id } = req.body as {
      rows: Array<Record<string, string>>;
      class_id: number;
      section_id: number;
      academic_session_id: number;
    };
    if (!Array.isArray(rows) || rows.length === 0 || !class_id || !section_id || !academic_session_id) {
      res.status(400).json({ error: 'CSV rows, destination class, section, and academic session are required.' });
      return;
    }

    let imported = 0;
    const errors: string[] = [];

    db.exec('BEGIN IMMEDIATE');
    try {
      const insertStmt = db.prepare(
        `INSERT INTO students (student_code, full_name, father_name, class_id, section_id, roll_number, admission_number, dob, gender, guardian_contact, whatsapp_number, address, admission_date, academic_session_id, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active')`
      );
      const enrollStmt = db.prepare(
        `INSERT INTO student_class_enrollments (student_id, class_id, section_id, academic_session_id, roll_number, status)
         VALUES (?, ?, ?, ?, ?, 'Active')`
      );

      rows.forEach((row, idx) => {
        const name = (row.full_name || row.name || row['Student Name'] || '').trim();
        const father = (row.father_name || row["Father's Name"] || row.father || '').trim();
        const roll = (row.roll_number || row['Roll Number'] || row.roll || String(idx + 1)).trim();
        const adm = (
          row.admission_number ||
          row['Admission Number'] ||
          row.admission ||
          `ADM-${Date.now().toString().slice(-5)}-${idx + 1}`
        ).trim();

        if (!name) {
          errors.push(`Row ${idx + 1}: missing student name`);
          return;
        }
        const stuCode = `STU-${Date.now().toString().slice(-5)}-${idx + 1}-${Math.floor(Math.random() * 90 + 10)}`;
        const r = insertStmt.run(
          stuCode,
          name,
          father,
          Number(class_id),
          Number(section_id),
          roll,
          adm,
          (row.dob || '').trim(),
          (row.gender || 'Male').trim(),
          (row.guardian_contact || row.phone || '').trim(),
          (row.whatsapp_number || row.whatsapp || row.guardian_contact || row.phone || '').trim(),
          (row.address || '').trim(),
          (row.admission_date || getTodayInTimezone()).trim(),
          Number(academic_session_id)
        );
        const newStudentId = Number(r.lastInsertRowid);
        enrollStmt.run(newStudentId, Number(class_id), Number(section_id), Number(academic_session_id), roll);
        syncStudentParentAccount(newStudentId);
        imported++;
      });
      db.exec('COMMIT');
      logActivity(req.user!.id, 'CSV_IMPORT_STUDENTS', 'student', String(imported), `Imported ${imported} students`, req.ip || '');
      res.json({ imported, errors });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Safe Student Lifecycle Transition (never deletes students with attendance history)
  router.post('/students/:id/status', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { status, notes } = req.body as { status?: string; notes?: string };
    if (!status || !['Active', 'Inactive', 'Completed', 'Transferred'].includes(status)) {
      res.status(400).json({ error: 'Invalid status value.' });
      return;
    }

    const st = db.prepare(`SELECT * FROM students WHERE id = ?`).get(id) as
      | { id: number; class_id: number; section_id: number; academic_session_id: number; status: string; full_name: string }
      | undefined;
    if (!st) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }

    if (st.status === 'Completed' && status === 'Active') {
      res.status(400).json({ error: 'Completed graduates cannot be reactivated directly without administrative enrollment.' });
      return;
    }

    const outcomeMap: Record<string, string> = {
      Active: 'Reactivated',
      Inactive: 'Deactivated',
      Completed: 'Completed',
      Transferred: 'Transferred',
    };

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(`UPDATE students SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(status, id);
      db.prepare(
        `INSERT OR IGNORE INTO student_progression_history
         (student_id, previous_class_id, previous_section_id, new_class_id, new_section_id, academic_session_id, promotion_date, promotion_type, outcome_status, performed_by, notes)
         VALUES (?, ?, ?, NULL, NULL, ?, ?, 'Individual', ?, ?, ?)`
      ).run(
        id,
        st.class_id,
        st.section_id,
        st.academic_session_id,
        getTodayInTimezone(),
        outcomeMap[status],
        req.user!.id,
        notes || ''
      );
      db.exec('COMMIT');
      logActivity(req.user!.id, 'STUDENT_STATUS_CHANGE', 'student', String(id), `${st.full_name} -> ${status}`, req.ip || '');
      res.json({ ok: true });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // ==================== CLASS PROMOTION & COMPLETION ====================

  router.get('/promotions/history', requireAuth, requireAdmin, (_req, res) => {
    const history = db
      .prepare(
        `SELECT sph.*, st.full_name AS student_name, st.roll_number, st.admission_number,
                pc.name AS previous_class_name, ps.name AS previous_section_name,
                nc.name AS new_class_name, ns.name AS new_section_name,
                ses.name AS session_name, u.full_name AS performed_by_name
         FROM student_progression_history sph
         JOIN students st ON st.id = sph.student_id
         JOIN classes pc ON pc.id = sph.previous_class_id
         JOIN sections ps ON ps.id = sph.previous_section_id
         LEFT JOIN classes nc ON nc.id = sph.new_class_id
         LEFT JOIN sections ns ON ns.id = sph.new_section_id
         JOIN academic_sessions ses ON ses.id = sph.academic_session_id
         JOIN users u ON u.id = sph.performed_by
         ORDER BY sph.id DESC LIMIT 500`
      )
      .all();
    res.json({ history });
  });

  router.post('/promotions/process', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const {
      mode, // 'promote' | 'complete' | 'auto_next'
      source_class_id,
      source_section_id,
      destination_class_id,
      destination_section_id,
      academic_session_id,
      student_ids,
      promotion_type,
      notes,
    } = req.body as {
      mode: 'promote' | 'complete' | 'auto_next';
      source_class_id: number;
      source_section_id?: number | null;
      destination_class_id?: number | null;
      destination_section_id?: number | null;
      academic_session_id: number;
      student_ids: number[];
      promotion_type?: string;
      notes?: string;
    };

    if (!source_class_id || !academic_session_id || !Array.isArray(student_ids) || student_ids.length === 0) {
      res.status(400).json({ error: 'Source class, academic session, and at least one student are required.' });
      return;
    }

    const sourceClass = db.prepare(`SELECT * FROM classes WHERE id = ?`).get(Number(source_class_id)) as
      | { id: number; name: string; sort_order: number; is_final_class: number }
      | undefined;
    if (!sourceClass) {
      res.status(404).json({ error: 'Source class not found.' });
      return;
    }

    let targetClassId: number | null = destination_class_id ? Number(destination_class_id) : null;
    let targetSectionId: number | null = destination_section_id ? Number(destination_section_id) : null;
    let effectiveMode = mode;

    if (mode === 'auto_next') {
      if (sourceClass.is_final_class === 1) {
        effectiveMode = 'complete';
      } else {
        const nextClass = db
          .prepare(`SELECT * FROM classes WHERE sort_order > ? ORDER BY sort_order ASC, id ASC LIMIT 1`)
          .get(sourceClass.sort_order) as { id: number; name: string } | undefined;
        if (!nextClass) {
          effectiveMode = 'complete';
        } else {
          targetClassId = nextClass.id;
          const firstSec = db.prepare(`SELECT id FROM sections WHERE class_id = ? ORDER BY name ASC LIMIT 1`).get(nextClass.id) as
            | { id: number }
            | undefined;
          if (!firstSec) {
            const newSec = db.prepare(`INSERT INTO sections (class_id, name) VALUES (?, 'A')`).run(nextClass.id);
            targetSectionId = Number(newSec.lastInsertRowid);
          } else {
            targetSectionId = firstSec.id;
          }
        }
      }
    }

    if (effectiveMode === 'promote' && (!targetClassId || !targetSectionId)) {
      res.status(400).json({ error: 'Destination class and section are required for promotion.' });
      return;
    }
    if (effectiveMode === 'promote' && targetClassId === sourceClass.id && targetSectionId === Number(source_section_id || 0)) {
      res.status(400).json({ error: 'Destination class/section must differ from the source class/section.' });
      return;
    }

    const todayStr = getTodayInTimezone();
    let processedCount = 0;
    const skipped: string[] = [];

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const sid of student_ids) {
        const st = db.prepare(`SELECT * FROM students WHERE id = ?`).get(Number(sid)) as
          | {
              id: number;
              full_name: string;
              class_id: number;
              section_id: number;
              roll_number: string;
              academic_session_id: number;
              status: string;
            }
          | undefined;

        if (!st) continue;

        // Rule: Prevent completed or inactive students from being promoted accidentally
        if (st.status !== 'Active') {
          skipped.push(`${st.full_name} (${st.status})`);
          continue;
        }

        const promoTypeLabel =
          effectiveMode === 'complete'
            ? 'Final Class Completion'
            : mode === 'auto_next'
              ? 'Automatic Next Class'
              : promotion_type || (student_ids.length === 1 ? 'Individual' : 'Selected Students');

        if (effectiveMode === 'complete') {
          const dup = db
            .prepare(
              `SELECT 1 FROM student_progression_history
               WHERE student_id = ? AND previous_class_id = ? AND academic_session_id = ? AND outcome_status = 'Completed' AND promotion_date = ?`
            )
            .get(st.id, st.class_id, Number(academic_session_id), todayStr);
          if (dup) {
            skipped.push(`${st.full_name} (already completed today)`);
            continue;
          }

          db.prepare(`UPDATE students SET status = 'Completed', updated_at = datetime('now') WHERE id = ?`).run(st.id);
          db.prepare(
            `UPDATE student_class_enrollments SET status = 'Completed', ended_at = datetime('now')
             WHERE student_id = ? AND ended_at IS NULL`
          ).run(st.id);
          db.prepare(
            `INSERT INTO student_progression_history
             (student_id, previous_class_id, previous_section_id, new_class_id, new_section_id, academic_session_id, promotion_date, promotion_type, outcome_status, performed_by, notes)
             VALUES (?, ?, ?, NULL, NULL, ?, ?, 'Final Class Completion', 'Completed', ?, ?)`
          ).run(st.id, st.class_id, st.section_id, Number(academic_session_id), todayStr, req.user!.id, notes || 'Graduated / Completed final class');
          processedCount++;
        } else {
          // Promote to destination class & section (keeping historical attendance tied to old class & old session!)
          const dup = db
            .prepare(
              `SELECT 1 FROM student_progression_history
               WHERE student_id = ? AND previous_class_id = ? AND new_class_id = ? AND academic_session_id = ? AND outcome_status = 'Promoted' AND promotion_date = ?`
            )
            .get(st.id, st.class_id, targetClassId, Number(academic_session_id), todayStr);
          if (dup) {
            skipped.push(`${st.full_name} (already promoted today)`);
            continue;
          }

          db.prepare(
            `UPDATE students SET class_id = ?, section_id = ?, academic_session_id = ?, updated_at = datetime('now') WHERE id = ?`
          ).run(targetClassId, targetSectionId, Number(academic_session_id), st.id);

          db.prepare(
            `UPDATE student_class_enrollments SET status = 'Promoted', ended_at = datetime('now')
             WHERE student_id = ? AND ended_at IS NULL`
          ).run(st.id);

          db.prepare(
            `INSERT INTO student_class_enrollments (student_id, class_id, section_id, academic_session_id, roll_number, status)
             VALUES (?, ?, ?, ?, ?, 'Active')`
          ).run(st.id, targetClassId, targetSectionId, Number(academic_session_id), st.roll_number);

          db.prepare(
            `INSERT INTO student_progression_history
             (student_id, previous_class_id, previous_section_id, new_class_id, new_section_id, academic_session_id, promotion_date, promotion_type, outcome_status, performed_by, notes)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Promoted', ?, ?)`
          ).run(
            st.id,
            st.class_id,
            st.section_id,
            targetClassId,
            targetSectionId,
            Number(academic_session_id),
            todayStr,
            promoTypeLabel,
            req.user!.id,
            notes || ''
          );
          processedCount++;
        }
      }
      db.exec('COMMIT');
      logActivity(
        req.user!.id,
        effectiveMode === 'complete' ? 'COMPLETE_CLASS' : 'PROMOTE_STUDENTS',
        'class',
        String(sourceClass.id),
        `Processed ${processedCount} student(s) (${effectiveMode})`,
        req.ip || ''
      );
      res.json({ processed: processedCount, skipped, effectiveMode, destination_class_id: targetClassId, destination_section_id: targetSectionId });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // ==================== OFF DAYS & HOLIDAYS ====================

  router.get('/offdays', requireAuth, (_req, res) => {
    const offdays = db
      .prepare(
        `SELECT od.*, u.full_name AS created_by_name
         FROM off_days od
         JOIN users u ON u.id = od.created_by
         ORDER BY od.start_date DESC`
      )
      .all();
    res.json({ offdays });
  });

  router.post('/offdays', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { title, off_type, start_date, end_date, weekdays, description } = req.body as Record<string, string>;
    if (!title?.trim() || !off_type || !start_date) {
      res.status(400).json({ error: 'Title, off-day type, and start date are required.' });
      return;
    }
    const endDate = end_date || start_date;
    const r = db
      .prepare(
        `INSERT INTO off_days (title, off_type, start_date, end_date, weekdays, description, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(title.trim(), off_type, start_date, endDate, weekdays || '', description || '', req.user!.id);
    logActivity(req.user!.id, 'CREATE_OFF_DAY', 'off_day', String(r.lastInsertRowid), `${title} (${start_date} to ${endDate})`, req.ip || '');
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  });

  router.put('/offdays/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { title, off_type, start_date, end_date, weekdays, description } = req.body as Record<string, string>;
    db.prepare(
      `UPDATE off_days SET title = ?, off_type = ?, start_date = ?, end_date = ?, weekdays = ?, description = ? WHERE id = ?`
    ).run(title.trim(), off_type, start_date, end_date || start_date, weekdays || '', description || '', id);
    logActivity(req.user!.id, 'UPDATE_OFF_DAY', 'off_day', String(id), title.trim(), req.ip || '');
    res.json({ ok: true });
  });

  router.delete('/offdays/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    db.prepare(`DELETE FROM off_days WHERE id = ?`).run(id);
    logActivity(req.user!.id, 'DELETE_OFF_DAY', 'off_day', String(id), 'Deleted off day', req.ip || '');
    res.json({ ok: true });
  });

  // ==================== ATTENDANCE MARKING, EDITING & AUDIT HISTORY ====================

  router.get('/attendance/sheet', requireAuth, (req: AuthedRequest, res) => {
    const { session_id, class_id, section_id, date } = req.query as Record<string, string | undefined>;
    if (!session_id || !class_id || !section_id || !date) {
      res.status(400).json({ error: 'Session, class, section, and date are required.' });
      return;
    }

    const sessionId = Number(session_id);
    const classId = Number(class_id);
    const sectionId = Number(section_id);

    if (!isAdminRole(req.user!) && !teacherHasClassAccess(req.user!.id, classId, sectionId, sessionId)) {
      res.status(403).json({ error: 'You are not assigned to this class and section.' });
      return;
    }

    const offDay = getOffDayStatus(date);

    // Only ACTIVE students appear in daily attendance lists
    const students = db
      .prepare(
        `SELECT st.id, st.student_code, st.full_name, st.father_name, st.roll_number, st.admission_number, st.whatsapp_number, st.guardian_contact, st.photo_data_url,
                COALESCE(a.status, 'No Mark') AS attendance_status,
                a.id AS attendance_id,
                a.is_finalized,
                a.updated_at AS attendance_updated_at
         FROM students st
         LEFT JOIN attendance a
           ON a.student_id = st.id
          AND a.academic_session_id = ?
          AND a.attendance_date = ?
         WHERE st.class_id = ? AND st.section_id = ? AND st.academic_session_id = ? AND st.status = 'Active'
         ORDER BY CAST(st.roll_number AS INTEGER) ASC, st.roll_number ASC, st.full_name ASC`
      )
      .all(sessionId, date, classId, sectionId, sessionId);

    res.json({ offDay, students });
  });

  router.post('/attendance/save', requireAuth, (req: AuthedRequest, res) => {
    const { session_id, class_id, section_id, date, records, reason, finalize } = req.body as {
      session_id: number;
      class_id: number;
      section_id: number;
      date: string;
      records: Array<{ student_id: number; status: 'Present' | 'Absent' | 'Leave' | 'No Mark' }>;
      reason?: string;
      finalize?: boolean;
    };

    if (!session_id || !class_id || !section_id || !date || !Array.isArray(records)) {
      res.status(400).json({ error: 'Invalid attendance submission.' });
      return;
    }

    const sessionId = Number(session_id);
    const classId = Number(class_id);
    const sectionId = Number(section_id);
    const adminUser = isAdminRole(req.user!);

    if (!adminUser && !teacherHasClassAccess(req.user!.id, classId, sectionId, sessionId)) {
      res.status(403).json({ error: 'Permission denied: you are not assigned to this class.' });
      return;
    }

    const offDay = getOffDayStatus(date);
    if (offDay.isOffDay) {
      res.status(400).json({ error: `Cannot mark attendance on an off day: ${offDay.reason}` });
      return;
    }

    // Check editing deadline for teachers
    const settings = db.prepare(`SELECT attendance_edit_hours FROM institute_settings WHERE id = 1`).get() as {
      attendance_edit_hours: number;
    };
    const editHours = settings?.attendance_edit_hours || 24;
    const hoursDiff = (Date.now() - new Date(`${date}T23:59:59Z`).getTime()) / 3600000;

    if (!adminUser && hoursDiff > editHours) {
      res.status(403).json({
        error: `Attendance editing window (${editHours}h) has expired for ${date}. Please ask an administrator.`,
      });
      return;
    }

    let savedCount = 0;
    let auditedChanges = 0;

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const rec of records) {
        if (!['Present', 'Absent', 'Leave', 'No Mark'].includes(rec.status)) {
          throw new Error(`Invalid attendance status: ${rec.status}`);
        }
        // Verify student is active and in this class/section
        const stu = db
          .prepare(`SELECT id, status FROM students WHERE id = ? AND class_id = ? AND section_id = ?`)
          .get(Number(rec.student_id), classId, sectionId) as { id: number; status: string } | undefined;
        if (!stu || stu.status !== 'Active') {
          continue;
        }

        const existing = db
          .prepare(
            `SELECT id, status, is_finalized FROM attendance
             WHERE student_id = ? AND academic_session_id = ? AND attendance_date = ?`
          )
          .get(stu.id, sessionId, date) as { id: number; status: string; is_finalized: number } | undefined;

        if (existing) {
          if (existing.is_finalized === 1 && !adminUser) {
            throw new Error('This attendance sheet has been finalized and locked by an administrator.');
          }
          if (existing.status !== rec.status || (finalize && adminUser)) {
            if (existing.status !== rec.status) {
              db.prepare(
                `INSERT INTO attendance_audit_history (attendance_id, student_id, attendance_date, previous_status, new_status, changed_by, reason)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`
              ).run(existing.id, stu.id, date, existing.status, rec.status, req.user!.id, reason || 'Attendance updated');
              auditedChanges++;
            }
            db.prepare(
              `UPDATE attendance
               SET status = ?, marked_by = ?, is_finalized = ?, updated_at = datetime('now')
               WHERE id = ?`
            ).run(rec.status, req.user!.id, finalize && adminUser ? 1 : existing.is_finalized, existing.id);
          }
        } else {
          const ins = db
            .prepare(
              `INSERT INTO attendance (student_id, class_id, section_id, academic_session_id, attendance_date, status, marked_by, is_finalized)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(stu.id, classId, sectionId, sessionId, date, rec.status, req.user!.id, finalize && adminUser ? 1 : 0);
          if (rec.status !== 'No Mark') {
            db.prepare(
              `INSERT INTO attendance_audit_history (attendance_id, student_id, attendance_date, previous_status, new_status, changed_by, reason)
               VALUES (?, ?, ?, 'No Mark', ?, ?, ?)`
            ).run(Number(ins.lastInsertRowid), stu.id, date, rec.status, req.user!.id, reason || 'Initial attendance entry');
          }
        }
        savedCount++;
      }
      db.exec('COMMIT');
      logActivity(
        req.user!.id,
        'SAVE_ATTENDANCE',
        'attendance',
        `${classId}-${sectionId}-${date}`,
        `Saved ${savedCount} records (${auditedChanges} modified)`,
        req.ip || ''
      );
      res.json({ ok: true, savedCount, auditedChanges });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/attendance/unfinalize', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { session_id, class_id, section_id, date } = req.body as Record<string, unknown>;
    db.prepare(
      `UPDATE attendance SET is_finalized = 0 WHERE academic_session_id = ? AND class_id = ? AND section_id = ? AND attendance_date = ?`
    ).run(Number(session_id), Number(class_id), Number(section_id), String(date));
    logActivity(req.user!.id, 'UNFINALIZE_ATTENDANCE', 'attendance', `${class_id}-${section_id}-${date}`, 'Reopened attendance sheet', req.ip || '');
    res.json({ ok: true });
  });

  router.get('/attendance/audit', requireAuth, (req: AuthedRequest, res) => {
    const { date, class_id } = req.query as Record<string, string | undefined>;
    let sql = `
      SELECT aah.*, st.full_name AS student_name, st.roll_number, c.name AS class_name, u.full_name AS changed_by_name
      FROM attendance_audit_history aah
      JOIN students st ON st.id = aah.student_id
      JOIN attendance a ON a.id = aah.attendance_id
      JOIN classes c ON c.id = a.class_id
      JOIN users u ON u.id = aah.changed_by
      WHERE 1=1
    `;
    const params: (string | number)[] = [];

    if (!isAdminRole(req.user!)) {
      sql += `
        AND EXISTS (
          SELECT 1 FROM teacher_class_assignments tca
          WHERE tca.teacher_id = ? AND tca.class_id = a.class_id AND tca.academic_session_id = a.academic_session_id
        )
      `;
      params.push(req.user!.id);
    }
    if (date) {
      sql += ` AND aah.attendance_date = ?`;
      params.push(date);
    }
    if (class_id) {
      sql += ` AND a.class_id = ?`;
      params.push(Number(class_id));
    }
    sql += ` ORDER BY aah.id DESC LIMIT 200`;
    const logs = db.prepare(sql).all(...params);
    res.json({ logs });
  });

  // ==================== DASHBOARD ANALYTICS ====================

  router.get('/dashboard/stats', requireAuth, (req: AuthedRequest, res) => {
    const settings = db.prepare(`SELECT timezone FROM institute_settings WHERE id = 1`).get() as { timezone: string };
    const { date, class_id, section_id, session_id } = req.query as Record<string, string | undefined>;
    const targetDate = date || getTodayInTimezone(settings?.timezone || 'Asia/Karachi');
    const activeSession = session_id
      ? db.prepare(`SELECT id, name FROM academic_sessions WHERE id = ?`).get(Number(session_id))
      : db.prepare(`SELECT id, name FROM academic_sessions WHERE is_active = 1 LIMIT 1`).get();

    const sessId = (activeSession as { id: number } | undefined)?.id || 1;
    const isAdmin = isAdminRole(req.user!);
    const offDay = getOffDayStatus(targetDate);

    // Student status counts
    let studentFilter = `WHERE 1=1`;
    const stuParams: (string | number)[] = [];
    if (!isAdmin) {
      studentFilter += `
        AND EXISTS (
          SELECT 1 FROM teacher_class_assignments tca
          WHERE tca.teacher_id = ? AND tca.class_id = students.class_id AND tca.academic_session_id = students.academic_session_id
            AND (tca.section_id IS NULL OR tca.section_id = students.section_id)
        )
      `;
      stuParams.push(req.user!.id);
    }
    if (class_id) {
      studentFilter += ` AND class_id = ?`;
      stuParams.push(Number(class_id));
    }
    if (section_id) {
      studentFilter += ` AND section_id = ?`;
      stuParams.push(Number(section_id));
    }

    const stuCounts = db
      .prepare(
        `SELECT
           SUM(CASE WHEN status = 'Active' THEN 1 ELSE 0 END) AS active_students,
           SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) AS completed_students,
           SUM(CASE WHEN status = 'Inactive' THEN 1 ELSE 0 END) AS inactive_students,
           SUM(CASE WHEN status = 'Transferred' THEN 1 ELSE 0 END) AS transferred_students
         FROM students ${studentFilter}`
      )
      .get(...stuParams) as Record<string, number>;

    const teachersCount = db.prepare(`SELECT COUNT(*) AS cnt FROM users WHERE role = 'teacher' AND is_active = 1`).get() as { cnt: number };
    const classesCount = isAdmin
      ? (db.prepare(`SELECT COUNT(*) AS cnt FROM classes`).get() as { cnt: number })
      : (db.prepare(`SELECT COUNT(DISTINCT class_id) AS cnt FROM teacher_class_assignments WHERE teacher_id = ?`).get(req.user!.id) as {
          cnt: number;
        });

    // Today's attendance breakdown across eligible active students
    let todaySql = `
      SELECT
        COUNT(st.id) AS eligible_active,
        SUM(CASE WHEN a.status = 'Present' THEN 1 ELSE 0 END) AS present_count,
        SUM(CASE WHEN a.status = 'Absent' THEN 1 ELSE 0 END) AS absent_count,
        SUM(CASE WHEN a.status = 'Leave' THEN 1 ELSE 0 END) AS leave_count,
        SUM(CASE WHEN a.status IS NULL OR a.status = 'No Mark' THEN 1 ELSE 0 END) AS no_mark_count
      FROM students st
      LEFT JOIN attendance a
        ON a.student_id = st.id AND a.attendance_date = ? AND a.academic_session_id = ?
      WHERE st.status = 'Active' AND st.academic_session_id = ?
    `;
    const todayParams: (string | number)[] = [targetDate, sessId, sessId];
    if (!isAdmin) {
      todaySql += `
        AND EXISTS (
          SELECT 1 FROM teacher_class_assignments tca
          WHERE tca.teacher_id = ? AND tca.class_id = st.class_id AND tca.academic_session_id = st.academic_session_id
            AND (tca.section_id IS NULL OR tca.section_id = st.section_id)
        )
      `;
      todayParams.push(req.user!.id);
    }
    if (class_id) {
      todaySql += ` AND st.class_id = ?`;
      todayParams.push(Number(class_id));
    }
    if (section_id) {
      todaySql += ` AND st.section_id = ?`;
      todayParams.push(Number(section_id));
    }

    const todayRow = db.prepare(todaySql).get(...todayParams) as Record<string, number>;
    const recordedTotal = (todayRow.present_count || 0) + (todayRow.absent_count || 0) + (todayRow.leave_count || 0);
    const todayPct = recordedTotal > 0 ? Math.round(((todayRow.present_count || 0) / recordedTotal) * 1000) / 10 : 0;

    // Class-wise attendance for target date
    let classChartSql = `
      SELECT c.id, c.name,
        SUM(CASE WHEN a.status = 'Present' THEN 1 ELSE 0 END) AS present_count,
        SUM(CASE WHEN a.status = 'Absent' THEN 1 ELSE 0 END) AS absent_count,
        SUM(CASE WHEN a.status = 'Leave' THEN 1 ELSE 0 END) AS leave_count,
        SUM(CASE WHEN st.id IS NOT NULL AND (a.status IS NULL OR a.status = 'No Mark') THEN 1 ELSE 0 END) AS no_mark_count
      FROM classes c
      LEFT JOIN students st ON st.class_id = c.id AND st.status = 'Active' AND st.academic_session_id = ?
      LEFT JOIN attendance a ON a.student_id = st.id AND a.attendance_date = ? AND a.academic_session_id = ?
      WHERE 1=1
    `;
    const classChartParams: (string | number)[] = [sessId, targetDate, sessId];
    if (!isAdmin) {
      classChartSql += ` AND EXISTS (SELECT 1 FROM teacher_class_assignments tca WHERE tca.teacher_id = ? AND tca.class_id = c.id)`;
      classChartParams.push(req.user!.id);
    }
    classChartSql += ` GROUP BY c.id, c.name ORDER BY c.sort_order ASC`;
    const classBreakdown = db.prepare(classChartSql).all(...classChartParams);

    // 14-day attendance trend
    const trendDates: string[] = [];
    const baseDt = new Date(`${targetDate}T12:00:00Z`);
    for (let i = 13; i >= 0; i--) {
      const d = new Date(baseDt);
      d.setUTCDate(d.getUTCDate() - i);
      trendDates.push(d.toISOString().slice(0, 10));
    }
    const trendStmtWithClass = db.prepare(`
      SELECT
        SUM(CASE WHEN a.status = 'Present' THEN 1 ELSE 0 END) AS present_count,
        SUM(CASE WHEN a.status = 'Absent' THEN 1 ELSE 0 END) AS absent_count,
        SUM(CASE WHEN a.status = 'Leave' THEN 1 ELSE 0 END) AS leave_count
      FROM attendance a
      WHERE a.attendance_date = ? AND a.academic_session_id = ? AND a.class_id = ?
    `);
    const trendStmtAll = db.prepare(`
      SELECT
        SUM(CASE WHEN a.status = 'Present' THEN 1 ELSE 0 END) AS present_count,
        SUM(CASE WHEN a.status = 'Absent' THEN 1 ELSE 0 END) AS absent_count,
        SUM(CASE WHEN a.status = 'Leave' THEN 1 ELSE 0 END) AS leave_count
      FROM attendance a
      WHERE a.attendance_date = ? AND a.academic_session_id = ?
    `);
    const parsedClassId = class_id ? Number(class_id) : null;
    const monthlyTrend = trendDates.map((d) => {
      const r = (
        parsedClassId && Number.isFinite(parsedClassId)
          ? trendStmtWithClass.get(d, sessId, parsedClassId)
          : trendStmtAll.get(d, sessId)
      ) as { present_count: number; absent_count: number; leave_count: number };
      return {
        date: d,
        present: r.present_count || 0,
        absent: r.absent_count || 0,
        leave: r.leave_count || 0,
      };
    });

    // Student progression stats
    const progressionStats = db
      .prepare(
        `SELECT outcome_status, COUNT(*) AS cnt
         FROM student_progression_history
         GROUP BY outcome_status`
      )
      .all();

    res.json({
      date: targetDate,
      offDay,
      counts: {
        active_students: stuCounts.active_students || 0,
        completed_students: stuCounts.completed_students || 0,
        inactive_students: stuCounts.inactive_students || 0,
        transferred_students: stuCounts.transferred_students || 0,
        teachers: teachersCount.cnt || 0,
        classes: classesCount.cnt || 0,
        today_present: todayRow.present_count || 0,
        today_absent: todayRow.absent_count || 0,
        today_leave: todayRow.leave_count || 0,
        today_no_mark: todayRow.no_mark_count || 0,
        today_percentage: todayPct,
      },
      classBreakdown,
      monthlyTrend,
      progressionStats,
    });
  });

  // ==================== ATTENDANCE REPORTS ====================

  router.get('/reports', requireAuth, (req: AuthedRequest, res) => {
    const {
      report_type, // 'class' | 'date' | 'monthly' | 'student'
      session_id,
      class_id,
      section_id,
      student_id,
      start_date,
      end_date,
      month, // YYYY-MM
    } = req.query as Record<string, string | undefined>;

    const sessId = Number(session_id || 1);
    const isAdmin = isAdminRole(req.user!);

    if (class_id && !isAdmin && !teacherHasClassAccess(req.user!.id, Number(class_id), section_id ? Number(section_id) : null, sessId)) {
      res.status(403).json({ error: 'You are not assigned to this class.' });
      return;
    }

    let rangeStart = start_date || getTodayInTimezone();
    let rangeEnd = end_date || rangeStart;
    if (report_type === 'monthly' && month) {
      const [y, m] = month.split('-').map(Number);
      const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
      rangeStart = `${month}-01`;
      rangeEnd = `${month}-${String(lastDay).padStart(2, '0')}`;
    }

    const dates = buildDateRange(rangeStart, rangeEnd);
    const offDaysMap: Record<string, string> = {};
    let scheduledDaysCount = 0;
    for (const d of dates) {
      const od = getOffDayStatus(d);
      if (od.isOffDay) {
        offDaysMap[d] = od.reason;
      } else {
        scheduledDaysCount++;
      }
    }

    if (report_type === 'student' && student_id) {
      const st = db
        .prepare(
          `SELECT st.*, c.name AS class_name, sec.name AS section_name, ses.name AS session_name
           FROM students st
           JOIN classes c ON c.id = st.class_id
           JOIN sections sec ON sec.id = st.section_id
           JOIN academic_sessions ses ON ses.id = st.academic_session_id
           WHERE st.id = ?`
        )
        .get(Number(student_id)) as (Record<string, unknown> & { class_id: number; section_id: number; academic_session_id: number }) | undefined;

      if (!st) {
        res.status(404).json({ error: 'Student not found.' });
        return;
      }
      if (!isAdmin && !teacherHasClassAccess(req.user!.id, st.class_id, st.section_id, st.academic_session_id)) {
        res.status(403).json({ error: 'Permission denied for this student report.' });
        return;
      }

      const rows = db
        .prepare(
          `SELECT a.*, c.name AS class_name, sec.name AS section_name, ses.name AS session_name
           FROM attendance a
           JOIN classes c ON c.id = a.class_id
           JOIN sections sec ON sec.id = a.section_id
           JOIN academic_sessions ses ON ses.id = a.academic_session_id
           WHERE a.student_id = ? AND a.attendance_date >= ? AND a.attendance_date <= ?
           ORDER BY a.attendance_date ASC`
        )
        .all(Number(student_id), rangeStart, rangeEnd) as Array<Record<string, unknown> & { attendance_date: string; status: string }>;

      const rowByDate = new Map(rows.map((r) => [r.attendance_date, r]));
      const dateWise = dates.map((d) => {
        if (offDaysMap[d]) {
          return { date: d, status: 'Off Day', reason: offDaysMap[d], class_name: st.class_name };
        }
        const rec = rowByDate.get(d);
        return {
          date: d,
          status: rec ? rec.status : 'No Mark',
          reason: '',
          class_name: rec ? rec.class_name : st.class_name,
        };
      });

      const present = dateWise.filter((r) => r.status === 'Present').length;
      const absent = dateWise.filter((r) => r.status === 'Absent').length;
      const leave = dateWise.filter((r) => r.status === 'Leave').length;
      const noMark = dateWise.filter((r) => r.status === 'No Mark').length;
      const denom = present + absent + leave;
      const pct = denom > 0 ? Math.round((present / denom) * 1000) / 10 : 0;

      const history = db
        .prepare(
          `SELECT sph.*, pc.name AS previous_class_name, nc.name AS new_class_name, ses.name AS session_name
           FROM student_progression_history sph
           JOIN classes pc ON pc.id = sph.previous_class_id
           LEFT JOIN classes nc ON nc.id = sph.new_class_id
           JOIN academic_sessions ses ON ses.id = sph.academic_session_id
           WHERE sph.student_id = ? ORDER BY sph.id DESC`
        )
        .all(Number(student_id));

      res.json({
        report_type: 'student',
        student: st,
        summary: { present, absent, leave, noMark, scheduledDaysCount, percentage: pct },
        dateWise,
        offDaysMap,
        progressionHistory: history,
      });
      return;
    }

    // Class-wise / Date-wise / Monthly summary report
    let stuSql = `
      SELECT st.id, st.roll_number, st.admission_number, st.full_name, st.father_name, st.status AS student_status,
             st.whatsapp_number, c.name AS class_name, sec.name AS section_name
      FROM students st
      JOIN classes c ON c.id = st.class_id
      JOIN sections sec ON sec.id = st.section_id
      WHERE st.academic_session_id = ?
    `;
    const stuParams: (string | number)[] = [sessId];
    if (!isAdmin) {
      stuSql += `
        AND EXISTS (
          SELECT 1 FROM teacher_class_assignments tca
          WHERE tca.teacher_id = ? AND tca.class_id = st.class_id AND tca.academic_session_id = st.academic_session_id
            AND (tca.section_id IS NULL OR tca.section_id = st.section_id)
        )
      `;
      stuParams.push(req.user!.id);
    }
    if (class_id) {
      stuSql += ` AND st.class_id = ?`;
      stuParams.push(Number(class_id));
    }
    if (section_id) {
      stuSql += ` AND st.section_id = ?`;
      stuParams.push(Number(section_id));
    }
    stuSql += ` ORDER BY c.sort_order ASC, sec.name ASC, CAST(st.roll_number AS INTEGER) ASC, st.full_name ASC`;

    const studentsList = db.prepare(stuSql).all(...stuParams) as Array<Record<string, unknown> & { id: number }>;

    const attRows = db
      .prepare(
        `SELECT student_id, attendance_date, status
         FROM attendance
         WHERE academic_session_id = ? AND attendance_date >= ? AND attendance_date <= ?`
      )
      .all(sessId, rangeStart, rangeEnd) as Array<{ student_id: number; attendance_date: string; status: string }>;

    const attByStudent = new Map<number, Map<string, string>>();
    for (const r of attRows) {
      if (!attByStudent.has(r.student_id)) attByStudent.set(r.student_id, new Map());
      attByStudent.get(r.student_id)!.set(r.attendance_date, r.status);
    }

    const reportRows = studentsList.map((st) => {
      const m = attByStudent.get(st.id) || new Map<string, string>();
      let present = 0;
      let absent = 0;
      let leave = 0;
      let noMark = 0;
      const daily: Record<string, string> = {};

      for (const d of dates) {
        if (offDaysMap[d]) {
          daily[d] = 'Off Day';
          continue;
        }
        const status = m.get(d) || 'No Mark';
        daily[d] = status;
        if (status === 'Present') present++;
        else if (status === 'Absent') absent++;
        else if (status === 'Leave') leave++;
        else noMark++;
      }

      const denom = present + absent + leave;
      const pct = denom > 0 ? Math.round((present / denom) * 1000) / 10 : 0;

      return {
        ...st,
        present,
        absent,
        leave,
        noMark,
        percentage: pct,
        daily,
      };
    });

    res.json({
      report_type: report_type || 'class',
      rangeStart,
      rangeEnd,
      dates,
      offDaysMap,
      scheduledDaysCount,
      rows: reportRows,
    });
  });

  // ==================== WHATSAPP MESSAGING ====================

  router.get('/whatsapp/templates', requireAuth, (req: AuthedRequest, res) => {
    if (!isAdminRole(req.user!) && req.user!.whatsapp_permission !== 1) {
      res.status(403).json({ error: 'WhatsApp messaging permission is disabled for your account.' });
      return;
    }
    const templates = db.prepare(`SELECT * FROM whatsapp_templates ORDER BY is_default DESC, id ASC`).all();
    res.json({ templates });
  });

  router.post('/whatsapp/templates', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { name, body, is_default } = req.body as { name?: string; body?: string; is_default?: boolean };
    if (!name?.trim() || !body?.trim()) {
      res.status(400).json({ error: 'Template name and body are required.' });
      return;
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      if (is_default) {
        db.prepare(`UPDATE whatsapp_templates SET is_default = 0`).run();
      }
      const r = db
        .prepare(`INSERT INTO whatsapp_templates (name, body, is_default, created_by) VALUES (?, ?, ?, ?)`)
        .run(name.trim(), body.trim(), is_default ? 1 : 0, req.user!.id);
      db.exec('COMMIT');
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.put('/whatsapp/templates/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { name, body, is_default } = req.body as { name?: string; body?: string; is_default?: boolean };
    db.exec('BEGIN IMMEDIATE');
    try {
      if (is_default) {
        db.prepare(`UPDATE whatsapp_templates SET is_default = 0`).run();
      }
      db.prepare(`UPDATE whatsapp_templates SET name = ?, body = ?, is_default = ?, updated_at = datetime('now') WHERE id = ?`).run(
        String(name || '').trim(),
        String(body || '').trim(),
        is_default ? 1 : 0,
        id
      );
      db.exec('COMMIT');
      res.json({ ok: true });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.delete('/whatsapp/templates/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    db.prepare(`DELETE FROM whatsapp_templates WHERE id = ?`).run(id);
    res.json({ ok: true });
  });

  // ==================== BACKUPS, ACTIVITY LOGS & CPANEL EXPORT ====================

  router.get('/system/activity', requireAuth, requireAdmin, (_req, res) => {
    const logs = db
      .prepare(
        `SELECT sal.*, u.full_name AS user_name, u.role AS user_role
         FROM system_activity_logs sal
         LEFT JOIN users u ON u.id = sal.user_id
         ORDER BY sal.id DESC LIMIT 150`
      )
      .all();
    res.json({ logs });
  });

  router.get('/backups/list', requireAuth, requireAdmin, (_req, res) => {
    const backupsDir = path.resolve(process.cwd(), 'backups');
    if (!fs.existsSync(backupsDir)) {
      res.json({ backups: [] });
      return;
    }
    const files = fs
      .readdirSync(backupsDir)
      .filter((f) => f.endsWith('.json'))
      .map((name) => {
        const stat = fs.statSync(path.join(backupsDir, name));
        return { name, size: stat.size, createdAt: stat.mtime.toISOString() };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({ backups: files });
  });

  router.post('/backups/create-encrypted', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { passphrase } = req.body as { passphrase?: string };
    if (!passphrase || passphrase.length < 8) {
      res.status(400).json({ error: 'Encryption passphrase must be at least 8 characters.' });
      return;
    }
    const tables = [
      'institute_settings',
      'academic_sessions',
      'classes',
      'sections',
      'users',
      'teacher_class_assignments',
      'students',
      'student_class_enrollments',
      'student_progression_history',
      'attendance',
      'attendance_audit_history',
      'off_days',
      'whatsapp_templates',
    ];
    const payload: Record<string, unknown> = {
      generated_at: new Date().toISOString(),
      tables: Object.fromEntries(tables.map((t) => [t, db.prepare(`SELECT * FROM ${t}`).all()])),
    };

    const plaintext = JSON.stringify(payload);
    const salt = crypto.randomBytes(16);
    const iv = crypto.randomBytes(12);
    const key = crypto.scryptSync(passphrase, salt, 32);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();

    // Also save server snapshot
    createAutomatedBackupSnapshot('manual');
    logActivity(req.user!.id, 'CREATE_ENCRYPTED_BACKUP', 'backup', '', 'Created AES-256-GCM encrypted backup', req.ip || '');

    res.json({
      format: 'ScholarGate-Encrypted-Backup-v1',
      algorithm: 'aes-256-gcm',
      created_at: new Date().toISOString(),
      salt: salt.toString('hex'),
      iv: iv.toString('hex'),
      authTag: authTag.toString('hex'),
      ciphertext: encrypted.toString('base64'),
    });
  });

  router.post('/backups/restore-encrypted', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { backup, passphrase } = req.body as {
      backup?: { format?: string; salt?: string; iv?: string; authTag?: string; ciphertext?: string };
      passphrase?: string;
    };
    if (!backup || backup.format !== 'ScholarGate-Encrypted-Backup-v1' || !passphrase) {
      res.status(400).json({ error: 'Valid encrypted backup envelope and passphrase are required.' });
      return;
    }

    let parsed: { tables: Record<string, Array<Record<string, unknown>>> };
    try {
      const salt = Buffer.from(backup.salt || '', 'hex');
      const iv = Buffer.from(backup.iv || '', 'hex');
      const authTag = Buffer.from(backup.authTag || '', 'hex');
      const key = crypto.scryptSync(passphrase, salt, 32);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(authTag);
      const decrypted = Buffer.concat([decipher.update(Buffer.from(backup.ciphertext || '', 'base64')), decipher.final()]);
      parsed = JSON.parse(decrypted.toString('utf8'));
    } catch {
      res.status(400).json({ error: 'Decryption failed. Incorrect passphrase or corrupted backup file.' });
      return;
    }

    const restoreOrder = [
      'institute_settings',
      'academic_sessions',
      'classes',
      'sections',
      'users',
      'teacher_class_assignments',
      'students',
      'student_class_enrollments',
      'student_progression_history',
      'attendance',
      'attendance_audit_history',
      'off_days',
      'whatsapp_templates',
    ];

    db.exec('PRAGMA foreign_keys = OFF; BEGIN IMMEDIATE;');
    try {
      for (const tbl of [...restoreOrder].reverse()) {
        db.prepare(`DELETE FROM ${tbl}`).run();
      }
      for (const tbl of restoreOrder) {
        const rows = parsed.tables[tbl] || [];
        if (rows.length === 0) continue;
        const cols = Object.keys(rows[0]);
        const placeholders = cols.map(() => '?').join(', ');
        const stmt = db.prepare(`INSERT INTO ${tbl} (${cols.join(', ')}) VALUES (${placeholders})`);
        for (const r of rows) {
          stmt.run(...cols.map((c) => (r[c] === undefined ? null : (r[c] as string | number | null))));
        }
      }
      db.exec('COMMIT; PRAGMA foreign_keys = ON;');
      logActivity(req.user!.id, 'RESTORE_ENCRYPTED_BACKUP', 'backup', '', 'Restored database from encrypted backup', req.ip || '');
      res.json({ ok: true });
    } catch (err) {
      db.exec('ROLLBACK; PRAGMA foreign_keys = ON;');
      res.status(400).json({ error: 'Restore failed: ' + (err as Error).message });
    }
  });

  // Download complete cPanel PHP 8.2 + MySQL + Bootstrap 5 + Chart.js + PWA deployment ZIP
  router.get('/cpanel-bundle/download', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const cpanelDir = path.resolve(process.cwd(), 'cpanel-php');
    if (!fs.existsSync(cpanelDir)) {
      res.status(404).json({ error: 'cPanel PHP bundle directory not found.' });
      return;
    }
    const zip = new JSZip();
    addFilesToZip(zip, cpanelDir);
    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    logActivity(req.user!.id, 'DOWNLOAD_CPANEL_BUNDLE', 'cpanel', '', 'Downloaded PHP 8.2 + MySQL cPanel package', req.ip || '');
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="institute-attendance-cpanel-php.zip"');
    res.send(buffer);
  });

  // Browse cPanel PHP source tree for inspection
  router.get('/cpanel-bundle/files', requireAuth, requireAdmin, (_req, res) => {
    const cpanelDir = path.resolve(process.cwd(), 'cpanel-php');
    const files: Array<{ path: string; size: number }> = [];
    function walk(dir: string, prefix = ''): void {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full, rel);
        else if (entry.isFile()) files.push({ path: rel, size: fs.statSync(full).size });
      }
    }
    walk(cpanelDir);
    res.json({ files });
  });

  // ==================== UNIFIED PARENT PORTAL ====================

  router.post('/parent/login', (req, res) => {
    const { phone, passcode } = req.body as { phone?: string; passcode?: string };
    const phoneKey = normalizePhoneKey(phone);
    if (!phoneKey || !passcode) {
      res.status(400).json({ error: 'Parent phone number and passcode are required.' });
      return;
    }

    const parent = db
      .prepare(
        `SELECT id, phone_key, display_phone, parent_name, passcode_hash, must_change_passcode, is_active, failed_attempts, locked_until
         FROM parent_accounts WHERE phone_key = ?`
      )
      .get(phoneKey) as
      | {
          id: number;
          phone_key: string;
          display_phone: string;
          parent_name: string;
          passcode_hash: string;
          must_change_passcode: number;
          is_active: number;
          failed_attempts: number;
          locked_until: string | null;
        }
      | undefined;

    if (!parent) {
      res.status(401).json({ error: 'No parent portal account found for that phone number.' });
      return;
    }

    if (parent.locked_until && new Date(parent.locked_until).getTime() > Date.now()) {
      const minsLeft = Math.ceil((new Date(parent.locked_until).getTime() - Date.now()) / 60000);
      res.status(429).json({ error: `Too many failed attempts. Try again in ${minsLeft} minute(s).` });
      return;
    }

    if (parent.is_active !== 1) {
      res.status(403).json({ error: 'Parent portal access is deactivated. Please contact the institute.' });
      return;
    }

    if (!verifyPassword(passcode, parent.passcode_hash)) {
      const attempts = (parent.failed_attempts || 0) + 1;
      const lockedUntil = attempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null;
      db.prepare(`UPDATE parent_accounts SET failed_attempts = ?, locked_until = ? WHERE id = ?`).run(
        attempts,
        lockedUntil,
        parent.id
      );
      logActivity(null, 'PARENT_LOGIN_FAILED', 'parent', String(parent.id), `Attempt #${attempts}`, req.ip || '');
      res.status(401).json({
        error: lockedUntil
          ? 'Account temporarily locked for 15 minutes due to repeated failed passcodes.'
          : `Incorrect passcode (${5 - attempts} attempt(s) remaining).`,
      });
      return;
    }

    db.prepare(
      `UPDATE parent_accounts SET failed_attempts = 0, locked_until = NULL, last_login_at = datetime('now') WHERE id = ?`
    ).run(parent.id);

    const token = createParentSession(parent.id, req.ip || '');
    logActivity(null, 'PARENT_LOGIN_SUCCESS', 'parent', String(parent.id), `Phone ${parent.display_phone}`, req.ip || '');

    res.json({
      token,
      parent: {
        id: parent.id,
        phone_key: parent.phone_key,
        display_phone: parent.display_phone,
        parent_name: parent.parent_name,
        must_change_passcode: parent.must_change_passcode,
        is_active: parent.is_active,
        role: 'parent',
      },
    });
  });

  router.post('/parent/logout', requireParentAuth, (req: ParentAuthedRequest, res) => {
    if (req.parentSessionTokenHash) {
      db.prepare(`DELETE FROM parent_sessions WHERE token_hash = ?`).run(req.parentSessionTokenHash);
    }
    res.json({ ok: true });
  });

  router.get('/parent/portal', requireParentAuth, (req: ParentAuthedRequest, res) => {
    const settings = db.prepare(`SELECT institute_name, address, contact_number, email, website, principal_name, academic_session, working_days, timezone FROM institute_settings WHERE id = 1`).get() as {
      institute_name: string;
      address: string;
      contact_number: string;
      email: string;
      website: string;
      principal_name: string;
      academic_session: string;
      working_days: string;
      timezone: string;
    };

    const tz = settings?.timezone || 'Asia/Karachi';
    const today = getTodayInTimezone(tz);
    const reqMonth = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month)
      ? req.query.month
      : today.slice(0, 7);
    const offDay = getOffDayStatus(today);

    const linkedStudents = db
      .prepare(
        `SELECT st.id, st.student_code, st.full_name, st.father_name, st.roll_number, st.admission_number,
                st.dob, st.gender, st.guardian_contact, st.whatsapp_number, st.admission_date,
                st.photo_data_url, st.status, st.class_id, st.section_id, st.academic_session_id,
                c.name AS class_name, sec.name AS section_name, ses.name AS session_name, psl.source_field
         FROM parent_student_links psl
         JOIN students st ON st.id = psl.student_id
         JOIN classes c ON c.id = st.class_id
         JOIN sections sec ON sec.id = st.section_id
         JOIN academic_sessions ses ON ses.id = st.academic_session_id
         WHERE psl.parent_id = ?
         ORDER BY c.sort_order ASC, st.full_name ASC`
      )
      .all(req.parent!.id) as Array<Record<string, unknown> & { id: number; academic_session_id: number }>;

    const todayAttStmt = db.prepare(
      `SELECT status FROM attendance WHERE student_id = ? AND attendance_date = ? LIMIT 1`
    );
    const summaryStmt = db.prepare(
      `SELECT
         SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) AS present_days,
         SUM(CASE WHEN status = 'Absent' THEN 1 ELSE 0 END) AS absent_days,
         SUM(CASE WHEN status = 'Leave' THEN 1 ELSE 0 END) AS leave_days,
         SUM(CASE WHEN status = 'No Mark' THEN 1 ELSE 0 END) AS no_mark_days
       FROM attendance
       WHERE student_id = ? AND academic_session_id = ?`
    );
    const monthAttStmt = db.prepare(
      `SELECT attendance_date, status
       FROM attendance
       WHERE student_id = ? AND substr(attendance_date, 1, 7) = ?
       ORDER BY attendance_date ASC`
    );
    const progStmt = db.prepare(
      `SELECT sph.id, sph.promotion_date, sph.promotion_type, sph.outcome_status, sph.notes,
              pc.name AS previous_class_name, ps.name AS previous_section_name,
              nc.name AS new_class_name, ns.name AS new_section_name,
              ses.name AS session_name
       FROM student_progression_history sph
       JOIN classes pc ON pc.id = sph.previous_class_id
       JOIN sections ps ON ps.id = sph.previous_section_id
       LEFT JOIN classes nc ON nc.id = sph.new_class_id
       LEFT JOIN sections ns ON ns.id = sph.new_section_id
       JOIN academic_sessions ses ON ses.id = sph.academic_session_id
       WHERE sph.student_id = ?
       ORDER BY sph.id DESC LIMIT 20`
    );

    const children = linkedStudents.map((st) => {
      const todayRow = todayAttStmt.get(st.id, today) as { status: string } | undefined;
      const sum = summaryStmt.get(st.id, st.academic_session_id) as {
        present_days: number | null;
        absent_days: number | null;
        leave_days: number | null;
        no_mark_days: number | null;
      };
      const present = sum?.present_days || 0;
      const absent = sum?.absent_days || 0;
      const leave = sum?.leave_days || 0;
      const markedTotal = present + absent + leave;
      const rate = markedTotal > 0 ? Math.round((present / markedTotal) * 1000) / 10 : 0;

      return {
        ...st,
        today_status: todayRow?.status || (offDay.isOffDay ? 'Off Day' : 'No Mark'),
        summary: {
          present_days: present,
          absent_days: absent,
          leave_days: leave,
          no_mark_days: sum?.no_mark_days || 0,
          attendance_percentage: rate,
        },
        month_attendance: monthAttStmt.all(st.id, reqMonth),
        progression_history: progStmt.all(st.id),
      };
    });

    res.json({
      parent: req.parent,
      today,
      month: reqMonth,
      offDay,
      institute: settings,
      children,
    });
  });

  router.post('/parent/change-passcode', requireParentAuth, (req: ParentAuthedRequest, res) => {
    const { current_passcode, new_passcode } = req.body as {
      current_passcode?: string;
      new_passcode?: string;
    };
    const nextCode = (new_passcode || '').trim();
    if (!current_passcode || nextCode.length < 4 || nextCode.length > 64) {
      res.status(400).json({ error: 'Current passcode and a new passcode (4–64 characters) are required.' });
      return;
    }

    const row = db
      .prepare(`SELECT id, passcode_hash FROM parent_accounts WHERE id = ?`)
      .get(req.parent!.id) as { id: number; passcode_hash: string } | undefined;
    if (!row || !verifyPassword(current_passcode, row.passcode_hash)) {
      res.status(400).json({ error: 'Current passcode is incorrect.' });
      return;
    }

    const nextHash = hashPassword(nextCode);
    db.prepare(
      `UPDATE parent_accounts SET passcode_hash = ?, must_change_passcode = 0, updated_at = datetime('now') WHERE id = ?`
    ).run(nextHash, row.id);

    logActivity(null, 'PARENT_PASSCODE_CHANGED', 'parent', String(row.id), 'Parent updated portal passcode', req.ip || '');
    res.json({ ok: true });
  });

  // Admin Parent Accounts Management
  router.get('/parents', requireAuth, requireAdmin, (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const parents = db
      .prepare(
        `SELECT p.id, p.phone_key, p.display_phone, p.parent_name, p.must_change_passcode, p.is_active, p.failed_attempts, p.locked_until, p.last_login_at, p.created_at
         FROM parent_accounts p
         ORDER BY p.id DESC`
      )
      .all() as Array<Record<string, unknown> & { id: number; phone_key: string; display_phone: string; parent_name: string }>;

    const linksStmt = db.prepare(
      `SELECT st.id, st.full_name, st.roll_number, st.status, c.name AS class_name, sec.name AS section_name
       FROM parent_student_links psl
       JOIN students st ON st.id = psl.student_id
       JOIN classes c ON c.id = st.class_id
       JOIN sections sec ON sec.id = st.section_id
       WHERE psl.parent_id = ?
       ORDER BY c.sort_order ASC, st.full_name ASC`
    );

    const enriched = parents
      .map((p) => ({
        ...p,
        children: linksStmt.all(p.id) as Array<Record<string, unknown> & { full_name: string; roll_number: string }>,
      }))
      .filter((p) => {
        if (!search) return true;
        return (
          p.display_phone.toLowerCase().includes(search) ||
          p.phone_key.toLowerCase().includes(search) ||
          p.parent_name.toLowerCase().includes(search) ||
          p.children.some(
            (c) => c.full_name.toLowerCase().includes(search) || c.roll_number.toLowerCase().includes(search)
          )
        );
      });

    res.json({ parents: enriched, defaultPasscode: DEFAULT_PARENT_PASSCODE });
  });

  router.post('/parents/sync', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const result = backfillAllParentAccounts();
    logActivity(
      req.user!.id,
      'SYNC_PARENT_ACCOUNTS',
      'parent',
      '',
      `Synced ${result.studentsSynced} students across ${result.totalParents} parent accounts`,
      req.ip || ''
    );
    res.json(result);
  });

  router.post('/parents/:id/reset-passcode', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const row = db.prepare(`SELECT id, display_phone FROM parent_accounts WHERE id = ?`).get(id) as
      | { id: number; display_phone: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Parent account not found.' });
      return;
    }
    const defaultHash = hashPassword(DEFAULT_PARENT_PASSCODE);
    db.prepare(
      `UPDATE parent_accounts SET passcode_hash = ?, must_change_passcode = 1, failed_attempts = 0, locked_until = NULL, updated_at = datetime('now') WHERE id = ?`
    ).run(defaultHash, id);
    db.prepare(`DELETE FROM parent_sessions WHERE parent_id = ?`).run(id);
    logActivity(
      req.user!.id,
      'RESET_PARENT_PASSCODE',
      'parent',
      String(id),
      `Reset passcode to default 123456 for ${row.display_phone}`,
      req.ip || ''
    );
    res.json({ ok: true });
  });

  router.patch('/parents/:id/status', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { is_active } = req.body as { is_active?: boolean };
    const nextVal = is_active ? 1 : 0;
    const row = db.prepare(`SELECT id FROM parent_accounts WHERE id = ?`).get(id);
    if (!row) {
      res.status(404).json({ error: 'Parent account not found.' });
      return;
    }
    db.prepare(`UPDATE parent_accounts SET is_active = ?, updated_at = datetime('now') WHERE id = ?`).run(nextVal, id);
    if (!nextVal) {
      db.prepare(`DELETE FROM parent_sessions WHERE parent_id = ?`).run(id);
    }
    logActivity(req.user!.id, 'PARENT_STATUS_CHANGE', 'parent', String(id), `Set active=${nextVal}`, req.ip || '');
    res.json({ ok: true });
  });

  // ==================== STAFF SELF-ATTENDANCE & ADMIN LEDGER ====================

  router.get('/staff-attendance/me', requireAuth, (req: AuthedRequest, res) => {
    const settings = db.prepare(`SELECT timezone FROM institute_settings WHERE id = 1`).get() as
      | { timezone: string }
      | undefined;
    const tz = settings?.timezone || 'Asia/Karachi';
    const today = getTodayInTimezone(tz);
    const currentTime = getCurrentTimeInTimezone(tz);
    const month =
      typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month)
        ? req.query.month
        : today.slice(0, 7);
    const offDay = getOffDayStatus(today);

    const todayLog = db
      .prepare(`SELECT * FROM staff_attendance_logs WHERE user_id = ? AND work_date = ?`)
      .get(req.user!.id, today);

    const logs = db
      .prepare(
        `SELECT * FROM staff_attendance_logs WHERE user_id = ? AND substr(work_date, 1, 7) = ? ORDER BY work_date DESC`
      )
      .all(req.user!.id, month);

    const summary = db
      .prepare(
        `SELECT
           SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) AS present_days,
           SUM(CASE WHEN status = 'Late' THEN 1 ELSE 0 END) AS late_days,
           SUM(CASE WHEN status = 'Half Day' THEN 1 ELSE 0 END) AS half_days,
           SUM(CASE WHEN status = 'Leave' THEN 1 ELSE 0 END) AS leave_days,
           SUM(CASE WHEN status = 'Absent' THEN 1 ELSE 0 END) AS absent_days
         FROM staff_attendance_logs
         WHERE user_id = ? AND substr(work_date, 1, 7) = ?`
      )
      .get(req.user!.id, month);

    res.json({ today, currentTime, month, offDay, todayLog: todayLog || null, logs, summary });
  });

  router.post('/staff-attendance/check-in', requireAuth, (req: AuthedRequest, res) => {
    const { notes } = req.body as { notes?: string };
    const settings = db.prepare(`SELECT timezone FROM institute_settings WHERE id = 1`).get() as
      | { timezone: string }
      | undefined;
    const tz = settings?.timezone || 'Asia/Karachi';
    const today = getTodayInTimezone(tz);
    const nowTime = getCurrentTimeInTimezone(tz);

    const existing = db
      .prepare(`SELECT * FROM staff_attendance_logs WHERE user_id = ? AND work_date = ?`)
      .get(req.user!.id, today) as { id: number; check_in_time: string | null } | undefined;

    if (existing?.check_in_time) {
      res.status(400).json({ error: `You already checked in today at ${existing.check_in_time}.` });
      return;
    }

    if (existing) {
      db.prepare(
        `UPDATE staff_attendance_logs SET check_in_time = ?, status = 'Present', notes = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(nowTime, (notes || '').trim(), existing.id);
    } else {
      db.prepare(
        `INSERT INTO staff_attendance_logs (user_id, work_date, check_in_time, status, notes, marked_by)
         VALUES (?, ?, ?, 'Present', ?, ?)`
      ).run(req.user!.id, today, nowTime, (notes || '').trim(), req.user!.id);
    }

    logActivity(req.user!.id, 'STAFF_CHECK_IN', 'staff_attendance', today, `Checked in at ${nowTime}`, req.ip || '');
    const record = db.prepare(`SELECT * FROM staff_attendance_logs WHERE user_id = ? AND work_date = ?`).get(req.user!.id, today);
    res.json({ ok: true, record });
  });

  router.post('/staff-attendance/check-out', requireAuth, (req: AuthedRequest, res) => {
    const { notes } = req.body as { notes?: string };
    const settings = db.prepare(`SELECT timezone FROM institute_settings WHERE id = 1`).get() as
      | { timezone: string }
      | undefined;
    const tz = settings?.timezone || 'Asia/Karachi';
    const today = getTodayInTimezone(tz);
    const nowTime = getCurrentTimeInTimezone(tz);

    const existing = db
      .prepare(`SELECT * FROM staff_attendance_logs WHERE user_id = ? AND work_date = ?`)
      .get(req.user!.id, today) as { id: number; check_in_time: string | null; check_out_time: string | null; notes: string } | undefined;

    if (!existing || !existing.check_in_time) {
      res.status(400).json({ error: 'Please record your check-in first before checking out.' });
      return;
    }

    if (existing.check_out_time) {
      res.status(400).json({ error: `You already checked out today at ${existing.check_out_time}.` });
      return;
    }

    const mergedNotes = (notes || '').trim() || existing.notes || '';
    db.prepare(
      `UPDATE staff_attendance_logs SET check_out_time = ?, notes = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(nowTime, mergedNotes, existing.id);

    logActivity(req.user!.id, 'STAFF_CHECK_OUT', 'staff_attendance', today, `Checked out at ${nowTime}`, req.ip || '');
    const record = db.prepare(`SELECT * FROM staff_attendance_logs WHERE id = ?`).get(existing.id);
    res.json({ ok: true, record });
  });

  router.get('/staff-attendance/ledger', requireAuth, requireAdmin, (req, res) => {
    const settings = db.prepare(`SELECT timezone FROM institute_settings WHERE id = 1`).get() as
      | { timezone: string }
      | undefined;
    const tz = settings?.timezone || 'Asia/Karachi';
    const today = getTodayInTimezone(tz);
    const date = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : today;
    const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : date.slice(0, 7);
    const userIdFilter = req.query.user_id ? Number(req.query.user_id) : null;

    const dailySheet = db
      .prepare(
        `SELECT u.id AS user_id, u.staff_code, u.full_name, u.designation, u.role,
                sal.id AS log_id, sal.work_date, sal.check_in_time, sal.check_out_time, sal.status, sal.notes
         FROM users u
         LEFT JOIN staff_attendance_logs sal ON sal.user_id = u.id AND sal.work_date = ?
         WHERE u.is_active = 1
         ORDER BY u.role ASC, u.full_name ASC`
      )
      .all(date);

    const monthlySummary = db
      .prepare(
        `SELECT u.id AS user_id, u.staff_code, u.full_name, u.designation, u.role,
                SUM(CASE WHEN sal.status = 'Present' THEN 1 ELSE 0 END) AS present_days,
                SUM(CASE WHEN sal.status = 'Late' THEN 1 ELSE 0 END) AS late_days,
                SUM(CASE WHEN sal.status = 'Half Day' THEN 1 ELSE 0 END) AS half_days,
                SUM(CASE WHEN sal.status = 'Leave' THEN 1 ELSE 0 END) AS leave_days,
                SUM(CASE WHEN sal.status = 'Absent' THEN 1 ELSE 0 END) AS absent_days
         FROM users u
         LEFT JOIN staff_attendance_logs sal ON sal.user_id = u.id AND substr(sal.work_date, 1, 7) = ?
         WHERE u.is_active = 1
         GROUP BY u.id
         ORDER BY u.full_name ASC`
      )
      .all(month);

    let logsSql = `
      SELECT sal.*, u.full_name, u.staff_code, u.designation, u.role
      FROM staff_attendance_logs sal
      JOIN users u ON u.id = sal.user_id
      WHERE substr(sal.work_date, 1, 7) = ?
    `;
    const logsParams: (string | number)[] = [month];
    if (userIdFilter) {
      logsSql += ` AND sal.user_id = ?`;
      logsParams.push(userIdFilter);
    }
    logsSql += ` ORDER BY sal.work_date DESC, u.full_name ASC LIMIT 400`;
    const logs = db.prepare(logsSql).all(...logsParams);

    res.json({ date, month, offDay: getOffDayStatus(date), dailySheet, monthlySummary, logs });
  });

  router.post('/staff-attendance/admin-mark', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { user_id, work_date, status, check_in_time, check_out_time, notes } = req.body as {
      user_id?: number;
      work_date?: string;
      status?: string;
      check_in_time?: string;
      check_out_time?: string;
      notes?: string;
    };

    if (!user_id || !work_date || !status || !['Present', 'Late', 'Half Day', 'Leave', 'Absent'].includes(status)) {
      res.status(400).json({ error: 'Valid staff member, date, and attendance status are required.' });
      return;
    }

    const staffExists = db.prepare(`SELECT id, full_name FROM users WHERE id = ?`).get(Number(user_id)) as
      | { id: number; full_name: string }
      | undefined;
    if (!staffExists) {
      res.status(404).json({ error: 'Staff member not found.' });
      return;
    }

    db.prepare(
      `INSERT INTO staff_attendance_logs (user_id, work_date, check_in_time, check_out_time, status, notes, marked_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, work_date) DO UPDATE SET
         check_in_time = COALESCE(excluded.check_in_time, staff_attendance_logs.check_in_time),
         check_out_time = COALESCE(excluded.check_out_time, staff_attendance_logs.check_out_time),
         status = excluded.status,
         notes = excluded.notes,
         marked_by = excluded.marked_by,
         updated_at = datetime('now')`
    ).run(
      Number(user_id),
      work_date,
      check_in_time?.trim() || null,
      check_out_time?.trim() || null,
      status,
      (notes || '').trim(),
      req.user!.id
    );

    logActivity(
      req.user!.id,
      'STAFF_ATTENDANCE_ADMIN_MARK',
      'staff_attendance',
      work_date,
      `${staffExists.full_name} -> ${status}`,
      req.ip || ''
    );
    res.json({ ok: true });
  });

  app.use('/api', router);
}

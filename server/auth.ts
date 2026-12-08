import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { db } from './db.ts';

export interface AuthUser {
  id: number;
  staff_code: string | null;
  full_name: string;
  username: string;
  email: string;
  phone: string;
  designation: string;
  role: 'admin' | 'sub_admin' | 'teacher';
  whatsapp_permission: number;
  is_active: number;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
  sessionTokenHash?: string;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, hexHash] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(hexHash, 'hex');
  if (derived.length !== storedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function createSession(userId: number, ipAddress = ''): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const settings = db.prepare(`SELECT session_timeout_minutes FROM institute_settings WHERE id = 1`).get() as
    | { session_timeout_minutes: number }
    | undefined;
  const timeoutMinutes = settings?.session_timeout_minutes || 120;
  const expiresAt = new Date(Date.now() + timeoutMinutes * 60 * 1000).toISOString();

  db.prepare(
    `INSERT INTO sessions (token_hash, user_id, expires_at, ip_address) VALUES (?, ?, ?, ?)`
  ).run(tokenHash, userId, expiresAt, ipAddress);

  return rawToken;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  const tokenHash = hashToken(token);
  const row = db
    .prepare(
      `SELECT s.token_hash, s.expires_at, u.id, u.staff_code, u.full_name, u.username, u.email, u.phone, u.designation, u.role, u.whatsapp_permission, u.is_active
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as (AuthUser & { token_hash: string; expires_at: string }) | undefined;

  if (!row) {
    res.status(401).json({ error: 'Invalid or expired session' });
    return;
  }

  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(tokenHash);
    res.status(401).json({ error: 'Session timed out. Please sign in again.' });
    return;
  }

  if (row.is_active !== 1) {
    db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(row.id);
    res.status(403).json({ error: 'Your account is deactivated. Contact an administrator.' });
    return;
  }

  // Sliding session refresh
  const settings = db.prepare(`SELECT session_timeout_minutes FROM institute_settings WHERE id = 1`).get() as
    | { session_timeout_minutes: number }
    | undefined;
  const timeoutMinutes = settings?.session_timeout_minutes || 120;
  const newExpires = new Date(Date.now() + timeoutMinutes * 60 * 1000).toISOString();
  db.prepare(`UPDATE sessions SET expires_at = ?, last_active_at = datetime('now') WHERE token_hash = ?`).run(
    newExpires,
    tokenHash
  );

  req.user = {
    id: row.id,
    staff_code: row.staff_code,
    full_name: row.full_name,
    username: row.username,
    email: row.email,
    phone: row.phone,
    designation: row.designation,
    role: row.role,
    whatsapp_permission: row.whatsapp_permission,
    is_active: row.is_active,
  };
  req.sessionTokenHash = tokenHash;
  next();
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user || (req.user.role !== 'admin' && req.user.role !== 'sub_admin')) {
    res.status(403).json({ error: 'Administrator privileges required' });
    return;
  }
  next();
}

export function isAdminRole(user: AuthUser): boolean {
  return user.role === 'admin' || user.role === 'sub_admin';
}

export function teacherHasClassAccess(
  teacherId: number,
  classId: number,
  sectionId?: number | null,
  academicSessionId?: number | null
): boolean {
  let query = `SELECT 1 FROM teacher_class_assignments WHERE teacher_id = ? AND class_id = ?`;
  const params: (number | string)[] = [teacherId, classId];

  if (academicSessionId) {
    query += ` AND academic_session_id = ?`;
    params.push(academicSessionId);
  }

  if (sectionId) {
    query += ` AND (section_id IS NULL OR section_id = ?)`;
    params.push(sectionId);
  }

  const found = db.prepare(query).get(...params);
  return Boolean(found);
}

// ==================== PARENT PORTAL AUTH & AUTO-PROVISIONING ====================

export const DEFAULT_PARENT_PASSCODE = '123456';

export interface AuthParent {
  id: number;
  phone_key: string;
  display_phone: string;
  parent_name: string;
  must_change_passcode: number;
  is_active: number;
  role: 'parent';
}

export interface ParentAuthedRequest extends Request {
  parent?: AuthParent;
  parentSessionTokenHash?: string;
}

export function normalizePhoneKey(raw: string | null | undefined): string {
  if (!raw) return '';
  let digits = String(raw).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  // Normalize common country code +92 with 10-digit mobile/landline subscriber number
  if (digits.startsWith('92') && digits.length === 12) {
    digits = digits.slice(2);
  }
  // Strip leading national trunk zero(s) (e.g. 03001234567 -> 3001234567)
  if (digits.startsWith('0') && digits.length >= 10) {
    digits = digits.replace(/^0+/, '');
  }
  if (digits.length < 7) return '';
  return digits;
}

export function syncStudentParentAccount(studentId: number): number {
  const student = db
    .prepare(`SELECT id, father_name, full_name, guardian_contact, whatsapp_number FROM students WHERE id = ?`)
    .get(studentId) as
    | { id: number; father_name: string; full_name: string; guardian_contact: string; whatsapp_number: string }
    | undefined;

  if (!student) return 0;

  const candidates: Array<{ key: string; raw: string; source: string }> = [];
  const seenKeys = new Set<string>();

  const wpRaw = (student.whatsapp_number || '').trim();
  const wpKey = normalizePhoneKey(wpRaw);
  if (wpKey) {
    seenKeys.add(wpKey);
    candidates.push({ key: wpKey, raw: wpRaw, source: 'whatsapp' });
  }

  const gcRaw = (student.guardian_contact || '').trim();
  const gcKey = normalizePhoneKey(gcRaw);
  if (gcKey && !seenKeys.has(gcKey)) {
    seenKeys.add(gcKey);
    candidates.push({ key: gcKey, raw: gcRaw, source: 'guardian' });
  }

  if (candidates.length === 0) {
    db.prepare(`DELETE FROM parent_student_links WHERE student_id = ?`).run(studentId);
    return 0;
  }

  const parentDisplayName = student.father_name?.trim()
    ? `Parent / ${student.father_name.trim()}`
    : `Guardian of ${student.full_name}`;

  let defaultHash: string | null = null;
  const activeParentIds: number[] = [];

  for (const item of candidates) {
    const existing = db
      .prepare(`SELECT id, parent_name FROM parent_accounts WHERE phone_key = ?`)
      .get(item.key) as { id: number; parent_name: string } | undefined;

    let parentId: number;
    if (existing) {
      parentId = existing.id;
    } else {
      if (!defaultHash) {
        defaultHash = hashPassword(DEFAULT_PARENT_PASSCODE);
      }
      const inserted = db
        .prepare(
          `INSERT INTO parent_accounts (phone_key, display_phone, parent_name, passcode_hash, must_change_passcode, is_active)
           VALUES (?, ?, ?, ?, 1, 1)`
        )
        .run(item.key, item.raw, parentDisplayName, defaultHash);
      parentId = Number(inserted.lastInsertRowid);
    }

    activeParentIds.push(parentId);
    db.prepare(
      `INSERT INTO parent_student_links (parent_id, student_id, source_field)
       VALUES (?, ?, ?)
       ON CONFLICT(parent_id, student_id) DO UPDATE SET source_field = excluded.source_field`
    ).run(parentId, studentId, item.source);
  }

  // Remove stale phone links for this student if numbers were updated
  const placeholders = activeParentIds.map(() => '?').join(',');
  db.prepare(`DELETE FROM parent_student_links WHERE student_id = ? AND parent_id NOT IN (${placeholders})`).run(
    studentId,
    ...activeParentIds
  );

  return activeParentIds.length;
}

export function backfillAllParentAccounts(): { studentsSynced: number; totalParents: number } {
  const rows = db.prepare(`SELECT id FROM students`).all() as Array<{ id: number }>;
  let synced = 0;
  for (const row of rows) {
    if (syncStudentParentAccount(row.id) > 0) {
      synced++;
    }
  }
  const cnt = db.prepare(`SELECT COUNT(*) AS cnt FROM parent_accounts`).get() as { cnt: number };
  return { studentsSynced: synced, totalParents: cnt.cnt };
}

export function createParentSession(parentId: number, ipAddress = ''): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const settings = db.prepare(`SELECT session_timeout_minutes FROM institute_settings WHERE id = 1`).get() as
    | { session_timeout_minutes: number }
    | undefined;
  const timeoutMinutes = settings?.session_timeout_minutes || 120;
  const expiresAt = new Date(Date.now() + timeoutMinutes * 60 * 1000).toISOString();

  db.prepare(
    `INSERT INTO parent_sessions (token_hash, parent_id, expires_at, ip_address) VALUES (?, ?, ?, ?)`
  ).run(tokenHash, parentId, expiresAt, ipAddress);

  return rawToken;
}

export function requireParentAuth(req: ParentAuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Parent authentication required' });
    return;
  }

  const tokenHash = hashToken(token);
  const row = db
    .prepare(
      `SELECT ps.token_hash, ps.expires_at, p.id, p.phone_key, p.display_phone, p.parent_name, p.must_change_passcode, p.is_active
       FROM parent_sessions ps
       JOIN parent_accounts p ON p.id = ps.parent_id
       WHERE ps.token_hash = ?`
    )
    .get(tokenHash) as
    | (Omit<AuthParent, 'role'> & { token_hash: string; expires_at: string })
    | undefined;

  if (!row) {
    res.status(401).json({ error: 'Invalid or expired parent session' });
    return;
  }

  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare(`DELETE FROM parent_sessions WHERE token_hash = ?`).run(tokenHash);
    res.status(401).json({ error: 'Session timed out. Please sign in again.' });
    return;
  }

  if (row.is_active !== 1) {
    db.prepare(`DELETE FROM parent_sessions WHERE parent_id = ?`).run(row.id);
    res.status(403).json({ error: 'Parent portal access is currently deactivated. Contact the institute.' });
    return;
  }

  const settings = db.prepare(`SELECT session_timeout_minutes FROM institute_settings WHERE id = 1`).get() as
    | { session_timeout_minutes: number }
    | undefined;
  const timeoutMinutes = settings?.session_timeout_minutes || 120;
  const newExpires = new Date(Date.now() + timeoutMinutes * 60 * 1000).toISOString();
  db.prepare(`UPDATE parent_sessions SET expires_at = ?, last_active_at = datetime('now') WHERE token_hash = ?`).run(
    newExpires,
    tokenHash
  );

  req.parent = {
    id: row.id,
    phone_key: row.phone_key,
    display_phone: row.display_phone,
    parent_name: row.parent_name,
    must_change_passcode: row.must_change_passcode,
    is_active: row.is_active,
    role: 'parent',
  };
  req.parentSessionTokenHash = tokenHash;
  next();
}


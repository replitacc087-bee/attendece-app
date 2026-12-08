import React, { useCallback, useEffect, useState } from 'react';
import { Archive, Download, Lock, Server, ShieldCheck, Upload } from 'lucide-react';
import defaultCrest from '../assets/images/institute_default_crest_1796714907105.jpg';
import { apiFetch, type BrandingInfo, downloadAuthenticatedFile } from '../lib/api';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export const SettingsAndBackupsView: React.FC<{
  mode: 'settings' | 'backups';
  isFirstRunSetup?: boolean;
  branding: BrandingInfo;
  onBrandingUpdated: (b: BrandingInfo) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}> = ({ mode, isFirstRunSetup = false, branding, onBrandingUpdated, onToast }) => {
  const [form, setForm] = useState({
    institute_name: branding.institute_name || 'ScholarGate Institute',
    logo_data_url: branding.logo_data_url || null,
    address: branding.address || '',
    contact_number: branding.contact_number || '',
    email: branding.email || '',
    website: branding.website || '',
    principal_name: branding.principal_name || '',
    academic_session: branding.academic_session || '2026-2027',
    working_days: (branding.working_days || 'Monday,Tuesday,Wednesday,Thursday,Friday,Saturday')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    timezone: branding.timezone || 'Asia/Karachi',
    attendance_edit_hours: branding.attendance_edit_hours || 24,
    session_timeout_minutes: branding.session_timeout_minutes || 120,
    initializeStandardClasses: isFirstRunSetup,
  });

  const [savingSettings, setSavingSettings] = useState(false);

  // Backups & cPanel state
  const [passphrase, setPassphrase] = useState('');
  const [restorePassphrase, setRestorePassphrase] = useState('');
  const [serverBackups, setServerBackups] = useState<Array<{ name: string; size: number; createdAt: string }>>([]);
  const [cpanelFiles, setCpanelFiles] = useState<Array<{ path: string; size: number }>>([]);
  const [activityLogs, setActivityLogs] = useState<
    Array<{ id: number; user_name: string | null; action: string; details: string; created_at: string }>
  >([]);

  const loadBackupData = useCallback(async () => {
    if (mode !== 'backups') return;
    try {
      const [bRes, cpRes, actRes] = await Promise.all([
        apiFetch<{ backups: typeof serverBackups }>('/api/backups/list'),
        apiFetch<{ files: typeof cpanelFiles }>('/api/cpanel-bundle/files'),
        apiFetch<{ logs: typeof activityLogs }>('/api/system/activity'),
      ]);
      setServerBackups(bRes.backups);
      setCpanelFiles(cpRes.files);
      setActivityLogs(actRes.logs);
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  }, [mode, onToast]);

  useEffect(() => {
    loadBackupData();
  }, [loadBackupData]);

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      onToast('Upload a PNG, JPG, or WEBP image.', 'error');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      onToast('Logo must be smaller than 2 MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setForm((f) => ({ ...f, logo_data_url: String(reader.result) }));
    reader.readAsDataURL(file);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await apiFetch<{ settings: BrandingInfo }>('/api/institute', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      onBrandingUpdated(res.settings);
      onToast('Institute settings & PWA branding updated across the system.');
    } catch (err) {
      onToast((err as Error).message, 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleDownloadEncryptedBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const envelope = await apiFetch<Record<string, unknown>>('/api/backups/create-encrypted', {
        method: 'POST',
        body: JSON.stringify({ passphrase }),
      });
      const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `scholargate-encrypted-${new Date().toISOString().slice(0, 10)}.sgbak`;
      a.click();
      URL.revokeObjectURL(url);
      setPassphrase('');
      onToast('Encrypted AES-256-GCM backup downloaded.');
      loadBackupData();
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  };

  const handleRestoreEncryptedBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!restorePassphrase) {
      onToast('Enter the backup decryption passphrase first.', 'error');
      return;
    }
    try {
      const text = await file.text();
      const backup = JSON.parse(text);
      await apiFetch('/api/backups/restore-encrypted', {
        method: 'POST',
        body: JSON.stringify({ backup, passphrase: restorePassphrase }),
      });
      setRestorePassphrase('');
      onToast('Database restored cleanly from encrypted backup.');
      loadBackupData();
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  };

  const handleDownloadCpanelZip = async () => {
    try {
      await downloadAuthenticatedFile('/api/cpanel-bundle/download', 'institute-attendance-cpanel-php.zip');
      onToast('cPanel PHP 8.2 + MySQL + PWA deployment ZIP downloaded.');
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  };

  if (mode === 'settings') {
    return (
      <div className="max-w-4xl rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            {isFirstRunSetup ? 'Welcome — Complete Your Institute Setup' : 'Institute Profile & Branding Settings'}
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Your institute name and logo automatically brand the login screen, loading animation, dashboard, printable PDF reports, and Chrome PWA icon.
          </p>
        </div>

        <form onSubmit={handleSaveSettings} className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="sm:col-span-2 flex items-center gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <img
              src={form.logo_data_url || defaultCrest}
              alt="Institute Logo"
              className="h-16 w-16 rounded-xl border border-slate-200 bg-white object-contain p-1.5"
            />
            <div className="space-y-1.5">
              <label className="block font-semibold text-slate-800">Institute Logo (PNG / JPG / WEBP, max 2 MB)</label>
              <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleLogoUpload} className="text-xs" />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Institute Name *</label>
            <input
              required
              value={form.institute_name}
              onChange={(e) => setForm({ ...form, institute_name: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Principal / Director Name</label>
            <input
              value={form.principal_name}
              onChange={(e) => setForm({ ...form, principal_name: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Contact Number</label>
            <input
              value={form.contact_number}
              onChange={(e) => setForm({ ...form, contact_number: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Email Address</label>
            <input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Website</label>
            <input
              value={form.website}
              onChange={(e) => setForm({ ...form, website: e.target.value })}
              placeholder="https://www.institute.edu"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Academic Session *</label>
            <input
              required
              value={form.academic_session}
              onChange={(e) => setForm({ ...form, academic_session: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-semibold text-slate-700 mb-1">Institute Address</label>
            <input
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Time Zone (Default: Asia/Karachi)</label>
            <input
              value={form.timezone}
              onChange={(e) => setForm({ ...form, timezone: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-tabular"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Teacher Edit Limit (Hours)</label>
              <input
                type="number"
                min={1}
                value={form.attendance_edit_hours}
                onChange={(e) => setForm({ ...form, attendance_edit_hours: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-tabular"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Session Timeout (Min)</label>
              <input
                type="number"
                min={15}
                value={form.session_timeout_minutes}
                onChange={(e) => setForm({ ...form, session_timeout_minutes: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-tabular"
              />
            </div>
          </div>

          <div className="sm:col-span-2">
            <label className="block font-semibold text-slate-700 mb-1.5">Working Days</label>
            <div className="flex flex-wrap gap-3">
              {WEEKDAYS.map((day) => (
                <label key={day} className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.working_days.includes(day)}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        working_days: e.target.checked
                          ? [...f.working_days, day]
                          : f.working_days.filter((d) => d !== day),
                      }))
                    }
                  />
                  <span>{day}</span>
                </label>
              ))}
            </div>
          </div>

          {isFirstRunSetup && (
            <div className="sm:col-span-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
              <label className="inline-flex items-center gap-2 font-semibold text-emerald-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.initializeStandardClasses}
                  onChange={(e) => setForm({ ...form, initializeStandardClasses: e.target.checked })}
                />
                Initialize standard progression classes (Nursery, KG, Prep, Grade 1–10 with Sections A &amp; B)
              </label>
            </div>
          )}

          <div className="sm:col-span-2 pt-2">
            <button
              type="submit"
              disabled={savingSettings}
              className="rounded-lg bg-slate-900 px-5 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {savingSettings ? 'Saving Settings...' : isFirstRunSetup ? 'Complete Setup & Enter Dashboard' : 'Save Institute Settings'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* cPanel PHP 8.2 + MySQL Package Export */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Server className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                cPanel PHP 8.2 + MySQL + Bootstrap 5 + PWA Package
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Download the complete standalone PHP 8.2 + PDO MySQL source package ({cpanelFiles.length} files) ready to upload to standard cPanel shared hosting.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleDownloadCpanelZip}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            Download cPanel PHP ZIP
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-1.5">
            <div className="font-bold text-slate-900 mb-2">9-Step cPanel Deployment Checklist</div>
            <ol className="list-decimal list-inside space-y-1 text-slate-600">
              <li>Extract ZIP into <code className="font-mono-tabular">public_html/</code> via cPanel File Manager.</li>
              <li>Create a MySQL database and database user in cPanel MySQL Databases.</li>
              <li>Grant ALL PRIVILEGES to the user on the database.</li>
              <li>Open <code className="font-mono-tabular">https://yourdomain.com/install.php</code> in Chrome.</li>
              <li>Enter DB credentials and create your initial Administrator account.</li>
              <li>Verify <code className="font-mono-tabular">database.sql</code> tables imported cleanly (or import via phpMyAdmin).</li>
              <li>Delete <code className="font-mono-tabular">install.php</code> after setup completes.</li>
              <li>Ensure AutoSSL HTTPS is active so Chrome PWA install works cleanly.</li>
              <li>Complete Institute Settings and click Install App in Chrome.</li>
            </ol>
          </div>
          <div className="rounded-lg border border-slate-200 p-4">
            <div className="font-bold text-slate-900 mb-2">Included PHP &amp; SQL Files ({cpanelFiles.length})</div>
            <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 font-mono-tabular text-[11px] text-slate-600">
              {cpanelFiles.map((f) => (
                <div key={f.path} className="py-1 flex justify-between">
                  <span>{f.path}</span>
                  <span className="text-slate-400">{Math.ceil(f.size / 1024)} KB</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Encrypted Backup & Restore */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-slate-700" />
            <h3 className="font-display text-sm font-bold text-slate-900">Create Encrypted Backup (AES-256-GCM)</h3>
          </div>
          <form onSubmit={handleDownloadEncryptedBackup} className="flex flex-col sm:flex-row gap-2 text-xs">
            <input
              type="password"
              required
              minLength={8}
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="Encryption passphrase (min 8 chars)"
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2"
            />
            <button type="submit" className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 font-semibold text-white">
              <Archive className="w-3.5 h-3.5" />
              Download .sgbak
            </button>
          </form>

          <div className="pt-3 border-t border-slate-100">
            <div className="text-xs font-semibold text-slate-700 mb-2">Automated Server Snapshots</div>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg text-xs max-h-36 overflow-y-auto">
              {serverBackups.map((b) => (
                <div key={b.name} className="px-3 py-2 flex justify-between font-mono-tabular">
                  <span className="truncate">{b.name}</span>
                  <span className="text-slate-400 shrink-0 ml-2">{Math.ceil(b.size / 1024)} KB</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <h3 className="font-display text-sm font-bold text-slate-900">Restore from Encrypted Backup</h3>
          </div>
          <p className="text-xs text-slate-500">
            Enter your decryption passphrase and choose a <code className="font-mono-tabular">.sgbak</code> file to atomically restore all records.
          </p>
          <div className="space-y-3 text-xs">
            <input
              type="password"
              value={restorePassphrase}
              onChange={(e) => setRestorePassphrase(e.target.value)}
              placeholder="Decryption passphrase"
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
            />
            <label className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-4 py-2 font-semibold text-slate-800 cursor-pointer hover:bg-slate-100">
              <Upload className="w-3.5 h-3.5" />
              Select .sgbak File to Restore
              <input type="file" accept=".sgbak,.json" onChange={handleRestoreEncryptedBackup} className="hidden" />
            </label>
          </div>
        </div>
      </div>

      {/* System Activity Logs */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-3">
          <h3 className="font-display text-sm font-bold text-slate-900">Recent System Activity Logs</h3>
        </div>
        <div className="overflow-x-auto max-h-72 overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-2">Timestamp</th>
                <th className="px-4 py-2">User</th>
                <th className="px-4 py-2">Action</th>
                <th className="px-4 py-2">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {activityLogs.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2 font-mono-tabular text-slate-500">{l.created_at}</td>
                  <td className="px-4 py-2 font-semibold">{l.user_name || 'System'}</td>
                  <td className="px-4 py-2 font-mono-tabular">{l.action}</td>
                  <td className="px-4 py-2 text-slate-600">{l.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

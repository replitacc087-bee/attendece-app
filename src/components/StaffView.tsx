import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, Plus, Shield, UserCheck, UserX } from 'lucide-react';
import { apiFetch, type AuthUser } from '../lib/api';

interface StaffRow {
  id: number;
  staff_code: string;
  full_name: string;
  username: string;
  email: string;
  phone: string;
  designation: string;
  role: 'admin' | 'sub_admin' | 'teacher';
  whatsapp_permission: number;
  is_active: number;
}

interface AcademicOverview {
  sessions: Array<{ id: number; name: string; is_active: number }>;
  classes: Array<{ id: number; name: string }>;
}

export const StaffView: React.FC<{ user: AuthUser; onToast: (msg: string, type?: 'success' | 'error') => void }> = ({
  user,
  onToast,
}) => {
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [overview, setOverview] = useState<AcademicOverview | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<StaffRow | null>(null);

  const [form, setForm] = useState({
    full_name: '',
    username: '',
    email: '',
    phone: '',
    designation: 'Teacher',
    role: 'teacher' as 'admin' | 'sub_admin' | 'teacher',
    password: '',
    whatsapp_permission: true,
    is_active: true,
    assigned_class_ids: [] as number[],
  });

  const loadData = useCallback(async () => {
    try {
      const [stRes, ovRes] = await Promise.all([
        apiFetch<{ staff: StaffRow[] }>('/api/staff'),
        apiFetch<AcademicOverview>('/api/academic/overview'),
      ]);
      setStaff(stRes.staff);
      setOverview(ovRes);
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  }, [onToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      full_name: '',
      username: '',
      email: '',
      phone: '',
      designation: 'Teacher',
      role: 'teacher',
      password: '',
      whatsapp_permission: true,
      is_active: true,
      assigned_class_ids: [],
    });
    setShowModal(true);
  };

  const openEdit = (s: StaffRow) => {
    setEditing(s);
    setForm({
      full_name: s.full_name,
      username: s.username,
      email: s.email,
      phone: s.phone,
      designation: s.designation,
      role: s.role,
      password: '',
      whatsapp_permission: s.whatsapp_permission === 1,
      is_active: s.is_active === 1,
      assigned_class_ids: [],
    });
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await apiFetch(`/api/staff/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            full_name: form.full_name,
            email: form.email,
            phone: form.phone,
            designation: form.designation,
            role: form.role,
            whatsapp_permission: form.whatsapp_permission,
            is_active: form.is_active,
            new_password: form.password || undefined,
          }),
        });
        onToast('Staff account updated.');
      } else {
        await apiFetch('/api/staff', {
          method: 'POST',
          body: JSON.stringify({
            ...form,
            assigned_classes: form.assigned_class_ids.map((cid) => ({ class_id: cid })),
          }),
        });
        onToast('Staff account created.');
      }
      setShowModal(false);
      loadData();
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  };

  const toggleClassPick = (cid: number) => {
    setForm((prev) => ({
      ...prev,
      assigned_class_ids: prev.assigned_class_ids.includes(cid)
        ? prev.assigned_class_ids.filter((id) => id !== cid)
        : [...prev.assigned_class_ids, cid],
    }));
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <h2 className="font-display text-base font-bold text-slate-900">Teachers, Staff &amp; Administrators</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Control role permissions, WhatsApp messaging access, password resets, and account activation.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Staff / Admin
        </button>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Staff ID</th>
                <th className="px-4 py-3 font-semibold">Name &amp; Designation</th>
                <th className="px-4 py-3 font-semibold">Username / Email</th>
                <th className="px-4 py-3 font-semibold">Role</th>
                <th className="px-4 py-3 font-semibold">WhatsApp Access</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {staff.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-mono-tabular text-slate-600">{s.staff_code}</td>
                  <td className="px-4 py-2.5">
                    <div className="font-semibold text-slate-900">{s.full_name}</div>
                    <div className="text-slate-500">{s.designation}</div>
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="font-mono-tabular text-slate-800">{s.username}</div>
                    <div className="text-slate-500">{s.email}</div>
                  </td>
                  <td className="px-4 py-2.5 font-semibold text-slate-800">
                    {s.role === 'admin' ? 'Main Admin' : s.role === 'sub_admin' ? 'Additional Admin' : 'Teacher / Staff'}
                  </td>
                  <td className="px-4 py-2.5">
                    <span className={s.whatsapp_permission === 1 ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>
                      {s.whatsapp_permission === 1 ? 'Yes (Enabled)' : 'No (Disabled)'}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">
                    <span className={`inline-flex items-center gap-1 font-semibold ${s.is_active === 1 ? 'text-emerald-700' : 'text-red-700'}`}>
                      {s.is_active === 1 ? <UserCheck className="w-3.5 h-3.5" /> : <UserX className="w-3.5 h-3.5" />}
                      {s.is_active === 1 ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => openEdit(s)}
                      className="inline-flex items-center gap-1 text-slate-700 hover:text-slate-950 font-semibold"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      Edit / Reset Password
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6">
            <h3 className="font-display text-base font-bold text-slate-900 mb-4 flex items-center gap-2">
              <Shield className="w-4 h-4 text-emerald-600" />
              {editing ? `Edit Account: ${editing.full_name}` : 'Create Teacher or Administrator Account'}
            </h3>
            <form onSubmit={handleSave} className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Full Name *</label>
                <input
                  required
                  value={form.full_name}
                  onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Username *</label>
                <input
                  required
                  disabled={Boolean(editing)}
                  value={form.username}
                  onChange={(e) => setForm({ ...form, username: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Email *</label>
                <input
                  type="email"
                  required
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Phone Number</label>
                <input
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Role *</label>
                <select
                  value={form.role}
                  onChange={(e) => setForm({ ...form, role: e.target.value as StaffRow['role'] })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="teacher">Teacher / Staff</option>
                  <option value="sub_admin">Additional Administrator</option>
                  {user.role === 'admin' && <option value="admin">Main Administrator</option>}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Designation</label>
                <input
                  value={form.designation}
                  onChange={(e) => setForm({ ...form, designation: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">
                  {editing ? 'Reset Password (leave blank to keep current)' : 'Password (min 8 characters) *'}
                </label>
                <input
                  type="password"
                  required={!editing}
                  minLength={editing ? undefined : 8}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              {!editing && form.role === 'teacher' && overview && overview.classes.length > 0 && (
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1.5">Assign Classes</label>
                  <div className="flex flex-wrap gap-2 rounded-lg border border-slate-200 p-2.5">
                    {overview.classes.map((c) => (
                      <label key={c.id} className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={form.assigned_class_ids.includes(c.id)}
                          onChange={() => toggleClassPick(c.id)}
                        />
                        <span>{c.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="sm:col-span-2 flex flex-wrap gap-5 pt-1">
                <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.whatsapp_permission}
                    onChange={(e) => setForm({ ...form, whatsapp_permission: e.target.checked })}
                  />
                  WhatsApp Messaging Permission (Yes)
                </label>
                <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_active}
                    onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                  />
                  Account Active
                </label>
              </div>

              <div className="sm:col-span-2 flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 font-semibold text-white">
                  {editing ? 'Update Account' : 'Create Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

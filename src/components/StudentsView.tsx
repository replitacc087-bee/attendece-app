import React, { useCallback, useEffect, useState } from 'react';
import { Eye, Plus, Search, Upload, UserCheck, UserX } from 'lucide-react';
import { apiFetch, type AuthUser } from '../lib/api';

interface StudentRecord {
  id: number;
  student_code: string;
  full_name: string;
  father_name: string;
  class_id: number;
  class_name: string;
  section_id: number;
  section_name: string;
  roll_number: string;
  admission_number: string;
  dob: string;
  gender: string;
  guardian_contact: string;
  whatsapp_number: string;
  address: string;
  admission_date: string;
  photo_data_url: string | null;
  academic_session_id: number;
  session_name: string;
  status: 'Active' | 'Inactive' | 'Completed' | 'Transferred';
}

interface AcademicOverview {
  sessions: Array<{ id: number; name: string; is_active: number }>;
  classes: Array<{ id: number; name: string }>;
  sections: Array<{ id: number; class_id: number; name: string }>;
}

interface StudentProfileDetail {
  student: StudentRecord;
  progressionHistory: Array<{
    id: number;
    previous_class_name: string;
    previous_section_name: string;
    new_class_name: string | null;
    new_section_name: string | null;
    session_name: string;
    promotion_date: string;
    promotion_type: string;
    outcome_status: string;
    performed_by_name: string;
  }>;
  attendanceSummary: {
    present_days: number;
    absent_days: number;
    leave_days: number;
    no_mark_days: number;
  };
}

export const StudentsView: React.FC<{ user: AuthUser; onToast: (msg: string, type?: 'success' | 'error') => void }> = ({
  user,
  onToast,
}) => {
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [overview, setOverview] = useState<AcademicOverview | null>(null);
  const [search, setSearch] = useState('');
  const [filterClass, setFilterClass] = useState('');
  const [filterStatus, setFilterStatus] = useState('Active');
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const [showForm, setShowForm] = useState(false);
  const [editingStudent, setEditingStudent] = useState<StudentRecord | null>(null);
  const [showCsvModal, setShowCsvModal] = useState(false);
  const [profileDetail, setProfileDetail] = useState<StudentProfileDetail | null>(null);

  // Student form fields
  const [form, setForm] = useState({
    full_name: '',
    father_name: '',
    class_id: 0,
    section_id: 0,
    roll_number: '',
    admission_number: '',
    dob: '',
    gender: 'Male',
    guardian_contact: '',
    whatsapp_number: '',
    address: '',
    admission_date: new Date().toISOString().slice(0, 10),
    academic_session_id: 0,
    photo_data_url: '' as string | null,
  });

  // CSV Import state
  const [csvText, setCsvText] = useState(
    'full_name,father_name,roll_number,admission_number,gender,guardian_contact,whatsapp_number,address\nAyaan Khan,Tariq Khan,101,ADM-2026-101,Male,+923001112233,+923001112233,Lahore'
  );
  const [csvClassId, setCsvClassId] = useState(0);
  const [csvSectionId, setCsvSectionId] = useState(0);
  const [csvSessionId, setCsvSessionId] = useState(0);

  // Individual promotion mini-modal inside profile
  const [promoTargetClass, setPromoTargetClass] = useState(0);
  const [promoTargetSection, setPromoTargetSection] = useState(0);

  const isAdmin = user.role === 'admin' || user.role === 'sub_admin';

  const loadOverviewAndStudents = useCallback(async () => {
    try {
      const ov = await apiFetch<AcademicOverview>('/api/academic/overview');
      setOverview(ov);
      const activeSess = ov.sessions.find((s) => s.is_active === 1) || ov.sessions[0];
      const firstClass = ov.classes[0];
      const firstSec = ov.sections.find((s) => s.class_id === firstClass?.id);
      setCsvClassId((prev) => prev || firstClass?.id || 0);
      setCsvSectionId((prev) => prev || firstSec?.id || 0);
      setCsvSessionId((prev) => prev || activeSess?.id || 0);

      const params = new URLSearchParams();
      if (filterClass) params.set('class_id', filterClass);
      if (filterStatus) params.set('status', filterStatus);
      if (search.trim()) params.set('search', search.trim());
      const stRes = await apiFetch<{ students: StudentRecord[] }>(`/api/students?${params.toString()}`);
      setStudents(stRes.students);
      setPage(1);
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  }, [filterClass, filterStatus, search, onToast]);

  useEffect(() => {
    loadOverviewAndStudents();
  }, [loadOverviewAndStudents]);

  const openAddModal = () => {
    const activeSess = overview?.sessions.find((s) => s.is_active === 1) || overview?.sessions[0];
    const firstClass = overview?.classes[0];
    const firstSec = overview?.sections.find((s) => s.class_id === firstClass?.id);
    setEditingStudent(null);
    setForm({
      full_name: '',
      father_name: '',
      class_id: firstClass?.id || 0,
      section_id: firstSec?.id || 0,
      roll_number: '',
      admission_number: `ADM-${Date.now().toString().slice(-6)}`,
      dob: '',
      gender: 'Male',
      guardian_contact: '',
      whatsapp_number: '',
      address: '',
      admission_date: new Date().toISOString().slice(0, 10),
      academic_session_id: activeSess?.id || 0,
      photo_data_url: null,
    });
    setShowForm(true);
  };

  const openEditModal = (st: StudentRecord) => {
    setEditingStudent(st);
    setForm({
      full_name: st.full_name,
      father_name: st.father_name,
      class_id: st.class_id,
      section_id: st.section_id,
      roll_number: st.roll_number,
      admission_number: st.admission_number,
      dob: st.dob || '',
      gender: st.gender || 'Male',
      guardian_contact: st.guardian_contact || '',
      whatsapp_number: st.whatsapp_number || '',
      address: st.address || '',
      admission_date: st.admission_date || '',
      academic_session_id: st.academic_session_id,
      photo_data_url: st.photo_data_url,
    });
    setShowForm(true);
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      onToast('Only PNG, JPG, and WEBP images are allowed.', 'error');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      onToast('Photo must be under 2 MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setForm((f) => ({ ...f, photo_data_url: String(reader.result) }));
    reader.readAsDataURL(file);
  };

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingStudent) {
        await apiFetch(`/api/students/${editingStudent.id}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
        onToast('Student profile updated.');
      } else {
        await apiFetch('/api/students', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        onToast('Student enrolled successfully.');
      }
      setShowForm(false);
      loadOverviewAndStudents();
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  };

  const handleCsvImport = async (e: React.FormEvent) => {
    e.preventDefault();
    const lines = csvText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) {
      onToast('Include a header row and at least one student row.', 'error');
      return;
    }
    const headers = lines[0].split(',').map((h) => h.trim());
    const rows = lines.slice(1).map((line) => {
      const vals = line.split(',').map((v) => v.trim());
      const obj: Record<string, string> = {};
      headers.forEach((h, idx) => {
        obj[h] = vals[idx] || '';
      });
      return obj;
    });
    try {
      const res = await apiFetch<{ imported: number; errors: string[] }>('/api/students/import-csv', {
        method: 'POST',
        body: JSON.stringify({
          rows,
          class_id: csvClassId,
          section_id: csvSectionId,
          academic_session_id: csvSessionId,
        }),
      });
      onToast(`Imported ${res.imported} student(s).`);
      setShowCsvModal(false);
      loadOverviewAndStudents();
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  };

  const openProfile = async (id: number) => {
    try {
      const detail = await apiFetch<StudentProfileDetail>(`/api/students/${id}`);
      setProfileDetail(detail);
      const nextCls = overview?.classes.find((c) => c.id !== detail.student.class_id) || overview?.classes[0];
      if (nextCls) {
        setPromoTargetClass(nextCls.id);
        const sec = overview?.sections.find((s) => s.class_id === nextCls.id);
        setPromoTargetSection(sec?.id || 0);
      }
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  };

  const handleIndividualStatus = async (studentId: number, status: string) => {
    try {
      await apiFetch(`/api/students/${studentId}/status`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      onToast(`Student marked ${status}.`);
      openProfile(studentId);
      loadOverviewAndStudents();
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  };

  const handleIndividualPromote = async () => {
    if (!profileDetail) return;
    try {
      await apiFetch('/api/promotions/process', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'promote',
          source_class_id: profileDetail.student.class_id,
          source_section_id: profileDetail.student.section_id,
          destination_class_id: promoTargetClass,
          destination_section_id: promoTargetSection,
          academic_session_id: profileDetail.student.academic_session_id,
          student_ids: [profileDetail.student.id],
          promotion_type: 'Individual',
        }),
      });
      onToast('Student promoted individually. Historical attendance preserved.');
      openProfile(profileDetail.student.id);
      loadOverviewAndStudents();
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  };

  const totalPages = Math.max(1, Math.ceil(students.length / pageSize));
  const pagedStudents = students.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, roll #, admission #..."
              className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-1.5 text-sm"
            />
          </div>
          <select
            value={filterClass}
            onChange={(e) => setFilterClass(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          >
            <option value="">All Classes</option>
            {overview?.classes.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {['Active', 'Completed', 'Inactive', 'Transferred', 'All'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setFilterStatus(st)}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                  filterStatus === st ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {isAdmin && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowCsvModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Upload className="w-3.5 h-3.5" />
              CSV Import
            </button>
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Student
            </button>
          </div>
        )}
      </div>

      {/* Students Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Roll #</th>
                <th className="px-4 py-3 font-semibold">Admission #</th>
                <th className="px-4 py-3 font-semibold">Student &amp; Father Name</th>
                <th className="px-4 py-3 font-semibold">Class &amp; Section</th>
                <th className="px-4 py-3 font-semibold">WhatsApp / Contact</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagedStudents.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    No students match the selected filters.
                  </td>
                </tr>
              ) : (
                pagedStudents.map((st) => (
                  <tr key={st.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-mono-tabular font-semibold text-slate-900">{st.roll_number}</td>
                    <td className="px-4 py-2.5 font-mono-tabular text-slate-600">{st.admission_number}</td>
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-slate-900">{st.full_name}</div>
                      <div className="text-slate-500">{st.father_name || '—'}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      {st.class_name} · Section {st.section_name}
                    </td>
                    <td className="px-4 py-2.5 font-mono-tabular text-slate-600">
                      {st.whatsapp_number || st.guardian_contact || '—'}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`font-semibold ${
                          st.status === 'Active'
                            ? 'text-emerald-700'
                            : st.status === 'Completed'
                              ? 'text-slate-900'
                              : st.status === 'Transferred'
                                ? 'text-amber-700'
                                : 'text-red-700'
                        }`}
                      >
                        {st.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openProfile(st.id)}
                        className="inline-flex items-center gap-1 text-slate-700 hover:text-slate-950 font-semibold mr-3"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Profile
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => openEditModal(st)}
                          className="text-slate-600 hover:text-slate-950 font-medium"
                        >
                          Edit
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-2.5 text-xs text-slate-600">
            <span>
              Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, students.length)} of {students.length}
            </span>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={page === 1}
                onClick={() => setPage((p) => p - 1)}
                className="rounded border border-slate-300 px-2.5 py-1 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page === totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="rounded border border-slate-300 px-2.5 py-1 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Add / Edit Student Modal */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6">
            <h3 className="font-display text-base font-bold text-slate-900 mb-4">
              {editingStudent ? 'Edit Student Record' : 'Enroll New Student'}
            </h3>
            <form onSubmit={handleSaveStudent} className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Student Full Name *</label>
                <input
                  required
                  value={form.full_name}
                  onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Father&apos;s Name</label>
                <input
                  value={form.father_name}
                  onChange={(e) => setForm({ ...form, father_name: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Class *</label>
                <select
                  value={form.class_id}
                  onChange={(e) => {
                    const cid = Number(e.target.value);
                    const sec = overview?.sections.find((s) => s.class_id === cid);
                    setForm({ ...form, class_id: cid, section_id: sec?.id || 0 });
                  }}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {overview?.classes.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Section *</label>
                <select
                  value={form.section_id}
                  onChange={(e) => setForm({ ...form, section_id: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {overview?.sections
                    .filter((s) => s.class_id === form.class_id)
                    .map((sec) => (
                      <option key={sec.id} value={sec.id}>{sec.name}</option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Roll Number *</label>
                <input
                  required
                  value={form.roll_number}
                  onChange={(e) => setForm({ ...form, roll_number: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-tabular"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Admission Number *</label>
                <input
                  required
                  value={form.admission_number}
                  onChange={(e) => setForm({ ...form, admission_number: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-tabular"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Academic Session *</label>
                <select
                  value={form.academic_session_id}
                  onChange={(e) => setForm({ ...form, academic_session_id: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {overview?.sessions.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Gender</label>
                <select
                  value={form.gender}
                  onChange={(e) => setForm({ ...form, gender: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option>Male</option>
                  <option>Female</option>
                  <option>Other</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Date of Birth</label>
                <input
                  type="date"
                  value={form.dob}
                  onChange={(e) => setForm({ ...form, dob: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Admission Date</label>
                <input
                  type="date"
                  value={form.admission_date}
                  onChange={(e) => setForm({ ...form, admission_date: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Guardian Contact</label>
                <input
                  value={form.guardian_contact}
                  onChange={(e) => setForm({ ...form, guardian_contact: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-tabular"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">WhatsApp Number</label>
                <input
                  value={form.whatsapp_number}
                  onChange={(e) => setForm({ ...form, whatsapp_number: e.target.value })}
                  placeholder="Include country code e.g. 92300..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-tabular"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Home Address</label>
                <input
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Student Photograph (PNG/JPG/WEBP)</label>
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handlePhotoUpload} className="text-xs" />
              </div>
              <div className="sm:col-span-2 flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 font-semibold text-white">
                  {editingStudent ? 'Save Changes' : 'Save Student'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CSV Import Modal */}
      {showCsvModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6">
            <h3 className="font-display text-base font-bold text-slate-900 mb-3">Import Students via CSV</h3>
            <form onSubmit={handleCsvImport} className="space-y-3 text-xs">
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={csvSessionId}
                  onChange={(e) => setCsvSessionId(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 px-2.5 py-2"
                >
                  {overview?.sessions.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
                <select
                  value={csvClassId}
                  onChange={(e) => {
                    const cid = Number(e.target.value);
                    setCsvClassId(cid);
                    const sec = overview?.sections.find((s) => s.class_id === cid);
                    setCsvSectionId(sec?.id || 0);
                  }}
                  className="rounded-lg border border-slate-300 px-2.5 py-2"
                >
                  {overview?.classes.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                <select
                  value={csvSectionId}
                  onChange={(e) => setCsvSectionId(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 px-2.5 py-2"
                >
                  {overview?.sections
                    .filter((s) => s.class_id === csvClassId)
                    .map((sec) => (
                      <option key={sec.id} value={sec.id}>Section {sec.name}</option>
                    ))}
                </select>
              </div>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  file.text().then(setCsvText);
                }}
                className="block w-full text-xs"
              />
              <textarea
                rows={7}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                className="w-full rounded-lg border border-slate-300 p-2.5 font-mono-tabular text-xs"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCsvModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 font-semibold text-white">
                  Import Students
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Student Profile & Individual Lifecycle Modal */}
      {profileDetail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div className="flex items-center gap-4">
                {profileDetail.student.photo_data_url ? (
                  <img
                    src={profileDetail.student.photo_data_url}
                    alt={profileDetail.student.full_name}
                    className="h-16 w-16 rounded-xl object-cover border border-slate-200"
                  />
                ) : (
                  <div className="h-16 w-16 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center font-display text-lg font-bold text-slate-500">
                    {profileDetail.student.full_name.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div>
                  <h3 className="font-display text-lg font-bold text-slate-900">{profileDetail.student.full_name}</h3>
                  <p className="text-xs text-slate-500">
                    {profileDetail.student.class_name} · Section {profileDetail.student.section_name} · Roll #{profileDetail.student.roll_number} · Status: <strong>{profileDetail.student.status}</strong>
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Father: {profileDetail.student.father_name || '—'} · Adm #{profileDetail.student.admission_number} · Session {profileDetail.student.session_name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setProfileDetail(null)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                Close
              </button>
            </div>

            {/* Historical Attendance Summary */}
            <div className="grid grid-cols-4 gap-3 text-center">
              <div className="rounded-lg border border-slate-200 p-3">
                <div className="text-xs text-slate-500">Present</div>
                <div className="font-mono-tabular text-lg font-bold text-emerald-700">
                  {profileDetail.attendanceSummary.present_days || 0}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <div className="text-xs text-slate-500">Absent</div>
                <div className="font-mono-tabular text-lg font-bold text-red-700">
                  {profileDetail.attendanceSummary.absent_days || 0}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <div className="text-xs text-slate-500">Leave</div>
                <div className="font-mono-tabular text-lg font-bold text-amber-700">
                  {profileDetail.attendanceSummary.leave_days || 0}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <div className="text-xs text-slate-500">No Mark</div>
                <div className="font-mono-tabular text-lg font-bold text-slate-600">
                  {profileDetail.attendanceSummary.no_mark_days || 0}
                </div>
              </div>
            </div>

            {/* Individual Lifecycle Controls */}
            {isAdmin && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="text-xs font-bold text-slate-800">Individual Student Progression &amp; Lifecycle</div>
                {profileDetail.student.status === 'Active' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={promoTargetClass}
                      onChange={(e) => {
                        const cid = Number(e.target.value);
                        setPromoTargetClass(cid);
                        const sec = overview?.sections.find((s) => s.class_id === cid);
                        setPromoTargetSection(sec?.id || 0);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      {overview?.classes.map((c) => (
                        <option key={c.id} value={c.id}>Promote to {c.name}</option>
                      ))}
                    </select>
                    <select
                      value={promoTargetSection}
                      onChange={(e) => setPromoTargetSection(Number(e.target.value))}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      {overview?.sections
                        .filter((s) => s.class_id === promoTargetClass)
                        .map((sec) => (
                          <option key={sec.id} value={sec.id}>Section {sec.name}</option>
                        ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleIndividualPromote}
                      className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      Promote Student
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  {profileDetail.student.status === 'Active' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleIndividualStatus(profileDetail.student.id, 'Completed')}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        Mark as Completed
                      </button>
                      <button
                        type="button"
                        onClick={() => handleIndividualStatus(profileDetail.student.id, 'Transferred')}
                        className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-800"
                      >
                        Transfer Student
                      </button>
                      <button
                        type="button"
                        onClick={() => handleIndividualStatus(profileDetail.student.id, 'Inactive')}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700"
                      >
                        <UserX className="w-3.5 h-3.5" />
                        Deactivate Student
                      </button>
                    </>
                  )}
                  {(profileDetail.student.status === 'Inactive' || profileDetail.student.status === 'Transferred') && (
                    <button
                      type="button"
                      onClick={() => handleIndividualStatus(profileDetail.student.id, 'Active')}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Reactivate Student
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Progression History */}
            <div>
              <h4 className="text-xs font-bold text-slate-800 mb-2">Student Progression History</h4>
              {profileDetail.progressionHistory.length === 0 ? (
                <p className="text-xs text-slate-400">No promotions or lifecycle transitions recorded yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-xs">
                  {profileDetail.progressionHistory.map((h) => (
                    <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <div>
                        <span className="font-semibold text-slate-900">{h.outcome_status}</span> ·{' '}
                        {h.previous_class_name} ({h.previous_section_name}) →{' '}
                        {h.new_class_name ? `${h.new_class_name} (${h.new_section_name})` : 'Graduated / Archived'}
                      </div>
                      <div className="text-slate-500 font-mono-tabular">
                        {h.promotion_date} · {h.performed_by_name}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

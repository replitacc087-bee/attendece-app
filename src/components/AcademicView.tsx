import React, { useCallback, useEffect, useState } from 'react';
import { Check, Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';

interface AcademicOverview {
  sessions: Array<{ id: number; name: string; start_date: string; end_date: string; is_active: number }>;
  classes: Array<{ id: number; name: string; sort_order: number; is_final_class: number; subjects: string }>;
  sections: Array<{ id: number; class_id: number; name: string }>;
  assignments: Array<{
    id: number;
    teacher_id: number;
    teacher_name: string;
    teacher_username: string;
    class_id: number;
    class_name: string;
    section_id: number | null;
    section_name: string | null;
    academic_session_id: number;
    session_name: string;
  }>;
}

interface StaffUser {
  id: number;
  full_name: string;
  role: string;
  is_active: number;
}

export const AcademicView: React.FC<{ onToast: (msg: string, type?: 'success' | 'error') => void }> = ({ onToast }) => {
  const [overview, setOverview] = useState<AcademicOverview | null>(null);
  const [teachers, setTeachers] = useState<StaffUser[]>([]);

  // New session
  const [sessName, setSessName] = useState('');
  const [sessStart, setSessStart] = useState('');
  const [sessEnd, setSessEnd] = useState('');
  const [sessActive, setSessActive] = useState(true);

  // New class
  const [clsName, setClsName] = useState('');
  const [clsOrder, setClsOrder] = useState(1);
  const [clsFinal, setClsFinal] = useState(false);
  const [clsSubjects, setClsSubjects] = useState('');
  const [clsSections, setClsSections] = useState('A, B');

  // New section
  const [secClassId, setSecClassId] = useState(0);
  const [secName, setSecName] = useState('');

  // Teacher assignment
  const [assignTeacherId, setAssignTeacherId] = useState(0);
  const [assignClassId, setAssignClassId] = useState(0);
  const [assignSectionId, setAssignSectionId] = useState('');
  const [assignSessionId, setAssignSessionId] = useState(0);

  const loadData = useCallback(async () => {
    try {
      const [ov, st] = await Promise.all([
        apiFetch<AcademicOverview>('/api/academic/overview'),
        apiFetch<{ staff: StaffUser[] }>('/api/staff'),
      ]);
      setOverview(ov);
      const tList = st.staff.filter((u) => u.role === 'teacher' && u.is_active === 1);
      setTeachers(tList);
      setClsOrder(ov.classes.length + 1);
      if (ov.classes[0]) {
        setSecClassId((p) => p || ov.classes[0].id);
        setAssignClassId((p) => p || ov.classes[0].id);
      }
      if (tList[0]) setAssignTeacherId((p) => p || tList[0].id);
      const activeSess = ov.sessions.find((s) => s.is_active === 1) || ov.sessions[0];
      if (activeSess) setAssignSessionId((p) => p || activeSess.id);
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  }, [onToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/academic/sessions', {
        method: 'POST',
        body: JSON.stringify({ name: sessName, start_date: sessStart, end_date: sessEnd, is_active: sessActive }),
      });
      setSessName('');
      onToast('Academic session created.');
      loadData();
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  };

  const handleActivateSession = async (id: number) => {
    try {
      await apiFetch(`/api/academic/sessions/${id}/activate`, { method: 'PATCH' });
      onToast('Active academic session updated.');
      loadData();
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  };

  const handleCreateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/academic/classes', {
        method: 'POST',
        body: JSON.stringify({
          name: clsName,
          sort_order: clsOrder,
          is_final_class: clsFinal,
          subjects: clsSubjects,
          initial_sections: clsSections.split(',').map((s) => s.trim()).filter(Boolean),
        }),
      });
      setClsName('');
      setClsSubjects('');
      setClsFinal(false);
      onToast('Class created.');
      loadData();
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  };

  const handleToggleFinalClass = async (c: AcademicOverview['classes'][number]) => {
    try {
      await apiFetch(`/api/academic/classes/${c.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: c.name,
          sort_order: c.sort_order,
          is_final_class: c.is_final_class === 1 ? false : true,
          subjects: c.subjects,
        }),
      });
      onToast(`Updated final class status for ${c.name}.`);
      loadData();
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  };

  const handleCreateSection = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/academic/sections', {
        method: 'POST',
        body: JSON.stringify({ class_id: secClassId, name: secName }),
      });
      setSecName('');
      onToast('Section added.');
      loadData();
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  };

  const handleAssignTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/academic/assignments', {
        method: 'POST',
        body: JSON.stringify({
          teacher_id: assignTeacherId,
          class_id: assignClassId,
          section_id: assignSectionId ? Number(assignSectionId) : null,
          academic_session_id: assignSessionId,
        }),
      });
      onToast('Teacher assigned to class.');
      loadData();
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  };

  const handleRemoveAssignment = async (id: number) => {
    try {
      await apiFetch(`/api/academic/assignments/${id}`, { method: 'DELETE' });
      onToast('Teacher assignment removed.');
      loadData();
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Academic Sessions & Classes */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h3 className="font-display text-sm font-bold text-slate-900">Academic Sessions</h3>
          <form onSubmit={handleCreateSession} className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
            <input
              required
              value={sessName}
              onChange={(e) => setSessName(e.target.value)}
              placeholder="e.g. 2027-2028"
              className="rounded-lg border border-slate-300 px-3 py-2"
            />
            <input
              type="date"
              required
              value={sessStart}
              onChange={(e) => setSessStart(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-2"
            />
            <input
              type="date"
              required
              value={sessEnd}
              onChange={(e) => setSessEnd(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-2"
            />
            <label className="inline-flex items-center gap-1.5 text-slate-600 sm:col-span-2">
              <input type="checkbox" checked={sessActive} onChange={(e) => setSessActive(e.target.checked)} />
              Set as active session immediately
            </label>
            <button type="submit" className="rounded-lg bg-slate-900 px-3 py-2 font-semibold text-white">
              Add Session
            </button>
          </form>
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg text-xs">
            {overview?.sessions.map((s) => (
              <div key={s.id} className="flex items-center justify-between px-3 py-2.5">
                <div>
                  <span className="font-semibold text-slate-900">{s.name}</span>
                  <span className="ml-2 text-slate-500 font-mono-tabular">
                    {s.start_date} → {s.end_date}
                  </span>
                </div>
                {s.is_active === 1 ? (
                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                    <Check className="w-3.5 h-3.5" /> Active
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleActivateSession(s.id)}
                    className="text-slate-600 hover:text-slate-950 font-semibold underline"
                  >
                    Activate
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Create Class & Section */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h3 className="font-display text-sm font-bold text-slate-900">Create Class &amp; Progression Order</h3>
          <form onSubmit={handleCreateClass} className="grid grid-cols-1 sm:grid-cols-6 gap-2.5 text-xs">
            <input
              required
              value={clsName}
              onChange={(e) => setClsName(e.target.value)}
              placeholder="Class Name (e.g. Nursery, Prep, Grade 1)"
              className="sm:col-span-4 rounded-lg border border-slate-300 px-3 py-2"
            />
            <input
              type="number"
              required
              min={1}
              value={clsOrder}
              onChange={(e) => setClsOrder(Number(e.target.value))}
              title="Progression sort order"
              className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-2 font-mono-tabular"
            />
            <input
              value={clsSections}
              onChange={(e) => setClsSections(e.target.value)}
              placeholder="Sections (e.g. A, B)"
              className="sm:col-span-3 rounded-lg border border-slate-300 px-3 py-2"
            />
            <input
              value={clsSubjects}
              onChange={(e) => setClsSubjects(e.target.value)}
              placeholder="Subjects (optional)"
              className="sm:col-span-3 rounded-lg border border-slate-300 px-3 py-2"
            />
            <label className="sm:col-span-4 inline-flex items-center gap-2 text-slate-700">
              <input type="checkbox" checked={clsFinal} onChange={(e) => setClsFinal(e.target.checked)} />
              Final graduating class (completes students on promotion)
            </label>
            <button type="submit" className="sm:col-span-2 rounded-lg bg-slate-900 px-3 py-2 font-semibold text-white">
              Add Class
            </button>
          </form>

          <div className="pt-2 border-t border-slate-100">
            <h4 className="text-xs font-bold text-slate-700 mb-2">Add Section to Existing Class</h4>
            <form onSubmit={handleCreateSection} className="flex gap-2 text-xs">
              <select
                value={secClassId}
                onChange={(e) => setSecClassId(Number(e.target.value))}
                className="flex-1 rounded-lg border border-slate-300 px-2.5 py-2"
              >
                {overview?.classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <input
                required
                value={secName}
                onChange={(e) => setSecName(e.target.value)}
                placeholder="Section e.g. C"
                className="w-28 rounded-lg border border-slate-300 px-2.5 py-2"
              />
              <button type="submit" className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 font-semibold text-slate-800 hover:bg-slate-50">
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Classes Directory */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-3">
          <h3 className="font-display text-sm font-bold text-slate-900">Class Progression Order &amp; Sections</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Order</th>
                <th className="px-4 py-2.5 font-semibold">Class Name</th>
                <th className="px-4 py-2.5 font-semibold">Sections</th>
                <th className="px-4 py-2.5 font-semibold">Subjects</th>
                <th className="px-4 py-2.5 font-semibold">Final Class</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {overview?.classes.map((c) => {
                const secs = overview.sections.filter((s) => s.class_id === c.id).map((s) => s.name);
                return (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono-tabular">{c.sort_order}</td>
                    <td className="px-4 py-2.5 font-semibold text-slate-900">{c.name}</td>
                    <td className="px-4 py-2.5">{secs.join(', ') || '—'}</td>
                    <td className="px-4 py-2.5 text-slate-500">{c.subjects || '—'}</td>
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => handleToggleFinalClass(c)}
                        className={`font-semibold ${c.is_final_class === 1 ? 'text-emerald-700' : 'text-slate-400 hover:text-slate-700'}`}
                      >
                        {c.is_final_class === 1 ? 'Yes (Graduating)' : 'Set as Final'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Teacher-Class Assignment Manager */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div>
          <h3 className="font-display text-sm font-bold text-slate-900">Teacher-Class Assignments</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Assign multiple teachers to a class or multiple classes to a teacher. Teachers only access classes assigned to them.
          </p>
        </div>

        <form onSubmit={handleAssignTeacher} className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 text-xs">
          <select
            value={assignTeacherId}
            onChange={(e) => setAssignTeacherId(Number(e.target.value))}
            className="rounded-lg border border-slate-300 px-2.5 py-2"
          >
            {teachers.length === 0 && <option value={0}>No active teachers yet</option>}
            {teachers.map((t) => (
              <option key={t.id} value={t.id}>{t.full_name}</option>
            ))}
          </select>
          <select
            value={assignClassId}
            onChange={(e) => { setAssignClassId(Number(e.target.value)); setAssignSectionId(''); }}
            className="rounded-lg border border-slate-300 px-2.5 py-2"
          >
            {overview?.classes.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <select
            value={assignSectionId}
            onChange={(e) => setAssignSectionId(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-2"
          >
            <option value="">All Sections</option>
            {overview?.sections
              .filter((s) => s.class_id === assignClassId)
              .map((sec) => (
                <option key={sec.id} value={sec.id}>Section {sec.name}</option>
              ))}
          </select>
          <select
            value={assignSessionId}
            onChange={(e) => setAssignSessionId(Number(e.target.value))}
            className="rounded-lg border border-slate-300 px-2.5 py-2"
          >
            {overview?.sessions.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          <button
            type="submit"
            disabled={teachers.length === 0}
            className="rounded-lg bg-emerald-600 px-3 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            Assign Teacher
          </button>
        </form>

        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Teacher</th>
                <th className="px-4 py-2.5 font-semibold">Assigned Class</th>
                <th className="px-4 py-2.5 font-semibold">Section</th>
                <th className="px-4 py-2.5 font-semibold">Session</th>
                <th className="px-4 py-2.5 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {overview?.assignments.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                    No teacher-class assignments yet.
                  </td>
                </tr>
              ) : (
                overview?.assignments.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-2.5 font-semibold text-slate-900">{a.teacher_name}</td>
                    <td className="px-4 py-2.5">{a.class_name}</td>
                    <td className="px-4 py-2.5">{a.section_name ? `Section ${a.section_name}` : 'All Sections'}</td>
                    <td className="px-4 py-2.5 font-mono-tabular">{a.session_name}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleRemoveAssignment(a.id)}
                        className="inline-flex items-center gap-1 text-red-600 hover:text-red-800 font-semibold"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

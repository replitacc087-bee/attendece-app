import React, { useCallback, useEffect, useState } from 'react';
import { CalendarOff, Check, Lock, RotateCcw, Save, Unlock } from 'lucide-react';
import { apiFetch, type AuthUser } from '../lib/api';

type AttStatus = 'Present' | 'Absent' | 'Leave' | 'No Mark';

interface SheetStudent {
  id: number;
  student_code: string;
  full_name: string;
  father_name: string;
  roll_number: string;
  admission_number: string;
  attendance_status: AttStatus;
  is_finalized: number | null;
}

interface AcademicOverview {
  sessions: Array<{ id: number; name: string; is_active: number }>;
  classes: Array<{ id: number; name: string }>;
  sections: Array<{ id: number; class_id: number; name: string }>;
}

interface AuditLogRow {
  id: number;
  student_name: string;
  roll_number: string;
  class_name: string;
  attendance_date: string;
  previous_status: string;
  new_status: string;
  changed_by_name: string;
  changed_at: string;
  reason: string;
}

export const AttendanceView: React.FC<{ user: AuthUser; onToast: (msg: string, type?: 'success' | 'error') => void }> = ({
  user,
  onToast,
}) => {
  const [subTab, setSubTab] = useState<'mark' | 'audit'>('mark');
  const [overview, setOverview] = useState<AcademicOverview | null>(null);
  const [sessionId, setSessionId] = useState<number>(0);
  const [classId, setClassId] = useState<number>(0);
  const [sectionId, setSectionId] = useState<number>(0);
  const [date, setDate] = useState<string>(() => new Date().toISOString().slice(0, 10));

  const [offDay, setOffDay] = useState<{ isOffDay: boolean; reason: string }>({ isOffDay: false, reason: '' });
  const [students, setStudents] = useState<SheetStudent[]>([]);
  const [marks, setMarks] = useState<Record<number, AttStatus>>({});
  const [reason, setReason] = useState('');
  const [finalizeDay, setFinalizeDay] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);

  const isAdmin = user.role === 'admin' || user.role === 'sub_admin';

  useEffect(() => {
    apiFetch<AcademicOverview>('/api/academic/overview')
      .then((res) => {
        setOverview(res);
        const activeSess = res.sessions.find((s) => s.is_active === 1) || res.sessions[0];
        if (activeSess) setSessionId(activeSess.id);
        if (res.classes.length > 0) {
          const firstClass = res.classes[0];
          setClassId(firstClass.id);
          const firstSec = res.sections.find((sec) => sec.class_id === firstClass.id);
          if (firstSec) setSectionId(firstSec.id);
        }
      })
      .catch((e) => onToast((e as Error).message, 'error'));
  }, [onToast]);

  const loadSheet = useCallback(async () => {
    if (!sessionId || !classId || !sectionId || !date) return;
    setLoading(true);
    try {
      const res = await apiFetch<{
        offDay: { isOffDay: boolean; reason: string };
        students: SheetStudent[];
      }>(`/api/attendance/sheet?session_id=${sessionId}&class_id=${classId}&section_id=${sectionId}&date=${date}`);
      setOffDay(res.offDay);
      setStudents(res.students);
      const map: Record<number, AttStatus> = {};
      for (const s of res.students) {
        map[s.id] = s.attendance_status || 'No Mark';
      }
      setMarks(map);
    } catch (err) {
      onToast((err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [sessionId, classId, sectionId, date, onToast]);

  useEffect(() => {
    if (subTab === 'mark') {
      loadSheet();
    } else {
      apiFetch<{ logs: AuditLogRow[] }>(`/api/attendance/audit${classId ? `?class_id=${classId}` : ''}`)
        .then((res) => setAuditLogs(res.logs))
        .catch((err) => onToast((err as Error).message, 'error'));
    }
  }, [subTab, loadSheet, classId, onToast]);

  const setAllStatus = (st: AttStatus) => {
    const next: Record<number, AttStatus> = {};
    for (const s of students) next[s.id] = st;
    setMarks(next);
  };

  const handleSave = async () => {
    if (offDay.isOffDay) return;
    setSaving(true);
    try {
      const records = students.map((s) => ({
        student_id: s.id,
        status: marks[s.id] || 'No Mark',
      }));
      const res = await apiFetch<{ savedCount: number; auditedChanges: number }>('/api/attendance/save', {
        method: 'POST',
        body: JSON.stringify({
          session_id: sessionId,
          class_id: classId,
          section_id: sectionId,
          date,
          records,
          reason: reason.trim() || undefined,
          finalize: finalizeDay,
        }),
      });
      onToast(`Saved attendance for ${res.savedCount} student(s).`);
      setReason('');
      loadSheet();
    } catch (err) {
      onToast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleUnfinalize = async () => {
    try {
      await apiFetch('/api/attendance/unfinalize', {
        method: 'POST',
        body: JSON.stringify({ session_id: sessionId, class_id: classId, section_id: sectionId, date }),
      });
      onToast('Attendance sheet unlocked for editing.');
      loadSheet();
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  };

  const sectionsForClass = overview?.sections.filter((s) => s.class_id === classId) || [];
  const counts = students.reduce(
    (acc, s) => {
      const st = marks[s.id] || 'No Mark';
      acc[st]++;
      return acc;
    },
    { Present: 0, Absent: 0, Leave: 0, 'No Mark': 0 } as Record<AttStatus, number>
  );
  const isSheetFinalized = students.some((s) => s.is_finalized === 1);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          <button
            type="button"
            onClick={() => setSubTab('mark')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              subTab === 'mark' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Daily Attendance Sheet
          </button>
          <button
            type="button"
            onClick={() => setSubTab('audit')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              subTab === 'audit' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Edit Audit History
          </button>
        </div>
      </div>

      {subTab === 'mark' ? (
        <>
          {/* Selection Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">1. Academic Session</label>
              <select
                value={sessionId}
                onChange={(e) => setSessionId(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {overview?.sessions.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">2. Class</label>
              <select
                value={classId}
                onChange={(e) => {
                  const cid = Number(e.target.value);
                  setClassId(cid);
                  const sec = overview?.sections.find((x) => x.class_id === cid);
                  setSectionId(sec ? sec.id : 0);
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {overview?.classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">3. Section</label>
              <select
                value={sectionId}
                onChange={(e) => setSectionId(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {sectionsForClass.map((sec) => (
                  <option key={sec.id} value={sec.id}>Section {sec.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">4. Attendance Date</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-tabular"
              />
            </div>
          </div>

          {offDay.isOffDay ? (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-6 flex items-center gap-4">
              <CalendarOff className="w-8 h-8 text-amber-700 shrink-0" />
              <div>
                <h3 className="font-display text-base font-bold text-amber-950">Off Day — Attendance Disabled</h3>
                <p className="text-sm text-amber-800 mt-0.5">
                  {date} is marked as <strong>{offDay.reason}</strong>. Attendance cannot be recorded on institute off days.
                </p>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              {/* Toolbar & Counts */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAllStatus('Present')}
                    disabled={isSheetFinalized && !isAdmin}
                    className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                  >
                    Mark All Present
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllStatus('Absent')}
                    disabled={isSheetFinalized && !isAdmin}
                    className="rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100 disabled:opacity-50"
                  >
                    Mark All Absent
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllStatus('No Mark')}
                    disabled={isSheetFinalized && !isAdmin}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset to No Mark
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs font-mono-tabular">
                  <span className="text-emerald-700 font-semibold">Present: {counts.Present}</span>
                  <span className="text-red-700 font-semibold">Absent: {counts.Absent}</span>
                  <span className="text-amber-700 font-semibold">Leave: {counts.Leave}</span>
                  <span className="text-slate-500 font-semibold">No Mark: {counts['No Mark']}</span>
                </div>
              </div>

              {isSheetFinalized && (
                <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <Lock className="w-3.5 h-3.5 text-slate-700" />
                    This attendance sheet is finalized.
                  </span>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={handleUnfinalize}
                      className="inline-flex items-center gap-1 font-semibold text-slate-900 underline"
                    >
                      <Unlock className="w-3.5 h-3.5" />
                      Reopen Sheet
                    </button>
                  )}
                </div>
              )}

              {loading ? (
                <div className="p-8 text-center text-sm text-slate-500">Loading active students...</div>
              ) : students.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No active students enrolled in this class and section for the selected session.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {students.map((st) => {
                    const current = marks[st.id] || 'No Mark';
                    return (
                      <div
                        key={st.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50/70"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="font-mono-tabular text-xs font-semibold text-slate-500 w-12 shrink-0">
                            #{st.roll_number}
                          </span>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-900 truncate">{st.full_name}</div>
                            <div className="text-xs text-slate-500 truncate">
                              {st.father_name ? `S/D of ${st.father_name} · ` : ''}Adm #{st.admission_number}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {(['Present', 'Absent', 'Leave', 'No Mark'] as AttStatus[]).map((opt) => {
                            const active = current === opt;
                            const activeCls =
                              opt === 'Present'
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : opt === 'Absent'
                                  ? 'bg-red-600 text-white border-red-600'
                                  : opt === 'Leave'
                                    ? 'bg-amber-600 text-white border-amber-600'
                                    : 'bg-slate-800 text-white border-slate-800';
                            return (
                              <button
                                key={opt}
                                type="button"
                                disabled={isSheetFinalized && !isAdmin}
                                onClick={() => setMarks((prev) => ({ ...prev, [st.id]: opt }))}
                                className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                                  active ? activeCls : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                                } disabled:opacity-50`}
                              >
                                {active && <Check className="inline w-3 h-3 mr-1" />}
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {students.length > 0 && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 p-4">
                  <input
                    type="text"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Optional reason for audit log (if modifying existing records)"
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                  <div className="flex items-center gap-3 shrink-0">
                    {isAdmin && (
                      <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={finalizeDay}
                          onChange={(e) => setFinalizeDay(e.target.checked)}
                          className="rounded border-slate-300"
                        />
                        Finalize &amp; Lock Day
                      </label>
                    )}
                    <button
                      type="button"
                      disabled={saving || (isSheetFinalized && !isAdmin)}
                      onClick={handleSave}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {saving ? 'Saving...' : 'Save Attendance'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-4 py-3">
            <h3 className="font-display text-sm font-bold text-slate-900">Attendance Modification Audit History</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Date</th>
                  <th className="px-4 py-2.5 font-semibold">Student</th>
                  <th className="px-4 py-2.5 font-semibold">Class</th>
                  <th className="px-4 py-2.5 font-semibold">Change</th>
                  <th className="px-4 py-2.5 font-semibold">Changed By</th>
                  <th className="px-4 py-2.5 font-semibold">Reason &amp; Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                      No attendance modifications recorded yet.
                    </td>
                  </tr>
                ) : (
                  auditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono-tabular">{log.attendance_date}</td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">
                        {log.student_name} <span className="text-slate-400 font-mono-tabular">#{log.roll_number}</span>
                      </td>
                      <td className="px-4 py-2.5">{log.class_name}</td>
                      <td className="px-4 py-2.5">
                        <span className="text-slate-500">{log.previous_status}</span> →{' '}
                        <span className="font-semibold text-slate-900">{log.new_status}</span>
                      </td>
                      <td className="px-4 py-2.5">{log.changed_by_name}</td>
                      <td className="px-4 py-2.5 text-slate-500">
                        {log.reason} · <span className="font-mono-tabular">{log.changed_at}</span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

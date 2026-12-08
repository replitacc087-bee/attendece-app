import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, GraduationCap } from 'lucide-react';
import { apiFetch } from '../lib/api';

interface AcademicOverview {
  sessions: Array<{ id: number; name: string; is_active: number }>;
  classes: Array<{ id: number; name: string; sort_order: number; is_final_class: number }>;
  sections: Array<{ id: number; class_id: number; name: string }>;
}

interface StudentItem {
  id: number;
  full_name: string;
  father_name: string;
  roll_number: string;
  admission_number: string;
  class_name: string;
  section_name: string;
  status: string;
}

interface HistoryRow {
  id: number;
  student_name: string;
  roll_number: string;
  previous_class_name: string;
  previous_section_name: string;
  new_class_name: string | null;
  new_section_name: string | null;
  session_name: string;
  promotion_date: string;
  promotion_type: string;
  outcome_status: string;
  performed_by_name: string;
}

export const PromotionsView: React.FC<{ onToast: (msg: string, type?: 'success' | 'error') => void }> = ({ onToast }) => {
  const [overview, setOverview] = useState<AcademicOverview | null>(null);
  const [sourceClassId, setSourceClassId] = useState(0);
  const [sourceSectionId, setSourceSectionId] = useState(0);
  const [destClassId, setDestClassId] = useState(0);
  const [destSectionId, setDestSectionId] = useState(0);
  const [targetSessionId, setTargetSessionId] = useState(0);
  const [mode, setMode] = useState<'promote' | 'auto_next' | 'complete'>('promote');
  const [notes, setNotes] = useState('');

  const [eligibleStudents, setEligibleStudents] = useState<StudentItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [showConfirm, setShowConfirm] = useState(false);
  const [processing, setProcessing] = useState(false);

  const loadBase = useCallback(async () => {
    try {
      const [ov, hist] = await Promise.all([
        apiFetch<AcademicOverview>('/api/academic/overview'),
        apiFetch<{ history: HistoryRow[] }>('/api/promotions/history'),
      ]);
      setOverview(ov);
      setHistory(hist.history);
      const activeSess = ov.sessions.find((s) => s.is_active === 1) || ov.sessions[0];
      if (activeSess) setTargetSessionId((p) => p || activeSess.id);
      if (ov.classes[0]) {
        setSourceClassId((p) => p || ov.classes[0].id);
        const firstSec = ov.sections.find((s) => s.class_id === ov.classes[0].id);
        if (firstSec) setSourceSectionId((p) => p || firstSec.id);
      }
      if (ov.classes[1]) {
        setDestClassId((p) => p || ov.classes[1].id);
        const sec2 = ov.sections.find((s) => s.class_id === ov.classes[1].id);
        if (sec2) setDestSectionId((p) => p || sec2.id);
      }
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  }, [onToast]);

  useEffect(() => {
    loadBase();
  }, [loadBase]);

  const loadStudents = useCallback(async () => {
    if (!sourceClassId) return;
    const params = new URLSearchParams({ class_id: String(sourceClassId), status: 'Active' });
    if (sourceSectionId) params.set('section_id', String(sourceSectionId));
    const res = await apiFetch<{ students: StudentItem[] }>(`/api/students?${params.toString()}`);
    setEligibleStudents(res.students);
    setSelectedIds(res.students.map((s) => s.id));
  }, [sourceClassId, sourceSectionId]);

  useEffect(() => {
    loadStudents();
  }, [loadStudents]);

  const sourceClassObj = overview?.classes.find((c) => c.id === sourceClassId);
  const nextAutoClass = sourceClassObj
    ? overview?.classes.find((c) => c.sort_order > sourceClassObj.sort_order)
    : undefined;
  const destClassObj =
    mode === 'auto_next'
      ? nextAutoClass
      : mode === 'complete'
        ? undefined
        : overview?.classes.find((c) => c.id === destClassId);

  const includedStudents = eligibleStudents.filter((s) => selectedIds.includes(s.id));
  const excludedStudents = eligibleStudents.filter((s) => !selectedIds.includes(s.id));

  const toggleStudent = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleConfirmProcess = async () => {
    setProcessing(true);
    try {
      const res = await apiFetch<{ processed: number; skipped: string[]; effectiveMode: string }>('/api/promotions/process', {
        method: 'POST',
        body: JSON.stringify({
          mode,
          source_class_id: sourceClassId,
          source_section_id: sourceSectionId || null,
          destination_class_id: mode === 'promote' ? destClassId : null,
          destination_section_id: mode === 'promote' ? destSectionId : null,
          academic_session_id: targetSessionId,
          student_ids: selectedIds,
          promotion_type: selectedIds.length === eligibleStudents.length ? 'Whole Class' : 'Selected Students',
          notes,
        }),
      });
      onToast(`Processed ${res.processed} student(s) (${res.effectiveMode}). Historical attendance preserved.`);
      setShowConfirm(false);
      loadStudents();
      loadBase();
    } catch (err) {
      onToast((err as Error).message, 'error');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">Class Promotion &amp; Final Class Completion</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Promotes active students inside an atomic transaction while keeping all historical attendance tied to its original class and session.
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {[
              { id: 'promote', label: 'Selected Class' },
              { id: 'auto_next', label: 'Auto Next Class' },
              { id: 'complete', label: 'Final Completion' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id as 'promote' | 'auto_next' | 'complete')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  mode === m.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <div>
            <label className="block font-semibold text-slate-600 mb-1">Current Class</label>
            <select
              value={sourceClassId}
              onChange={(e) => {
                const cid = Number(e.target.value);
                setSourceClassId(cid);
                setSourceSectionId(0);
              }}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
            >
              {overview?.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}{c.is_final_class === 1 ? ' (Final)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-semibold text-slate-600 mb-1">Current Section</label>
            <select
              value={sourceSectionId}
              onChange={(e) => setSourceSectionId(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
            >
              <option value={0}>All Sections</option>
              {overview?.sections
                .filter((s) => s.class_id === sourceClassId)
                .map((sec) => (
                  <option key={sec.id} value={sec.id}>Section {sec.name}</option>
                ))}
            </select>
          </div>

          <div>
            <label className="block font-semibold text-slate-600 mb-1">Target Academic Session</label>
            <select
              value={targetSessionId}
              onChange={(e) => setTargetSessionId(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
            >
              {overview?.sessions.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>

          {mode === 'promote' && (
            <>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Destination Class</label>
                <select
                  value={destClassId}
                  onChange={(e) => {
                    const cid = Number(e.target.value);
                    setDestClassId(cid);
                    const sec = overview?.sections.find((s) => s.class_id === cid);
                    setDestSectionId(sec?.id || 0);
                  }}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                >
                  {overview?.classes.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Destination Section</label>
                <select
                  value={destSectionId}
                  onChange={(e) => setDestSectionId(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                >
                  {overview?.sections
                    .filter((s) => s.class_id === destClassId)
                    .map((sec) => (
                      <option key={sec.id} value={sec.id}>Section {sec.name}</option>
                    ))}
                </select>
              </div>
            </>
          )}

          {mode === 'auto_next' && (
            <div className="lg:col-span-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 flex items-center text-xs text-slate-700">
              {sourceClassObj?.is_final_class === 1 || !nextAutoClass ? (
                <span>
                  Next step: <strong>Final Class Completion</strong> (graduates students)
                </span>
              ) : (
                <span>
                  Automatic target: <strong>{nextAutoClass.name}</strong>
                </span>
              )}
            </div>
          )}

          {mode === 'complete' && (
            <div className="lg:col-span-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 flex items-center gap-2 text-xs text-emerald-900">
              <GraduationCap className="w-4 h-4 shrink-0" />
              <span>Marks selected students as Completed &amp; excludes them from daily attendance lists.</span>
            </div>
          )}
        </div>

        {/* Eligible Active Student List */}
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 w-10">
                  <input
                    type="checkbox"
                    checked={eligibleStudents.length > 0 && selectedIds.length === eligibleStudents.length}
                    onChange={(e) =>
                      setSelectedIds(e.target.checked ? eligibleStudents.map((s) => s.id) : [])
                    }
                  />
                </th>
                <th className="px-4 py-2.5 font-semibold">Roll #</th>
                <th className="px-4 py-2.5 font-semibold">Student Name</th>
                <th className="px-4 py-2.5 font-semibold">Father Name</th>
                <th className="px-4 py-2.5 font-semibold">Section</th>
                <th className="px-4 py-2.5 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {eligibleStudents.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    No active students eligible in this class/section.
                  </td>
                </tr>
              ) : (
                eligibleStudents.map((st) => (
                  <tr key={st.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(st.id)}
                        onChange={() => toggleStudent(st.id)}
                      />
                    </td>
                    <td className="px-4 py-2.5 font-mono-tabular">{st.roll_number}</td>
                    <td className="px-4 py-2.5 font-semibold text-slate-900">{st.full_name}</td>
                    <td className="px-4 py-2.5 text-slate-600">{st.father_name || '—'}</td>
                    <td className="px-4 py-2.5">Section {st.section_name}</td>
                    <td className="px-4 py-2.5 text-emerald-700 font-semibold">{st.status}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional promotion batch note (e.g. Annual Examination 2026)"
            className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <button
            type="button"
            disabled={selectedIds.length === 0}
            onClick={() => setShowConfirm(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
          >
            Review &amp; Confirm ({selectedIds.length} Selected)
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Progression History */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-3">
          <h3 className="font-display text-sm font-bold text-slate-900">Student Progression History</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Date</th>
                <th className="px-4 py-2.5 font-semibold">Student</th>
                <th className="px-4 py-2.5 font-semibold">Previous Class</th>
                <th className="px-4 py-2.5 font-semibold">Destination</th>
                <th className="px-4 py-2.5 font-semibold">Type &amp; Outcome</th>
                <th className="px-4 py-2.5 font-semibold">Session</th>
                <th className="px-4 py-2.5 font-semibold">Performed By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {history.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                    No promotion or completion records yet.
                  </td>
                </tr>
              ) : (
                history.map((h) => (
                  <tr key={h.id}>
                    <td className="px-4 py-2.5 font-mono-tabular">{h.promotion_date}</td>
                    <td className="px-4 py-2.5 font-semibold text-slate-900">
                      {h.student_name} <span className="text-slate-400 font-mono-tabular">#{h.roll_number}</span>
                    </td>
                    <td className="px-4 py-2.5">
                      {h.previous_class_name} ({h.previous_section_name})
                    </td>
                    <td className="px-4 py-2.5">
                      {h.new_class_name ? `${h.new_class_name} (${h.new_section_name})` : 'Graduated / Completed'}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="font-semibold text-slate-900">{h.outcome_status}</span> · {h.promotion_type}
                    </td>
                    <td className="px-4 py-2.5 font-mono-tabular">{h.session_name}</td>
                    <td className="px-4 py-2.5">{h.performed_by_name}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mandatory Pre-Processing Confirmation Modal */}
      {showConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900">Confirm Class Progression</h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
              <div>
                <div className="text-slate-500">Current Class</div>
                <div className="font-semibold text-slate-900">{sourceClassObj?.name}</div>
              </div>
              <div>
                <div className="text-slate-500">Destination</div>
                <div className="font-semibold text-emerald-700">
                  {destClassObj ? destClassObj.name : 'Final Class Completion'}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Students Included</div>
                <div className="font-mono-tabular font-bold text-slate-900">{includedStudents.length}</div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <div className="font-semibold text-slate-800 mb-1.5">
                  Students to Process ({includedStudents.length})
                </div>
                <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
                  {includedStudents.map((s) => (
                    <div key={s.id} className="px-3 py-1.5 flex justify-between">
                      <span>{s.full_name}</span>
                      <span className="font-mono-tabular text-slate-500">#{s.roll_number}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <div className="font-semibold text-slate-800 mb-1.5">
                  Excluded from Promotion ({excludedStudents.length})
                </div>
                <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
                  {excludedStudents.length === 0 ? (
                    <div className="px-3 py-3 text-slate-400">None excluded</div>
                  ) : (
                    excludedStudents.map((s) => (
                      <div key={s.id} className="px-3 py-1.5 flex justify-between text-slate-500">
                        <span>{s.full_name}</span>
                        <span className="font-mono-tabular">#{s.roll_number}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setShowConfirm(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={processing}
                onClick={handleConfirmProcess}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {processing ? 'Processing...' : 'Confirm & Execute'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

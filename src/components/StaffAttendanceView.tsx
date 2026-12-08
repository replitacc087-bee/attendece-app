import React, { useCallback, useEffect, useState } from 'react';
import { Calendar, CheckCircle2, Clock, Download, LogIn, LogOut, Printer, Users } from 'lucide-react';
import { apiFetch, type AuthUser } from '../lib/api';

interface StaffSelfLog {
  id: number;
  user_id: number;
  work_date: string;
  check_in_time: string | null;
  check_out_time: string | null;
  status: 'Present' | 'Late' | 'Half Day' | 'Leave' | 'Absent';
  notes: string;
}

interface StaffMeResponse {
  today: string;
  currentTime: string;
  month: string;
  offDay: { isOffDay: boolean; reason: string };
  todayLog: StaffSelfLog | null;
  logs: StaffSelfLog[];
  summary: {
    present_days: number | null;
    late_days: number | null;
    half_days: number | null;
    leave_days: number | null;
    absent_days: number | null;
  };
}

interface LedgerDailyRow {
  user_id: number;
  staff_code: string | null;
  full_name: string;
  designation: string;
  role: string;
  log_id: number | null;
  work_date: string | null;
  check_in_time: string | null;
  check_out_time: string | null;
  status: 'Present' | 'Late' | 'Half Day' | 'Leave' | 'Absent' | null;
  notes: string | null;
}

interface LedgerSummaryRow {
  user_id: number;
  staff_code: string | null;
  full_name: string;
  designation: string;
  role: string;
  present_days: number;
  late_days: number;
  half_days: number;
  leave_days: number;
  absent_days: number;
}

interface LedgerResponse {
  date: string;
  month: string;
  offDay: { isOffDay: boolean; reason: string };
  dailySheet: LedgerDailyRow[];
  monthlySummary: LedgerSummaryRow[];
}

export const StaffAttendanceView: React.FC<{
  user: AuthUser;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}> = ({ user, onToast }) => {
  const isAdmin = user.role === 'admin' || user.role === 'sub_admin';
  const [meData, setMeData] = useState<StaffMeResponse | null>(null);
  const [ledger, setLedger] = useState<LedgerResponse | null>(null);
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [ledgerDate, setLedgerDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [shiftNote, setShiftNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Admin manual edit modal state
  const [editingRow, setEditingRow] = useState<LedgerDailyRow | null>(null);
  const [editForm, setEditForm] = useState({
    status: 'Present' as 'Present' | 'Late' | 'Half Day' | 'Leave' | 'Absent',
    check_in_time: '',
    check_out_time: '',
    notes: '',
  });

  const loadData = useCallback(async () => {
    try {
      const me = await apiFetch<StaffMeResponse>(`/api/staff-attendance/me?month=${encodeURIComponent(month)}`);
      setMeData(me);
      if (isAdmin) {
        const lg = await apiFetch<LedgerResponse>(
          `/api/staff-attendance/ledger?date=${encodeURIComponent(ledgerDate)}&month=${encodeURIComponent(month)}`
        );
        setLedger(lg);
      }
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  }, [isAdmin, ledgerDate, month, onToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCheckIn = async () => {
    setSubmitting(true);
    try {
      await apiFetch('/api/staff-attendance/check-in', {
        method: 'POST',
        body: JSON.stringify({ notes: shiftNote }),
      });
      setShiftNote('');
      onToast('Checked in for today.');
      loadData();
    } catch (err) {
      onToast((err as Error).message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckOut = async () => {
    setSubmitting(true);
    try {
      await apiFetch('/api/staff-attendance/check-out', {
        method: 'POST',
        body: JSON.stringify({ notes: shiftNote }),
      });
      setShiftNote('');
      onToast('Checked out for today.');
      loadData();
    } catch (err) {
      onToast((err as Error).message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const openAdminEdit = (row: LedgerDailyRow) => {
    setEditingRow(row);
    setEditForm({
      status: row.status || 'Present',
      check_in_time: row.check_in_time || '',
      check_out_time: row.check_out_time || '',
      notes: row.notes || '',
    });
  };

  const handleAdminSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRow) return;
    try {
      await apiFetch('/api/staff-attendance/admin-mark', {
        method: 'POST',
        body: JSON.stringify({
          user_id: editingRow.user_id,
          work_date: ledgerDate,
          status: editForm.status,
          check_in_time: editForm.check_in_time,
          check_out_time: editForm.check_out_time,
          notes: editForm.notes,
        }),
      });
      onToast(`Updated attendance for ${editingRow.full_name}.`);
      setEditingRow(null);
      loadData();
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  };

  const exportCsv = () => {
    if (!ledger) return;
    const headers = ['Staff Code', 'Name', 'Role', 'Date', 'Status', 'Check In', 'Check Out', 'Notes'];
    const lines = [
      headers.join(','),
      ...ledger.dailySheet.map((r) =>
        [
          r.staff_code || '',
          `"${(r.full_name || '').replace(/"/g, '""')}"`,
          r.role,
          ledger.date,
          r.status || 'Not Marked',
          r.check_in_time || '',
          r.check_out_time || '',
          `"${(r.notes || '').replace(/"/g, '""')}"`,
        ].join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `staff-attendance-${ledger.date}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const statusStyle = (status: string | null) => {
    switch (status) {
      case 'Present':
        return 'text-emerald-700 bg-emerald-50 border-emerald-200';
      case 'Late':
      case 'Half Day':
      case 'Leave':
        return 'text-amber-700 bg-amber-50 border-amber-200';
      case 'Absent':
        return 'text-red-700 bg-red-50 border-red-200';
      default:
        return 'text-slate-600 bg-slate-50 border-slate-200';
    }
  };

  const checkedIn = Boolean(meData?.todayLog?.check_in_time);
  const checkedOut = Boolean(meData?.todayLog?.check_out_time);

  return (
    <div className="space-y-5">
      {/* Personal Staff Self-Attendance Card */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">My Daily Shift Attendance</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {user.full_name} · {user.designation} · Date:{' '}
              <span className="font-mono-tabular font-semibold text-slate-700">{meData?.today || '—'}</span>
              {meData?.currentTime ? (
                <>
                  {' '}· Institute Time: <span className="font-mono-tabular">{meData.currentTime}</span>
                </>
              ) : null}
            </p>
            {meData?.offDay?.isOffDay && (
              <p className="text-xs text-amber-700 mt-1 font-medium">
                Scheduled Off Day: {meData.offDay.reason}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={submitting || checkedIn}
              onClick={handleCheckIn}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-45 min-h-[40px]"
            >
              <LogIn className="w-4 h-4" />
              {checkedIn ? `Checked In (${meData?.todayLog?.check_in_time})` : 'Check In'}
            </button>
            <button
              type="button"
              disabled={submitting || !checkedIn || checkedOut}
              onClick={handleCheckOut}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45 min-h-[40px]"
            >
              <LogOut className="w-4 h-4" />
              {checkedOut ? `Checked Out (${meData?.todayLog?.check_out_time})` : 'Check Out'}
            </button>
          </div>
        </div>

        <div className="grid md:grid-cols-5 gap-3 items-center pt-2 border-t border-slate-100">
          <div className="md:col-span-2">
            <input
              type="text"
              value={shiftNote}
              onChange={(e) => setShiftNote(e.target.value)}
              placeholder="Optional note for check-in / check-out (e.g. Gate duty)"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div className="text-xs text-slate-600 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>Present ({month}): <strong className="font-mono-tabular text-slate-900">{meData?.summary?.present_days || 0}</strong></span>
          </div>
          <div className="text-xs text-slate-600 flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-600 shrink-0" />
            <span>Late / Leave: <strong className="font-mono-tabular text-slate-900">{(meData?.summary?.late_days || 0) + (meData?.summary?.leave_days || 0)}</strong></span>
          </div>
          <div className="text-xs text-slate-600 flex items-center gap-2">
            <Calendar className="w-4 h-4 text-slate-500 shrink-0" />
            <input
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-mono-tabular"
            />
          </div>
        </div>

        {/* Own monthly logs for teachers / non-admin staff or quick personal history */}
        <div className="rounded-lg border border-slate-200 overflow-hidden">
          <div className="bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 border-b border-slate-200">
            My Monthly Shift Log ({month})
          </div>
          {!meData || meData.logs.length === 0 ? (
            <div className="p-4 text-xs text-slate-500 text-center">No staff attendance logs recorded for {month}.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Check In</th>
                    <th className="px-4 py-2.5">Check Out</th>
                    <th className="px-4 py-2.5">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {meData.logs.map((row) => (
                    <tr key={row.id}>
                      <td className="px-4 py-2.5 font-mono-tabular font-medium text-slate-900">{row.work_date}</td>
                      <td className="px-4 py-2.5">
                        <span className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-semibold ${statusStyle(row.status)}`}>
                          {row.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono-tabular text-slate-700">{row.check_in_time || '—'}</td>
                      <td className="px-4 py-2.5 font-mono-tabular text-slate-700">{row.check_out_time || '—'}</td>
                      <td className="px-4 py-2.5 text-slate-600">{row.notes || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Admin Staff Attendance Roster & Monthly Summary */}
      {isAdmin && ledger && (
        <>
          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                  <Users className="w-4 h-4 text-slate-600" />
                  Daily Staff Attendance Roster
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Review check-in/out times and update staff attendance for any date.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 no-print">
                <input
                  type="date"
                  value={ledgerDate}
                  onChange={(e) => setLedgerDate(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono-tabular"
                />
                <button
                  type="button"
                  onClick={exportCsv}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Staff</th>
                    <th className="px-4 py-3">Role / Designation</th>
                    <th className="px-4 py-3">Check In</th>
                    <th className="px-4 py-3">Check Out</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Notes</th>
                    <th className="px-4 py-3 text-right no-print">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ledger.dailySheet.map((row) => (
                    <tr key={row.user_id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{row.full_name}</div>
                        <div className="text-[11px] font-mono-tabular text-slate-500">{row.staff_code || 'STAFF'}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{row.designation}</td>
                      <td className="px-4 py-3 font-mono-tabular text-slate-800">{row.check_in_time || '—'}</td>
                      <td className="px-4 py-3 font-mono-tabular text-slate-800">{row.check_out_time || '—'}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-semibold ${statusStyle(row.status)}`}>
                          {row.status || 'Not Marked'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{row.notes || '—'}</td>
                      <td className="px-4 py-3 text-right no-print">
                        <button
                          type="button"
                          onClick={() => openAdminEdit(row)}
                          className="rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          Mark / Edit
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-slate-900">Monthly Staff Summary ({ledger.month})</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Staff Member</th>
                    <th className="px-4 py-2.5 text-right">Present</th>
                    <th className="px-4 py-2.5 text-right">Late</th>
                    <th className="px-4 py-2.5 text-right">Half Day</th>
                    <th className="px-4 py-2.5 text-right">Leave</th>
                    <th className="px-4 py-2.5 text-right">Absent</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ledger.monthlySummary.map((m) => (
                    <tr key={m.user_id}>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">{m.full_name}</td>
                      <td className="px-4 py-2.5 text-right font-mono-tabular text-emerald-700 font-semibold">{m.present_days || 0}</td>
                      <td className="px-4 py-2.5 text-right font-mono-tabular text-amber-700">{m.late_days || 0}</td>
                      <td className="px-4 py-2.5 text-right font-mono-tabular text-amber-700">{m.half_days || 0}</td>
                      <td className="px-4 py-2.5 text-right font-mono-tabular text-slate-700">{m.leave_days || 0}</td>
                      <td className="px-4 py-2.5 text-right font-mono-tabular text-red-700">{m.absent_days || 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* Admin Staff Attendance Modal */}
      {editingRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form onSubmit={handleAdminSave} className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900">
                Mark Staff Attendance · {editingRow.full_name}
              </h3>
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-900"
              >
                Close
              </button>
            </div>
            <div className="text-xs text-slate-500 font-mono-tabular">Work Date: {ledgerDate}</div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
              <select
                value={editForm.status}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    status: e.target.value as 'Present' | 'Late' | 'Half Day' | 'Leave' | 'Absent',
                  })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {['Present', 'Late', 'Half Day', 'Leave', 'Absent'].map((opt) => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Check In (HH:MM:SS)</label>
                <input
                  type="text"
                  value={editForm.check_in_time}
                  onChange={(e) => setEditForm({ ...editForm, check_in_time: e.target.value })}
                  placeholder="08:00:00"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Check Out (HH:MM:SS)</label>
                <input
                  type="text"
                  value={editForm.check_out_time}
                  onChange={(e) => setEditForm({ ...editForm, check_out_time: e.target.value })}
                  placeholder="14:00:00"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-tabular"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
              <input
                type="text"
                value={editForm.notes}
                onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                placeholder="Reason or shift remarks"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Save Record
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

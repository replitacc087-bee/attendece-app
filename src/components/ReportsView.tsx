import React, { useCallback, useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import defaultCrest from '../assets/images/institute_default_crest_1796714907105.jpg';
import { apiFetch, type BrandingInfo } from '../lib/api';

interface AcademicOverview {
  sessions: Array<{ id: number; name: string; is_active: number }>;
  classes: Array<{ id: number; name: string }>;
  sections: Array<{ id: number; class_id: number; name: string }>;
}

interface StudentListRow {
  id: number;
  full_name: string;
  roll_number: string;
  class_name: string;
}

interface SummaryReportRow {
  id: number;
  roll_number: string;
  admission_number: string;
  full_name: string;
  father_name: string;
  student_status: string;
  class_name: string;
  section_name: string;
  present: number;
  absent: number;
  leave: number;
  noMark: number;
  percentage: number;
  daily: Record<string, string>;
}

export const ReportsView: React.FC<{ branding: BrandingInfo; onToast: (msg: string, type?: 'success' | 'error') => void }> = ({
  branding,
  onToast,
}) => {
  const [reportType, setReportType] = useState<'class' | 'date' | 'monthly' | 'student'>('class');
  const [overview, setOverview] = useState<AcademicOverview | null>(null);
  const [studentsList, setStudentsList] = useState<StudentListRow[]>([]);
  const [sessionId, setSessionId] = useState(0);
  const [classId, setClassId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [studentId, setStudentId] = useState('');
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  });
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));

  const [reportData, setReportData] = useState<{
    report_type: string;
    rangeStart?: string;
    rangeEnd?: string;
    dates?: string[];
    offDaysMap?: Record<string, string>;
    scheduledDaysCount?: number;
    rows?: SummaryReportRow[];
    student?: Record<string, string>;
    summary?: { present: number; absent: number; leave: number; noMark: number; scheduledDaysCount: number; percentage: number };
    dateWise?: Array<{ date: string; status: string; reason: string; class_name: string }>;
  } | null>(null);

  useEffect(() => {
    Promise.all([
      apiFetch<AcademicOverview>('/api/academic/overview'),
      apiFetch<{ students: StudentListRow[] }>('/api/students?status=All'),
    ])
      .then(([ov, st]) => {
        setOverview(ov);
        setStudentsList(st.students);
        const activeSess = ov.sessions.find((s) => s.is_active === 1) || ov.sessions[0];
        if (activeSess) setSessionId(activeSess.id);
        if (st.students[0]) setStudentId(String(st.students[0].id));
      })
      .catch((e) => onToast((e as Error).message, 'error'));
  }, [onToast]);

  const generateReport = useCallback(async () => {
    if (!sessionId) return;
    if (reportType === 'student' && !studentId) return;
    try {
      const params = new URLSearchParams({
        report_type: reportType,
        session_id: String(sessionId),
      });
      if (classId) params.set('class_id', classId);
      if (sectionId) params.set('section_id', sectionId);
      if (reportType === 'student') params.set('student_id', studentId);
      if (reportType === 'monthly') {
        params.set('month', month);
      } else if (reportType === 'date') {
        params.set('start_date', endDate);
        params.set('end_date', endDate);
      } else {
        params.set('start_date', startDate);
        params.set('end_date', endDate);
      }
      const res = await apiFetch<typeof reportData>(`/api/reports?${params.toString()}`);
      setReportData(res);
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  }, [reportType, sessionId, classId, sectionId, studentId, startDate, endDate, month, onToast]);

  useEffect(() => {
    generateReport();
  }, [generateReport]);

  const exportCsv = () => {
    if (!reportData) return;
    const lines: string[] = [];
    if (reportData.report_type === 'student' && reportData.dateWise) {
      lines.push('Date,Class,Status,Note');
      for (const d of reportData.dateWise) {
        lines.push(`${d.date},"${d.class_name}",${d.status},"${d.reason}"`);
      }
    } else if (reportData.rows) {
      lines.push('Roll No,Admission No,Student Name,Class,Section,Status,Present,Absent,Leave,No Mark,Percentage');
      for (const r of reportData.rows) {
        lines.push(
          `"${r.roll_number}","${r.admission_number}","${r.full_name}","${r.class_name}","${r.section_name}",${r.student_status},${r.present},${r.absent},${r.leave},${r.noMark},${r.percentage}%`
        );
      }
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `attendance-report-${reportType}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const logoSrc = branding.logo_data_url || defaultCrest;

  return (
    <div className="space-y-5">
      {/* Report Controls (hidden when printing) */}
      <div className="no-print rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {[
              { id: 'class', label: 'Class-Wise' },
              { id: 'date', label: 'Date-Wise' },
              { id: 'monthly', label: 'Monthly' },
              { id: 'student', label: 'Individual Student' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setReportType(t.id as 'class' | 'date' | 'monthly' | 'student')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                  reportType === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Printer className="w-3.5 h-3.5" />
              Print / Printable PDF
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
          <select
            value={sessionId}
            onChange={(e) => setSessionId(Number(e.target.value))}
            className="rounded-lg border border-slate-300 px-2.5 py-2"
          >
            {overview?.sessions.map((s) => (
              <option key={s.id} value={s.id}>Session: {s.name}</option>
            ))}
          </select>

          {reportType === 'student' ? (
            <select
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
              className="lg:col-span-2 rounded-lg border border-slate-300 px-2.5 py-2"
            >
              {studentsList.map((st) => (
                <option key={st.id} value={st.id}>
                  #{st.roll_number} — {st.full_name} ({st.class_name})
                </option>
              ))}
            </select>
          ) : (
            <>
              <select
                value={classId}
                onChange={(e) => { setClassId(e.target.value); setSectionId(''); }}
                className="rounded-lg border border-slate-300 px-2.5 py-2"
              >
                <option value="">All Classes</option>
                {overview?.classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <select
                value={sectionId}
                onChange={(e) => setSectionId(e.target.value)}
                disabled={!classId}
                className="rounded-lg border border-slate-300 px-2.5 py-2 disabled:opacity-50"
              >
                <option value="">All Sections</option>
                {overview?.sections
                  .filter((s) => s.class_id === Number(classId))
                  .map((sec) => (
                    <option key={sec.id} value={sec.id}>Section {sec.name}</option>
                  ))}
              </select>
            </>
          )}

          {reportType === 'monthly' ? (
            <input
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-2 font-mono-tabular"
            />
          ) : reportType === 'date' ? (
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-2 font-mono-tabular"
            />
          ) : (
            <>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-2 font-mono-tabular"
              />
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-2 font-mono-tabular"
              />
            </>
          )}
        </div>
      </div>

      {/* Printable Report Sheet */}
      <div className="print-container rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-4">
            <img src={logoSrc} alt={branding.institute_name} className="h-14 w-14 object-contain" />
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">{branding.institute_name}</h2>
              <p className="text-xs text-slate-500">
                {branding.address ? `${branding.address} · ` : ''}{branding.contact_number}
              </p>
            </div>
          </div>
          <div className="text-right text-xs text-slate-600">
            <div className="font-bold text-slate-900 uppercase tracking-wide">{reportType} Attendance Report</div>
            <div className="font-mono-tabular mt-0.5">
              {reportData?.rangeStart || startDate} to {reportData?.rangeEnd || endDate}
            </div>
          </div>
        </div>

        {reportData?.report_type === 'student' && reportData.student && reportData.summary ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg border border-slate-200 p-3 text-xs">
              <div><span className="text-slate-500">Student:</span> <strong>{reportData.student.full_name}</strong></div>
              <div><span className="text-slate-500">Roll #:</span> <strong className="font-mono-tabular">{reportData.student.roll_number}</strong></div>
              <div><span className="text-slate-500">Class:</span> <strong>{reportData.student.class_name} ({reportData.student.section_name})</strong></div>
              <div><span className="text-slate-500">Attendance:</span> <strong className="font-mono-tabular">{reportData.summary.percentage}%</strong></div>
            </div>

            <div className="grid grid-cols-4 gap-3 text-center text-xs">
              <div className="rounded border border-slate-200 p-2.5"><div className="text-slate-500">Present</div><div className="font-mono-tabular text-base font-bold text-emerald-700">{reportData.summary.present}</div></div>
              <div className="rounded border border-slate-200 p-2.5"><div className="text-slate-500">Absent</div><div className="font-mono-tabular text-base font-bold text-red-700">{reportData.summary.absent}</div></div>
              <div className="rounded border border-slate-200 p-2.5"><div className="text-slate-500">Leave</div><div className="font-mono-tabular text-base font-bold text-amber-700">{reportData.summary.leave}</div></div>
              <div className="rounded border border-slate-200 p-2.5"><div className="text-slate-500">No Mark</div><div className="font-mono-tabular text-base font-bold text-slate-600">{reportData.summary.noMark}</div></div>
            </div>

            <table className="w-full text-left text-xs border border-slate-200">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Class</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reportData.dateWise?.map((d) => (
                  <tr key={d.date}>
                    <td className="px-3 py-2 font-mono-tabular">{d.date}</td>
                    <td className="px-3 py-2">{d.class_name}</td>
                    <td className="px-3 py-2 font-semibold">{d.status}</td>
                    <td className="px-3 py-2 text-slate-500">{d.reason || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            {reportData?.offDaysMap && Object.keys(reportData.offDaysMap).length > 0 && (
              <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                Off Days in range ({Object.keys(reportData.offDaysMap).length}):{' '}
                {Object.entries(reportData.offDaysMap)
                  .slice(0, 6)
                  .map(([dt, r]) => `${dt} (${r})`)
                  .join(' · ')}
              </div>
            )}
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Roll #</th>
                  <th className="px-3 py-2.5 font-semibold">Student Name</th>
                  <th className="px-3 py-2.5 font-semibold">Class</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Present</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Absent</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Leave</th>
                  <th className="px-3 py-2.5 font-semibold text-right">No Mark</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Attendance %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {!reportData?.rows || reportData.rows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-3 py-8 text-center text-slate-400">
                      No records found for this selection.
                    </td>
                  </tr>
                ) : (
                  reportData.rows.map((r) => (
                    <tr key={r.id}>
                      <td className="px-3 py-2 font-mono-tabular">{r.roll_number}</td>
                      <td className="px-3 py-2 font-semibold text-slate-900">{r.full_name}</td>
                      <td className="px-3 py-2">{r.class_name} ({r.section_name})</td>
                      <td className="px-3 py-2">{r.student_status}</td>
                      <td className="px-3 py-2 text-right font-mono-tabular text-emerald-700 font-semibold">{r.present}</td>
                      <td className="px-3 py-2 text-right font-mono-tabular text-red-700 font-semibold">{r.absent}</td>
                      <td className="px-3 py-2 text-right font-mono-tabular text-amber-700">{r.leave}</td>
                      <td className="px-3 py-2 text-right font-mono-tabular text-slate-500">{r.noMark}</td>
                      <td className="px-3 py-2 text-right font-mono-tabular font-bold text-slate-900">{r.percentage}%</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        <div className="pt-6 border-t border-slate-200 flex justify-between text-xs text-slate-500">
          <span>Generated on {new Date().toLocaleDateString()}</span>
          <span>Principal / Director: {branding.principal_name || '________________'}</span>
        </div>
      </div>
    </div>
  );
};

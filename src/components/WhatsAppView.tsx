import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, MessageSquare, Plus } from 'lucide-react';
import { apiFetch, type AuthUser, type BrandingInfo } from '../lib/api';

interface TemplateRow {
  id: number;
  name: string;
  body: string;
  is_default: number;
}

interface AcademicOverview {
  sessions: Array<{ id: number; name: string; is_active: number }>;
  classes: Array<{ id: number; name: string }>;
}

interface ReportStudentRow {
  id: number;
  roll_number: string;
  full_name: string;
  father_name: string;
  whatsapp_number: string;
  class_name: string;
  section_name: string;
  daily: Record<string, string>;
}

export const WhatsAppView: React.FC<{
  user: AuthUser;
  branding: BrandingInfo;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}> = ({ user, branding, onToast }) => {
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<number>(0);
  const [overview, setOverview] = useState<AcademicOverview | null>(null);
  const [sessionId, setSessionId] = useState(0);
  const [classId, setClassId] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [statusFilter, setStatusFilter] = useState<'Absent' | 'Leave' | 'Present' | 'All'>('Absent');
  const [rows, setRows] = useState<ReportStudentRow[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [previewStudent, setPreviewStudent] = useState<ReportStudentRow | null>(null);

  // Template modal
  const [showTplModal, setShowTplModal] = useState(false);
  const [tplName, setTplName] = useState('');
  const [tplBody, setTplBody] = useState('');

  const isAdmin = user.role === 'admin' || user.role === 'sub_admin';

  const loadInit = useCallback(async () => {
    try {
      const [tplRes, ovRes] = await Promise.all([
        apiFetch<{ templates: TemplateRow[] }>('/api/whatsapp/templates'),
        apiFetch<AcademicOverview>('/api/academic/overview'),
      ]);
      setTemplates(tplRes.templates);
      if (tplRes.templates[0]) setSelectedTemplateId(tplRes.templates[0].id);
      setOverview(ovRes);
      const activeSess = ovRes.sessions.find((s) => s.is_active === 1) || ovRes.sessions[0];
      if (activeSess) setSessionId(activeSess.id);
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  }, [onToast]);

  useEffect(() => {
    loadInit();
  }, [loadInit]);

  const loadRecipients = useCallback(async () => {
    if (!sessionId) return;
    try {
      const params = new URLSearchParams({
        report_type: 'date',
        session_id: String(sessionId),
        start_date: date,
        end_date: date,
      });
      if (classId) params.set('class_id', classId);
      const res = await apiFetch<{ rows: ReportStudentRow[] }>(`/api/reports?${params.toString()}`);
      setRows(res.rows || []);
      setSelectedIds((res.rows || []).map((r) => r.id));
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  }, [sessionId, classId, date, onToast]);

  useEffect(() => {
    loadRecipients();
  }, [loadRecipients]);

  const activeTemplate = templates.find((t) => t.id === selectedTemplateId) || templates[0];

  const renderMessage = (st: ReportStudentRow): string => {
    const body =
      activeTemplate?.body ||
      'Dear Parent/Guardian,\n\nThis is to inform you that [Student Name], Roll No. [Roll Number], of [Class] was marked [Attendance Status] on [Date].\n\nRegards,\n[Institute Name]';
    const attStatus = st.daily?.[date] || 'No Mark';
    return body
      .replaceAll('[Student Name]', st.full_name)
      .replaceAll('[Father Name]', st.father_name || 'Parent/Guardian')
      .replaceAll('[Roll Number]', st.roll_number)
      .replaceAll('[Class]', `${st.class_name} (${st.section_name})`)
      .replaceAll('[Attendance Status]', attStatus)
      .replaceAll('[Date]', date)
      .replaceAll('[Institute Name]', branding.institute_name)
      .replaceAll('[Contact Number]', branding.contact_number || '');
  };

  const buildWhatsAppHref = (st: ReportStudentRow): string | null => {
    const cleanPhone = (st.whatsapp_number || '').replace(/[^0-9]/g, '');
    if (!cleanPhone) return null;
    return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(renderMessage(st))}`;
  };

  const filteredRows = rows.filter((r) => {
    if (statusFilter === 'All') return true;
    return (r.daily?.[date] || 'No Mark') === statusFilter;
  });

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/whatsapp/templates', {
        method: 'POST',
        body: JSON.stringify({ name: tplName, body: tplBody, is_default: false }),
      });
      setShowTplModal(false);
      setTplName('');
      setTplBody('');
      onToast('WhatsApp template saved.');
      loadInit();
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">WhatsApp Parent Notifications</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Generates pre-filled WhatsApp message links. Preview the message and send manually inside WhatsApp.
            </p>
          </div>
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setTplName('');
                setTplBody(
                  'Dear Parent/Guardian,\n\nThis is to inform you that [Student Name], Roll No. [Roll Number], of [Class] was marked [Attendance Status] on [Date].\n\nRegards,\n[Institute Name]'
                );
                setShowTplModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Plus className="w-3.5 h-3.5" />
              New Template
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
          <select
            value={selectedTemplateId}
            onChange={(e) => setSelectedTemplateId(Number(e.target.value))}
            className="rounded-lg border border-slate-300 px-2.5 py-2"
          >
            {templates.map((t) => (
              <option key={t.id} value={t.id}>Template: {t.name}</option>
            ))}
          </select>
          <select
            value={classId}
            onChange={(e) => setClassId(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-2"
          >
            <option value="">All Accessible Classes</option>
            {overview?.classes.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-2 font-mono-tabular"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'Absent' | 'Leave' | 'Present' | 'All')}
            className="rounded-lg border border-slate-300 px-2.5 py-2"
          >
            <option value="Absent">Absent Students</option>
            <option value="Leave">Leave Students</option>
            <option value="Present">Present Students</option>
            <option value="All">All Students (Bulk)</option>
          </select>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 w-10">
                  <input
                    type="checkbox"
                    checked={filteredRows.length > 0 && filteredRows.every((r) => selectedIds.includes(r.id))}
                    onChange={(e) =>
                      setSelectedIds(e.target.checked ? filteredRows.map((r) => r.id) : [])
                    }
                  />
                </th>
                <th className="px-4 py-2.5 font-semibold">Roll #</th>
                <th className="px-4 py-2.5 font-semibold">Student</th>
                <th className="px-4 py-2.5 font-semibold">Class</th>
                <th className="px-4 py-2.5 font-semibold">Attendance ({date})</th>
                <th className="px-4 py-2.5 font-semibold">WhatsApp Number</th>
                <th className="px-4 py-2.5 font-semibold text-right">Message</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                    No students match the selected date and attendance status.
                  </td>
                </tr>
              ) : (
                filteredRows.map((st) => {
                  const att = st.daily?.[date] || 'No Mark';
                  return (
                    <tr key={st.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(st.id)}
                          onChange={() =>
                            setSelectedIds((prev) =>
                              prev.includes(st.id) ? prev.filter((x) => x !== st.id) : [...prev, st.id]
                            )
                          }
                        />
                      </td>
                      <td className="px-4 py-2.5 font-mono-tabular">{st.roll_number}</td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">{st.full_name}</td>
                      <td className="px-4 py-2.5">{st.class_name} ({st.section_name})</td>
                      <td className="px-4 py-2.5 font-semibold">{att}</td>
                      <td className="px-4 py-2.5 font-mono-tabular">{st.whatsapp_number || '—'}</td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => setPreviewStudent(st)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          Preview &amp; Send
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Message Preview Modal */}
      {previewStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900">
              Message Preview — {previewStudent.full_name}
            </h3>
            <pre className="whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-4 font-sans text-xs text-slate-800 leading-relaxed">
              {renderMessage(previewStudent)}
            </pre>
            <p className="text-xs text-slate-500">
              Recipient: <span className="font-mono-tabular">{previewStudent.whatsapp_number || 'No WhatsApp number saved'}</span>. Clicking Open in WhatsApp opens your WhatsApp app so you can review and press Send manually.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPreviewStudent(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Close
              </button>
              {buildWhatsAppHref(previewStudent) && (
                <a
                  href={buildWhatsAppHref(previewStudent)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Open in WhatsApp
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* New Template Modal */}
      {showTplModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900">Create WhatsApp Message Template</h3>
            <form onSubmit={handleSaveTemplate} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Template Name *</label>
                <input
                  required
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Message Body *</label>
                <textarea
                  required
                  rows={6}
                  value={tplBody}
                  onChange={(e) => setTplBody(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 p-3 text-xs"
                />
                <p className="mt-1 text-slate-500">
                  Placeholders: [Student Name], [Father Name], [Roll Number], [Class], [Attendance Status], [Date], [Institute Name], [Contact Number]
                </p>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowTplModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 font-semibold text-white">
                  Save Template
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

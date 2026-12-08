import React, { useEffect, useState } from 'react';
import {
  ArcElement,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
} from 'chart.js';
import { Bar, Doughnut, Line } from 'react-chartjs-2';
import { CalendarOff, CheckCircle2, ClipboardCheck } from 'lucide-react';
import { apiFetch, type AuthUser } from '../lib/api';

ChartJS.register(
  ArcElement,
  BarElement,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend
);

interface DashboardProps {
  user: AuthUser;
  onNavigate: (tab: string) => void;
}

interface DashboardStatsResponse {
  date: string;
  offDay: { isOffDay: boolean; reason: string };
  counts: {
    active_students: number;
    completed_students: number;
    inactive_students: number;
    transferred_students: number;
    teachers: number;
    classes: number;
    today_present: number;
    today_absent: number;
    today_leave: number;
    today_no_mark: number;
    today_percentage: number;
  };
  classBreakdown: Array<{
    id: number;
    name: string;
    present_count: number;
    absent_count: number;
    leave_count: number;
    no_mark_count: number;
  }>;
  monthlyTrend: Array<{
    date: string;
    present: number;
    absent: number;
    leave: number;
  }>;
  progressionStats: Array<{
    outcome_status: string;
    cnt: number;
  }>;
}

interface AcademicOverview {
  sessions: Array<{ id: number; name: string; is_active: number }>;
  classes: Array<{ id: number; name: string }>;
  sections: Array<{ id: number; class_id: number; name: string }>;
}

export const DashboardView: React.FC<DashboardProps> = ({ user, onNavigate }) => {
  const [overview, setOverview] = useState<AcademicOverview | null>(null);
  const [stats, setStats] = useState<DashboardStatsResponse | null>(null);
  const [date, setDate] = useState('');
  const [sessionId, setSessionId] = useState('');
  const [classId, setClassId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<AcademicOverview>('/api/academic/overview')
      .then((res) => {
        setOverview(res);
        const active = res.sessions.find((s) => s.is_active === 1);
        if (active) setSessionId(String(active.id));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams();
    if (date) params.set('date', date);
    if (sessionId) params.set('session_id', sessionId);
    if (classId) params.set('class_id', classId);
    if (sectionId) params.set('section_id', sectionId);

    apiFetch<DashboardStatsResponse>(`/api/dashboard/stats?${params.toString()}`)
      .then((res) => {
        setStats(res);
        if (!date && res.date) setDate(res.date);
      })
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
  }, [date, sessionId, classId, sectionId]);

  const filteredSections = overview?.sections.filter((s) => !classId || s.class_id === Number(classId)) || [];
  const isAdmin = user.role === 'admin' || user.role === 'sub_admin';

  if (loading && !stats) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl border border-slate-200 bg-white animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="h-72 rounded-xl border border-slate-200 bg-white animate-pulse" />
          <div className="h-72 rounded-xl border border-slate-200 bg-white animate-pulse" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
        {error}
      </div>
    );
  }

  if (!stats) return null;

  const classPctLabels = stats.classBreakdown.map((c) => c.name);
  const classPctValues = stats.classBreakdown.map((c) => {
    const denom = (c.present_count || 0) + (c.absent_count || 0) + (c.leave_count || 0);
    return denom > 0 ? Math.round(((c.present_count || 0) / denom) * 1000) / 10 : 0;
  });

  return (
    <div className="space-y-6">
      {/* Filters & Primary CTA Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            {isAdmin ? 'Institute Operations Overview' : 'Assigned Classes Overview'}
          </h2>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-mono-tabular">{stats.date}</span>
            <span aria-hidden="true">·</span>
            {stats.offDay.isOffDay ? (
              <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                <CalendarOff className="w-3.5 h-3.5" />
                Off Day: {stats.offDay.reason}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Regular Working Day
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-tabular text-slate-800"
          />
          <select
            value={sessionId}
            onChange={(e) => setSessionId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
          >
            {overview?.sessions.map((s) => (
              <option key={s.id} value={s.id}>
                Session: {s.name}
              </option>
            ))}
          </select>
          <select
            value={classId}
            onChange={(e) => { setClassId(e.target.value); setSectionId(''); }}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
          >
            <option value="">All Classes</option>
            {overview?.classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            value={sectionId}
            onChange={(e) => setSectionId(e.target.value)}
            disabled={!classId}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 disabled:opacity-50"
          >
            <option value="">All Sections</option>
            {filteredSections.map((sec) => (
              <option key={sec.id} value={sec.id}>
                Section {sec.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => onNavigate('attendance')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            Mark Attendance
          </button>
        </div>
      </div>

      {/* KPI Metrics Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Active Students</div>
          <div className="mt-1.5 font-mono-tabular text-2xl font-bold text-slate-900">
            {stats.counts.active_students}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {stats.counts.completed_students} completed · {stats.counts.inactive_students} inactive
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Today&apos;s Present</div>
          <div className="mt-1.5 font-mono-tabular text-2xl font-bold text-emerald-600">
            {stats.counts.today_present}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {stats.counts.today_percentage}% attendance rate
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Today&apos;s Absent</div>
          <div className="mt-1.5 font-mono-tabular text-2xl font-bold text-red-600">
            {stats.counts.today_absent}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Leave: {stats.counts.today_leave}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Today&apos;s No Mark</div>
          <div className="mt-1.5 font-mono-tabular text-2xl font-bold text-slate-700">
            {stats.counts.today_no_mark}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Pending recording
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Faculty &amp; Classes</div>
          <div className="mt-1.5 font-mono-tabular text-2xl font-bold text-slate-900">
            {stats.counts.classes}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {stats.counts.teachers} active teachers
          </div>
        </div>
      </div>

      {/* Charts Row 1 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="font-display text-sm font-bold text-slate-900 mb-4">
            Attendance Distribution
          </h3>
          <div className="h-60 flex items-center justify-center">
            <Doughnut
              data={{
                labels: ['Present', 'Absent', 'Leave', 'No Mark'],
                datasets: [
                  {
                    data: [
                      stats.counts.today_present,
                      stats.counts.today_absent,
                      stats.counts.today_leave,
                      stats.counts.today_no_mark,
                    ],
                    backgroundColor: ['#16A34A', '#DC2626', '#D97706', '#CBD5E1'],
                    borderWidth: 0,
                  },
                ],
              }}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { position: 'bottom' } },
              }}
            />
          </div>
        </div>

        <div className="lg:col-span-8 rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="font-display text-sm font-bold text-slate-900 mb-4">
            Class-Wise Attendance (Present vs Absent)
          </h3>
          <div className="h-60">
            {stats.classBreakdown.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-slate-400">
                No classes configured yet.
              </div>
            ) : (
              <Bar
                data={{
                  labels: stats.classBreakdown.map((c) => c.name),
                  datasets: [
                    {
                      label: 'Present',
                      data: stats.classBreakdown.map((c) => c.present_count || 0),
                      backgroundColor: '#16A34A',
                      borderRadius: 4,
                    },
                    {
                      label: 'Absent',
                      data: stats.classBreakdown.map((c) => c.absent_count || 0),
                      backgroundColor: '#DC2626',
                      borderRadius: 4,
                    },
                    {
                      label: 'Leave',
                      data: stats.classBreakdown.map((c) => c.leave_count || 0),
                      backgroundColor: '#D97706',
                      borderRadius: 4,
                    },
                  ],
                }}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
                }}
              />
            )}
          </div>
        </div>
      </div>

      {/* Charts Row 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="font-display text-sm font-bold text-slate-900 mb-4">
            14-Day Attendance Trend
          </h3>
          <div className="h-56">
            <Line
              data={{
                labels: stats.monthlyTrend.map((d) => d.date.slice(5)),
                datasets: [
                  {
                    label: 'Present',
                    data: stats.monthlyTrend.map((d) => d.present),
                    borderColor: '#16A34A',
                    backgroundColor: 'rgba(22,163,74,0.1)',
                    tension: 0.25,
                  },
                  {
                    label: 'Absent',
                    data: stats.monthlyTrend.map((d) => d.absent),
                    borderColor: '#DC2626',
                    backgroundColor: 'rgba(220,38,38,0.1)',
                    tension: 0.25,
                  },
                ],
              }}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
              }}
            />
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 flex flex-col justify-between">
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900 mb-3">
              Attendance % by Class &amp; Progression
            </h3>
            <div className="h-40">
              <Bar
                data={{
                  labels: classPctLabels,
                  datasets: [
                    {
                      label: 'Attendance %',
                      data: classPctValues,
                      backgroundColor: '#0F172A',
                      borderRadius: 4,
                    },
                  ],
                }}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  scales: { y: { beginAtZero: true, max: 100 } },
                }}
              />
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span className="font-semibold text-slate-800">Progression Outcomes:</span>
            {stats.progressionStats.length === 0 ? (
              <span className="text-slate-400">No promotions recorded yet</span>
            ) : (
              <div className="flex flex-wrap gap-3 font-mono-tabular">
                {stats.progressionStats.map((p) => (
                  <span key={p.outcome_status}>
                    {p.outcome_status}: <strong>{p.cnt}</strong>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

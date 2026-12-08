import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  Clock,
  Download,
  History,
  KeyRound,
  LayoutGrid,
  LogOut,
  Phone,
  ShieldAlert,
  UserCheck,
  Users,
  WifiOff,
} from 'lucide-react';
import defaultCrest from '../assets/images/institute_default_crest_1796714907105.jpg';
import { apiFetch, type AuthParent, type BrandingInfo } from '../lib/api';

interface ChildAttendanceDay {
  attendance_date: string;
  status: 'Present' | 'Absent' | 'Leave' | 'No Mark';
}

interface ChildProgressionRow {
  id: number;
  promotion_date: string;
  promotion_type: string;
  outcome_status: string;
  notes: string;
  previous_class_name: string;
  previous_section_name: string;
  new_class_name: string | null;
  new_section_name: string | null;
  session_name: string;
}

interface LinkedChild {
  id: number;
  student_code: string;
  full_name: string;
  father_name: string;
  roll_number: string;
  admission_number: string;
  dob: string;
  gender: string;
  guardian_contact: string;
  whatsapp_number: string;
  admission_date: string;
  photo_data_url: string | null;
  status: string;
  class_name: string;
  section_name: string;
  session_name: string;
  today_status: string;
  summary: {
    present_days: number;
    absent_days: number;
    leave_days: number;
    no_mark_days: number;
    attendance_percentage: number;
  };
  month_attendance: ChildAttendanceDay[];
  progression_history: ChildProgressionRow[];
}

interface ParentPortalPayload {
  parent: AuthParent;
  today: string;
  month: string;
  offDay: { isOffDay: boolean; reason: string };
  institute: {
    institute_name: string;
    address: string;
    contact_number: string;
    email: string;
    website: string;
    principal_name: string;
    academic_session: string;
    working_days: string;
    timezone: string;
  };
  children: LinkedChild[];
}

interface ParentPortalViewProps {
  parent: AuthParent;
  branding: BrandingInfo;
  isOnline: boolean;
  isInstallable: boolean;
  isInstalled: boolean;
  onInstall: () => void;
  onLogout: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export const ParentPortalView: React.FC<ParentPortalViewProps> = ({
  parent,
  branding,
  isOnline,
  isInstallable,
  isInstalled,
  onInstall,
  onLogout,
  onToast,
}) => {
  const [tab, setTab] = useState<'overview' | 'calendar' | 'history' | 'account'>('overview');
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [data, setData] = useState<ParentPortalPayload | null>(null);
  const [selectedChildId, setSelectedChildId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mustChangePasscode, setMustChangePasscode] = useState(parent.must_change_passcode === 1);

  // Passcode update form
  const [currentPasscode, setCurrentPasscode] = useState('');
  const [newPasscode, setNewPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [savingPasscode, setSavingPasscode] = useState(false);

  const logoSrc = branding.logo_data_url || defaultCrest;

  const loadPortal = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<ParentPortalPayload>(`/api/parent/portal?month=${encodeURIComponent(month)}`);
      setData(res);
      setMustChangePasscode(res.parent.must_change_passcode === 1);
      if (res.children.length > 0) {
        setSelectedChildId((prev) =>
          prev && res.children.some((c) => c.id === prev) ? prev : res.children[0].id
        );
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    loadPortal();
  }, [loadPortal]);

  const activeChild = useMemo(() => {
    if (!data || data.children.length === 0) return null;
    return data.children.find((c) => c.id === selectedChildId) || data.children[0];
  }, [data, selectedChildId]);

  const calendarCells = useMemo(() => {
    if (!activeChild || !data) return [];
    const [yr, mo] = data.month.split('-').map(Number);
    const daysInMonth = new Date(yr, mo, 0).getDate();
    const firstWeekday = new Date(yr, mo - 1, 1).getDay(); // 0 = Sun
    const map = new Map<string, ChildAttendanceDay['status']>();
    for (const row of activeChild.month_attendance) {
      map.set(row.attendance_date, row.status);
    }
    const cells: Array<{ day: number | null; dateStr: string; status: string | null }> = [];
    for (let i = 0; i < firstWeekday; i++) {
      cells.push({ day: null, dateStr: `pad-${i}`, status: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${data.month}-${String(d).padStart(2, '0')}`;
      cells.push({ day: d, dateStr, status: map.get(dateStr) || null });
    }
    return cells;
  }, [activeChild, data]);

  const handlePasscodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPasscode.trim().length < 4) {
      onToast('New passcode must be at least 4 characters.', 'error');
      return;
    }
    if (newPasscode !== confirmPasscode) {
      onToast('New passcodes do not match.', 'error');
      return;
    }
    setSavingPasscode(true);
    try {
      await apiFetch('/api/parent/change-passcode', {
        method: 'POST',
        body: JSON.stringify({
          current_passcode: currentPasscode,
          new_passcode: newPasscode.trim(),
        }),
      });
      setCurrentPasscode('');
      setNewPasscode('');
      setConfirmPasscode('');
      setMustChangePasscode(false);
      onToast('Parent portal passcode updated.');
      loadPortal();
    } catch (err) {
      onToast((err as Error).message, 'error');
    } finally {
      setSavingPasscode(false);
    }
  };

  const statusTone = (status: string) => {
    switch (status) {
      case 'Present':
        return 'text-emerald-700 bg-emerald-50 border-emerald-200';
      case 'Absent':
        return 'text-red-700 bg-red-50 border-red-200';
      case 'Leave':
        return 'text-amber-700 bg-amber-50 border-amber-200';
      case 'Off Day':
        return 'text-slate-700 bg-slate-100 border-slate-200';
      default:
        return 'text-slate-600 bg-slate-50 border-slate-200';
    }
  };

  const navItems: Array<{ id: 'overview' | 'calendar' | 'history' | 'account'; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Overview', icon: LayoutGrid },
    { id: 'calendar', label: 'Calendar', icon: CalendarDays },
    { id: 'history', label: 'History', icon: History },
    { id: 'account', label: 'Account', icon: KeyRound },
  ];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col pb-20 md:pb-8">
      {/* Compact Sticky Top Bar */}
      <header className="sticky top-0 z-30 h-14 border-b border-slate-200 bg-white/95 backdrop-blur-md px-4 sm:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src={logoSrc}
            alt={branding.institute_name}
            referrerPolicy="no-referrer"
            className="h-8 w-8 rounded-lg border border-slate-200 bg-white p-0.5 object-contain shrink-0"
          />
          <div className="min-w-0">
            <div className="font-display text-sm font-bold text-slate-900 truncate">{branding.institute_name}</div>
            <div className="text-[11px] text-slate-500 truncate">
              Parent Portal · <span className="font-mono-tabular">{parent.display_phone}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!isInstalled && isInstallable && (
            <button
              type="button"
              onClick={onInstall}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Install App
            </button>
          )}
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 min-h-[36px] whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </header>

      {/* Desktop Top Navigation */}
      <div className="hidden md:block border-b border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-6 flex items-center gap-6">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-2 py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
                  active
                    ? 'border-slate-900 text-slate-900'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className="w-4 h-4" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Content Container */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-5 space-y-5">
        {!isOnline && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900 flex items-center gap-2">
            <WifiOff className="w-4 h-4 shrink-0" />
            Offline — Connect to the internet to fetch the latest attendance updates.
          </div>
        )}

        {mustChangePasscode && tab !== 'account' && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-amber-950">
              <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">You are using the default parent passcode (123456).</p>
                <p className="text-amber-800 mt-0.5">Set a private personal passcode to secure your family attendance records.</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setTab('account')}
              className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 min-h-[40px] whitespace-nowrap"
            >
              Update Passcode
            </button>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 flex items-center justify-between gap-3 text-xs text-red-900">
            <span>{error}</span>
            <button
              type="button"
              onClick={loadPortal}
              className="rounded-lg bg-red-700 px-3 py-1.5 font-semibold text-white hover:bg-red-800"
            >
              Retry
            </button>
          </div>
        )}

        {loading && !data ? (
          <div className="space-y-4">
            <div className="h-24 rounded-2xl bg-slate-200/70 animate-pulse" />
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-24 rounded-xl bg-slate-200/70 animate-pulse" />
              ))}
            </div>
          </div>
        ) : data && data.children.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-2">
            <Users className="w-8 h-8 text-slate-400 mx-auto" />
            <h2 className="font-display text-base font-bold text-slate-900">No Linked Students Found</h2>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              No student profile is currently linked to <span className="font-mono-tabular">{parent.display_phone}</span>. Please contact {data.institute.institute_name} administration to verify your guardian contact number.
            </p>
          </div>
        ) : data && activeChild ? (
          <>
            {/* Unified Sibling Switcher when multiple children are linked to one phone */}
            {data.children.length > 1 && (
              <section aria-label="Linked children switcher" className="space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-semibold text-slate-700">
                    Linked Children ({data.children.length})
                  </span>
                  <span>Tap a child to switch details</span>
                </div>
                <div className="flex items-stretch gap-2.5 overflow-x-auto pb-1">
                  {data.children.map((child) => {
                    const selected = child.id === activeChild.id;
                    return (
                      <button
                        key={child.id}
                        type="button"
                        onClick={() => setSelectedChildId(child.id)}
                        className={`min-h-[48px] shrink-0 rounded-xl border px-3.5 py-2.5 text-left transition-colors flex items-center gap-3 ${
                          selected
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                        }`}
                      >
                        {child.photo_data_url ? (
                          <img
                            src={child.photo_data_url}
                            alt={child.full_name}
                            className="w-8 h-8 rounded-full object-cover shrink-0 bg-white"
                          />
                        ) : (
                          <div
                            className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                              selected ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {child.full_name.slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-semibold truncate">{child.full_name}</div>
                          <div className={`text-[11px] truncate ${selected ? 'text-slate-300' : 'text-slate-500'}`}>
                            {child.class_name} · {child.section_name} · Roll{' '}
                            <span className="font-mono-tabular">{child.roll_number}</span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Selected Child Identity Header */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                {activeChild.photo_data_url ? (
                  <img
                    src={activeChild.photo_data_url}
                    alt={activeChild.full_name}
                    className="w-14 h-14 rounded-xl object-cover border border-slate-200 shrink-0"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center font-display text-lg font-bold text-slate-700 shrink-0">
                    {activeChild.full_name.slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <h1 className="font-display text-lg font-bold text-slate-900 truncate">{activeChild.full_name}</h1>
                  <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                    <span>{activeChild.class_name} ({activeChild.section_name})</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular">Roll #{activeChild.roll_number}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular">Adm #{activeChild.admission_number}</span>
                    <span aria-hidden="true">·</span>
                    <span>{activeChild.status}</span>
                  </div>
                </div>
              </div>

              <div className={`rounded-xl border px-3.5 py-2 text-right ${statusTone(activeChild.today_status)}`}>
                <div className="text-[11px] font-medium opacity-80">Today · <span className="font-mono-tabular">{data.today}</span></div>
                <div className="text-sm font-bold">{activeChild.today_status}</div>
              </div>
            </section>

            {tab === 'overview' && (
              <div className="space-y-5">
                {/* Summary Metric Strip */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <div className="text-xs text-slate-500">Attendance Rate</div>
                    <div className="mt-1 font-display text-2xl font-bold font-mono-tabular text-slate-900">
                      {activeChild.summary.attendance_percentage}%
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">Session {activeChild.session_name}</div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <div className="text-xs text-slate-500">Present Days</div>
                    <div className="mt-1 font-display text-2xl font-bold font-mono-tabular text-emerald-700">
                      {activeChild.summary.present_days}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">Days attended</div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <div className="text-xs text-slate-500">Absent Days</div>
                    <div className="mt-1 font-display text-2xl font-bold font-mono-tabular text-red-700">
                      {activeChild.summary.absent_days}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">Unexcused / absent</div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <div className="text-xs text-slate-500">Leave Days</div>
                    <div className="mt-1 font-display text-2xl font-bold font-mono-tabular text-amber-700">
                      {activeChild.summary.leave_days}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">Approved leaves</div>
                  </div>
                </div>

                {/* Combined Family Today View when multiple siblings share the account */}
                {data.children.length > 1 && (
                  <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                      <h2 className="font-display text-sm font-bold text-slate-900">All Siblings Today</h2>
                      <span className="text-xs font-mono-tabular text-slate-500">{data.today}</span>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {data.children.map((ch) => (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => setSelectedChildId(ch.id)}
                          className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors min-h-[56px]"
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-900 truncate">{ch.full_name}</div>
                            <div className="text-xs text-slate-500">
                              {ch.class_name} · {ch.section_name} · Roll{' '}
                              <span className="font-mono-tabular">{ch.roll_number}</span> ·{' '}
                              <span className="font-mono-tabular">{ch.summary.attendance_percentage}%</span> rate
                            </div>
                          </div>
                          <span className={`text-xs font-semibold px-2.5 py-1 rounded-lg border shrink-0 ${statusTone(ch.today_status)}`}>
                            {ch.today_status}
                          </span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {/* Recent Month Entries */}
                <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                    <h2 className="font-display text-sm font-bold text-slate-900">Recent Daily Attendance</h2>
                    <button
                      type="button"
                      onClick={() => setTab('calendar')}
                      className="text-xs font-semibold text-slate-700 hover:text-slate-900"
                    >
                      Open Monthly Calendar
                    </button>
                  </div>
                  {activeChild.month_attendance.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      No attendance records marked yet for {data.month}.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {[...activeChild.month_attendance].reverse().slice(0, 8).map((row) => (
                        <div key={row.attendance_date} className="px-5 py-3 flex items-center justify-between text-xs">
                          <span className="font-mono-tabular text-slate-700 font-medium">{row.attendance_date}</span>
                          <span className={`font-semibold px-2.5 py-0.5 rounded-md border ${statusTone(row.status)}`}>
                            {row.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}

            {tab === 'calendar' && (
              <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-bold text-slate-900">Monthly Attendance Calendar</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {activeChild.full_name} · {activeChild.class_name} ({activeChild.section_name})
                    </p>
                  </div>
                  <input
                    type="month"
                    value={month}
                    onChange={(e) => setMonth(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-tabular min-h-[40px]"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-emerald-100 border border-emerald-300 inline-block" /> Present (P)</span>
                  <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-red-100 border border-red-300 inline-block" /> Absent (A)</span>
                  <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-amber-100 border border-amber-300 inline-block" /> Leave (L)</span>
                  <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-slate-100 border border-slate-200 inline-block" /> Unmarked</span>
                </div>

                <div className="grid grid-cols-7 gap-1.5 text-center">
                  {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((wk) => (
                    <div key={wk} className="py-1.5 text-[11px] font-semibold text-slate-500">
                      {wk}
                    </div>
                  ))}
                  {calendarCells.map((cell) => {
                    if (cell.day === null) {
                      return <div key={cell.dateStr} className="h-14 rounded-lg bg-slate-50/40" />;
                    }
                    const badge =
                      cell.status === 'Present'
                        ? 'P'
                        : cell.status === 'Absent'
                          ? 'A'
                          : cell.status === 'Leave'
                            ? 'L'
                            : '—';
                    const cls =
                      cell.status === 'Present'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : cell.status === 'Absent'
                          ? 'bg-red-50 border-red-200 text-red-900'
                          : cell.status === 'Leave'
                            ? 'bg-amber-50 border-amber-200 text-amber-900'
                            : 'bg-white border-slate-200 text-slate-600';
                    return (
                      <div
                        key={cell.dateStr}
                        className={`h-14 rounded-lg border p-1.5 flex flex-col justify-between items-center ${cls}`}
                      >
                        <span className="text-[11px] font-mono-tabular">{cell.day}</span>
                        <span className="text-xs font-bold">{badge}</span>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {tab === 'history' && (
              <div className="grid lg:grid-cols-2 gap-5">
                <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                  <h2 className="font-display text-sm font-bold text-slate-900">Student Profile Details</h2>
                  <dl className="divide-y divide-slate-100 text-xs">
                    <div className="py-2.5 flex justify-between gap-2"><dt className="text-slate-500">Full Name</dt><dd className="font-semibold text-slate-900">{activeChild.full_name}</dd></div>
                    <div className="py-2.5 flex justify-between gap-2"><dt className="text-slate-500">Father&apos;s Name</dt><dd className="font-medium text-slate-800">{activeChild.father_name || '—'}</dd></div>
                    <div className="py-2.5 flex justify-between gap-2"><dt className="text-slate-500">Class &amp; Section</dt><dd className="font-medium text-slate-800">{activeChild.class_name} ({activeChild.section_name})</dd></div>
                    <div className="py-2.5 flex justify-between gap-2"><dt className="text-slate-500">Roll Number</dt><dd className="font-mono-tabular font-semibold text-slate-900">{activeChild.roll_number}</dd></div>
                    <div className="py-2.5 flex justify-between gap-2"><dt className="text-slate-500">Admission Number</dt><dd className="font-mono-tabular text-slate-800">{activeChild.admission_number}</dd></div>
                    <div className="py-2.5 flex justify-between gap-2"><dt className="text-slate-500">Admission Date</dt><dd className="font-mono-tabular text-slate-800">{activeChild.admission_date}</dd></div>
                    <div className="py-2.5 flex justify-between gap-2"><dt className="text-slate-500">Status</dt><dd className="font-semibold text-slate-900">{activeChild.status}</dd></div>
                  </dl>
                </section>

                <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                  <h2 className="font-display text-sm font-bold text-slate-900">Academic Progression History</h2>
                  {activeChild.progression_history.length === 0 ? (
                    <p className="text-xs text-slate-500 py-4">No class promotion or status transitions recorded yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {activeChild.progression_history.map((item) => (
                        <div key={item.id} className="py-3 text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900">{item.outcome_status}</span>
                            <span className="font-mono-tabular text-slate-500">{item.promotion_date}</span>
                          </div>
                          <div className="text-slate-600">
                            {item.previous_class_name} ({item.previous_section_name})
                            {item.new_class_name ? ` → ${item.new_class_name} (${item.new_section_name || ''})` : ''}
                          </div>
                          {item.notes && <div className="text-slate-500">{item.notes}</div>}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}

            {tab === 'account' && (
              <div className="grid lg:grid-cols-2 gap-5">
                <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                  <div>
                    <h2 className="font-display text-base font-bold text-slate-900">Update Parent Passcode</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Replace the default passcode (<span className="font-mono-tabular">123456</span>) with your own private passcode.
                    </p>
                  </div>
                  <form onSubmit={handlePasscodeSubmit} className="space-y-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Current Passcode</label>
                      <input
                        type="password"
                        required
                        value={currentPasscode}
                        onChange={(e) => setCurrentPasscode(e.target.value)}
                        placeholder="Enter current passcode (123456 if first login)"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm min-h-[44px]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">New Passcode (min 4 characters)</label>
                      <input
                        type="password"
                        required
                        minLength={4}
                        value={newPasscode}
                        onChange={(e) => setNewPasscode(e.target.value)}
                        placeholder="Enter new passcode"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm min-h-[44px]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Confirm New Passcode</label>
                      <input
                        type="password"
                        required
                        minLength={4}
                        value={confirmPasscode}
                        onChange={(e) => setConfirmPasscode(e.target.value)}
                        placeholder="Re-enter new passcode"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm min-h-[44px]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={savingPasscode}
                      className="w-full rounded-lg bg-slate-900 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 min-h-[44px]"
                    >
                      {savingPasscode ? 'Updating Passcode...' : 'Save New Passcode'}
                    </button>
                  </form>
                </section>

                <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                  <h2 className="font-display text-base font-bold text-slate-900">Institute Contact &amp; Family Access</h2>
                  <dl className="divide-y divide-slate-100 text-xs">
                    <div className="py-2.5 flex justify-between gap-2">
                      <dt className="text-slate-500">Registered Phone</dt>
                      <dd className="font-mono-tabular font-semibold text-slate-900">{parent.display_phone}</dd>
                    </div>
                    <div className="py-2.5 flex justify-between gap-2">
                      <dt className="text-slate-500">Linked Children</dt>
                      <dd className="font-semibold text-slate-900 font-mono-tabular">{data.children.length}</dd>
                    </div>
                    <div className="py-2.5 flex justify-between gap-2">
                      <dt className="text-slate-500">Principal / Director</dt>
                      <dd className="text-slate-800">{data.institute.principal_name || '—'}</dd>
                    </div>
                    <div className="py-2.5 flex justify-between gap-2">
                      <dt className="text-slate-500">Institute Phone</dt>
                      <dd className="font-mono-tabular text-slate-800">{data.institute.contact_number || '—'}</dd>
                    </div>
                    <div className="py-2.5 flex justify-between gap-2">
                      <dt className="text-slate-500">Email</dt>
                      <dd className="text-slate-800">{data.institute.email || '—'}</dd>
                    </div>
                    <div className="py-2.5 flex justify-between gap-2">
                      <dt className="text-slate-500">Address</dt>
                      <dd className="text-right text-slate-800">{data.institute.address || '—'}</dd>
                    </div>
                  </dl>
                  <div className="pt-2 text-[11px] text-slate-500 flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5" />
                    Need to update a phone number or reset a forgotten passcode? Contact the institute office.
                  </div>
                </section>
              </div>
            )}
          </>
        ) : null}
      </main>

      {/* Mobile Bottom Thumb-Zone Navigation (44px+ targets) */}
      <nav
        aria-label="Parent Portal mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md grid grid-cols-4 h-16"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`flex flex-col items-center justify-center min-h-[44px] ${
                active ? 'text-slate-900 font-semibold' : 'text-slate-500'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] mt-1">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Keep reference to icons cleanly if needed */}
      <span className="hidden" aria-hidden="true">
        <CheckCircle2 />
        <Clock />
        <UserCheck />
      </span>
    </div>
  );
};

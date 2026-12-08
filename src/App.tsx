import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpRight,
  CalendarOff,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  DatabaseBackup,
  Download,
  FileBarChart2,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Settings,
  Shield,
  UserCheck,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import defaultCrest from './assets/images/institute_default_crest_1796714907105.jpg';
import { AcademicView } from './components/AcademicView';
import { AttendanceView } from './components/AttendanceView';
import { AuthPortal } from './components/AuthPortal';
import { DashboardView } from './components/DashboardView';
import { LoadingScreen } from './components/LoadingScreen';
import { OffDaysView } from './components/OffDaysView';
import { ParentAccountsView } from './components/ParentAccountsView';
import { ParentPortalView } from './components/ParentPortalView';
import { PromotionsView } from './components/PromotionsView';
import { ReportsView } from './components/ReportsView';
import { SettingsAndBackupsView } from './components/SettingsAndBackupsView';
import { StaffAttendanceView } from './components/StaffAttendanceView';
import { StaffView } from './components/StaffView';
import { StudentsView } from './components/StudentsView';
import { WhatsAppView } from './components/WhatsAppView';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall';
import { apiFetch, type AuthPrincipal, type BrandingInfo, setAuthToken, setUnauthorizedHandler } from './lib/api';

interface ToastItem {
  id: number;
  message: string;
  type: 'success' | 'error';
}

export default function App() {
  const [bootLoading, setBootLoading] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [branding, setBranding] = useState<BrandingInfo>(() => {
    try {
      const cached = JSON.parse(localStorage.getItem('sg_public_branding') || 'null');
      if (cached && cached.institute_name) {
        return {
          institute_name: cached.institute_name,
          logo_data_url: cached.logo_data_url || null,
          logo_version: cached.logo_version || 1,
          address: '',
          contact_number: '',
          email: '',
          website: '',
          principal_name: '',
          academic_session: '2026-2027',
          working_days: 'Monday,Tuesday,Wednesday,Thursday,Friday,Saturday',
          timezone: 'Asia/Karachi',
          is_configured: 0,
        };
      }
    } catch {
      // ignore storage read errors
    }
    return {
      institute_name: 'ScholarGate Institute',
      logo_data_url: null,
      logo_version: 1,
      address: '',
      contact_number: '',
      email: '',
      website: '',
      principal_name: '',
      academic_session: '2026-2027',
      working_days: 'Monday,Tuesday,Wednesday,Thursday,Friday,Saturday',
      timezone: 'Asia/Karachi',
      is_configured: 0,
    };
  });
  const [needsInitialAdmin, setNeedsInitialAdmin] = useState(false);
  const [user, setUser] = useState<AuthPrincipal | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const isOnline = useOnlineStatus();

  const showToast = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const syncDocumentBranding = useCallback((b: BrandingInfo) => {
    document.title = `${b.institute_name} — Attendance Management`;
    const iconHref = b.logo_data_url ? `/api/public/logo.png?v=${b.logo_version}` : '/icon.svg';
    const iconEl = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (iconEl) iconEl.href = iconHref;
    const appleEl = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    if (appleEl && b.logo_data_url) appleEl.href = `/api/public/logo.png?v=${b.logo_version}`;
    try {
      localStorage.setItem(
        'sg_public_branding',
        JSON.stringify({
          institute_name: b.institute_name,
          logo_data_url: b.logo_data_url,
          logo_version: b.logo_version,
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const loadBootstrap = useCallback(async () => {
    setBootLoading(true);
    setBootError(null);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await apiFetch<{ branding: BrandingInfo; needsInitialAdmin: boolean }>('/api/public/branding', {
        signal: controller.signal,
      });
      setBranding(res.branding);
      setNeedsInitialAdmin(res.needsInitialAdmin);
      syncDocumentBranding(res.branding);
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      setBootError(
        isAbort
          ? 'Loading timed out due to a slow network connection. Please retry.'
          : (err as Error).message || 'Unable to connect to the server.'
      );
    } finally {
      clearTimeout(timer);
      setBootLoading(false);
    }
  }, [syncDocumentBranding]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
      setSessionNotice('Your session expired. Please sign in again.');
    });
    loadBootstrap();
  }, [loadBootstrap]);

  const handleLogout = async () => {
    const logoutPath = user?.role === 'parent' ? '/api/parent/logout' : '/api/auth/logout';
    try {
      await apiFetch(logoutPath, { method: 'POST' });
    } catch {
      // ignore network failure on logout
    }
    setAuthToken(null);
    setUser(null);
    setActiveTab('dashboard');
  };

  if (bootLoading || bootError) {
    return (
      <LoadingScreen
        instituteName={branding.institute_name}
        logoUrl={branding.logo_data_url}
        error={bootError}
        onRetry={loadBootstrap}
      />
    );
  }

  if (!user) {
    return (
      <AuthPortal
        branding={branding}
        needsInitialAdmin={needsInitialAdmin}
        sessionNotice={sessionNotice}
        onAuthenticated={(u) => {
          setNeedsInitialAdmin(false);
          setSessionNotice(null);
          setUser(u);
          setActiveTab('dashboard');
        }}
      />
    );
  }

  if (user.role === 'parent') {
    return (
      <>
        <ParentPortalView
          parent={user}
          branding={branding}
          isOnline={isOnline}
          isInstallable={isInstallable}
          isInstalled={isInstalled}
          onInstall={install}
          onLogout={handleLogout}
          onToast={showToast}
        />
        <div className="no-print fixed bottom-20 md:bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`rounded-xl border px-4 py-3 text-xs font-semibold shadow-sm ${
                t.type === 'error'
                  ? 'border-red-200 bg-red-50 text-red-900'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-950'
              }`}
            >
              {t.message}
            </div>
          ))}
        </div>
      </>
    );
  }

  const isAdmin = user.role === 'admin' || user.role === 'sub_admin';
  const mustCompleteSetup = isAdmin && branding.is_configured === 0;
  const logoSrc = branding.logo_data_url || defaultCrest;

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, show: true },
    { id: 'attendance', label: 'Attendance', icon: ClipboardCheck, show: true },
    { id: 'staff_attendance', label: 'Staff Attendance', icon: Clock, show: true },
    { id: 'students', label: 'Students', icon: Users, show: true },
    { id: 'reports', label: 'Reports', icon: FileBarChart2, show: true },
    {
      id: 'whatsapp',
      label: 'WhatsApp',
      icon: MessageSquare,
      show: isAdmin || user.whatsapp_permission === 1,
    },
    { id: 'academic', label: 'Classes & Staff Map', icon: GraduationCap, show: isAdmin },
    { id: 'promotions', label: 'Promotions', icon: ArrowUpRight, show: isAdmin },
    { id: 'offdays', label: 'Off Days', icon: CalendarOff, show: isAdmin },
    { id: 'staff', label: 'Staff & Admins', icon: Shield, show: isAdmin },
    { id: 'parent_accounts', label: 'Parent Accounts', icon: UserCheck, show: isAdmin },
    { id: 'settings', label: 'Institute Settings', icon: Settings, show: isAdmin },
    { id: 'backups', label: 'Backups & cPanel', icon: DatabaseBackup, show: isAdmin },
  ].filter((n) => n.show);

  const activeNav = navItems.find((n) => n.id === activeTab) || navItems[0];

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex w-64 shrink-0 flex-col bg-slate-900 text-slate-100">
        <div className="flex items-center gap-3 px-4 py-4 border-b border-slate-800">
          <img
            src={logoSrc}
            alt={branding.institute_name}
            referrerPolicy="no-referrer"
            className="h-10 w-10 rounded-lg bg-white p-1 object-contain shrink-0"
          />
          <div className="min-w-0">
            <div className="font-display text-sm font-bold text-white truncate">{branding.institute_name}</div>
            <div className="text-[11px] text-slate-400 truncate">Session {branding.academic_session}</div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                disabled={mustCompleteSetup && item.id !== 'settings'}
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white disabled:opacity-40'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-800 p-4 space-y-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white truncate">{user.full_name}</div>
            <div className="text-[11px] text-slate-400">
              {user.role === 'admin' ? 'Administrator' : user.role === 'sub_admin' ? 'Additional Admin' : 'Teacher / Staff'}
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-950/50" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 w-64 bg-slate-900 text-white flex flex-col p-4">
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <span className="font-display text-sm font-bold truncate">{branding.institute_name}</span>
              <button type="button" onClick={() => setMobileMenuOpen(false)} aria-label="Close menu">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto py-4 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => { setActiveTab(item.id); setMobileMenuOpen(false); }}
                    className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-xs font-medium ${
                      activeTab === item.id ? 'bg-emerald-600 text-white' : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </button>
                );
              })}
            </nav>
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-lg border border-slate-700 py-2 text-xs font-semibold text-slate-200"
            >
              Sign Out
            </button>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="no-print sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden rounded-lg border border-slate-300 p-2 text-slate-700"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm text-slate-500 truncate">
              <span className="font-display font-bold text-slate-900 truncate">{branding.institute_name}</span>
              <span aria-hidden="true">/</span>
              <span className="truncate">{mustCompleteSetup ? 'Initial Setup' : activeNav?.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {isInstalled ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 whitespace-nowrap">
                <CheckCircle2 className="w-4 h-4" />
                Installed App
              </span>
            ) : isInstallable ? (
              <button
                type="button"
                onClick={install}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Install App
              </button>
            ) : isIOS ? (
              <button
                type="button"
                onClick={() => setShowIOSGuide(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                Install on iOS
              </button>
            ) : null}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {mustCompleteSetup ? (
            <SettingsAndBackupsView
              mode="settings"
              isFirstRunSetup={true}
              branding={branding}
              onBrandingUpdated={(b) => {
                setBranding(b);
                syncDocumentBranding(b);
                setActiveTab('dashboard');
              }}
              onToast={showToast}
            />
          ) : activeTab === 'dashboard' ? (
            <DashboardView user={user} onNavigate={setActiveTab} />
          ) : activeTab === 'attendance' ? (
            <AttendanceView user={user} onToast={showToast} />
          ) : activeTab === 'staff_attendance' ? (
            <StaffAttendanceView user={user} onToast={showToast} />
          ) : activeTab === 'students' ? (
            <StudentsView user={user} onToast={showToast} />
          ) : activeTab === 'reports' ? (
            <ReportsView branding={branding} onToast={showToast} />
          ) : activeTab === 'whatsapp' ? (
            <WhatsAppView user={user} branding={branding} onToast={showToast} />
          ) : activeTab === 'academic' ? (
            <AcademicView onToast={showToast} />
          ) : activeTab === 'promotions' ? (
            <PromotionsView onToast={showToast} />
          ) : activeTab === 'offdays' ? (
            <OffDaysView onToast={showToast} />
          ) : activeTab === 'staff' ? (
            <StaffView user={user} onToast={showToast} />
          ) : activeTab === 'parent_accounts' ? (
            <ParentAccountsView onToast={showToast} />
          ) : activeTab === 'settings' ? (
            <SettingsAndBackupsView
              mode="settings"
              branding={branding}
              onBrandingUpdated={(b) => {
                setBranding(b);
                syncDocumentBranding(b);
              }}
              onToast={showToast}
            />
          ) : (
            <SettingsAndBackupsView
              mode="backups"
              branding={branding}
              onBrandingUpdated={(b) => {
                setBranding(b);
                syncDocumentBranding(b);
              }}
              onToast={showToast}
            />
          )}
        </main>
      </div>

      {/* Offline Banner */}
      {!isOnline && (
        <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg">
          <WifiOff className="w-4 h-4" />
          Offline — Server connection required for live attendance records
        </div>
      )}

      {/* iOS Safari Install Guide */}
      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 space-y-3">
            <h3 className="font-display text-base font-bold text-slate-900">Install on iPhone / iPad</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              1. Tap the <strong>Share</strong> button in Safari&apos;s toolbar.<br />
              2. Scroll down and tap <strong>Add to Home Screen</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full rounded-lg bg-slate-900 py-2 text-xs font-semibold text-white"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Toast Notifications */}
      <div className="no-print fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`rounded-xl border px-4 py-3 text-xs font-semibold shadow-sm ${
              t.type === 'error'
                ? 'border-red-200 bg-red-50 text-red-900'
                : 'border-emerald-200 bg-emerald-50 text-emerald-950'
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </div>
  );
}

import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, RefreshCw, Search, ShieldCheck, ShieldOff, Users } from 'lucide-react';
import { apiFetch } from '../lib/api';

interface ParentChildSummary {
  id: number;
  full_name: string;
  roll_number: string;
  status: string;
  class_name: string;
  section_name: string;
}

interface ParentAccountRow {
  id: number;
  phone_key: string;
  display_phone: string;
  parent_name: string;
  must_change_passcode: number;
  is_active: number;
  failed_attempts: number;
  locked_until: string | null;
  last_login_at: string | null;
  created_at: string;
  children: ParentChildSummary[];
}

export const ParentAccountsView: React.FC<{
  onToast: (msg: string, type?: 'success' | 'error') => void;
}> = ({ onToast }) => {
  const [parents, setParents] = useState<ParentAccountRow[]>([]);
  const [defaultPasscode, setDefaultPasscode] = useState('123456');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);

  const loadParents = useCallback(async () => {
    setLoading(true);
    try {
      const q = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
      const res = await apiFetch<{ parents: ParentAccountRow[]; defaultPasscode: string }>(`/api/parents${q}`);
      setParents(res.parents);
      if (res.defaultPasscode) setDefaultPasscode(res.defaultPasscode);
    } catch (err) {
      onToast((err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [onToast, search]);

  useEffect(() => {
    loadParents();
  }, [loadParents]);

  const handleSync = async () => {
    setSyncing(true);
    try {
      const res = await apiFetch<{ studentsSynced: number; totalParents: number }>('/api/parents/sync', {
        method: 'POST',
      });
      onToast(`Synced ${res.studentsSynced} students across ${res.totalParents} parent accounts.`);
      loadParents();
    } catch (err) {
      onToast((err as Error).message, 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleResetPasscode = async (p: ParentAccountRow) => {
    try {
      await apiFetch(`/api/parents/${p.id}/reset-passcode`, { method: 'POST' });
      onToast(`Passcode reset to ${defaultPasscode} for ${p.display_phone}.`);
      loadParents();
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  };

  const handleToggleStatus = async (p: ParentAccountRow) => {
    try {
      await apiFetch(`/api/parents/${p.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: p.is_active !== 1 }),
      });
      onToast(`Parent portal ${p.is_active === 1 ? 'deactivated' : 'activated'} for ${p.display_phone}.`);
      loadParents();
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  };

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-bold text-slate-900">Auto-Provisioned Parent Portal Accounts</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Automatically created from student guardian/WhatsApp numbers with initial passcode{' '}
            <span className="font-mono-tabular font-semibold text-slate-800">{defaultPasscode}</span>. Siblings sharing one phone number appear together in one portal.
          </p>
        </div>
        <button
          type="button"
          disabled={syncing}
          onClick={handleSync}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
          Sync All Students
        </button>
      </section>

      <div className="rounded-xl border border-slate-200 bg-white p-3">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by parent phone, student name, or roll number..."
            className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-xs"
          />
        </div>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-3">Phone Login</th>
                <th className="px-4 py-3">Linked Children</th>
                <th className="px-4 py-3">Passcode State</th>
                <th className="px-4 py-3">Last Login</th>
                <th className="px-4 py-3">Access</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">Loading parent portal accounts...</td>
                </tr>
              ) : parents.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No parent accounts matched. Add students with a guardian or WhatsApp phone number to auto-create parent logins.
                  </td>
                </tr>
              ) : (
                parents.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-mono-tabular font-semibold text-slate-900">{p.display_phone}</div>
                      <div className="text-[11px] text-slate-500">{p.parent_name}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5 text-slate-700 font-medium mb-0.5">
                        <Users className="w-3.5 h-3.5 text-slate-400" />
                        <span className="font-mono-tabular">{p.children.length}</span> child{p.children.length === 1 ? '' : 'ren'}
                      </div>
                      <div className="space-y-0.5 text-[11px] text-slate-600">
                        {p.children.map((ch) => (
                          <div key={ch.id}>
                            {ch.full_name} · {ch.class_name} ({ch.section_name}) · Roll{' '}
                            <span className="font-mono-tabular">{ch.roll_number}</span>
                          </div>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {p.must_change_passcode === 1 ? (
                        <span className="font-medium text-amber-700">Default ({defaultPasscode})</span>
                      ) : (
                        <span className="font-medium text-emerald-700">Custom Set</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono-tabular text-slate-600">
                      {p.last_login_at ? p.last_login_at.slice(0, 16) : 'Never'}
                    </td>
                    <td className="px-4 py-3">
                      {p.is_active === 1 ? (
                        <span className="text-emerald-700 font-semibold">Active</span>
                      ) : (
                        <span className="text-red-700 font-semibold">Deactivated</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleResetPasscode(p)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          <KeyRound className="w-3 h-3" />
                          Reset to {defaultPasscode}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(p)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          {p.is_active === 1 ? <ShieldOff className="w-3 h-3" /> : <ShieldCheck className="w-3 h-3" />}
                          {p.is_active === 1 ? 'Disable' : 'Enable'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

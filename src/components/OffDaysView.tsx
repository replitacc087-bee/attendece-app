import React, { useCallback, useEffect, useState } from 'react';
import { CalendarOff, Edit2, Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';

interface OffDayRow {
  id: number;
  title: string;
  off_type: 'Weekly Holiday' | 'Public Holiday' | 'Institute Holiday' | 'Special Off Day';
  start_date: string;
  end_date: string;
  weekdays: string;
  description: string;
  created_by_name: string;
}

export const OffDaysView: React.FC<{ onToast: (msg: string, type?: 'success' | 'error') => void }> = ({ onToast }) => {
  const [offdays, setOffdays] = useState<OffDayRow[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [offType, setOffType] = useState<OffDayRow['off_type']>('Public Holiday');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [weekdays, setWeekdays] = useState('Sunday');
  const [description, setDescription] = useState('');

  const loadOffDays = useCallback(async () => {
    try {
      const res = await apiFetch<{ offdays: OffDayRow[] }>('/api/offdays');
      setOffdays(res.offdays);
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  }, [onToast]);

  useEffect(() => {
    loadOffDays();
  }, [loadOffDays]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        title,
        off_type: offType,
        start_date: startDate,
        end_date: endDate || startDate,
        weekdays: offType === 'Weekly Holiday' ? weekdays : '',
        description,
      };
      if (editingId) {
        await apiFetch(`/api/offdays/${editingId}`, { method: 'PUT', body: JSON.stringify(payload) });
        onToast('Off day updated.');
      } else {
        await apiFetch('/api/offdays', { method: 'POST', body: JSON.stringify(payload) });
        onToast('Off day scheduled.');
      }
      setEditingId(null);
      setTitle('');
      setDescription('');
      loadOffDays();
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  };

  const handleEdit = (row: OffDayRow) => {
    setEditingId(row.id);
    setTitle(row.title);
    setOffType(row.off_type);
    setStartDate(row.start_date);
    setEndDate(row.end_date);
    setWeekdays(row.weekdays || 'Sunday');
    setDescription(row.description || '');
  };

  const handleDelete = async (id: number) => {
    try {
      await apiFetch(`/api/offdays/${id}`, { method: 'DELETE' });
      onToast('Off day deleted.');
      loadOffDays();
    } catch (err) {
      onToast((err as Error).message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="font-display text-base font-bold text-slate-900 mb-3">
          {editingId ? 'Edit Off Day / Holiday' : 'Schedule Off Day or Holiday Range'}
        </h2>
        <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Holiday / Off-Day Title *</label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Eid Holidays / Winter Break"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Category *</label>
            <select
              value={offType}
              onChange={(e) => setOffType(e.target.value as OffDayRow['off_type'])}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="Public Holiday">Public Holiday</option>
              <option value="Institute Holiday">Institute Holiday</option>
              <option value="Special Off Day">Special Off Day</option>
              <option value="Weekly Holiday">Weekly Holiday</option>
            </select>
          </div>
          {offType === 'Weekly Holiday' ? (
            <div className="lg:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Weekday(s)</label>
              <input
                value={weekdays}
                onChange={(e) => setWeekdays(e.target.value)}
                placeholder="e.g. Sunday or Friday,Saturday"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          ) : (
            <>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Start Date *</label>
                <input
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-tabular"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">End Date *</label>
                <input
                  type="date"
                  required
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-tabular"
                />
              </div>
            </>
          )}
          <div className="sm:col-span-2 lg:col-span-3">
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional description or circular note"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Plus className="w-3.5 h-3.5" />
              {editingId ? 'Update' : 'Add Off Day'}
            </button>
            {editingId && (
              <button
                type="button"
                onClick={() => { setEditingId(null); setTitle(''); }}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-3 flex items-center gap-2">
          <CalendarOff className="w-4 h-4 text-slate-600" />
          <h3 className="font-display text-sm font-bold text-slate-900">Configured Holidays &amp; Off Days</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Title</th>
                <th className="px-4 py-2.5 font-semibold">Type</th>
                <th className="px-4 py-2.5 font-semibold">Dates / Weekdays</th>
                <th className="px-4 py-2.5 font-semibold">Notes</th>
                <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {offdays.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                    No explicit holidays added yet. Institute non-working days follow your Working Days setting.
                  </td>
                </tr>
              ) : (
                offdays.map((od) => (
                  <tr key={od.id}>
                    <td className="px-4 py-2.5 font-semibold text-slate-900">{od.title}</td>
                    <td className="px-4 py-2.5">{od.off_type}</td>
                    <td className="px-4 py-2.5 font-mono-tabular">
                      {od.off_type === 'Weekly Holiday' ? od.weekdays : `${od.start_date} → ${od.end_date}`}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500">{od.description || '—'}</td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleEdit(od)}
                        className="inline-flex items-center gap-1 text-slate-700 hover:text-slate-950 font-semibold mr-3"
                      >
                        <Edit2 className="w-3.5 h-3.5" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(od.id)}
                        className="inline-flex items-center gap-1 text-red-600 hover:text-red-800 font-semibold"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete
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

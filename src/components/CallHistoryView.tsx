import { useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Phone,
  PhoneMissed,
  Search,
  Trash2,
} from 'lucide-react';
import type { CallHistoryRecord } from '../types/telephony';

type HistoryFilter = 'ALL' | 'INCOMING' | 'OUTGOING' | 'MISSED' | 'DIALOG' | 'MOBITEL';

interface CallHistoryViewProps {
  records: CallHistoryRecord[];
  onRedial: (phoneNumber: string, carrier: CallHistoryRecord['carrier']) => void;
  onDelete: (callId: string) => Promise<void>;
}

const FILTERS: { id: HistoryFilter; label: string }[] = [
  { id: 'ALL', label: 'All Calls' },
  { id: 'INCOMING', label: 'Incoming' },
  { id: 'OUTGOING', label: 'Outgoing' },
  { id: 'MISSED', label: 'Missed' },
  { id: 'DIALOG', label: 'Dialog' },
  { id: 'MOBITEL', label: 'Mobitel' },
];

function formatDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function formatTimestamp(ms: number): string {
  return new Date(ms).toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function CallHistoryView({ records, onRedial, onDelete }: CallHistoryViewProps) {
  const [filter, setFilter] = useState<HistoryFilter>('ALL');
  const [search, setSearch] = useState('');

  const filtered = records.filter((item) => {
    if (filter === 'INCOMING' && item.direction !== 'INCOMING') return false;
    if (filter === 'OUTGOING' && item.direction !== 'OUTGOING') return false;
    if (filter === 'MISSED' && item.status !== 'MISSED' && item.status !== 'REJECTED') return false;
    if (filter === 'DIALOG' && item.carrier !== 'DIALOG') return false;
    if (filter === 'MOBITEL' && item.carrier !== 'MOBITEL') return false;

    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      item.callerNumber.toLowerCase().includes(q) ||
      (item.contactName && item.contactName.toLowerCase().includes(q)) ||
      item.carrier.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#101827] border border-white/8">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                filter === f.id
                  ? 'bg-[#00D5C0] text-[#080D18] font-semibold'
                  : 'text-[#F5F7FA]/70 hover:text-[#F5F7FA]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="w-4 h-4 text-[#F5F7FA]/45 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by number or contact..."
            className="w-full rounded-xl bg-[#101827] border border-white/10 pl-10 pr-4 py-2 text-sm text-[#F5F7FA] placeholder:text-[#F5F7FA]/40 focus:outline-none focus:border-[#00D5C0]"
          />
        </div>
      </div>

      <div className="ncp-surface rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <p className="text-sm font-medium text-[#F5F7FA]/85">
              {records.length === 0 ? 'No Real Call History Yet' : 'No Matching Call Events'}
            </p>
            <p className="text-xs text-[#F5F7FA]/55 max-w-md mx-auto">
              {records.length === 0
                ? 'NCP CALL never fabricates call logs. Place or receive a cellular call on your paired Android phone to record genuine call events.'
                : 'No recorded calls match the active filter.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/8 text-xs text-[#F5F7FA]/55">
                  <th className="py-3 px-5 font-medium">Caller / Contact</th>
                  <th className="py-3 px-4 font-medium">Direction</th>
                  <th className="py-3 px-4 font-medium">SIM Used</th>
                  <th className="py-3 px-4 font-medium">Start Time</th>
                  <th className="py-3 px-4 font-medium text-right">Duration</th>
                  <th className="py-3 px-4 font-medium">Final Status</th>
                  <th className="py-3 px-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6 text-sm">
                {filtered.map((rec) => (
                  <tr key={rec.id} className="hover:bg-white/[0.02]">
                    <td className="py-3.5 px-5">
                      <div className="font-medium text-[#F5F7FA]">
                        {rec.contactName || rec.callerNumber}
                      </div>
                      {rec.contactName && (
                        <div className="text-xs font-mono-tabular text-[#F5F7FA]/55">
                          {rec.callerNumber}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#F5F7FA]/80 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        {rec.status === 'MISSED' ? (
                          <PhoneMissed className="w-3.5 h-3.5 text-[#FF4757]" />
                        ) : rec.direction === 'INCOMING' ? (
                          <ArrowDownLeft className="w-3.5 h-3.5 text-[#2677FF]" />
                        ) : (
                          <ArrowUpRight className="w-3.5 h-3.5 text-[#00D5C0]" />
                        )}
                        {rec.direction === 'INCOMING' ? 'Incoming' : 'Outgoing'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#F5F7FA]/80 whitespace-nowrap">
                      {rec.slotIndex !== undefined && rec.slotIndex >= 0
                        ? `SIM ${rec.slotIndex + 1} · `
                        : ''}
                      {rec.simDisplayName || rec.carrier}
                    </td>
                    <td className="py-3.5 px-4 text-xs font-mono-tabular text-[#F5F7FA]/65 whitespace-nowrap">
                      {formatTimestamp(rec.startedAtMs)}
                    </td>
                    <td className="py-3.5 px-4 text-right text-xs font-mono-tabular text-[#F5F7FA]/80 whitespace-nowrap">
                      {formatDuration(rec.durationSeconds)}
                    </td>
                    <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                      <span
                        className={
                          rec.status === 'FAILED' || rec.status === 'MISSED' || rec.status === 'REJECTED'
                            ? 'text-[#FF4757]'
                            : rec.status === 'ACTIVE'
                              ? 'text-[#00D5C0]'
                              : 'text-[#F5F7FA]/80'
                        }
                      >
                        {rec.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onRedial(rec.callerNumber, rec.carrier)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2677FF]/15 text-[#2677FF] text-xs font-medium hover:bg-[#2677FF]/25 transition-colors"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          Redial
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDelete(rec.id)}
                          aria-label="Delete call record"
                          className="p-1.5 rounded-lg text-[#F5F7FA]/60 hover:text-[#FF4757] hover:bg-[#FF4757]/10"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

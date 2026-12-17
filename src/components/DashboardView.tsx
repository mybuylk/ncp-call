import {
  ArrowDownLeft,
  ArrowUpRight,
  Battery,
  Phone,
  QrCode,
  RefreshCw,
  Signal,
  Smartphone,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type {
  AuthorizedDeviceRecord,
  CallActionType,
  CallHistoryRecord,
  CarrierType,
  ContactItem,
  LiveCallState,
  OnlineAndroidDevice,
} from '../types/telephony';
import { ActiveCallBanner } from './ActiveCallBanner';
import { DialPad } from './DialPad';

interface DashboardViewProps {
  wsState: 'DISCONNECTED' | 'CONNECTING' | 'AUTHENTICATED';
  onlineDevices: OnlineAndroidDevice[];
  authorizedDevices: AuthorizedDeviceRecord[];
  activeCalls: LiveCallState[];
  callHistory: CallHistoryRecord[];
  contacts: ContactItem[];
  selectedDeviceId: string;
  onSelectDevice: (deviceId: string) => void;
  selectedSubscriptionId: number | null;
  onSelectSubscription: (subscriptionId: number | null) => void;
  countryDialCode: string;
  onDial: (params: {
    deviceId: string;
    phoneNumber: string;
    subscriptionId?: number;
    slotIndex?: number;
    preferredCarrier?: CarrierType;
  }) => void;
  onCallAction: (deviceId: string, callId: string, action: CallActionType) => void;
  onRefreshSims: (deviceId: string) => void;
  onNavigate: (
    tab: 'dashboard' | 'dialer' | 'contacts' | 'history' | 'sim-manager' | 'devices' | 'settings'
  ) => void;
}

function formatTime(ms: number): string {
  return new Date(ms).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDuration(sec: number): string {
  if (!sec) return '0s';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export function DashboardView({
  wsState,
  onlineDevices,
  authorizedDevices,
  activeCalls,
  callHistory,
  contacts,
  selectedDeviceId,
  onSelectDevice,
  selectedSubscriptionId,
  onSelectSubscription,
  countryDialCode,
  onDial,
  onCallAction,
  onRefreshSims,
  onNavigate,
}: DashboardViewProps) {
  const primaryOnline =
    onlineDevices.find((d) => d.deviceId === selectedDeviceId) ?? onlineDevices[0] ?? null;
  const slots = primaryOnline?.simInventory?.slots ?? [];
  const recentCalls = callHistory.slice(0, 6);

  return (
    <div className="space-y-6">
      {/* Incoming / Active Call Panel */}
      {activeCalls.length > 0 ? (
        <div className="space-y-3">
          {activeCalls.map((call) => (
            <ActiveCallBanner key={call.callId} call={call} onAction={onCallAction} />
          ))}
        </div>
      ) : (
        <div className="ncp-surface rounded-xl px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3">
            <Phone className="w-5 h-5 text-[#00D5C0] shrink-0" />
            <div>
              <p className="text-sm font-medium text-[#F5F7FA]">Incoming Call Monitor Standby</p>
              <p className="text-xs text-[#F5F7FA]/60">
                Genuine incoming cellular calls arriving on your paired Android phone appear here automatically.
              </p>
            </div>
          </div>
          <span className="text-xs font-mono-tabular text-[#F5F7FA]/55 whitespace-nowrap">
            {primaryOnline ? 'Gateway Listening' : 'Gateway Offline'}
          </span>
        </div>
      )}

      {/* Top Gateway & SIM Status Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Paired Android Phone Status */}
        <div className="ncp-surface rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="text-xs text-[#F5F7FA]/55">Android Telephony Gateway</p>
              <h3 className="text-lg font-semibold font-display text-[#F5F7FA]">
                {primaryOnline
                  ? primaryOnline.deviceName
                  : authorizedDevices.some((d) => !d.revoked)
                    ? 'Paired Phone Offline'
                    : 'No Phone Paired'}
              </h3>
            </div>
            <div
              className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                primaryOnline ? 'bg-[#00D5C0]/15 text-[#00D5C0]' : 'bg-[#FF4757]/15 text-[#FF4757]'
              }`}
            >
              {primaryOnline ? <Wifi className="w-5 h-5" /> : <WifiOff className="w-5 h-5" />}
            </div>
          </div>

          {primaryOnline ? (
            <div className="space-y-2.5 text-xs text-[#F5F7FA]/75 border-t border-white/8 pt-3">
              <div className="flex items-center justify-between">
                <span>Connection</span>
                <span className="text-[#00D5C0] font-medium">
                  Online · {wsState === 'AUTHENTICATED' ? 'WebSocket TLS' : wsState}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>Hardware</span>
                <span className="font-mono-tabular text-[#F5F7FA]">
                  {primaryOnline.manufacturer} {primaryOnline.model}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>OS & Telemetry</span>
                <span className="font-mono-tabular text-[#F5F7FA]/85 flex items-center gap-2">
                  Android {primaryOnline.androidVersion}
                  {primaryOnline.batteryPercent !== null && (
                    <span className="inline-flex items-center gap-1">
                      <Battery className="w-3.5 h-3.5 text-[#00D5C0]" />
                      {primaryOnline.batteryPercent}%
                    </span>
                  )}
                </span>
              </div>
            </div>
          ) : (
            <div className="space-y-3 border-t border-white/8 pt-3">
              <p className="text-xs text-[#F5F7FA]/60">
                {authorizedDevices.some((d) => !d.revoked)
                  ? 'Open the NCP CALL companion app on your Android phone to restore the live cellular bridge.'
                  : 'Pair your Android phone via QR code to access Dialog and Mobitel SIMs.'}
              </p>
              <button
                type="button"
                onClick={() => onNavigate('devices')}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#2677FF] text-white text-xs font-semibold hover:bg-[#2677FF]/90 transition-colors"
              >
                <QrCode className="w-3.5 h-3.5" />
                Pair or Manage Devices
              </button>
            </div>
          )}
        </div>

        {/* Live SIM Slots (Dialog / Mobitel) */}
        <div className="lg:col-span-2 ncp-surface rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs text-[#F5F7FA]/55">Detected Physical SIM Subscriptions</p>
              <h3 className="text-lg font-semibold font-display text-[#F5F7FA]">
                Dialog & Mobitel SIM Cards
              </h3>
            </div>
            <div className="flex items-center gap-2">
              {primaryOnline && (
                <button
                  type="button"
                  onClick={() => onRefreshSims(primaryOnline.deviceId)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 text-xs font-medium text-[#F5F7FA]/80 hover:bg-white/5 transition-colors whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Refresh SIMs
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('sim-manager')}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-[#00D5C0] hover:bg-[#00D5C0]/10 transition-colors whitespace-nowrap"
              >
                SIM Manager
              </button>
            </div>
          </div>

          {!primaryOnline ? (
            <div className="rounded-lg bg-[#080D18] border border-white/8 p-4 flex items-center gap-3 text-xs text-[#F5F7FA]/65">
              <Smartphone className="w-5 h-5 text-[#F5F7FA]/45 shrink-0" />
              <span>
                SIM slot details are read dynamically from Android TelephonyManager and SubscriptionManager once your phone connects.
              </span>
            </div>
          ) : slots.length === 0 ? (
            <div className="rounded-lg bg-[#080D18] border border-white/8 p-4 text-xs text-[#F5F7FA]/65">
              No active SIM subscriptions reported yet. Ensure READ_PHONE_STATE permission is granted in the Android companion app and click Refresh SIMs.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {slots.map((slot) => {
                const isSelected =
                  (selectedSubscriptionId ?? slots[0]?.subscriptionId) === slot.subscriptionId;
                const accentColor =
                  slot.carrierType === 'DIALOG'
                    ? 'text-[#00D5C0]'
                    : slot.carrierType === 'MOBITEL'
                      ? 'text-[#2677FF]'
                      : 'text-[#F5F7FA]';
                return (
                  <button
                    key={slot.subscriptionId}
                    type="button"
                    onClick={() => onSelectSubscription(slot.subscriptionId)}
                    className={`text-left rounded-xl p-4 border transition-colors ${
                      isSelected
                        ? 'bg-[#080D18] border-[#00D5C0]/60'
                        : 'bg-[#080D18]/70 border-white/8 hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-[#F5F7FA]/60">
                      <span>SIM Slot {slot.slotIndex + 1}</span>
                      <span className="inline-flex items-center gap-1 font-mono-tabular">
                        <Signal className="w-3.5 h-3.5" />
                        Sub #{slot.subscriptionId}
                      </span>
                    </div>
                    <div className={`text-base font-semibold font-display mt-1 ${accentColor}`}>
                      {slot.carrierName}
                    </div>
                    <div className="text-xs text-[#F5F7FA]/70 mt-1 flex items-center justify-between gap-2">
                      <span className="font-mono-tabular truncate">
                        {slot.phoneNumber || slot.displayName}
                      </span>
                      <span className="shrink-0 text-[11px] text-[#F5F7FA]/55">
                        {isSelected ? 'Selected' : slot.isDefaultVoice ? 'Default Voice' : 'Ready'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Main Split: Quick Dial Pad + Recent Real Call History */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-5">
          <DialPad
            compact
            onlineDevices={onlineDevices}
            selectedDeviceId={selectedDeviceId}
            onSelectDevice={onSelectDevice}
            selectedSubscriptionId={selectedSubscriptionId}
            onSelectSubscription={onSelectSubscription}
            contacts={contacts}
            countryDialCode={countryDialCode}
            onDial={onDial}
            onOpenPairDevice={() => onNavigate('devices')}
          />
        </div>

        <div className="xl:col-span-7 ncp-surface rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold font-display text-[#F5F7FA]">
                Recent Cellular Calls
              </h2>
              <p className="text-xs text-[#F5F7FA]/60 mt-0.5">
                Synchronized from real Android telephony call-state events.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs font-medium text-[#00D5C0] hover:underline whitespace-nowrap"
            >
              View All History
            </button>
          </div>

          {recentCalls.length === 0 ? (
            <div className="rounded-lg bg-[#080D18] border border-white/8 p-8 text-center space-y-2">
              <p className="text-sm font-medium text-[#F5F7FA]/85">No Call Events Recorded</p>
              <p className="text-xs text-[#F5F7FA]/55 max-w-md mx-auto">
                Real call logs appear automatically once you place or receive a cellular call through your paired Android phone.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/8 text-xs text-[#F5F7FA]/55">
                    <th className="py-2.5 pr-4 font-medium">Caller</th>
                    <th className="py-2.5 pr-4 font-medium">SIM</th>
                    <th className="py-2.5 pr-4 font-medium">Status</th>
                    <th className="py-2.5 pr-4 font-medium text-right">Duration</th>
                    <th className="py-2.5 font-medium text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/6 text-sm">
                  {recentCalls.map((item) => (
                    <tr key={item.id} className="hover:bg-white/[0.02]">
                      <td className="py-3 pr-4">
                        <div className="flex items-center gap-2.5">
                          {item.direction === 'INCOMING' ? (
                            <ArrowDownLeft className="w-4 h-4 text-[#2677FF] shrink-0" />
                          ) : (
                            <ArrowUpRight className="w-4 h-4 text-[#00D5C0] shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="font-medium text-[#F5F7FA] truncate">
                              {item.contactName || item.callerNumber}
                            </div>
                            {item.contactName && (
                              <div className="text-xs font-mono-tabular text-[#F5F7FA]/55">
                                {item.callerNumber}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 pr-4 text-xs text-[#F5F7FA]/75 whitespace-nowrap">
                        {item.simDisplayName || item.carrier}
                      </td>
                      <td className="py-3 pr-4 text-xs whitespace-nowrap">
                        <span
                          className={
                            item.status === 'MISSED' || item.status === 'FAILED'
                              ? 'text-[#FF4757]'
                              : 'text-[#F5F7FA]/80'
                          }
                        >
                          {item.status}
                        </span>
                      </td>
                      <td className="py-3 pr-4 text-right font-mono-tabular text-xs text-[#F5F7FA]/75 whitespace-nowrap">
                        {formatDuration(item.durationSeconds)}
                      </td>
                      <td className="py-3 text-right font-mono-tabular text-xs text-[#F5F7FA]/55 whitespace-nowrap">
                        {formatTime(item.startedAtMs)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

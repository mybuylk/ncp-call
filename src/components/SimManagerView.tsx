import { AlertCircle, CheckCircle2, RefreshCw, ShieldAlert, Signal, Smartphone } from 'lucide-react';
import type { OnlineAndroidDevice } from '../types/telephony';

interface SimManagerViewProps {
  onlineDevices: OnlineAndroidDevice[];
  selectedDeviceId: string;
  onSelectDevice: (deviceId: string) => void;
  selectedSubscriptionId: number | null;
  onSelectSubscription: (subscriptionId: number | null) => void;
  onRefreshSims: (deviceId: string) => void;
  onSaveDefaultCarrier: (carrier: 'DIALOG' | 'MOBITEL' | 'ASK_EVERY_TIME', subscriptionId?: number) => Promise<void>;
  onOpenDevices: () => void;
}

export function SimManagerView({
  onlineDevices,
  selectedDeviceId,
  onSelectDevice,
  selectedSubscriptionId,
  onSelectSubscription,
  onRefreshSims,
  onSaveDefaultCarrier,
  onOpenDevices,
}: SimManagerViewProps) {
  const activeDevice =
    onlineDevices.find((d) => d.deviceId === selectedDeviceId) ?? onlineDevices[0] ?? null;
  const inventory = activeDevice?.simInventory ?? null;
  const slots = inventory?.slots ?? [];
  const activeSlot =
    slots.find((s) => s.subscriptionId === selectedSubscriptionId) ?? slots[0] ?? null;

  const dialogSlot = slots.find((s) => s.carrierType === 'DIALOG') ?? null;
  const mobitelSlot = slots.find((s) => s.carrierType === 'MOBITEL') ?? null;

  return (
    <div className="space-y-6">
      {/* Header Controls */}
      <div className="ncp-surface rounded-xl p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold font-display text-[#F5F7FA]">
            Hardware SIM Subscription Manager
          </h2>
          <p className="text-xs text-[#F5F7FA]/60">
            Reads live SIM slots, carrier names, and PhoneAccount handles directly from Android SubscriptionManager and TelecomManager.
          </p>
        </div>

        {activeDevice ? (
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={activeDevice.deviceId}
              onChange={(e) => onSelectDevice(e.target.value)}
              className="rounded-lg bg-[#080D18] border border-white/10 px-3 py-2 text-sm text-[#F5F7FA] focus:outline-none focus:border-[#00D5C0]"
            >
              {onlineDevices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.deviceName}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => onRefreshSims(activeDevice.deviceId)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2677FF] text-white text-xs font-semibold hover:bg-[#2677FF]/90 transition-colors whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Scan Android SIMs
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onOpenDevices}
            className="px-4 py-2 rounded-lg bg-[#2677FF] text-white text-xs font-semibold hover:bg-[#2677FF]/90 transition-colors whitespace-nowrap self-start"
          >
            Connect Android Gateway
          </button>
        )}
      </div>

      {!activeDevice ? (
        <div className="ncp-surface rounded-xl p-8 space-y-4">
          <div className="flex items-start gap-3">
            <Smartphone className="w-5 h-5 text-[#FF4757] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-base font-semibold font-display text-[#F5F7FA]">
                No Android Phone Connected
              </h3>
              <p className="text-sm text-[#F5F7FA]/65 max-w-2xl">
                SIM 1 and SIM 2 availability cannot be guessed or hardcoded from a web browser. Pair and open the NCP CALL Android companion app to read your physical Dialog and Mobitel SIM subscriptions.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Live SIM Selection Dropdown & Carrier Detection Summary */}
          <div className="ncp-surface rounded-xl p-6 space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 border-b border-white/8 pb-5">
              <div>
                <p className="text-xs text-[#F5F7FA]/55">Dialog Subscription</p>
                <p className="text-base font-semibold font-display mt-1 text-[#00D5C0]">
                  {dialogSlot
                    ? `SIM ${dialogSlot.slotIndex + 1} · ${dialogSlot.carrierName}`
                    : 'Not Detected'}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#F5F7FA]/55">Mobitel Subscription</p>
                <p className="text-base font-semibold font-display mt-1 text-[#2677FF]">
                  {mobitelSlot
                    ? `SIM ${mobitelSlot.slotIndex + 1} · ${mobitelSlot.carrierName}`
                    : 'Not Detected'}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#F5F7FA]/55">Android Default Calling SIM</p>
                <p className="text-base font-semibold font-display mt-1 text-[#F5F7FA]">
                  {slots.find((s) => s.isDefaultVoice)?.carrierName || 'Ask / System Default'}
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="flex-1 max-w-md">
                <label className="block text-xs text-[#F5F7FA]/65 mb-1.5">
                  Active Outgoing Calling SIM (for Dialer)
                </label>
                <select
                  value={activeSlot?.subscriptionId ?? ''}
                  onChange={(e) => {
                    const subId = Number(e.target.value);
                    onSelectSubscription(subId);
                  }}
                  disabled={slots.length === 0}
                  className="w-full rounded-lg bg-[#080D18] border border-white/10 px-3.5 py-2.5 text-sm text-[#F5F7FA] focus:outline-none focus:border-[#00D5C0] disabled:opacity-50"
                >
                  {slots.length === 0 ? (
                    <option value="">No active SIM subscriptions reported</option>
                  ) : (
                    slots.map((slot) => (
                      <option key={slot.subscriptionId} value={slot.subscriptionId}>
                        SIM {slot.slotIndex + 1}: {slot.carrierName} (Sub #{slot.subscriptionId})
                      </option>
                    ))
                  )}
                </select>
              </div>

              {activeSlot && (
                <button
                  type="button"
                  onClick={() =>
                    void onSaveDefaultCarrier(
                      activeSlot.carrierType === 'DIALOG' || activeSlot.carrierType === 'MOBITEL'
                        ? activeSlot.carrierType
                        : 'ASK_EVERY_TIME',
                      activeSlot.subscriptionId
                    )
                  }
                  className="px-4 py-2.5 rounded-lg border border-[#00D5C0]/50 text-[#00D5C0] text-xs font-semibold hover:bg-[#00D5C0]/10 transition-colors whitespace-nowrap"
                >
                  Save {activeSlot.carrierName} as Preferred Default
                </button>
              )}
            </div>

            {inventory && !inventory.supportsDualSimSelection && (
              <div className="rounded-lg border border-[#FF4757]/30 bg-[#FF4757]/5 p-4 flex items-start gap-3">
                <ShieldAlert className="w-5 h-5 text-[#FF4757] shrink-0 mt-0.5" />
                <div className="text-xs text-[#F5F7FA]/80 space-y-1">
                  <p className="font-semibold text-[#F5F7FA]">
                    Programmatic SIM Selection Restricted
                  </p>
                  <p>
                    {inventory.limitationNote ||
                      'Your Android device or permission level does not expose a call-capable PhoneAccountHandle per SIM slot. Calls will fall back to the Android system dialer / SIM chooser on your phone.'}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Per-Slot Detailed Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {slots.map((slot) => (
              <div key={slot.subscriptionId} className="ncp-surface rounded-xl p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs text-[#F5F7FA]/55">
                      Physical Slot {slot.slotIndex + 1} · {slot.carrierType}
                    </div>
                    <h3 className="text-lg font-semibold font-display text-[#F5F7FA] mt-0.5">
                      {slot.carrierName}
                    </h3>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-mono-tabular text-[#00D5C0]">
                    <Signal className="w-4 h-4" />
                    Active
                  </span>
                </div>

                <div className="space-y-2 text-xs border-t border-white/8 pt-3">
                  <div className="flex justify-between">
                    <span className="text-[#F5F7FA]/55">Display Name</span>
                    <span className="text-[#F5F7FA]">{slot.displayName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#F5F7FA]/55">Subscription ID</span>
                    <span className="font-mono-tabular text-[#F5F7FA]">{slot.subscriptionId}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#F5F7FA]/55">Line Number</span>
                    <span className="font-mono-tabular text-[#F5F7FA]">
                      {slot.phoneNumber || 'Not exposed by SIM / permission'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#F5F7FA]/55">Country ISO</span>
                    <span className="font-mono-tabular uppercase text-[#F5F7FA]">
                      {slot.countryIso || '—'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#F5F7FA]/55">Telecom PhoneAccount</span>
                    <span className="text-[#F5F7FA]">
                      {slot.canSelectProgrammatically ? 'Bound & Selectable' : 'System Chooser Fallback'}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Android Permissions & Restrictions Diagnostic Matrix */}
          {inventory && (
            <div className="ncp-surface rounded-xl p-6 space-y-4">
              <div>
                <h3 className="text-base font-semibold font-display text-[#F5F7FA]">
                  Android Telephony Permissions & Role Status
                </h3>
                <p className="text-xs text-[#F5F7FA]/60 mt-0.5">
                  Reported live by {activeDevice.deviceName} (Android {activeDevice.androidVersion}).
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                {[
                  { label: 'CALL_PHONE', ok: inventory.permissions.callPhone },
                  { label: 'READ_PHONE_STATE', ok: inventory.permissions.readPhoneState },
                  { label: 'READ_PHONE_NUMBERS', ok: inventory.permissions.readPhoneNumbers },
                  { label: 'READ_CALL_LOG', ok: inventory.permissions.readCallLog },
                  { label: 'ANSWER_PHONE_CALLS', ok: inventory.permissions.answerPhoneCalls },
                  { label: 'POST_NOTIFICATIONS', ok: inventory.permissions.postNotifications },
                  { label: 'Default Phone App Role', ok: inventory.permissions.isDefaultDialer },
                ].map((perm) => (
                  <div
                    key={perm.label}
                    className="rounded-lg bg-[#080D18] border border-white/8 px-3.5 py-2.5 flex items-center justify-between gap-2"
                  >
                    <span className="font-mono-tabular text-[#F5F7FA]/85 truncate">{perm.label}</span>
                    {perm.ok ? (
                      <CheckCircle2 className="w-4 h-4 text-[#00D5C0] shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-[#FF4757] shrink-0" />
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

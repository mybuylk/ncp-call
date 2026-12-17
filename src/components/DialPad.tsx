import { useEffect, useState } from 'react';
import { Delete, Phone, Plus, Smartphone, Users, WifiOff } from 'lucide-react';
import type {
  CarrierType,
  ContactItem,
  OnlineAndroidDevice,
  SimSubscriptionInfo,
} from '../types/telephony';

interface DialPadProps {
  onlineDevices: OnlineAndroidDevice[];
  selectedDeviceId: string;
  onSelectDevice: (deviceId: string) => void;
  selectedSubscriptionId: number | null;
  onSelectSubscription: (subscriptionId: number | null) => void;
  contacts: ContactItem[];
  countryDialCode: string;
  initialNumber?: string;
  onDial: (params: {
    deviceId: string;
    phoneNumber: string;
    subscriptionId?: number;
    slotIndex?: number;
    preferredCarrier?: CarrierType;
  }) => void;
  onOpenPairDevice: () => void;
  compact?: boolean;
}

const KEYPAD_KEYS = [
  { digit: '1', sub: '' },
  { digit: '2', sub: 'ABC' },
  { digit: '3', sub: 'DEF' },
  { digit: '4', sub: 'GHI' },
  { digit: '5', sub: 'JKL' },
  { digit: '6', sub: 'MNO' },
  { digit: '7', sub: 'PQRS' },
  { digit: '8', sub: 'TUV' },
  { digit: '9', sub: 'WXYZ' },
  { digit: '*', sub: '' },
  { digit: '0', sub: '+' },
  { digit: '#', sub: '' },
];

export function DialPad({
  onlineDevices,
  selectedDeviceId,
  onSelectDevice,
  selectedSubscriptionId,
  onSelectSubscription,
  contacts,
  countryDialCode,
  initialNumber,
  onDial,
  onOpenPairDevice,
  compact = false,
}: DialPadProps) {
  const [phoneNumber, setPhoneNumber] = useState(initialNumber ?? '');
  const [showContactsDropdown, setShowContactsDropdown] = useState(false);

  useEffect(() => {
    if (initialNumber !== undefined && initialNumber !== '') {
      setPhoneNumber(initialNumber);
    }
  }, [initialNumber]);

  const activeDevice =
    onlineDevices.find((d) => d.deviceId === selectedDeviceId) ?? onlineDevices[0] ?? null;
  const slots: SimSubscriptionInfo[] = activeDevice?.simInventory?.slots ?? [];
  const selectedSlot =
    slots.find((s) => s.subscriptionId === selectedSubscriptionId) ?? slots[0] ?? null;

  const isCleanPhone = /^\+?[0-9*#]{3,20}$/.test(phoneNumber.replace(/\s+/g, ''));
  const canPlaceCall = Boolean(activeDevice && isCleanPhone);

  const handleDigit = (digit: string) => {
    setPhoneNumber((prev) => (prev + digit).slice(0, 20));
  };

  const handleBackspace = () => {
    setPhoneNumber((prev) => prev.slice(0, -1));
  };

  const handleSubmit = () => {
    if (!activeDevice || !isCleanPhone) return;
    const normalized = phoneNumber.replace(/\s+/g, '');
    onDial({
      deviceId: activeDevice.deviceId,
      phoneNumber: normalized,
      subscriptionId: selectedSlot?.subscriptionId ?? -1,
      slotIndex: selectedSlot?.slotIndex ?? -1,
      preferredCarrier: selectedSlot?.carrierType ?? 'UNKNOWN',
    });
  };

  return (
    <div className="ncp-surface rounded-xl p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold font-display text-[#F5F7FA]">
            {compact ? 'Quick Cellular Dialer' : 'Cellular SIM Dialer'}
          </h2>
          <p className="text-xs text-[#F5F7FA]/60 mt-0.5">
            Places real mobile calls through your Android SIM hardware.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowContactsDropdown((v) => !v)}
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-white/10 text-xs font-medium text-[#F5F7FA]/85 hover:bg-white/5 transition-colors whitespace-nowrap"
        >
          <Users className="w-3.5 h-3.5 text-[#00D5C0]" />
          Contacts ({contacts.length})
        </button>
      </div>

      {showContactsDropdown && (
        <div className="rounded-lg border border-white/10 bg-[#080D18] max-h-48 overflow-y-auto divide-y divide-white/5">
          {contacts.length === 0 ? (
            <div className="p-3 text-xs text-[#F5F7FA]/55">
              No saved contacts yet. Add contacts in the Contacts tab.
            </div>
          ) : (
            contacts.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setPhoneNumber(c.phoneNumber);
                  if (c.preferredCarrier === 'DIALOG' || c.preferredCarrier === 'MOBITEL') {
                    const matchedSlot = slots.find((s) => s.carrierType === c.preferredCarrier);
                    if (matchedSlot) onSelectSubscription(matchedSlot.subscriptionId);
                  }
                  setShowContactsDropdown(false);
                }}
                className="w-full px-3.5 py-2.5 flex items-center justify-between text-left hover:bg-white/5 transition-colors"
              >
                <span className="text-sm font-medium text-[#F5F7FA] truncate">{c.name}</span>
                <span className="font-mono-tabular text-xs text-[#F5F7FA]/65 ml-3 shrink-0">
                  {c.phoneNumber}
                </span>
              </button>
            ))
          )}
        </div>
      )}

      {/* Gateway & SIM Selection */}
      {!activeDevice ? (
        <div className="rounded-lg border border-[#FF4757]/30 bg-[#FF4757]/5 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3">
            <WifiOff className="w-5 h-5 text-[#FF4757] shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="text-sm font-medium text-[#F5F7FA]">Android Gateway Offline</p>
              <p className="text-xs text-[#F5F7FA]/65">
                Connect your paired Android phone to read live Dialog & Mobitel SIM slots and initiate real calls.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenPairDevice}
            className="px-3.5 py-2 rounded-lg bg-[#2677FF] text-white text-xs font-semibold hover:bg-[#2677FF]/90 transition-colors whitespace-nowrap shrink-0"
          >
            Pair Android Phone
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-[#F5F7FA]/60 mb-1.5">Android Gateway</label>
            <div className="relative">
              <select
                value={activeDevice.deviceId}
                onChange={(e) => onSelectDevice(e.target.value)}
                className="w-full rounded-lg bg-[#080D18] border border-white/10 px-3 py-2 text-sm text-[#F5F7FA] focus:outline-none focus:border-[#00D5C0]"
              >
                {onlineDevices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.deviceName} ({d.model})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs text-[#F5F7FA]/60 mb-1.5">Calling SIM Card</label>
            {slots.length === 0 ? (
              <div className="rounded-lg bg-[#080D18] border border-white/10 px-3 py-2 text-xs text-[#F5F7FA]/60 flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-[#F5F7FA]/50 shrink-0" />
                <span>Waiting for Android SIM subscription scan...</span>
              </div>
            ) : (
              <select
                value={selectedSlot?.subscriptionId ?? ''}
                onChange={(e) => onSelectSubscription(Number(e.target.value))}
                className="w-full rounded-lg bg-[#080D18] border border-white/10 px-3 py-2 text-sm text-[#F5F7FA] focus:outline-none focus:border-[#00D5C0]"
              >
                {slots.map((slot) => (
                  <option key={slot.subscriptionId} value={slot.subscriptionId}>
                    SIM {slot.slotIndex + 1}: {slot.carrierName}
                    {slot.phoneNumber ? ` (${slot.phoneNumber})` : ''}
                    {slot.isDefaultVoice ? ' · Default' : ''}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      )}

      {activeDevice?.simInventory && !activeDevice.simInventory.supportsDualSimSelection && (
        <p className="text-xs text-[#F5F7FA]/65 bg-[#080D18] border border-white/10 rounded-lg px-3 py-2">
          {activeDevice.simInventory.limitationNote ||
            'Programmatic SIM selection is restricted on this device configuration. Android will display the system SIM selector when placing the call.'}
        </p>
      )}

      {/* Number Input */}
      <div className="rounded-xl bg-[#080D18] border border-white/10 px-4 py-3 flex items-center gap-3">
        <button
          type="button"
          onClick={() => {
            if (!phoneNumber.startsWith('+')) {
              setPhoneNumber((prev) => `${countryDialCode}${prev.replace(/^0+/, '')}`.slice(0, 20));
            }
          }}
          title={`Prepend ${countryDialCode}`}
          className="px-2.5 py-1 rounded-md bg-white/5 text-xs font-mono-tabular text-[#00D5C0] hover:bg-white/10 transition-colors shrink-0"
        >
          <Plus className="w-3.5 h-3.5 inline mr-0.5" />
          {countryDialCode.replace('+', '')}
        </button>

        <input
          type="tel"
          value={phoneNumber}
          onChange={(e) => setPhoneNumber(e.target.value.replace(/[^\d+*#\s]/g, '').slice(0, 20))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && canPlaceCall) handleSubmit();
          }}
          placeholder="Enter phone number (e.g. +94771234567)"
          aria-label="Phone number"
          className="w-full bg-transparent text-xl sm:text-2xl font-mono-tabular text-[#F5F7FA] placeholder:text-[#F5F7FA]/30 focus:outline-none"
        />

        {phoneNumber && (
          <button
            type="button"
            onClick={handleBackspace}
            aria-label="Backspace"
            className="p-2 rounded-lg text-[#F5F7FA]/70 hover:text-[#F5F7FA] hover:bg-white/5 transition-colors shrink-0"
          >
            <Delete className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Numeric Keypad */}
      <div className="grid grid-cols-3 gap-2.5">
        {KEYPAD_KEYS.map((item) => (
          <button
            key={item.digit}
            type="button"
            onClick={() => handleDigit(item.digit)}
            onContextMenu={(e) => {
              if (item.digit === '0') {
                e.preventDefault();
                handleDigit('+');
              }
            }}
            className="h-14 rounded-xl bg-[#080D18] border border-white/8 hover:border-white/20 hover:bg-white/[0.04] active:scale-[0.98] transition-all flex flex-col items-center justify-center"
          >
            <span className="text-lg font-semibold font-mono-tabular text-[#F5F7FA]">
              {item.digit}
            </span>
            {item.sub && (
              <span className="text-[10px] tracking-widest text-[#F5F7FA]/45">{item.sub}</span>
            )}
          </button>
        ))}
      </div>

      {/* Selected SIM Indicator & Call Action */}
      <div className="pt-1 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="text-xs text-[#F5F7FA]/65">
          {selectedSlot ? (
            <span>
              Routing via{' '}
              <strong className="text-[#00D5C0] font-medium">
                SIM {selectedSlot.slotIndex + 1} · {selectedSlot.carrierName}
              </strong>
            </span>
          ) : (
            <span>Carrier balance / minutes apply on selected SIM</span>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => handleDigit('+')}
            className="px-3.5 py-2.5 rounded-xl border border-white/10 text-sm font-mono-tabular text-[#F5F7FA]/80 hover:bg-white/5 transition-colors"
            title="Insert international + prefix"
          >
            +
          </button>
          <button
            type="button"
            disabled={!canPlaceCall}
            onClick={handleSubmit}
            className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2.5 px-6 py-3 rounded-xl text-sm font-semibold transition-all whitespace-nowrap ${
              canPlaceCall
                ? 'bg-[#00D5C0] text-[#080D18] hover:bg-[#00D5C0]/90 shadow-sm'
                : 'bg-white/10 text-[#F5F7FA]/40 cursor-not-allowed'
            }`}
          >
            <Phone className="w-4 h-4" />
            Call via SIM
          </button>
        </div>
      </div>
    </div>
  );
}

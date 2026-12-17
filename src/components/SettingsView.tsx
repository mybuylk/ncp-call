import { useEffect, useState } from 'react';
import { Bell, CheckCircle2, Save, ShieldCheck } from 'lucide-react';
import type { UserTelephonySettings } from '../types/telephony';

interface SettingsViewProps {
  settings: UserTelephonySettings;
  userEmail: string | null;
  onSave: (next: Omit<UserTelephonySettings, 'ownerId'>) => Promise<void>;
}

const ACCEPTANCE_TESTS = [
  'TEST 1: Pair Android phone with PC web application via QR code.',
  'TEST 2: Detect both Dialog and Mobitel subscriptions in SIM Manager.',
  'TEST 3: Select Dialog and initiate a real cellular call from PC Dialer.',
  'TEST 4: Verify recipient sees your actual Dialog caller ID.',
  'TEST 5: Verify Dialog call package or balance is charged by carrier.',
  'TEST 6: Repeat real cellular call using Mobitel SIM.',
  'TEST 7: Receive a genuine incoming cellular call and view it on PC.',
  'TEST 8: Verify real call duration and Firestore Call History record.',
  'TEST 9: Disconnect Android phone and confirm web app reports Offline.',
  'TEST 10: Reconnect Android phone and confirm authorized connection restores.',
];

export function SettingsView({ settings, userEmail, onSave }: SettingsViewProps) {
  const [defaultCarrier, setDefaultCarrier] = useState(settings.defaultCarrier);
  const [countryDialCode, setCountryDialCode] = useState(settings.countryDialCode);
  const [desktopNotifications, setDesktopNotifications] = useState(settings.desktopNotifications);
  const [autoSyncDeviceLogs, setAutoSyncDeviceLogs] = useState(settings.autoSyncDeviceLogs);
  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);
  const [notifPermission, setNotifPermission] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  useEffect(() => {
    setDefaultCarrier(settings.defaultCarrier);
    setCountryDialCode(settings.countryDialCode);
    setDesktopNotifications(settings.desktopNotifications);
    setAutoSyncDeviceLogs(settings.autoSyncDeviceLogs);
  }, [settings]);

  const requestNotificationAccess = async () => {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission();
    setNotifPermission(perm);
    if (perm === 'granted') {
      setDesktopNotifications(true);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedBanner(false);
    try {
      await onSave({
        defaultCarrier,
        defaultSubscriptionId: settings.defaultSubscriptionId,
        desktopNotifications,
        autoSyncDeviceLogs,
        countryDialCode,
      });
      setSavedBanner(true);
      window.setTimeout(() => setSavedBanner(false), 3000);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleSave} className="ncp-surface rounded-xl p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-white/8 pb-4">
          <div>
            <h2 className="text-lg font-semibold font-display text-[#F5F7FA]">
              Gateway & Telephony Preferences
            </h2>
            <p className="text-xs text-[#F5F7FA]/60 mt-0.5">
              Signed in as {userEmail || 'Verified Account'} · Stored securely in your private Firestore settings.
            </p>
          </div>
          {savedBanner && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#00D5C0]">
              <CheckCircle2 className="w-4 h-4" />
              Settings saved
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <label className="block text-xs text-[#F5F7FA]/65 mb-1.5">
              Preferred Default Carrier
            </label>
            <select
              value={defaultCarrier}
              onChange={(e) =>
                setDefaultCarrier(
                  e.target.value as 'DIALOG' | 'MOBITEL' | 'ASK_EVERY_TIME'
                )
              }
              className="w-full rounded-lg bg-[#080D18] border border-white/10 px-3.5 py-2.5 text-sm text-[#F5F7FA] focus:outline-none focus:border-[#00D5C0]"
            >
              <option value="ASK_EVERY_TIME">Select per call / Follow phone default</option>
              <option value="DIALOG">Dialog</option>
              <option value="MOBITEL">Mobitel</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-[#F5F7FA]/65 mb-1.5">
              Default International Country Code
            </label>
            <input
              type="text"
              value={countryDialCode}
              onChange={(e) => setCountryDialCode(e.target.value)}
              placeholder="+94"
              maxLength={6}
              className="w-full rounded-lg bg-[#080D18] border border-white/10 px-3.5 py-2.5 text-sm font-mono-tabular text-[#F5F7FA] focus:outline-none focus:border-[#00D5C0]"
            />
          </div>
        </div>

        <div className="space-y-3 border-t border-white/8 pt-4">
          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <div className="text-sm font-medium text-[#F5F7FA]">
                Desktop Incoming Call Notifications
              </div>
              <div className="text-xs text-[#F5F7FA]/55">
                Show a browser notification when a genuine incoming cellular call rings on your phone.
              </div>
            </div>
            <input
              type="checkbox"
              checked={desktopNotifications}
              onChange={(e) => setDesktopNotifications(e.target.checked)}
              className="w-4 h-4 accent-[#00D5C0]"
            />
          </label>

          {notifPermission !== 'granted' && notifPermission !== 'unsupported' && (
            <button
              type="button"
              onClick={() => void requestNotificationAccess()}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-white/15 text-xs text-[#F5F7FA]/85 hover:bg-white/5"
            >
              <Bell className="w-3.5 h-3.5 text-[#00D5C0]" />
              Grant Browser Notification Permission ({notifPermission})
            </button>
          )}

          <label className="flex items-center justify-between gap-4 cursor-pointer pt-2">
            <div>
              <div className="text-sm font-medium text-[#F5F7FA]">
                Persist Live Call Events to Call History
              </div>
              <div className="text-xs text-[#F5F7FA]/55">
                Record real outgoing and incoming cellular call events and durations in Firestore.
              </div>
            </div>
            <input
              type="checkbox"
              checked={autoSyncDeviceLogs}
              onChange={(e) => setAutoSyncDeviceLogs(e.target.checked)}
              className="w-4 h-4 accent-[#00D5C0]"
            />
          </label>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#00D5C0] text-[#080D18] text-xs font-semibold hover:bg-[#00D5C0]/90 transition-colors disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>

      {/* Hardware Acceptance Checklist */}
      <div className="ncp-surface rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="w-5 h-5 text-[#00D5C0]" />
          <div>
            <h3 className="text-base font-semibold font-display text-[#F5F7FA]">
              Real Hardware Verification Checklist
            </h3>
            <p className="text-xs text-[#F5F7FA]/60">
              Complete these 10 physical-hardware verification tests using your Android phone with Dialog & Mobitel SIMs.
            </p>
          </div>
        </div>

        <ol className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs text-[#F5F7FA]/80">
          {ACCEPTANCE_TESTS.map((test) => (
            <li
              key={test}
              className="rounded-lg bg-[#080D18] border border-white/8 px-3.5 py-2.5"
            >
              {test}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

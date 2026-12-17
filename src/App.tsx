import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Cpu,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Phone,
  Settings,
  Smartphone,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { ActiveCallBanner } from './components/ActiveCallBanner';
import { ApkBuilderView } from './components/ApkBuilderView';
import { AuthScreen } from './components/AuthScreen';
import { CallHistoryView } from './components/CallHistoryView';
import { ConnectedDevicesView } from './components/ConnectedDevicesView';
import { ContactsView } from './components/ContactsView';
import { DashboardView } from './components/DashboardView';
import { DialPad } from './components/DialPad';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SettingsView } from './components/SettingsView';
import { SimManagerView } from './components/SimManagerView';
import { useAuth } from './hooks/useAuth';
import { useGatewaySocket } from './hooks/useGatewaySocket';
import {
  createContact,
  deleteCallRecord,
  deleteDeviceRecord,
  markDeviceRevokedInFirestore,
  removeContact,
  saveUserSettings,
  subscribeAuthorizedDevices,
  subscribeCallHistory,
  subscribeContacts,
  subscribeUserSettings,
  updateContact,
} from './lib/firebase';
import { getGatewayHttpUrl } from './lib/gateway';
import type {
  AuthorizedDeviceRecord,
  CallHistoryRecord,
  CarrierType,
  ContactItem,
  UserTelephonySettings,
} from './types/telephony';

type NavTab =
  | 'dashboard'
  | 'dialer'
  | 'contacts'
  | 'history'
  | 'sim-manager'
  | 'devices'
  | 'apk-builder'
  | 'settings';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'dialer', label: 'Dialer', icon: Phone },
  { id: 'contacts', label: 'Contacts', icon: Users },
  { id: 'history', label: 'Call History', icon: History },
  { id: 'sim-manager', label: 'SIM Manager', icon: Cpu },
  { id: 'devices', label: 'Connected Devices', icon: Smartphone },
  { id: 'apk-builder', label: 'APK Builder', icon: Package },
  { id: 'settings', label: 'Settings', icon: Settings },
];

function NcpCallShell() {
  const {
    user,
    emailVerified,
    authReady,
    authError,
    authNotice,
    signingIn,
    clearFeedback,
    signIn,
    signInWithEmail,
    signUpWithEmail,
    sendPasswordReset,
    resendVerification,
    refreshVerification,
    logout,
  } = useAuth();
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [settings, setSettings] = useState<UserTelephonySettings>({
    ownerId: '',
    defaultCarrier: 'ASK_EVERY_TIME',
    desktopNotifications: true,
    autoSyncDeviceLogs: true,
    countryDialCode: '+94',
  });
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [authorizedDevices, setAuthorizedDevices] = useState<AuthorizedDeviceRecord[]>([]);
  const [callHistory, setCallHistory] = useState<CallHistoryRecord[]>([]);
  const [firestoreError, setFirestoreError] = useState<Error | null>(null);

  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [selectedSubscriptionId, setSelectedSubscriptionId] = useState<number | null>(null);
  const [dialerPrefillNumber, setDialerPrefillNumber] = useState<string>('');
  const [pairingToast, setPairingToast] = useState<string | null>(null);

  // Throw async Firestore errors into ErrorBoundary if needed
  if (firestoreError) {
    throw firestoreError;
  }

  useEffect(() => {
    if (!authReady || !user || !emailVerified) return;
    const uid = user.uid;

    const unsubSettings = subscribeUserSettings(uid, setSettings, setFirestoreError);
    const unsubContacts = subscribeContacts(uid, setContacts, setFirestoreError);
    const unsubDevices = subscribeAuthorizedDevices(uid, setAuthorizedDevices, setFirestoreError);
    const unsubHistory = subscribeCallHistory(uid, setCallHistory, setFirestoreError);

    return () => {
      unsubSettings();
      unsubContacts();
      unsubDevices();
      unsubHistory();
    };
  }, [authReady, user, emailVerified]);

  const handlePairingSuccess = useCallback((deviceName: string) => {
    setPairingToast(`${deviceName} paired and authorized.`);
    window.setTimeout(() => setPairingToast(null), 5000);
  }, []);

  const {
    wsState,
    onlineDevices,
    activeCalls,
    lastError: gatewayError,
    clearError,
    initiateCall,
    sendCallAction,
    refreshSimInventory,
  } = useGatewaySocket({
    user,
    emailVerified,
    authReady,
    authorizedDevices,
    contacts,
    desktopNotifications: settings.desktopNotifications,
    onPairingSuccess: handlePairingSuccess,
  });

  // Auto-select first online device and preferred SIM when devices connect
  useEffect(() => {
    if (onlineDevices.length === 0) return;
    const current = onlineDevices.find((d) => d.deviceId === selectedDeviceId) ?? onlineDevices[0];
    if (current && current.deviceId !== selectedDeviceId) {
      setSelectedDeviceId(current.deviceId);
    }
    const slots = current?.simInventory?.slots ?? [];
    if (slots.length > 0 && !slots.some((s) => s.subscriptionId === selectedSubscriptionId)) {
      const preferred =
        settings.defaultCarrier === 'DIALOG' || settings.defaultCarrier === 'MOBITEL'
          ? slots.find((s) => s.carrierType === settings.defaultCarrier)
          : undefined;
      const defaultVoice = slots.find((s) => s.isDefaultVoice);
      setSelectedSubscriptionId(
        preferred?.subscriptionId ?? defaultVoice?.subscriptionId ?? slots[0].subscriptionId
      );
    }
  }, [onlineDevices, selectedDeviceId, selectedSubscriptionId, settings.defaultCarrier]);

  const getIdToken = useCallback(async () => {
    if (!user) return null;
    return user.getIdToken();
  }, [user]);

  const handleRevokeDevice = useCallback(
    async (deviceId: string) => {
      if (!user) return;
      const token = await user.getIdToken();
      await fetch(getGatewayHttpUrl(`/api/devices/${encodeURIComponent(deviceId)}/revoke`), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      await markDeviceRevokedInFirestore(user.uid, deviceId);
    },
    [user]
  );

  const handleDialFromList = useCallback(
    (phoneNumber: string, carrierHint: 'AUTO' | CarrierType) => {
      setDialerPrefillNumber(phoneNumber);
      const activeDev =
        onlineDevices.find((d) => d.deviceId === selectedDeviceId) ?? onlineDevices[0];
      if (activeDev?.simInventory?.slots && (carrierHint === 'DIALOG' || carrierHint === 'MOBITEL')) {
        const slot = activeDev.simInventory.slots.find((s) => s.carrierType === carrierHint);
        if (slot) setSelectedSubscriptionId(slot.subscriptionId);
      }
      setActiveTab('dialer');
    },
    [onlineDevices, selectedDeviceId]
  );

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#080D18] text-[#F5F7FA] flex items-center justify-center p-6">
        <div className="text-sm text-[#F5F7FA]/65 font-display">Initializing NCP CALL...</div>
      </div>
    );
  }

  if (!user || !emailVerified) {
    return (
      <AuthScreen
        user={user}
        emailVerified={emailVerified}
        signingIn={signingIn}
        authError={authError}
        authNotice={authNotice}
        onClearFeedback={clearFeedback}
        onGoogleSignIn={signIn}
        onEmailSignIn={signInWithEmail}
        onEmailSignUp={signUpWithEmail}
        onPasswordReset={sendPasswordReset}
        onResendVerification={resendVerification}
        onRefreshVerification={refreshVerification}
        onLogout={logout}
      />
    );
  }

  const activeNavMeta = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];
  const anyDeviceOnline = onlineDevices.length > 0;

  return (
    <div className="min-h-screen bg-[#080D18] text-[#F5F7FA] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col border-r border-white/8 bg-[#080D18] shrink-0">
        <div className="h-16 px-6 border-b border-white/8 flex items-center gap-2.5">
          <Phone className="w-5 h-5 text-[#00D5C0]" />
          <span className="text-lg font-bold font-display tracking-tight text-[#F5F7FA] whitespace-nowrap">
            NCP CALL
          </span>
        </div>

        <nav className="flex-1 p-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#101827] text-[#00D5C0] border border-white/10'
                    : 'text-[#F5F7FA]/70 hover:text-[#F5F7FA] hover:bg-white/[0.03]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/8 space-y-3">
          <div className="text-xs space-y-1">
            <div className="text-[#F5F7FA]/50">Signed in</div>
            <div className="text-[#F5F7FA] truncate font-medium">{user.email}</div>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-white/10 text-xs font-medium text-[#F5F7FA]/80 hover:bg-white/5 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-[#080D18] border-r border-white/10 flex flex-col z-10">
            <div className="h-16 px-5 border-b border-white/8 flex items-center justify-between">
              <span className="text-lg font-bold font-display text-[#F5F7FA]">NCP CALL</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg text-[#F5F7FA]/70 hover:bg-white/5"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-4 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                      active
                        ? 'bg-[#101827] text-[#00D5C0] border border-white/10'
                        : 'text-[#F5F7FA]/70 hover:text-[#F5F7FA]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-white/8">
              <button
                type="button"
                onClick={() => void logout()}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-white/10 text-xs text-[#F5F7FA]/80"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 px-4 sm:px-8 border-b border-white/8 flex items-center justify-between gap-8 bg-[#080D18]/90 sticky top-0 z-30 backdrop-blur">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg text-[#F5F7FA]/75 hover:bg-white/5"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-base sm:text-lg font-semibold font-display text-[#F5F7FA] truncate">
              {activeNavMeta.label}
            </h1>
          </div>

          <div className="flex items-center gap-4 shrink-0 text-xs">
            <div className="flex items-center gap-2 whitespace-nowrap">
              {anyDeviceOnline ? (
                <>
                  <Wifi className="w-4 h-4 text-[#00D5C0]" />
                  <span className="text-[#00D5C0] font-medium">
                    Android Online ({onlineDevices.length})
                  </span>
                </>
              ) : (
                <>
                  <WifiOff className="w-4 h-4 text-[#FF4757]" />
                  <span className="text-[#F5F7FA]/70">
                    {wsState === 'AUTHENTICATED' ? 'Phone Offline' : 'Connecting...'}
                  </span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('devices')}
              className="px-3.5 py-2 rounded-lg bg-[#2677FF] text-white text-xs font-semibold hover:bg-[#2677FF]/90 transition-colors whitespace-nowrap"
            >
              Pair Phone
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-[1360px] w-full mx-auto space-y-6">
          {pairingToast && (
            <div className="rounded-xl border border-[#00D5C0]/40 bg-[#00D5C0]/10 px-4 py-3 text-sm text-[#00D5C0] flex items-center justify-between">
              <span>{pairingToast}</span>
              <button
                type="button"
                onClick={() => setPairingToast(null)}
                className="text-xs underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {gatewayError && (
            <div className="rounded-xl border border-[#FF4757]/40 bg-[#FF4757]/10 px-4 py-3 text-sm text-[#FF4757] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{gatewayError}</span>
              </div>
              <button type="button" onClick={clearError} className="text-xs underline shrink-0">
                Dismiss
              </button>
            </div>
          )}

          {/* Show Live Call Banner across non-dashboard views whenever a genuine call is active/ringing */}
          {activeTab !== 'dashboard' && activeCalls.length > 0 && (
            <div className="space-y-3">
              {activeCalls.map((call) => (
                <ActiveCallBanner key={call.callId} call={call} onAction={sendCallAction} />
              ))}
            </div>
          )}

          {activeTab === 'dashboard' && (
            <DashboardView
              wsState={wsState}
              onlineDevices={onlineDevices}
              authorizedDevices={authorizedDevices}
              activeCalls={activeCalls}
              callHistory={callHistory}
              contacts={contacts}
              selectedDeviceId={selectedDeviceId}
              onSelectDevice={setSelectedDeviceId}
              selectedSubscriptionId={selectedSubscriptionId}
              onSelectSubscription={setSelectedSubscriptionId}
              countryDialCode={settings.countryDialCode}
              onDial={initiateCall}
              onCallAction={sendCallAction}
              onRefreshSims={refreshSimInventory}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'dialer' && (
            <div className="max-w-2xl mx-auto">
              <DialPad
                onlineDevices={onlineDevices}
                selectedDeviceId={selectedDeviceId}
                onSelectDevice={setSelectedDeviceId}
                selectedSubscriptionId={selectedSubscriptionId}
                onSelectSubscription={setSelectedSubscriptionId}
                contacts={contacts}
                countryDialCode={settings.countryDialCode}
                initialNumber={dialerPrefillNumber}
                onDial={initiateCall}
                onOpenPairDevice={() => setActiveTab('devices')}
              />
            </div>
          )}

          {activeTab === 'contacts' && (
            <ContactsView
              contacts={contacts}
              onCreate={(input) => createContact(user.uid, input)}
              onUpdate={(id, input) => updateContact(user.uid, id, input)}
              onDelete={(id) => removeContact(user.uid, id)}
              onDialContact={handleDialFromList}
            />
          )}

          {activeTab === 'history' && (
            <CallHistoryView
              records={callHistory}
              onRedial={handleDialFromList}
              onDelete={(callId) => deleteCallRecord(user.uid, callId)}
            />
          )}

          {activeTab === 'sim-manager' && (
            <SimManagerView
              onlineDevices={onlineDevices}
              selectedDeviceId={selectedDeviceId}
              onSelectDevice={setSelectedDeviceId}
              selectedSubscriptionId={selectedSubscriptionId}
              onSelectSubscription={setSelectedSubscriptionId}
              onRefreshSims={refreshSimInventory}
              onSaveDefaultCarrier={(carrier, subId) =>
                saveUserSettings(user.uid, {
                  defaultCarrier: carrier,
                  defaultSubscriptionId: subId,
                  desktopNotifications: settings.desktopNotifications,
                  autoSyncDeviceLogs: settings.autoSyncDeviceLogs,
                  countryDialCode: settings.countryDialCode,
                })
              }
              onOpenDevices={() => setActiveTab('devices')}
            />
          )}

          {activeTab === 'devices' && (
            <ConnectedDevicesView
              getIdToken={getIdToken}
              authorizedDevices={authorizedDevices}
              onlineDevices={onlineDevices}
              onRevokeDevice={handleRevokeDevice}
              onDeleteDevice={(id) => deleteDeviceRecord(user.uid, id)}
              onOpenApkBuilder={() => setActiveTab('apk-builder')}
            />
          )}

          {activeTab === 'apk-builder' && <ApkBuilderView getIdToken={getIdToken} />}

          {activeTab === 'settings' && (
            <SettingsView
              settings={settings}
              userEmail={user.email}
              onSave={(next) => saveUserSettings(user.uid, next)}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <NcpCallShell />
    </ErrorBoundary>
  );
}

import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Check,
  Code2,
  Copy,
  Package,
  QrCode,
  RefreshCw,
  ShieldOff,
  Smartphone,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type {
  AuthorizedDeviceRecord,
  OnlineAndroidDevice,
  PairingSessionResponse,
} from '../types/telephony';
import { getGatewayHttpUrl } from '../lib/gateway';

interface ConnectedDevicesViewProps {
  getIdToken: () => Promise<string | null>;
  authorizedDevices: AuthorizedDeviceRecord[];
  onlineDevices: OnlineAndroidDevice[];
  onRevokeDevice: (deviceId: string) => Promise<void>;
  onDeleteDevice: (deviceId: string) => Promise<void>;
  onOpenApkBuilder?: () => void;
}

export function ConnectedDevicesView({
  getIdToken,
  authorizedDevices,
  onlineDevices,
  onRevokeDevice,
  onDeleteDevice,
  onOpenApkBuilder,
}: ConnectedDevicesViewProps) {
  const [pairing, setPairing] = useState<PairingSessionResponse | null>(null);
  const [pairingLoading, setPairingLoading] = useState(false);
  const [pairingError, setPairingError] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);

  // Android companion source viewer state
  const [showCompanionCode, setShowCompanionCode] = useState(false);
  const [companionFiles, setCompanionFiles] = useState<Array<{ path: string; size: number }>>([]);
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [selectedFileContent, setSelectedFileContent] = useState<string>('');
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  useEffect(() => {
    if (!pairing) {
      setSecondsLeft(0);
      return;
    }
    const updateTimer = () => {
      const diff = Math.max(0, Math.floor((pairing.expiresAtMs - Date.now()) / 1000));
      setSecondsLeft(diff);
      if (diff === 0) {
        setPairing(null);
      }
    };
    updateTimer();
    const id = window.setInterval(updateTimer, 1000);
    return () => window.clearInterval(id);
  }, [pairing]);

  const createPairingSession = async () => {
    setPairingLoading(true);
    setPairingError(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Authentication required.');
      const res = await fetch(getGatewayHttpUrl('/api/pairing/create'), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });
      const data = (await res.json()) as PairingSessionResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to generate pairing token.');
      }
      setPairing(data);
    } catch (err) {
      setPairingError(err instanceof Error ? err.message : 'Unable to generate pairing QR.');
    } finally {
      setPairingLoading(false);
    }
  };

  const loadCompanionFiles = async () => {
    setShowCompanionCode((prev) => !prev);
    if (companionFiles.length > 0) return;
    try {
      const token = await getIdToken();
      if (!token) return;
      const res = await fetch(getGatewayHttpUrl('/api/companion/files'), {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as { files?: Array<{ path: string; size: number }> };
      const list = data.files ?? [];
      setCompanionFiles(list);
      if (list.length > 0) {
        await openCompanionFile(list[0].path, token);
      }
    } catch {
      // ignore
    }
  };

  const openCompanionFile = async (relPath: string, providedToken?: string) => {
    const token = providedToken ?? (await getIdToken());
    if (!token) return;
    setSelectedFilePath(relPath);
    const res = await fetch(getGatewayHttpUrl(`/api/companion/file?path=${encodeURIComponent(relPath)}`), {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = (await res.json()) as { content?: string };
    setSelectedFileContent(data.content ?? '');
  };

  const copyFileContent = async () => {
    if (!selectedFilePath || !selectedFileContent) return;
    await navigator.clipboard.writeText(selectedFileContent);
    setCopiedPath(selectedFilePath);
    window.setTimeout(() => setCopiedPath(null), 2000);
  };

  return (
    <div className="space-y-6">
      {/* QR Pairing Section */}
      <div className="ncp-surface rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold font-display text-[#F5F7FA]">
              Secure Android Device Pairing
            </h2>
            <p className="text-xs text-[#F5F7FA]/60">
              Generate a short-lived single-use QR token (120s TTL) and scan it with the NCP CALL Android companion app.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {onOpenApkBuilder && (
              <button
                type="button"
                onClick={onOpenApkBuilder}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#2677FF] text-white text-xs font-semibold hover:bg-[#2677FF]/90 transition-colors whitespace-nowrap"
              >
                <Package className="w-4 h-4" />
                Cloud APK Builder
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadCompanionFiles()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-white/15 text-xs font-medium text-[#F5F7FA] hover:bg-white/5 transition-colors whitespace-nowrap"
            >
              <Code2 className="w-4 h-4 text-[#00D5C0]" />
              {showCompanionCode ? 'Hide Kotlin Source' : 'Android Kotlin Source'}
            </button>
            <button
              type="button"
              disabled={pairingLoading}
              onClick={() => void createPairingSession()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#00D5C0] text-[#080D18] text-xs font-semibold hover:bg-[#00D5C0]/90 transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <QrCode className="w-4 h-4" />
              {pairingLoading ? 'Generating...' : pairing ? 'Regenerate QR' : 'Pair Android Phone'}
            </button>
          </div>
        </div>

        {pairingError && (
          <div className="rounded-lg border border-[#FF4757]/40 bg-[#FF4757]/10 px-4 py-2.5 text-xs text-[#FF4757]">
            {pairingError}
          </div>
        )}

        {pairing && (
          <div className="rounded-xl bg-[#080D18] border border-white/10 p-6 grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
            <div className="md:col-span-4 flex justify-center">
              <div className="bg-white p-4 rounded-xl">
                <QRCodeSVG value={pairing.qrPayload} size={188} level="M" />
              </div>
            </div>

            <div className="md:col-span-8 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-base font-semibold font-display text-[#F5F7FA]">
                  Scan QR in NCP CALL Android App
                </h3>
                <span className="font-mono-tabular text-xs text-[#00D5C0]">
                  Expires in {secondsLeft}s
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg bg-[#101827] border border-white/8 p-3">
                  <div className="text-[#F5F7FA]/55">6-Digit Fallback Code</div>
                  <div className="text-xl font-semibold font-mono-tabular text-[#F5F7FA] tracking-widest mt-1">
                    {pairing.pairingCode}
                  </div>
                </div>
                <div className="rounded-lg bg-[#101827] border border-white/8 p-3">
                  <div className="text-[#F5F7FA]/55">Gateway Server URL</div>
                  <div className="font-mono-tabular text-[#F5F7FA] mt-1 break-all">
                    {pairing.serverUrl}
                  </div>
                </div>
              </div>

              <p className="text-xs text-[#F5F7FA]/60">
                Once scanned, your Android phone exchanges this single-use token for an HMAC-signed device credential bound exclusively to your account.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Companion Kotlin Source Viewer */}
      {showCompanionCode && (
        <div className="ncp-surface rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/8 flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold font-display text-[#F5F7FA]">
                Native Android Companion App Source (/android-companion)
              </h3>
              <p className="text-xs text-[#F5F7FA]/55">
                Open the android-companion folder in Android Studio, build the APK, and install it on your dual-SIM Android phone.
              </p>
            </div>
            {selectedFilePath && (
              <button
                type="button"
                onClick={() => void copyFileContent()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 text-xs text-[#F5F7FA]/85 hover:bg-white/5"
              >
                {copiedPath === selectedFilePath ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#00D5C0]" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy File
                  </>
                )}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[380px]">
            <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-white/8 bg-[#080D18]/70 max-h-[440px] overflow-y-auto divide-y divide-white/5">
              {companionFiles.map((file) => (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => void openCompanionFile(file.path)}
                  className={`w-full px-4 py-2.5 text-left text-xs font-mono-tabular flex items-center justify-between gap-2 transition-colors ${
                    selectedFilePath === file.path
                      ? 'bg-[#00D5C0]/10 text-[#00D5C0]'
                      : 'text-[#F5F7FA]/75 hover:bg-white/[0.03]'
                  }`}
                >
                  <span className="truncate">{file.path}</span>
                  <span className="text-[#F5F7FA]/40 shrink-0">{file.size}B</span>
                </button>
              ))}
            </div>
            <div className="lg:col-span-8 bg-[#080D18] max-h-[440px] overflow-auto p-4">
              <pre className="text-xs font-mono-tabular text-[#F5F7FA]/85 leading-relaxed whitespace-pre">
                {selectedFileContent || 'Select a file to inspect source code.'}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* Paired & Authorized Devices List */}
      <div className="ncp-surface rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-white/8 flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold font-display text-[#F5F7FA]">
              Authorized Android Gateways
            </h3>
            <p className="text-xs text-[#F5F7FA]/55 mt-0.5">
              {onlineDevices.length} online · {authorizedDevices.length} total authorized records
            </p>
          </div>
          {pairing && (
            <button
              type="button"
              onClick={() => void createPairingSession()}
              className="inline-flex items-center gap-1.5 text-xs text-[#00D5C0] hover:underline"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh QR
            </button>
          )}
        </div>

        {authorizedDevices.length === 0 && onlineDevices.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Smartphone className="w-7 h-7 text-[#F5F7FA]/35 mx-auto" />
            <p className="text-sm font-medium text-[#F5F7FA]/85">No Authorized Android Phones</p>
            <p className="text-xs text-[#F5F7FA]/55 max-w-md mx-auto">
              Click Pair Android Phone above to generate a QR code and link your Dialog + Mobitel Android phone.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/6">
            {authorizedDevices.map((dev) => {
              const live = onlineDevices.find((o) => o.deviceId === dev.deviceId);
              const isOnline = Boolean(live && !dev.revoked);

              return (
                <div
                  key={dev.id}
                  className="p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4"
                >
                  <div className="flex items-start gap-4">
                    <div
                      className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                        dev.revoked
                          ? 'bg-[#FF4757]/10 text-[#FF4757]'
                          : isOnline
                            ? 'bg-[#00D5C0]/15 text-[#00D5C0]'
                            : 'bg-white/5 text-[#F5F7FA]/50'
                      }`}
                    >
                      {isOnline ? <Wifi className="w-5 h-5" /> : <WifiOff className="w-5 h-5" />}
                    </div>

                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-sm font-semibold text-[#F5F7FA]">{dev.deviceName}</h4>
                        <span className="text-xs text-[#F5F7FA]/55">
                          · {dev.manufacturer} {dev.model}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#F5F7FA]/60">
                        <span
                          className={
                            dev.revoked
                              ? 'text-[#FF4757] font-medium'
                              : isOnline
                                ? 'text-[#00D5C0] font-medium'
                                : 'text-[#F5F7FA]/65'
                          }
                        >
                          {dev.revoked ? 'Revoked' : isOnline ? 'Online' : 'Offline'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>Android {dev.androidVersion}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-tabular">App v{dev.appVersion}</span>
                        {(live?.simInventory?.slots.length || dev.lastKnownCarriers) && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              {live?.simInventory?.slots
                                ? live.simInventory.slots
                                    .map((s) => `SIM ${s.slotIndex + 1}: ${s.carrierName}`)
                                    .join(' / ')
                                : dev.lastKnownCarriers}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {!dev.revoked && (
                      <button
                        type="button"
                        onClick={() => void onRevokeDevice(dev.deviceId)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#FF4757]/35 text-[#FF4757] text-xs font-medium hover:bg-[#FF4757]/10 transition-colors"
                      >
                        <ShieldOff className="w-3.5 h-3.5" />
                        Revoke Access
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void onDeleteDevice(dev.deviceId)}
                      className="p-2 rounded-lg text-[#F5F7FA]/55 hover:text-[#FF4757] hover:bg-[#FF4757]/10 transition-colors"
                      title="Remove device record"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

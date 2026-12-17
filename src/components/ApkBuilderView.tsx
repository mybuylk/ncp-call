import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Hammer,
  KeyRound,
  Loader2,
  Package,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Terminal,
  XCircle,
} from 'lucide-react';
import type { ApkBuilderStatusResponse } from '../types/apkBuilder';
import { getGatewayHttpUrl } from '../lib/gateway';

interface ApkBuilderViewProps {
  getIdToken: () => Promise<string | null>;
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(2)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

function formatUtcDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function ApkBuilderView({ getIdToken }: ApkBuilderViewProps) {
  const [statusData, setStatusData] = useState<ApkBuilderStatusResponse | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [triggering, setTriggering] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [buildLogs, setBuildLogs] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const [versionName, setVersionName] = useState('1.0.0');
  const [versionCode, setVersionCode] = useState('');

  const fetchStatus = useCallback(
    async (runIdOverride?: number | null) => {
      try {
        const token = await getIdToken();
        if (!token) return;
        const targetRun = runIdOverride !== undefined ? runIdOverride : selectedRunId;
        const qs = targetRun ? `?runId=${targetRun}` : '';
        const res = await fetch(getGatewayHttpUrl(`/api/apk-builder/status${qs}`), {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = (await res.json()) as ApkBuilderStatusResponse & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Failed to read GitHub Actions build status.');
        }
        setStatusData(data);
        setErrorMsg(data.error ?? null);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to reach APK Builder API.');
      } finally {
        setLoading(false);
      }
    },
    [getIdToken, selectedRunId]
  );

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);

  const activeRun = statusData?.latestRun ?? null;
  const isBuildRunning =
    activeRun !== null &&
    (activeRun.status === 'queued' ||
      activeRun.status === 'in_progress' ||
      activeRun.status === 'waiting' ||
      activeRun.status === 'requested');

  // Poll GitHub Actions every 5s while a genuine build is queued or in progress
  useEffect(() => {
    if (!isBuildRunning) return;
    const id = window.setInterval(() => {
      void fetchStatus();
    }, 5000);
    return () => window.clearInterval(id);
  }, [isBuildRunning, fetchStatus]);

  const handleLoadLogs = useCallback(
    async (runId: number) => {
      setLoadingLogs(true);
      try {
        const token = await getIdToken();
        if (!token) return;
        const res = await fetch(getGatewayHttpUrl(`/api/apk-builder/logs/${runId}`), {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = (await res.json()) as { logText?: string; error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Failed to load workflow logs.');
        }
        setBuildLogs(data.logText ?? '');
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to fetch build logs.');
      } finally {
        setLoadingLogs(false);
      }
    },
    [getIdToken]
  );

  // Automatically load real error logs when selected/latest run failed
  useEffect(() => {
    if (activeRun && activeRun.status === 'completed' && activeRun.conclusion === 'failure') {
      void handleLoadLogs(activeRun.id);
    }
  }, [activeRun?.id, activeRun?.status, activeRun?.conclusion, handleLoadLogs]);

  const handleTriggerBuild = async () => {
    setErrorMsg(null);
    setNoticeMsg(null);
    setTriggering(true);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Authentication required.');
      const payload: Record<string, unknown> = {};
      if (versionName.trim()) payload.versionName = versionName.trim();
      if (versionCode.trim()) payload.versionCode = versionCode.trim();

      const res = await fetch(getGatewayHttpUrl('/api/apk-builder/trigger'), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; branch?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to trigger Android APK build.');
      }
      setSelectedRunId(null);
      setBuildLogs('');
      setNoticeMsg(
        `GitHub Actions build dispatched on branch "${data.branch ?? 'main'}". Checking workflow queue...`
      );
      window.setTimeout(() => {
        void fetchStatus(null);
      }, 2500);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start APK build.');
    } finally {
      setTriggering(false);
    }
  };

  const handleDownloadApk = async () => {
    if (!statusData?.latestArtifact) return;
    setErrorMsg(null);
    setDownloading(true);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Authentication required.');
      const res = await fetch(getGatewayHttpUrl(`/api/apk-builder/download/${statusData.latestArtifact.id}`), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || `Download failed (HTTP ${res.status}).`);
      }

      const disposition = res.headers.get('Content-Disposition') || '';
      const match = disposition.match(/filename="([^"]+)"/);
      const fileName =
        match?.[1] ||
        statusData.metadata?.fileName ||
        'ncp-call-gateway-release-signed.apk';

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to download signed APK.');
    } finally {
      setDownloading(false);
    }
  };

  const primaryJob = statusData?.jobs?.[0] ?? null;
  const steps = primaryJob?.steps ?? [];
  const completedSteps = steps.filter((s) => s.status === 'completed').length;
  const progressPct =
    activeRun?.status === 'completed' && activeRun.conclusion === 'success'
      ? 100
      : steps.length > 0
        ? Math.round((completedSteps / steps.length) * 100)
        : isBuildRunning
          ? 8
          : 0;

  const canDownload = Boolean(
    activeRun &&
      activeRun.status === 'completed' &&
      activeRun.conclusion === 'success' &&
      statusData?.latestArtifact &&
      !statusData.latestArtifact.expired
  );

  const hasSuccessfulBuild =
    activeRun?.status === 'completed' && activeRun.conclusion === 'success';

  return (
    <div className="space-y-6">
      {/* Ocean Blue Hero Header */}
      <div className="rounded-2xl border border-[#2677FF]/35 bg-gradient-to-br from-[#0F2447] via-[#101827] to-[#080D18] p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2.5 text-[#2677FF]">
              <Package className="w-5 h-5" />
              <span className="text-xs font-semibold tracking-wider uppercase">
                Cloud CI Pipeline · No Android Studio Required
              </span>
            </div>
            <h2 className="text-2xl font-bold font-display text-[#F5F7FA]">
              Android APK Builder
            </h2>
            <p className="text-sm text-[#F5F7FA]/75 max-w-2xl">
              Compiles, lints, signs, and verifies the native{' '}
              <span className="font-mono-tabular text-[#00D5C0]">com.ncpcall.companion</span>{' '}
              Android Gateway APK via GitHub Actions using your existing{' '}
              <span className="font-mono-tabular">android-companion</span> Kotlin project.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              disabled={loading}
              onClick={() => void fetchStatus()}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-[#2677FF]/40 bg-[#080D18]/70 text-xs font-medium text-[#F5F7FA] hover:bg-[#2677FF]/15 transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh Status
            </button>

            <button
              type="button"
              disabled={
                triggering ||
                isBuildRunning ||
                !statusData?.configured ||
                !statusData?.workflowFound
              }
              onClick={() => void handleTriggerBuild()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2677FF] text-white text-xs font-semibold hover:bg-[#2677FF]/90 transition-colors whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {triggering || isBuildRunning ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : activeRun ? (
                <RotateCcw className="w-4 h-4" />
              ) : (
                <Hammer className="w-4 h-4" />
              )}
              {triggering
                ? 'Dispatching Build...'
                : isBuildRunning
                  ? 'Build In Progress...'
                  : activeRun
                    ? 'Rebuild APK'
                    : 'Build Android APK'}
            </button>

            {canDownload && (
              <button
                type="button"
                disabled={downloading}
                onClick={() => void handleDownloadApk()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#00D5C0] text-[#080D18] text-xs font-semibold hover:bg-[#00D5C0]/90 transition-colors whitespace-nowrap disabled:opacity-50"
              >
                {downloading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                {downloading ? 'Preparing APK...' : 'Download APK'}
              </button>
            )}
          </div>
        </div>

        {/* Version Controls & Pipeline Metadata */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-white/10 text-xs">
          <div className="rounded-xl bg-[#080D18]/75 border border-[#2677FF]/20 px-3.5 py-2.5">
            <label className="block text-[#F5F7FA]/55 mb-1">Version Name (SemVer)</label>
            <input
              type="text"
              value={versionName}
              onChange={(e) => setVersionName(e.target.value)}
              placeholder="1.0.0"
              className="w-full bg-transparent font-mono-tabular text-sm text-[#F5F7FA] focus:outline-none"
            />
          </div>

          <div className="rounded-xl bg-[#080D18]/75 border border-[#2677FF]/20 px-3.5 py-2.5">
            <label className="block text-[#F5F7FA]/55 mb-1">Version Code (Optional)</label>
            <input
              type="text"
              value={versionCode}
              onChange={(e) => setVersionCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="Auto (GitHub run #)"
              className="w-full bg-transparent font-mono-tabular text-sm text-[#F5F7FA] placeholder:text-[#F5F7FA]/35 focus:outline-none"
            />
          </div>

          <div className="rounded-xl bg-[#080D18]/75 border border-[#2677FF]/20 px-3.5 py-2.5">
            <div className="text-[#F5F7FA]/55 mb-1">Android Package ID</div>
            <div className="font-mono-tabular text-sm text-[#00D5C0]">
              {statusData?.packageId || 'com.ncpcall.companion'}
            </div>
          </div>

          <div className="rounded-xl bg-[#080D18]/75 border border-[#2677FF]/20 px-3.5 py-2.5">
            <div className="text-[#F5F7FA]/55 mb-1">GitHub Repository</div>
            <div className="font-mono-tabular text-sm text-[#F5F7FA] truncate">
              {statusData?.repository
                ? `${statusData.repository} (${statusData.branch})`
                : 'Not configured'}
            </div>
          </div>
        </div>
      </div>

      {noticeMsg && (
        <div className="rounded-xl border border-[#2677FF]/40 bg-[#2677FF]/10 px-4 py-3 text-xs text-[#F5F7FA]">
          {noticeMsg}
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-[#FF4757]/40 bg-[#FF4757]/10 px-4 py-3 text-xs text-[#FF4757] flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="break-words">{errorMsg}</span>
        </div>
      )}

      {/* Setup Guide if GITHUB_TOKEN / GITHUB_REPOSITORY or workflow not yet configured */}
      {statusData && (!statusData.configured || !statusData.workflowFound) && (
        <div className="ncp-surface rounded-xl p-6 space-y-4 border border-[#2677FF]/30">
          <div className="flex items-start gap-3">
            <KeyRound className="w-5 h-5 text-[#2677FF] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-base font-semibold font-display text-[#F5F7FA]">
                Connect GitHub Actions Cloud Builder
              </h3>
              <p className="text-xs text-[#F5F7FA]/65">
                {!statusData.configured
                  ? `Missing server environment variables: ${statusData.missing.join(', ')}.`
                  : 'Repository connected, waiting for .github/workflows/android-build.yml on GitHub.'}
              </p>
            </div>
          </div>

          <ol className="space-y-3 text-xs text-[#F5F7FA]/80 list-decimal list-inside">
            <li>
              Push this project (including{' '}
              <span className="font-mono-tabular text-[#00D5C0]">.github/workflows/android-build.yml</span>{' '}
              and <span className="font-mono-tabular text-[#00D5C0]">android-companion/</span>) to your GitHub repository.
            </li>
            <li>
              Generate a release keystore once (or reuse your own) and encode it to base64:
              <pre className="mt-1.5 rounded-lg bg-[#080D18] border border-white/10 p-3 font-mono-tabular text-[11px] text-[#F5F7FA]/85 overflow-x-auto">
{`keytool -genkeypair -v -keystore ncp-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias ncpcall
base64 -w 0 ncp-release.jks`}
              </pre>
            </li>
            <li>
              In your GitHub repository under <strong>Settings -&gt; Secrets and variables -&gt; Actions</strong>, add:
              <span className="block mt-1 font-mono-tabular text-[#00D5C0]">
                ANDROID_KEYSTORE_BASE64 · ANDROID_KEYSTORE_PASSWORD · ANDROID_KEY_ALIAS · ANDROID_KEY_PASSWORD
              </span>
            </li>
            <li>
              In AI Studio <strong>Settings -&gt; Secrets</strong> (or server environment), add{' '}
              <span className="font-mono-tabular text-[#2677FF]">GITHUB_TOKEN</span> (PAT with Actions read/write) and{' '}
              <span className="font-mono-tabular text-[#2677FF]">GITHUB_REPOSITORY</span> (e.g.{' '}
              <span className="font-mono-tabular">username/ncp-call</span>).
            </li>
          </ol>
        </div>
      )}

      {/* Build Progress, Status & Verified Artifact Summary */}
      {statusData?.configured && statusData.workflowFound && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* Left: Real Build Progress & Steps */}
          <div className="xl:col-span-7 ncp-surface rounded-xl p-6 space-y-5 border border-[#2677FF]/25">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold font-display text-[#F5F7FA]">
                  GitHub Actions Build Status
                </h3>
                <p className="text-xs text-[#F5F7FA]/60 mt-0.5">
                  {activeRun
                    ? `Run #${activeRun.runNumber} · ${activeRun.event} · Commit ${activeRun.headSha.slice(0, 7)}`
                    : 'No workflow runs found yet. Click Build Android APK to start.'}
                </p>
              </div>

              {activeRun && (
                <div className="flex items-center gap-3">
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                      activeRun.conclusion === 'success'
                        ? 'text-[#00D5C0]'
                        : activeRun.conclusion === 'failure'
                          ? 'text-[#FF4757]'
                          : 'text-[#2677FF]'
                    }`}
                  >
                    {activeRun.conclusion === 'success' ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : activeRun.conclusion === 'failure' ? (
                      <XCircle className="w-4 h-4" />
                    ) : (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    )}
                    {activeRun.conclusion
                      ? activeRun.conclusion.toUpperCase()
                      : activeRun.status.toUpperCase()}
                  </span>

                  <a
                    href={activeRun.htmlUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-[#2677FF] hover:underline"
                  >
                    GitHub Run
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}
            </div>

            {/* Progress Bar */}
            {activeRun && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#F5F7FA]/70">Pipeline Progress</span>
                  <span className="font-mono-tabular text-[#2677FF] font-semibold">
                    {progressPct}%
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#080D18] overflow-hidden border border-white/8">
                  <div
                    className={`h-full transition-all duration-300 ${
                      activeRun.conclusion === 'failure'
                        ? 'bg-[#FF4757]'
                        : activeRun.conclusion === 'success'
                          ? 'bg-[#00D5C0]'
                          : 'bg-[#2677FF]'
                    }`}
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            )}

            {/* Step-by-step Execution List */}
            {steps.length > 0 && (
              <div className="divide-y divide-white/6 border-t border-white/8">
                {steps.map((step) => {
                  const isOk = step.conclusion === 'success';
                  const isFail = step.conclusion === 'failure';
                  const isActive = step.status === 'in_progress';
                  return (
                    <div
                      key={`${step.number}-${step.name}`}
                      className="py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {isOk ? (
                          <CheckCircle2 className="w-4 h-4 text-[#00D5C0] shrink-0" />
                        ) : isFail ? (
                          <XCircle className="w-4 h-4 text-[#FF4757] shrink-0" />
                        ) : isActive ? (
                          <Loader2 className="w-4 h-4 text-[#2677FF] animate-spin shrink-0" />
                        ) : (
                          <Clock className="w-4 h-4 text-[#F5F7FA]/35 shrink-0" />
                        )}
                        <span className="text-[#F5F7FA]/85 truncate">{step.name}</span>
                      </div>
                      <span className="font-mono-tabular text-[11px] text-[#F5F7FA]/55 shrink-0">
                        {step.conclusion || step.status}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Signed APK Verification & Metadata */}
          <div className="xl:col-span-5 ncp-surface rounded-xl p-6 space-y-5 border border-[#2677FF]/25">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-5 h-5 text-[#00D5C0]" />
              <div>
                <h3 className="text-base font-semibold font-display text-[#F5F7FA]">
                  Signed Release APK Artifact
                </h3>
                <p className="text-xs text-[#F5F7FA]/60">
                  Verified package ID, Gradle output, and apksigner certificate.
                </p>
              </div>
            </div>

            {hasSuccessfulBuild && statusData.latestArtifact ? (
              <div className="space-y-4">
                <div className="space-y-2.5 text-xs border-t border-white/8 pt-3">
                  <div className="flex justify-between gap-3">
                    <span className="text-[#F5F7FA]/55">Build Version</span>
                    <span className="font-mono-tabular text-[#F5F7FA] font-medium">
                      {statusData.metadata
                        ? `v${statusData.metadata.versionName} (Code ${statusData.metadata.versionCode})`
                        : `Run #${activeRun?.runNumber}`}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-[#F5F7FA]/55">Build Date</span>
                    <span className="font-mono-tabular text-[#F5F7FA]">
                      {formatUtcDate(
                        statusData.metadata?.builtAtUtc || statusData.latestArtifact.createdAt
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-[#F5F7FA]/55">Package ID</span>
                    <span className="font-mono-tabular text-[#00D5C0]">
                      {statusData.metadata?.packageId || 'com.ncpcall.companion'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-[#F5F7FA]/55">Release Signature</span>
                    <span className="text-[#00D5C0] font-medium">
                      {statusData.metadata?.signed ? 'Verified (apksigner)' : 'Release Signed'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-[#F5F7FA]/55">Artifact Size</span>
                    <span className="font-mono-tabular text-[#F5F7FA]">
                      {formatBytes(statusData.latestArtifact.sizeInBytes)}
                    </span>
                  </div>
                  {statusData.metadata?.sha256 && (
                    <div className="pt-1">
                      <div className="text-[#F5F7FA]/55 mb-1">APK SHA-256</div>
                      <div className="font-mono-tabular text-[11px] text-[#F5F7FA]/80 break-all bg-[#080D18] rounded-lg px-2.5 py-1.5 border border-white/8">
                        {statusData.metadata.sha256}
                      </div>
                    </div>
                  )}
                </div>

                {statusData.latestArtifact.expired ? (
                  <p className="text-xs text-[#FF4757]">
                    This GitHub artifact has expired. Click Rebuild APK to generate a fresh signed release.
                  </p>
                ) : (
                  <button
                    type="button"
                    disabled={downloading}
                    onClick={() => void handleDownloadApk()}
                    className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#00D5C0] text-[#080D18] text-sm font-semibold hover:bg-[#00D5C0]/90 transition-colors disabled:opacity-50"
                  >
                    <Download className="w-4 h-4" />
                    {downloading ? 'Extracting Signed APK...' : 'Download Signed APK'}
                  </button>
                )}
              </div>
            ) : (
              <div className="rounded-lg bg-[#080D18] border border-white/8 p-4 text-xs text-[#F5F7FA]/65">
                {isBuildRunning
                  ? 'GitHub Actions is currently compiling and signing the APK. The download button will activate automatically once verification passes.'
                  : activeRun?.conclusion === 'failure'
                    ? 'The selected build failed before producing a signed APK. Inspect the build logs below to diagnose the error.'
                    : 'Trigger a cloud build to compile and verify your installable Android Gateway APK.'}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Build Logs & Recent Runs */}
      {statusData?.configured && statusData.workflowFound && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* Recent Runs */}
          <div className="xl:col-span-5 ncp-surface rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/8">
              <h3 className="text-sm font-semibold font-display text-[#F5F7FA]">
                Recent Workflow Runs
              </h3>
            </div>
            {statusData.runs.length === 0 ? (
              <div className="p-6 text-xs text-[#F5F7FA]/55">No builds recorded yet.</div>
            ) : (
              <div className="divide-y divide-white/6">
                {statusData.runs.map((run) => {
                  const isSelected = activeRun?.id === run.id;
                  return (
                    <button
                      key={run.id}
                      type="button"
                      onClick={() => {
                        setSelectedRunId(run.id);
                        setBuildLogs('');
                        void fetchStatus(run.id);
                      }}
                      className={`w-full px-5 py-3 text-left flex items-center justify-between gap-3 transition-colors ${
                        isSelected ? 'bg-[#2677FF]/15' : 'hover:bg-white/[0.02]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#F5F7FA] flex items-center gap-2">
                          <span className="font-mono-tabular">#{run.runNumber}</span>
                          <span className="truncate text-[#F5F7FA]/75">{run.displayTitle}</span>
                        </div>
                        <div className="text-[11px] font-mono-tabular text-[#F5F7FA]/50 mt-0.5">
                          {formatUtcDate(run.createdAt)}
                        </div>
                      </div>
                      <span
                        className={`text-xs font-medium shrink-0 ${
                          run.conclusion === 'success'
                            ? 'text-[#00D5C0]'
                            : run.conclusion === 'failure'
                              ? 'text-[#FF4757]'
                              : 'text-[#2677FF]'
                        }`}
                      >
                        {run.conclusion || run.status}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Build Logs Viewer */}
          <div className="xl:col-span-7 ncp-surface rounded-xl overflow-hidden flex flex-col">
            <div className="px-5 py-3.5 border-b border-white/8 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-[#2677FF]" />
                <h3 className="text-sm font-semibold font-display text-[#F5F7FA]">
                  Build Logs & Error Diagnostics
                </h3>
              </div>
              {activeRun && (
                <button
                  type="button"
                  disabled={loadingLogs}
                  onClick={() => void handleLoadLogs(activeRun.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 text-xs text-[#F5F7FA]/85 hover:bg-white/5 disabled:opacity-50"
                >
                  <FileText className="w-3.5 h-3.5" />
                  {loadingLogs ? 'Loading Logs...' : 'Load Build Logs'}
                </button>
              )}
            </div>

            <div className="bg-[#080D18] p-4 max-h-96 overflow-auto flex-1">
              <pre className="text-[11px] font-mono-tabular text-[#F5F7FA]/80 leading-relaxed whitespace-pre-wrap break-words">
                {buildLogs ||
                  (activeRun
                    ? 'Click "Load Build Logs" to inspect the Gradle, signing, and apksigner output for this run.'
                    : 'Trigger a build to view live GitHub Actions logs.')}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

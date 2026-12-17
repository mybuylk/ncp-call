import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import AdmZip from 'adm-zip';
import express, { type NextFunction, type Request, type Response } from 'express';
import { getApp, getApps, initializeApp as initializeAdminApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';

interface FirebaseConfigFile {
  projectId: string;
  firestoreDatabaseId?: string;
}

function loadFirebaseConfig(): FirebaseConfigFile {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (!fs.existsSync(configPath)) {
    throw new Error('Missing firebase-applet-config.json in workspace root.');
  }
  const raw = fs.readFileSync(configPath, 'utf8');
  return JSON.parse(raw) as FirebaseConfigFile;
}

const firebaseConfig = loadFirebaseConfig();
const adminApp = getApps().length
  ? getApp()
  : initializeAdminApp({
      projectId: firebaseConfig.projectId,
    });
const adminAuth = getAdminAuth(adminApp);

const DEVICE_TOKEN_SECRET =
  process.env.DEVICE_TOKEN_SECRET && process.env.DEVICE_TOKEN_SECRET.trim().length >= 16
    ? process.env.DEVICE_TOKEN_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const PORT = Number(process.env.PORT || 3000);
const PAIRING_TTL_MS = 120_000;

interface PairingSession {
  pairingToken: string;
  pairingCode: string;
  uid: string;
  email: string | null;
  expiresAtMs: number;
  used: boolean;
}

interface DeviceTokenPayload {
  uid: string;
  deviceId: string;
  issuedAt: number;
  nonce: string;
}

interface SimSubscriptionPayload {
  subscriptionId: number;
  slotIndex: number;
  displayName: string;
  carrierName: string;
  carrierType: 'DIALOG' | 'MOBITEL' | 'OTHER' | 'UNKNOWN';
  phoneNumber: string | null;
  countryIso: string | null;
  isDefaultVoice: boolean;
  phoneAccountId: string | null;
  canSelectProgrammatically: boolean;
  networkSignalLevel: number | null;
}

interface AndroidPermissionsPayload {
  callPhone: boolean;
  readPhoneState: boolean;
  readPhoneNumbers: boolean;
  readCallLog: boolean;
  answerPhoneCalls: boolean;
  postNotifications: boolean;
  isDefaultDialer: boolean;
}

interface SimInventoryPayload {
  deviceId: string;
  slots: SimSubscriptionPayload[];
  defaultVoiceSubscriptionId: number | null;
  supportsDualSimSelection: boolean;
  limitationNote: string | null;
  permissions: AndroidPermissionsPayload;
  updatedAtMs: number;
}

interface ConnectedAndroidDevice {
  socket: WebSocket;
  uid: string;
  deviceId: string;
  deviceName: string;
  manufacturer: string;
  model: string;
  androidVersion: string;
  appVersion: string;
  connectedAtMs: number;
  lastSeenAtMs: number;
  batteryPercent: number | null;
  networkTransport: string | null;
  simInventory: SimInventoryPayload | null;
  isAlive: boolean;
}

interface ConnectedBrowserClient {
  socket: WebSocket;
  uid: string;
  clientId: string;
  isAlive: boolean;
}

interface ActiveCallRecord {
  callId: string;
  deviceId: string;
  callerNumber: string;
  contactName: string | null;
  direction: 'INCOMING' | 'OUTGOING';
  carrier: 'DIALOG' | 'MOBITEL' | 'OTHER' | 'UNKNOWN';
  simDisplayName: string;
  slotIndex: number;
  subscriptionId: number;
  status: string;
  startedAtMs: number;
  connectedAtMs: number | null;
  endedAtMs: number | null;
  durationSeconds: number;
  disconnectReason: string | null;
  canAnswerProgrammatically: boolean;
  canRejectProgrammatically: boolean;
  requiresSystemUi: boolean;
}

// In-memory server-authoritative registries
const pairingSessionsByToken = new Map<string, PairingSession>();
const pairingTokensByCode = new Map<string, string>();
const revokedDevicesByUid = new Map<string, Set<string>>();
const browserClientsByUid = new Map<string, Set<ConnectedBrowserClient>>();
const androidDevicesByUid = new Map<string, Map<string, ConnectedAndroidDevice>>();
const activeCallsByUid = new Map<string, Map<string, ActiveCallRecord>>();

// Sliding-window rate limiter
const rateBuckets = new Map<string, number[]>();
function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const existing = rateBuckets.get(key) ?? [];
  const valid = existing.filter((ts) => now - ts < windowMs);
  if (valid.length >= maxRequests) {
    rateBuckets.set(key, valid);
    return false;
  }
  valid.push(now);
  rateBuckets.set(key, valid);
  return true;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlDecode(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64');
}

function signDeviceToken(payload: DeviceTokenPayload): string {
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const signature = crypto
    .createHmac('sha256', DEVICE_TOKEN_SECRET)
    .update(encoded)
    .digest();
  return `${encoded}.${base64UrlEncode(signature)}`;
}

function verifyDeviceToken(token: string): DeviceTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', DEVICE_TOKEN_SECRET).update(encoded).digest()
  );
  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    const parsed = JSON.parse(base64UrlDecode(encoded).toString('utf8')) as DeviceTokenPayload;
    if (!parsed.uid || !parsed.deviceId || typeof parsed.issuedAt !== 'number') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function isDeviceRevoked(uid: string, deviceId: string): boolean {
  return revokedDevicesByUid.get(uid)?.has(deviceId) ?? false;
}

function markDeviceRevoked(uid: string, deviceId: string) {
  let set = revokedDevicesByUid.get(uid);
  if (!set) {
    set = new Set<string>();
    revokedDevicesByUid.set(uid, set);
  }
  set.add(deviceId);

  const devices = androidDevicesByUid.get(uid);
  const active = devices?.get(deviceId);
  if (active) {
    try {
      active.socket.close(4003, 'Device revoked by owner');
    } catch {
      // ignore
    }
    devices?.delete(deviceId);
    broadcastToBrowsers(uid, {
      type: 'gateway:device_offline',
      deviceId,
      reason: 'revoked',
      timestampMs: Date.now(),
    });
  }
}

function sanitizeOnlineDevice(device: ConnectedAndroidDevice) {
  return {
    deviceId: device.deviceId,
    deviceName: device.deviceName,
    manufacturer: device.manufacturer,
    model: device.model,
    androidVersion: device.androidVersion,
    appVersion: device.appVersion,
    connectedAtMs: device.connectedAtMs,
    lastSeenAtMs: device.lastSeenAtMs,
    batteryPercent: device.batteryPercent,
    networkTransport: device.networkTransport,
    simInventory: device.simInventory,
  };
}

function broadcastToBrowsers(uid: string, payload: unknown) {
  const clients = browserClientsByUid.get(uid);
  if (!clients || clients.size === 0) return;
  const serialized = JSON.stringify(payload);
  for (const client of clients) {
    if (client.socket.readyState === WebSocket.OPEN) {
      client.socket.send(serialized);
    }
  }
}

function sendJson(socket: WebSocket, payload: unknown) {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(payload));
  }
}

function getBaseUrls(req: Request): { serverUrl: string; wsUrl: string } {
  const configured = process.env.APP_URL?.trim();
  if (configured && configured !== 'MY_APP_URL') {
    const clean = configured.replace(/\/+$/, '');
    const wsUrl = clean.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:') + '/ws';
    return { serverUrl: clean, wsUrl };
  }
  const forwardedProto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim();
  const proto = forwardedProto || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim() || req.get('host') || `localhost:${PORT}`;
  const serverUrl = `${proto}://${host}`;
  const wsProto = proto === 'https' ? 'wss' : 'ws';
  return { serverUrl, wsUrl: `${wsProto}://${host}/ws` };
}

interface AuthenticatedRequest extends Request {
  authUid?: string;
  authEmail?: string | null;
}

async function requireFirebaseAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Bearer authentication token.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Empty authentication token.' });
    return;
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.email_verified) {
      res.status(403).json({ error: 'Email verification is required.' });
      return;
    }
    req.authUid = decoded.uid;
    req.authEmail = decoded.email ?? null;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired Firebase ID token.' });
  }
}

// Validation Schemas
const pairingExchangeSchema = z.object({
  pairingToken: z.string().min(16).max(128).optional(),
  pairingCode: z.string().regex(/^[0-9]{6}$/).optional(),
  deviceId: z.string().regex(/^[a-zA-Z0-9_-]{4,128}$/),
  deviceName: z.string().min(1).max(80),
  manufacturer: z.string().min(1).max(60),
  model: z.string().min(1).max(60),
  androidVersion: z.string().min(1).max(32),
  appVersion: z.string().min(1).max(32),
});

const simSlotSchema = z.object({
  subscriptionId: z.number().int().min(-1).max(999999),
  slotIndex: z.number().int().min(-1).max(4),
  displayName: z.string().min(1).max(64),
  carrierName: z.string().min(1).max(64),
  carrierType: z.enum(['DIALOG', 'MOBITEL', 'OTHER', 'UNKNOWN']),
  phoneNumber: z.string().max(24).nullable(),
  countryIso: z.string().max(8).nullable(),
  isDefaultVoice: z.boolean(),
  phoneAccountId: z.string().max(128).nullable(),
  canSelectProgrammatically: z.boolean(),
  networkSignalLevel: z.number().int().min(0).max(5).nullable(),
});

const simInventorySchema = z.object({
  deviceId: z.string().regex(/^[a-zA-Z0-9_-]{4,128}$/),
  slots: z.array(simSlotSchema).max(4),
  defaultVoiceSubscriptionId: z.number().int().min(-1).max(999999).nullable(),
  supportsDualSimSelection: z.boolean(),
  limitationNote: z.string().max(240).nullable(),
  permissions: z.object({
    callPhone: z.boolean(),
    readPhoneState: z.boolean(),
    readPhoneNumbers: z.boolean(),
    readCallLog: z.boolean(),
    answerPhoneCalls: z.boolean(),
    postNotifications: z.boolean(),
    isDefaultDialer: z.boolean(),
  }),
  updatedAtMs: z.number().int().positive(),
});

const callStateSchema = z.object({
  callId: z.string().regex(/^[a-zA-Z0-9_-]{4,128}$/),
  deviceId: z.string().regex(/^[a-zA-Z0-9_-]{4,128}$/),
  callerNumber: z.string().min(1).max(24),
  contactName: z.string().max(80).nullable().optional(),
  direction: z.enum(['INCOMING', 'OUTGOING']),
  carrier: z.enum(['DIALOG', 'MOBITEL', 'OTHER', 'UNKNOWN']),
  simDisplayName: z.string().max(64),
  slotIndex: z.number().int().min(-1).max(4),
  subscriptionId: z.number().int().min(-1).max(999999),
  status: z.enum([
    'IDLE',
    'DIALING',
    'RINGING',
    'ACTIVE',
    'HOLDING',
    'DISCONNECTED',
    'FAILED',
    'REJECTED',
    'MISSED',
  ]),
  startedAtMs: z.number().int().positive(),
  connectedAtMs: z.number().int().nonnegative().nullable().optional(),
  endedAtMs: z.number().int().nonnegative().nullable().optional(),
  durationSeconds: z.number().int().min(0).max(86400),
  disconnectReason: z.string().max(120).nullable().optional(),
  canAnswerProgrammatically: z.boolean().optional(),
  canRejectProgrammatically: z.boolean().optional(),
  requiresSystemUi: z.boolean().optional(),
});

const callInitiateSchema = z.object({
  requestId: z.string().min(4).max(64),
  deviceId: z.string().regex(/^[a-zA-Z0-9_-]{4,128}$/),
  phoneNumber: z.string().regex(/^\+?[0-9*#]{3,20}$/),
  subscriptionId: z.number().int().min(-1).max(999999).optional(),
  slotIndex: z.number().int().min(-1).max(4).optional(),
  preferredCarrier: z.enum(['DIALOG', 'MOBITEL', 'OTHER', 'UNKNOWN']).optional(),
});

const callActionSchema = z.object({
  deviceId: z.string().regex(/^[a-zA-Z0-9_-]{4,128}$/),
  callId: z.string().regex(/^[a-zA-Z0-9_-]{4,128}$/),
  action: z.enum(['ANSWER', 'REJECT', 'HANGUP', 'HOLD', 'UNHOLD', 'OPEN_SYSTEM_DIALER']),
});

function cleanupExpiredPairings() {
  const now = Date.now();
  for (const [token, session] of pairingSessionsByToken.entries()) {
    if (session.used || session.expiresAtMs <= now) {
      pairingSessionsByToken.delete(token);
      if (pairingTokensByCode.get(session.pairingCode) === token) {
        pairingTokensByCode.delete(session.pairingCode);
      }
    }
  }
}

setInterval(cleanupExpiredPairings, 30_000).unref();

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  if (allowedOrigins.length > 0) {
    app.use((req, res, next) => {
      const origin = req.headers.origin?.replace(/\/+$/, '');
      if (origin && allowedOrigins.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
      }
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
    });
  }

  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'ncp-call-gateway', timestampMs: Date.now() });
  });

  // Create short-lived QR pairing token (PC browser -> Server)
  app.post('/api/pairing/create', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
    const uid = req.authUid!;
    if (!checkRateLimit(`pair_create:${uid}`, 12, 60_000)) {
      res.status(429).json({ error: 'Too many pairing requests. Please wait a minute.' });
      return;
    }

    cleanupExpiredPairings();
    const pairingToken = base64UrlEncode(crypto.randomBytes(24));
    let pairingCode = String(crypto.randomInt(100_000, 999_999));
    while (pairingTokensByCode.has(pairingCode)) {
      pairingCode = String(crypto.randomInt(100_000, 999_999));
    }
    const expiresAtMs = Date.now() + PAIRING_TTL_MS;

    const session: PairingSession = {
      pairingToken,
      pairingCode,
      uid,
      email: req.authEmail ?? null,
      expiresAtMs,
      used: false,
    };

    pairingSessionsByToken.set(pairingToken, session);
    pairingTokensByCode.set(pairingCode, pairingToken);

    const { serverUrl, wsUrl } = getBaseUrls(req);
    const qrPayload = JSON.stringify({
      type: 'ncp-call-pair',
      v: 1,
      serverUrl,
      wsUrl,
      pairingToken,
      pairingCode,
      expiresAtMs,
    });

    res.json({
      pairingToken,
      pairingCode,
      expiresAtMs,
      serverUrl,
      wsUrl,
      qrPayload,
    });
  });

  // Exchange pairing token/code for signed device token (Android Companion -> Server)
  app.post('/api/pairing/exchange', (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(`pair_exchange:${ip}`, 15, 60_000)) {
      res.status(429).json({ error: 'Rate limit exceeded. Try again shortly.' });
      return;
    }

    const parsed = pairingExchangeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid pairing payload.' });
      return;
    }

    const data = parsed.data;
    if (!data.pairingToken && !data.pairingCode) {
      res.status(400).json({ error: 'Either pairingToken or pairingCode is required.' });
      return;
    }

    cleanupExpiredPairings();

    const resolvedToken = data.pairingToken ?? pairingTokensByCode.get(data.pairingCode!);
    if (!resolvedToken) {
      res.status(401).json({ error: 'Pairing code is invalid or expired.' });
      return;
    }

    const session = pairingSessionsByToken.get(resolvedToken);
    if (!session || session.used || session.expiresAtMs <= Date.now()) {
      res.status(401).json({ error: 'Pairing token has expired or was already used.' });
      return;
    }

    // Consume single-use token immediately
    session.used = true;
    pairingSessionsByToken.delete(resolvedToken);
    pairingTokensByCode.delete(session.pairingCode);

    // If this deviceId was previously revoked by the user, allow fresh re-pairing cleanly
    revokedDevicesByUid.get(session.uid)?.delete(data.deviceId);

    const deviceToken = signDeviceToken({
      uid: session.uid,
      deviceId: data.deviceId,
      issuedAt: Date.now(),
      nonce: base64UrlEncode(crypto.randomBytes(12)),
    });

    const { serverUrl, wsUrl } = getBaseUrls(req);

    // Notify connected browser sessions immediately so they can persist the AuthorizedDevice in Firestore
    broadcastToBrowsers(session.uid, {
      type: 'device:paired',
      device: {
        deviceId: data.deviceId,
        deviceName: data.deviceName,
        manufacturer: data.manufacturer,
        model: data.model,
        androidVersion: data.androidVersion,
        appVersion: data.appVersion,
        pairedAtMs: Date.now(),
      },
    });

    res.json({
      deviceToken,
      uid: session.uid,
      deviceId: data.deviceId,
      serverUrl,
      wsUrl,
    });
  });

  // Revoke a paired device immediately
  app.post('/api/devices/:deviceId/revoke', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
    const uid = req.authUid!;
    const deviceId = String(req.params.deviceId || '');
    if (!/^[a-zA-Z0-9_-]{4,128}$/.test(deviceId)) {
      res.status(400).json({ error: 'Invalid deviceId.' });
      return;
    }
    markDeviceRevoked(uid, deviceId);
    res.json({ ok: true, deviceId, revoked: true });
  });

  // Expose Android companion project source files cleanly for developer inspection & download
  const companionRoot = path.resolve(process.cwd(), 'android-companion');
  app.get('/api/companion/files', requireFirebaseAuth, (_req, res) => {
    if (!fs.existsSync(companionRoot)) {
      res.json({ files: [] });
      return;
    }
    const results: Array<{ path: string; size: number }> = [];
    function walk(dir: string) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === '.gradle' || entry.name === 'build') continue;
          walk(full);
        } else if (entry.isFile()) {
          results.push({
            path: path.relative(companionRoot, full).replace(/\\/g, '/'),
            size: fs.statSync(full).size,
          });
        }
      }
    }
    walk(companionRoot);
    results.sort((a, b) => a.path.localeCompare(b.path));
    res.json({ files: results });
  });

  app.get('/api/companion/file', requireFirebaseAuth, (req, res) => {
    const relPath = String(req.query.path || '');
    if (!relPath || relPath.includes('\0')) {
      res.status(400).json({ error: 'Missing file path.' });
      return;
    }
    const resolved = path.resolve(companionRoot, relPath);
    if (!resolved.startsWith(companionRoot + path.sep) || !fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      res.status(404).json({ error: 'Companion file not found.' });
      return;
    }
    const content = fs.readFileSync(resolved, 'utf8');
    res.json({ path: relPath, content });
  });

  // =========================================================================
  // GitHub Actions Cloud Android APK Builder Endpoints
  // =========================================================================
  const apkMetadataCache = new Map<
    number,
    {
      packageId: string;
      versionName: string;
      versionCode: number;
      fileName: string;
      sha256: string;
      builtAtUtc: string;
      signed: boolean;
    }
  >();

  interface GitHubBuildConfig {
    configured: boolean;
    missing: string[];
    token: string;
    repo: string;
    branch: string;
    workflowFile: string;
  }

  function getGitHubBuildConfig(): GitHubBuildConfig {
    const token = process.env.GITHUB_TOKEN?.trim() || '';
    const repo = process.env.GITHUB_REPOSITORY?.trim() || '';
    const branch = process.env.GITHUB_BRANCH?.trim() || 'main';
    const workflowFile = process.env.GITHUB_WORKFLOW_FILE?.trim() || 'android-build.yml';

    const missing: string[] = [];
    if (!token) missing.push('GITHUB_TOKEN');
    if (!repo) missing.push('GITHUB_REPOSITORY');

    const validRepo = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repo);
    const validBranch = /^[a-zA-Z0-9_.\-/]{1,100}$/.test(branch) && !branch.includes('..');
    const validWorkflow = /^[a-zA-Z0-9_.-]+\.ya?ml$/.test(workflowFile);

    if (repo && !validRepo) {
      missing.push('GITHUB_REPOSITORY (must be owner/repo)');
    }

    return {
      configured: Boolean(token && validRepo && validBranch && validWorkflow),
      missing,
      token,
      repo: validRepo ? repo : '',
      branch: validBranch ? branch : 'main',
      workflowFile: validWorkflow ? workflowFile : 'android-build.yml',
    };
  }

  async function githubApiRequest(
    cfg: GitHubBuildConfig,
    apiPath: string,
    init?: RequestInit
  ): Promise<globalThis.Response> {
    const url = `https://api.github.com/repos/${cfg.repo}${apiPath}`;
    return fetch(url, {
      ...init,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${cfg.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'NCP-CALL-Gateway',
        ...(init?.headers ?? {}),
      },
    });
  }

  function redactSensitiveText(raw: string): string {
    return raw
      .replace(/(ghp_|github_pat_|AIza)[A-Za-z0-9_\-]+/g, '[REDACTED]')
      .replace(/-----BEGIN [A-Z ]+-----[\s\S]*?-----END [A-Z ]+-----/g, '[REDACTED_CERT]');
  }

  const apkTriggerSchema = z.object({
    versionName: z
      .string()
      .regex(/^[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,4}$/)
      .optional(),
    versionCode: z.union([z.number().int().min(1).max(999999), z.string().regex(/^[0-9]{1,6}$/)]).optional(),
  });

  app.get('/api/apk-builder/status', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    const cfg = getGitHubBuildConfig();
    if (!cfg.configured) {
      res.json({
        configured: false,
        missing: cfg.missing,
        workflowFound: false,
        repository: cfg.repo || null,
        branch: cfg.branch,
        workflowFile: cfg.workflowFile,
        packageId: 'com.ncpcall.companion',
        runs: [],
        latestRun: null,
        jobs: [],
        latestArtifact: null,
        metadata: null,
      });
      return;
    }

    try {
      const runsResp = await githubApiRequest(
        cfg,
        `/actions/workflows/${encodeURIComponent(cfg.workflowFile)}/runs?per_page=8`
      );

      if (runsResp.status === 404) {
        res.json({
          configured: true,
          missing: [],
          workflowFound: false,
          error: `Workflow "${cfg.workflowFile}" was not found in ${cfg.repo}. Push .github/workflows/${cfg.workflowFile} and android-companion/ to GitHub first.`,
          repository: cfg.repo,
          branch: cfg.branch,
          workflowFile: cfg.workflowFile,
          packageId: 'com.ncpcall.companion',
          runs: [],
          latestRun: null,
          jobs: [],
          latestArtifact: null,
          metadata: null,
        });
        return;
      }

      if (!runsResp.ok) {
        const errBody = await runsResp.text();
        res.status(502).json({
          error: `GitHub API error (${runsResp.status}): ${redactSensitiveText(errBody).slice(0, 220)}`,
        });
        return;
      }

      const runsData = (await runsResp.json()) as {
        workflow_runs?: Array<{
          id: number;
          run_number: number;
          name: string;
          display_title: string;
          status: string;
          conclusion: string | null;
          event: string;
          head_branch: string;
          head_sha: string;
          created_at: string;
          updated_at: string;
          html_url: string;
        }>;
      };

      const runs = (runsData.workflow_runs ?? []).map((r) => ({
        id: r.id,
        runNumber: r.run_number,
        name: r.name,
        displayTitle: r.display_title,
        status: r.status,
        conclusion: r.conclusion,
        event: r.event,
        headBranch: r.head_branch,
        headSha: r.head_sha,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        htmlUrl: r.html_url,
      }));

      const requestedRunId =
        typeof req.query.runId === 'string' && /^[0-9]{1,20}$/.test(req.query.runId)
          ? Number(req.query.runId)
          : null;

      const latestRun =
        (requestedRunId ? runs.find((r) => r.id === requestedRunId) : null) ?? runs[0] ?? null;

      let jobs: Array<{
        id: number;
        name: string;
        status: string;
        conclusion: string | null;
        startedAt: string | null;
        completedAt: string | null;
        steps: Array<{
          name: string;
          status: string;
          conclusion: string | null;
          number: number;
          startedAt: string | null;
          completedAt: string | null;
        }>;
      }> = [];

      let latestArtifact: {
        id: number;
        name: string;
        sizeInBytes: number;
        expired: boolean;
        createdAt: string;
        expiresAt: string;
      } | null = null;

      let metadata = null;

      if (latestRun) {
        const [jobsResp, artifactsResp] = await Promise.all([
          githubApiRequest(cfg, `/actions/runs/${latestRun.id}/jobs`),
          githubApiRequest(cfg, `/actions/runs/${latestRun.id}/artifacts`),
        ]);

        if (jobsResp.ok) {
          const jobsJson = (await jobsResp.json()) as {
            jobs?: Array<{
              id: number;
              name: string;
              status: string;
              conclusion: string | null;
              started_at: string | null;
              completed_at: string | null;
              steps?: Array<{
                name: string;
                status: string;
                conclusion: string | null;
                number: number;
                started_at: string | null;
                completed_at: string | null;
              }>;
            }>;
          };
          jobs = (jobsJson.jobs ?? []).map((j) => ({
            id: j.id,
            name: j.name,
            status: j.status,
            conclusion: j.conclusion,
            startedAt: j.started_at,
            completedAt: j.completed_at,
            steps: (j.steps ?? []).map((s) => ({
              name: s.name,
              status: s.status,
              conclusion: s.conclusion,
              number: s.number,
              startedAt: s.started_at,
              completedAt: s.completed_at,
            })),
          }));
        }

        if (artifactsResp.ok) {
          const artJson = (await artifactsResp.json()) as {
            artifacts?: Array<{
              id: number;
              name: string;
              size_in_bytes: number;
              expired: boolean;
              created_at: string;
              expires_at: string;
            }>;
          };
          const matched =
            (artJson.artifacts ?? []).find((a) => a.name === 'ncp-call-gateway-apk') ??
            (artJson.artifacts ?? [])[0] ??
            null;
          if (matched) {
            latestArtifact = {
              id: matched.id,
              name: matched.name,
              sizeInBytes: matched.size_in_bytes,
              expired: matched.expired,
              createdAt: matched.created_at,
              expiresAt: matched.expires_at,
            };

            if (apkMetadataCache.has(matched.id)) {
              metadata = apkMetadataCache.get(matched.id) ?? null;
            } else if (!matched.expired && matched.size_in_bytes < 50 * 1024 * 1024) {
              try {
                const zipResp = await githubApiRequest(
                  cfg,
                  `/actions/artifacts/${matched.id}/zip`
                );
                if (zipResp.ok) {
                  const buf = Buffer.from(await zipResp.arrayBuffer());
                  const zip = new AdmZip(buf);
                  const metaEntry = zip
                    .getEntries()
                    .find((e) => e.entryName.endsWith('build-metadata.json'));
                  if (metaEntry) {
                    const parsedMeta = JSON.parse(metaEntry.getData().toString('utf8'));
                    apkMetadataCache.set(matched.id, parsedMeta);
                    metadata = parsedMeta;
                  }
                }
              } catch {
                // Metadata extraction is optional enhancement; artifact itself remains downloadable
              }
            }
          }
        }
      }

      res.json({
        configured: true,
        missing: [],
        workflowFound: true,
        repository: cfg.repo,
        branch: cfg.branch,
        workflowFile: cfg.workflowFile,
        packageId: 'com.ncpcall.companion',
        runs,
        latestRun,
        jobs,
        latestArtifact,
        metadata,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to query GitHub Actions status.',
      });
    }
  });

  app.post('/api/apk-builder/trigger', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    const uid = req.authUid!;
    if (!checkRateLimit(`apk_trigger:${uid}`, 5, 120_000)) {
      res.status(429).json({ error: 'Too many build triggers. Please wait 2 minutes.' });
      return;
    }

    const cfg = getGitHubBuildConfig();
    if (!cfg.configured) {
      res.status(400).json({
        error: `GitHub Actions integration is not configured. Missing: ${cfg.missing.join(', ')}`,
      });
      return;
    }

    const parsed = apkTriggerSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid versionName or versionCode format.' });
      return;
    }

    const inputs: Record<string, string> = {};
    if (parsed.data.versionName) inputs.version_name = parsed.data.versionName;
    if (parsed.data.versionCode !== undefined) inputs.version_code = String(parsed.data.versionCode);

    try {
      const dispatchResp = await githubApiRequest(
        cfg,
        `/actions/workflows/${encodeURIComponent(cfg.workflowFile)}/dispatches`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ref: cfg.branch,
            inputs,
          }),
        }
      );

      if (!dispatchResp.ok) {
        const errText = await dispatchResp.text();
        res.status(502).json({
          error: `GitHub workflow dispatch failed (${dispatchResp.status}): ${redactSensitiveText(errText).slice(0, 240)}`,
        });
        return;
      }

      res.json({
        ok: true,
        triggeredAtMs: Date.now(),
        branch: cfg.branch,
        workflowFile: cfg.workflowFile,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to trigger GitHub Actions workflow.',
      });
    }
  });

  app.get('/api/apk-builder/logs/:runId', requireFirebaseAuth, async (req, res) => {
    const runId = String(req.params.runId || '');
    if (!/^[0-9]{1,20}$/.test(runId)) {
      res.status(400).json({ error: 'Invalid workflow run ID.' });
      return;
    }

    const cfg = getGitHubBuildConfig();
    if (!cfg.configured) {
      res.status(400).json({ error: 'GitHub Actions is not configured.' });
      return;
    }

    try {
      const jobsResp = await githubApiRequest(cfg, `/actions/runs/${runId}/jobs`);
      if (!jobsResp.ok) {
        res.status(502).json({ error: `Failed to load jobs (${jobsResp.status}).` });
        return;
      }

      const jobsJson = (await jobsResp.json()) as {
        jobs?: Array<{ id: number; name: string; status: string; conclusion: string | null }>;
      };

      const logChunks: string[] = [];
      for (const job of jobsJson.jobs ?? []) {
        const logsResp = await githubApiRequest(cfg, `/actions/jobs/${job.id}/logs`, {
          redirect: 'follow',
        });
        if (logsResp.ok) {
          const text = await logsResp.text();
          const lines = redactSensitiveText(text).split(/\r?\n/).slice(-220);
          logChunks.push(`=== Job: ${job.name} (${job.conclusion ?? job.status}) ===\n${lines.join('\n')}`);
        } else {
          logChunks.push(
            `=== Job: ${job.name} (${job.conclusion ?? job.status}) ===\nLogs unavailable while job is ${job.status} (HTTP ${logsResp.status}).`
          );
        }
      }

      res.json({
        runId: Number(runId),
        logText: logChunks.join('\n\n') || 'No build logs available yet.',
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to fetch build logs.',
      });
    }
  });

  app.get('/api/apk-builder/download/:artifactId', requireFirebaseAuth, async (req, res) => {
    const artifactId = String(req.params.artifactId || '');
    if (!/^[0-9]{1,20}$/.test(artifactId)) {
      res.status(400).json({ error: 'Invalid artifact ID.' });
      return;
    }

    const cfg = getGitHubBuildConfig();
    if (!cfg.configured) {
      res.status(400).json({ error: 'GitHub Actions is not configured.' });
      return;
    }

    try {
      const zipResp = await githubApiRequest(cfg, `/actions/artifacts/${artifactId}/zip`, {
        redirect: 'follow',
      });
      if (!zipResp.ok) {
        res.status(502).json({ error: `Failed to download artifact from GitHub (${zipResp.status}).` });
        return;
      }

      const zipBuffer = Buffer.from(await zipResp.arrayBuffer());
      const zip = new AdmZip(zipBuffer);
      const entries = zip.getEntries();

      const apkEntry = entries.find((e) => !e.isDirectory && e.entryName.toLowerCase().endsWith('.apk'));
      if (!apkEntry) {
        res.status(404).json({ error: 'No .apk file found inside GitHub Actions artifact.' });
        return;
      }

      const metaEntry = entries.find((e) => !e.isDirectory && e.entryName.endsWith('build-metadata.json'));
      if (metaEntry) {
        try {
          const parsedMeta = JSON.parse(metaEntry.getData().toString('utf8'));
          apkMetadataCache.set(Number(artifactId), parsedMeta);
        } catch {
          // ignore
        }
      }

      const safeFilename = path.basename(apkEntry.entryName).replace(/[^a-zA-Z0-9._-]/g, '_');
      const apkData = apkEntry.getData();

      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
      res.setHeader('Content-Length', String(apkData.length));
      res.send(apkData);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to stream signed APK download.',
      });
    }
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 128 * 1024 });

  wss.on('connection', (socket) => {
    let role: 'browser' | 'android' | null = null;
    let boundUid: string | null = null;
    let boundDeviceId: string | null = null;
    let browserClientRef: ConnectedBrowserClient | null = null;
    let androidDeviceRef: ConnectedAndroidDevice | null = null;

    const authTimeout = setTimeout(() => {
      if (!role) {
        socket.close(4001, 'Authentication timeout');
      }
    }, 10_000);

    socket.on('pong', () => {
      if (browserClientRef) browserClientRef.isAlive = true;
      if (androidDeviceRef) androidDeviceRef.isAlive = true;
    });

    socket.on('message', async (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
      } catch {
        sendJson(socket, { type: 'error', error: 'Malformed JSON payload.' });
        return;
      }

      const msgType = typeof msg.type === 'string' ? msg.type : '';

      // 1. Browser authentication
      if (!role && msgType === 'auth:browser') {
        const idToken = typeof msg.idToken === 'string' ? msg.idToken : '';
        if (!idToken) {
          socket.close(4001, 'Missing idToken');
          return;
        }
        try {
          const decoded = await adminAuth.verifyIdToken(idToken);
          if (!decoded.email_verified) {
            socket.close(4003, 'Verified email required');
            return;
          }
          clearTimeout(authTimeout);
          role = 'browser';
          boundUid = decoded.uid;

          // Sync any revoked device IDs known by Firestore
          if (Array.isArray(msg.revokedDeviceIds)) {
            for (const id of msg.revokedDeviceIds) {
              if (typeof id === 'string' && /^[a-zA-Z0-9_-]{4,128}$/.test(id)) {
                markDeviceRevoked(boundUid, id);
              }
            }
          }

          browserClientRef = {
            socket,
            uid: boundUid,
            clientId: crypto.randomUUID(),
            isAlive: true,
          };

          let set = browserClientsByUid.get(boundUid);
          if (!set) {
            set = new Set();
            browserClientsByUid.set(boundUid, set);
          }
          set.add(browserClientRef);

          const devices = Array.from(androidDevicesByUid.get(boundUid)?.values() ?? []).map(
            sanitizeOnlineDevice
          );
          const calls = Array.from(activeCallsByUid.get(boundUid)?.values() ?? []);
          sendJson(socket, {
            type: 'gateway:snapshot',
            devices,
            activeCalls: calls,
            timestampMs: Date.now(),
          });
        } catch {
          socket.close(4001, 'Invalid Firebase ID token');
        }
        return;
      }

      // 2. Android companion authentication
      if (!role && msgType === 'auth:android') {
        const deviceToken = typeof msg.deviceToken === 'string' ? msg.deviceToken : '';
        const tokenPayload = verifyDeviceToken(deviceToken);
        if (!tokenPayload) {
          socket.close(4001, 'Invalid device token');
          return;
        }
        if (isDeviceRevoked(tokenPayload.uid, tokenPayload.deviceId)) {
          socket.close(4003, 'Device access revoked');
          return;
        }

        const deviceInfo = (msg.deviceInfo as Record<string, unknown> | undefined) ?? {};
        clearTimeout(authTimeout);
        role = 'android';
        boundUid = tokenPayload.uid;
        boundDeviceId = tokenPayload.deviceId;

        let deviceMap = androidDevicesByUid.get(boundUid);
        if (!deviceMap) {
          deviceMap = new Map();
          androidDevicesByUid.set(boundUid, deviceMap);
        }

        const previous = deviceMap.get(boundDeviceId);
        if (previous && previous.socket !== socket) {
          try {
            previous.socket.close(4000, 'Replaced by newer connection');
          } catch {
            // ignore
          }
        }

        const now = Date.now();
        androidDeviceRef = {
          socket,
          uid: boundUid,
          deviceId: boundDeviceId,
          deviceName:
            typeof deviceInfo.deviceName === 'string' && deviceInfo.deviceName.trim()
              ? deviceInfo.deviceName.slice(0, 80)
              : 'Android Phone',
          manufacturer:
            typeof deviceInfo.manufacturer === 'string' && deviceInfo.manufacturer.trim()
              ? deviceInfo.manufacturer.slice(0, 60)
              : 'Android',
          model:
            typeof deviceInfo.model === 'string' && deviceInfo.model.trim()
              ? deviceInfo.model.slice(0, 60)
              : 'Gateway',
          androidVersion:
            typeof deviceInfo.androidVersion === 'string' && deviceInfo.androidVersion.trim()
              ? deviceInfo.androidVersion.slice(0, 32)
              : 'Unknown',
          appVersion:
            typeof deviceInfo.appVersion === 'string' && deviceInfo.appVersion.trim()
              ? deviceInfo.appVersion.slice(0, 32)
              : '1.0.0',
          connectedAtMs: now,
          lastSeenAtMs: now,
          batteryPercent:
            typeof deviceInfo.batteryPercent === 'number' ? deviceInfo.batteryPercent : null,
          networkTransport:
            typeof deviceInfo.networkTransport === 'string' ? deviceInfo.networkTransport.slice(0, 32) : null,
          simInventory: null,
          isAlive: true,
        };

        deviceMap.set(boundDeviceId, androidDeviceRef);

        sendJson(socket, {
          type: 'auth:ack',
          deviceId: boundDeviceId,
          uid: boundUid,
          serverTimeMs: now,
        });

        broadcastToBrowsers(boundUid, {
          type: 'gateway:device_online',
          device: sanitizeOnlineDevice(androidDeviceRef),
        });
        return;
      }

      if (!role || !boundUid) {
        sendJson(socket, { type: 'error', error: 'Authenticate before sending events.' });
        return;
      }

      // 3. Authenticated Browser -> Server -> Android commands
      if (role === 'browser') {
        if (msgType === 'devices:sync_revoked' && Array.isArray(msg.revokedDeviceIds)) {
          for (const id of msg.revokedDeviceIds) {
            if (typeof id === 'string' && /^[a-zA-Z0-9_-]{4,128}$/.test(id)) {
              markDeviceRevoked(boundUid, id);
            }
          }
          return;
        }

        if (msgType === 'sim:refresh') {
          const deviceId = typeof msg.deviceId === 'string' ? msg.deviceId : '';
          const target = androidDevicesByUid.get(boundUid)?.get(deviceId);
          if (!target) {
            sendJson(socket, { type: 'gateway:error', error: 'Target Android device is offline.' });
            return;
          }
          sendJson(target.socket, { type: 'sim:refresh' });
          return;
        }

        if (msgType === 'call:initiate') {
          if (!checkRateLimit(`call_init:${boundUid}`, 15, 60_000)) {
            sendJson(socket, {
              type: 'call:command_error',
              requestId: msg.requestId ?? null,
              error: 'Call rate limit exceeded. Please wait before dialing again.',
            });
            return;
          }
          const parsed = callInitiateSchema.safeParse(msg);
          if (!parsed.success) {
            sendJson(socket, {
              type: 'call:command_error',
              requestId: msg.requestId ?? null,
              error: 'Invalid phone number or call parameters.',
            });
            return;
          }
          const reqData = parsed.data;
          if (isDeviceRevoked(boundUid, reqData.deviceId)) {
            sendJson(socket, {
              type: 'call:command_error',
              requestId: reqData.requestId,
              error: 'This Android device has been revoked.',
            });
            return;
          }
          const target = androidDevicesByUid.get(boundUid)?.get(reqData.deviceId);
          if (!target || target.socket.readyState !== WebSocket.OPEN) {
            sendJson(socket, {
              type: 'call:command_error',
              requestId: reqData.requestId,
              error: 'Android phone gateway is offline. Ensure NCP CALL is running on your phone.',
            });
            return;
          }
          sendJson(target.socket, {
            type: 'call:initiate',
            requestId: reqData.requestId,
            phoneNumber: reqData.phoneNumber,
            subscriptionId: reqData.subscriptionId ?? -1,
            slotIndex: reqData.slotIndex ?? -1,
            preferredCarrier: reqData.preferredCarrier ?? 'UNKNOWN',
          });
          return;
        }

        if (msgType === 'call:action') {
          const parsed = callActionSchema.safeParse(msg);
          if (!parsed.success) {
            sendJson(socket, { type: 'gateway:error', error: 'Invalid call action payload.' });
            return;
          }
          const target = androidDevicesByUid.get(boundUid)?.get(parsed.data.deviceId);
          if (!target || target.socket.readyState !== WebSocket.OPEN) {
            sendJson(socket, { type: 'gateway:error', error: 'Android phone gateway is offline.' });
            return;
          }
          sendJson(target.socket, {
            type: 'call:action',
            callId: parsed.data.callId,
            action: parsed.data.action,
          });
          return;
        }
        return;
      }

      // 4. Authenticated Android -> Server -> Browser events
      if (role === 'android' && androidDeviceRef && boundDeviceId) {
        androidDeviceRef.lastSeenAtMs = Date.now();

        if (msgType === 'device:heartbeat') {
          if (typeof msg.batteryPercent === 'number') {
            androidDeviceRef.batteryPercent = msg.batteryPercent;
          }
          if (typeof msg.networkTransport === 'string') {
            androidDeviceRef.networkTransport = msg.networkTransport.slice(0, 32);
          }
          broadcastToBrowsers(boundUid, {
            type: 'gateway:device_heartbeat',
            deviceId: boundDeviceId,
            lastSeenAtMs: androidDeviceRef.lastSeenAtMs,
            batteryPercent: androidDeviceRef.batteryPercent,
            networkTransport: androidDeviceRef.networkTransport,
          });
          return;
        }

        if (msgType === 'sim:inventory') {
          const parsed = simInventorySchema.safeParse({
            ...(msg.inventory as Record<string, unknown> | undefined),
            deviceId: boundDeviceId,
          });
          if (!parsed.success) {
            sendJson(socket, { type: 'error', error: 'Invalid SIM inventory payload.' });
            return;
          }
          androidDeviceRef.simInventory = parsed.data;
          broadcastToBrowsers(boundUid, {
            type: 'sim:inventory',
            deviceId: boundDeviceId,
            inventory: parsed.data,
          });
          return;
        }

        if (msgType === 'call:state') {
          const parsed = callStateSchema.safeParse({
            ...(msg.call as Record<string, unknown> | undefined),
            deviceId: boundDeviceId,
          });
          if (!parsed.success) {
            sendJson(socket, { type: 'error', error: 'Invalid call state payload.' });
            return;
          }
          const callData: ActiveCallRecord = {
            callId: parsed.data.callId,
            deviceId: boundDeviceId,
            callerNumber: parsed.data.callerNumber,
            contactName: parsed.data.contactName ?? null,
            direction: parsed.data.direction,
            carrier: parsed.data.carrier,
            simDisplayName: parsed.data.simDisplayName,
            slotIndex: parsed.data.slotIndex,
            subscriptionId: parsed.data.subscriptionId,
            status: parsed.data.status,
            startedAtMs: parsed.data.startedAtMs,
            connectedAtMs: parsed.data.connectedAtMs ?? null,
            endedAtMs: parsed.data.endedAtMs ?? null,
            durationSeconds: parsed.data.durationSeconds,
            disconnectReason: parsed.data.disconnectReason ?? null,
            canAnswerProgrammatically: parsed.data.canAnswerProgrammatically ?? false,
            canRejectProgrammatically: parsed.data.canRejectProgrammatically ?? false,
            requiresSystemUi: parsed.data.requiresSystemUi ?? false,
          };

          let callMap = activeCallsByUid.get(boundUid);
          if (!callMap) {
            callMap = new Map();
            activeCallsByUid.set(boundUid, callMap);
          }

          const terminal = ['DISCONNECTED', 'FAILED', 'REJECTED', 'MISSED'].includes(callData.status);
          if (terminal) {
            callMap.delete(callData.callId);
          } else {
            callMap.set(callData.callId, callData);
          }

          broadcastToBrowsers(boundUid, {
            type: 'call:state',
            call: callData,
          });
          return;
        }

        if (msgType === 'call:command_error') {
          broadcastToBrowsers(boundUid, {
            type: 'call:command_error',
            requestId: msg.requestId ?? null,
            deviceId: boundDeviceId,
            error: typeof msg.error === 'string' ? msg.error.slice(0, 240) : 'Android call command failed.',
          });
        }
      }
    });

    socket.on('close', () => {
      clearTimeout(authTimeout);
      if (role === 'browser' && boundUid && browserClientRef) {
        browserClientsByUid.get(boundUid)?.delete(browserClientRef);
      }
      if (role === 'android' && boundUid && boundDeviceId && androidDeviceRef) {
        const map = androidDevicesByUid.get(boundUid);
        if (map?.get(boundDeviceId) === androidDeviceRef) {
          map.delete(boundDeviceId);
          // Mark any non-terminal calls for this offline device as disconnected/interrupted in live UI
          const callMap = activeCallsByUid.get(boundUid);
          if (callMap) {
            for (const [cid, c] of callMap.entries()) {
              if (c.deviceId === boundDeviceId) {
                callMap.delete(cid);
              }
            }
          }
          broadcastToBrowsers(boundUid, {
            type: 'gateway:device_offline',
            deviceId: boundDeviceId,
            reason: 'disconnected',
            timestampMs: Date.now(),
          });
        }
      }
    });
  });

  // WebSocket Heartbeat Monitor (25s interval)
  const heartbeatInterval = setInterval(() => {
    for (const clients of browserClientsByUid.values()) {
      for (const client of clients) {
        if (!client.isAlive) {
          client.socket.terminate();
          continue;
        }
        client.isAlive = false;
        client.socket.ping();
      }
    }
    for (const devices of androidDevicesByUid.values()) {
      for (const device of devices.values()) {
        if (!device.isAlive) {
          device.socket.terminate();
          continue;
        }
        device.isAlive = false;
        device.socket.ping();
      }
    }
  }, 25_000);
  heartbeatInterval.unref();

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`NCP CALL gateway server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start NCP CALL server:', err);
  process.exit(1);
});

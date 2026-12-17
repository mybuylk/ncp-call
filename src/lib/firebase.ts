import { initializeApp } from 'firebase/app';
import { GoogleAuthProvider, getAuth } from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  AuthorizedDeviceRecord,
  CallHistoryRecord,
  ContactItem,
  LiveCallState,
  UserTelephonySettings,
} from '../types/telephony';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

// Blueprint validation helpers matching firebase-blueprint.json & firestore.rules
const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_PHONE_REGEX = /^\+?[0-9*#]{5,20}$/;
const VALID_DIAL_CODE_REGEX = /^\+[0-9]{1,5}$/;

export function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned.length >= 4 ? cleaned : `id_${Date.now()}`;
}

export function sanitizePhoneNumber(raw: string): string {
  return raw.replace(/[^\d+*#]/g, '').slice(0, 20);
}

function tsToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
}

export function subscribeUserSettings(
  uid: string,
  onData: (settings: UserTelephonySettings) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/settings/telephony`;
  const ref = doc(db, 'users', uid, 'settings', 'telephony');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData({
          ownerId: uid,
          defaultCarrier: 'ASK_EVERY_TIME',
          desktopNotifications: true,
          autoSyncDeviceLogs: true,
          countryDialCode: '+94',
        });
        return;
      }
      const d = snap.data();
      onData({
        ownerId: String(d.ownerId ?? uid),
        defaultCarrier:
          d.defaultCarrier === 'DIALOG' || d.defaultCarrier === 'MOBITEL'
            ? d.defaultCarrier
            : 'ASK_EVERY_TIME',
        defaultSubscriptionId:
          typeof d.defaultSubscriptionId === 'number' ? d.defaultSubscriptionId : undefined,
        desktopNotifications: Boolean(d.desktopNotifications ?? true),
        autoSyncDeviceLogs: Boolean(d.autoSyncDeviceLogs ?? true),
        countryDialCode:
          typeof d.countryDialCode === 'string' && VALID_DIAL_CODE_REGEX.test(d.countryDialCode)
            ? d.countryDialCode
            : '+94',
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function saveUserSettings(
  uid: string,
  next: Omit<UserTelephonySettings, 'ownerId'>
): Promise<void> {
  const path = `users/${uid}/settings/telephony`;
  const ref = doc(db, 'users', uid, 'settings', 'telephony');
  const dialCode = VALID_DIAL_CODE_REGEX.test(next.countryDialCode.trim())
    ? next.countryDialCode.trim()
    : '+94';

  const basePayload: Record<string, unknown> = {
    ownerId: uid,
    defaultCarrier: next.defaultCarrier,
    desktopNotifications: Boolean(next.desktopNotifications),
    autoSyncDeviceLogs: Boolean(next.autoSyncDeviceLogs),
    countryDialCode: dialCode,
    updatedAt: serverTimestamp(),
  };

  if (
    typeof next.defaultSubscriptionId === 'number' &&
    Number.isInteger(next.defaultSubscriptionId) &&
    next.defaultSubscriptionId >= -1
  ) {
    basePayload.defaultSubscriptionId = next.defaultSubscriptionId;
  }

  try {
    const existingSnap = await getDocFromServer(ref);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        ...basePayload,
        createdAt: serverTimestamp(),
      });
    } else {
      const updatePayload = { ...basePayload };
      delete updatePayload.ownerId;
      await updateDoc(ref, updatePayload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeContacts(
  uid: string,
  onData: (contacts: ContactItem[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/contacts`;
  const q = query(collection(db, 'users', uid, 'contacts'), orderBy('name', 'asc'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const items: ContactItem[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId ?? uid),
          name: String(data.name ?? ''),
          phoneNumber: String(data.phoneNumber ?? ''),
          preferredCarrier:
            data.preferredCarrier === 'DIALOG' || data.preferredCarrier === 'MOBITEL'
              ? data.preferredCarrier
              : 'AUTO',
          notes: typeof data.notes === 'string' ? data.notes : '',
          createdAtMs: tsToMs(data.createdAt),
          updatedAtMs: tsToMs(data.updatedAt),
        };
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function createContact(
  uid: string,
  input: {
    name: string;
    phoneNumber: string;
    preferredCarrier: 'AUTO' | 'DIALOG' | 'MOBITEL';
    notes?: string;
  }
): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('You must be signed in with a verified account to add contacts.');
  }
  const cleanName = input.name.trim().slice(0, 80);
  const cleanPhone = sanitizePhoneNumber(input.phoneNumber);
  if (!cleanName || !VALID_PHONE_REGEX.test(cleanPhone)) {
    throw new Error('Contact name and a valid phone number (5–20 digits) are required.');
  }
  const randomSuffix =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  const contactId = sanitizeId(`contact_${randomSuffix}`);
  const path = `users/${uid}/contacts/${contactId}`;
  const payload: Record<string, unknown> = {
    ownerId: uid,
    name: cleanName,
    phoneNumber: cleanPhone,
    preferredCarrier: input.preferredCarrier,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  const cleanNotes = input.notes?.trim().slice(0, 240);
  if (cleanNotes) {
    payload.notes = cleanNotes;
  }
  try {
    await setDoc(doc(db, 'users', uid, 'contacts', contactId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateContact(
  uid: string,
  contactId: string,
  input: {
    name: string;
    phoneNumber: string;
    preferredCarrier: 'AUTO' | 'DIALOG' | 'MOBITEL';
    notes?: string;
  }
): Promise<void> {
  if (!VALID_ID_REGEX.test(contactId)) throw new Error('Invalid contact ID.');
  const cleanName = input.name.trim().slice(0, 80);
  const cleanPhone = sanitizePhoneNumber(input.phoneNumber);
  if (!cleanName || !VALID_PHONE_REGEX.test(cleanPhone)) {
    throw new Error('Contact name and a valid phone number (5–20 digits) are required.');
  }
  const path = `users/${uid}/contacts/${contactId}`;
  const payload: Record<string, unknown> = {
    name: cleanName,
    phoneNumber: cleanPhone,
    preferredCarrier: input.preferredCarrier,
    notes: (input.notes ?? '').trim().slice(0, 240),
    updatedAt: serverTimestamp(),
  };
  try {
    await updateDoc(doc(db, 'users', uid, 'contacts', contactId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeContact(uid: string, contactId: string): Promise<void> {
  if (!VALID_ID_REGEX.test(contactId)) return;
  const path = `users/${uid}/contacts/${contactId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'contacts', contactId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeAuthorizedDevices(
  uid: string,
  onData: (devices: AuthorizedDeviceRecord[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/devices`;
  const q = query(collection(db, 'users', uid, 'devices'), orderBy('pairedAt', 'desc'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const items: AuthorizedDeviceRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId ?? uid),
          deviceId: String(data.deviceId ?? d.id),
          deviceName: String(data.deviceName ?? 'Android Device'),
          manufacturer: String(data.manufacturer ?? 'Android'),
          model: String(data.model ?? 'Phone'),
          androidVersion: String(data.androidVersion ?? ''),
          appVersion: String(data.appVersion ?? '1.0.0'),
          lastKnownCarriers:
            typeof data.lastKnownCarriers === 'string' ? data.lastKnownCarriers : undefined,
          revoked: Boolean(data.revoked),
          pairedAtMs: tsToMs(data.pairedAt),
          lastSeenAtMs: tsToMs(data.lastSeenAt),
        };
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function upsertPairedDevice(
  uid: string,
  device: {
    deviceId: string;
    deviceName: string;
    manufacturer: string;
    model: string;
    androidVersion: string;
    appVersion: string;
    lastKnownCarriers?: string;
  }
): Promise<void> {
  const cleanId = sanitizeId(device.deviceId);
  const path = `users/${uid}/devices/${cleanId}`;
  const ref = doc(db, 'users', uid, 'devices', cleanId);
  try {
    const existingSnap = await getDocFromServer(ref);
    if (!existingSnap.exists() || existingSnap.data()?.revoked === true) {
      // Fresh create (or re-pair if previously revoked, delete old revoked doc first if needed)
      if (existingSnap.exists() && existingSnap.data()?.revoked === true) {
        await deleteDoc(ref);
      }
      const payload: Record<string, unknown> = {
        ownerId: uid,
        deviceId: cleanId,
        deviceName: device.deviceName.trim().slice(0, 80) || 'Android Phone',
        manufacturer: device.manufacturer.trim().slice(0, 60) || 'Android',
        model: device.model.trim().slice(0, 60) || 'Gateway',
        androidVersion: device.androidVersion.trim().slice(0, 32) || 'Unknown',
        appVersion: device.appVersion.trim().slice(0, 32) || '1.0.0',
        revoked: false,
        pairedAt: serverTimestamp(),
        lastSeenAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (device.lastKnownCarriers) {
        payload.lastKnownCarriers = device.lastKnownCarriers.slice(0, 120);
      }
      await setDoc(ref, payload);
    } else {
      const updatePayload: Record<string, unknown> = {
        deviceName: device.deviceName.trim().slice(0, 80) || 'Android Phone',
        appVersion: device.appVersion.trim().slice(0, 32) || '1.0.0',
        androidVersion: device.androidVersion.trim().slice(0, 32) || 'Unknown',
        lastSeenAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (device.lastKnownCarriers) {
        updatePayload.lastKnownCarriers = device.lastKnownCarriers.slice(0, 120);
      }
      await updateDoc(ref, updatePayload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function markDeviceRevokedInFirestore(uid: string, deviceId: string): Promise<void> {
  if (!VALID_ID_REGEX.test(deviceId)) return;
  const path = `users/${uid}/devices/${deviceId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'devices', deviceId), {
      revoked: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteDeviceRecord(uid: string, deviceId: string): Promise<void> {
  if (!VALID_ID_REGEX.test(deviceId)) return;
  const path = `users/${uid}/devices/${deviceId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'devices', deviceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeCallHistory(
  uid: string,
  onData: (records: CallHistoryRecord[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/callHistory`;
  const q = query(
    collection(db, 'users', uid, 'callHistory'),
    orderBy('startedAtMs', 'desc'),
    limit(150)
  );
  return onSnapshot(
    q,
    (snap) => {
      const records: CallHistoryRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId ?? uid),
          callId: String(data.callId ?? d.id),
          deviceId: String(data.deviceId ?? ''),
          callerNumber: String(data.callerNumber ?? 'Unknown'),
          contactName: typeof data.contactName === 'string' ? data.contactName : undefined,
          direction: data.direction === 'INCOMING' ? 'INCOMING' : 'OUTGOING',
          carrier:
            data.carrier === 'DIALOG' || data.carrier === 'MOBITEL' || data.carrier === 'OTHER'
              ? data.carrier
              : 'UNKNOWN',
          simDisplayName: typeof data.simDisplayName === 'string' ? data.simDisplayName : undefined,
          slotIndex: typeof data.slotIndex === 'number' ? data.slotIndex : undefined,
          subscriptionId: typeof data.subscriptionId === 'number' ? data.subscriptionId : undefined,
          status: (data.status as CallHistoryRecord['status']) ?? 'DISCONNECTED',
          durationSeconds: typeof data.durationSeconds === 'number' ? data.durationSeconds : 0,
          disconnectReason:
            typeof data.disconnectReason === 'string' ? data.disconnectReason : undefined,
          startedAtMs: typeof data.startedAtMs === 'number' ? data.startedAtMs : Date.now(),
          connectedAtMs: typeof data.connectedAtMs === 'number' ? data.connectedAtMs : undefined,
          endedAtMs: typeof data.endedAtMs === 'number' ? data.endedAtMs : undefined,
        };
      });
      onData(records);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

const TERMINAL_STATUSES = new Set(['DISCONNECTED', 'FAILED', 'REJECTED', 'MISSED']);

export async function syncCallEventToFirestore(
  uid: string,
  call: LiveCallState,
  matchedContactName?: string | null
): Promise<void> {
  const cleanCallId = sanitizeId(call.callId);
  const cleanDeviceId = sanitizeId(call.deviceId);
  const path = `users/${uid}/callHistory/${cleanCallId}`;
  const ref = doc(db, 'users', uid, 'callHistory', cleanCallId);

  try {
    const existingSnap = await getDocFromServer(ref);
    if (existingSnap.exists()) {
      const existingData = existingSnap.data();
      if (TERMINAL_STATUSES.has(String(existingData?.status))) {
        return; // Terminal state locked by security rules
      }
      const updatePayload: Record<string, unknown> = {
        callerNumber: call.callerNumber.slice(0, 24) || 'Unknown',
        carrier: call.carrier,
        simDisplayName: call.simDisplayName.slice(0, 64),
        slotIndex: Math.max(-1, Math.min(4, call.slotIndex)),
        subscriptionId: Math.max(-1, Math.min(999999, call.subscriptionId)),
        status: call.status,
        durationSeconds: Math.max(0, Math.min(86400, Math.round(call.durationSeconds))),
        updatedAt: serverTimestamp(),
      };
      const resolvedName = (call.contactName ?? matchedContactName ?? '').trim().slice(0, 80);
      if (resolvedName) updatePayload.contactName = resolvedName;
      if (call.disconnectReason) {
        updatePayload.disconnectReason = call.disconnectReason.slice(0, 120);
      }
      if (typeof call.connectedAtMs === 'number') {
        updatePayload.connectedAtMs = call.connectedAtMs;
      }
      if (typeof call.endedAtMs === 'number') {
        updatePayload.endedAtMs = call.endedAtMs;
      }
      await updateDoc(ref, updatePayload);
    } else {
      const createPayload: Record<string, unknown> = {
        ownerId: uid,
        callId: cleanCallId,
        deviceId: cleanDeviceId,
        callerNumber: call.callerNumber.slice(0, 24) || 'Unknown',
        direction: call.direction,
        carrier: call.carrier,
        simDisplayName: call.simDisplayName.slice(0, 64),
        slotIndex: Math.max(-1, Math.min(4, call.slotIndex)),
        subscriptionId: Math.max(-1, Math.min(999999, call.subscriptionId)),
        status: call.status,
        durationSeconds: Math.max(0, Math.min(86400, Math.round(call.durationSeconds))),
        startedAtMs: Math.max(1, call.startedAtMs),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      const resolvedName = (call.contactName ?? matchedContactName ?? '').trim().slice(0, 80);
      if (resolvedName) createPayload.contactName = resolvedName;
      if (call.disconnectReason) {
        createPayload.disconnectReason = call.disconnectReason.slice(0, 120);
      }
      if (typeof call.connectedAtMs === 'number') {
        createPayload.connectedAtMs = call.connectedAtMs;
      }
      if (typeof call.endedAtMs === 'number') {
        createPayload.endedAtMs = call.endedAtMs;
      }
      await setDoc(ref, createPayload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCallRecord(uid: string, callId: string): Promise<void> {
  if (!VALID_ID_REGEX.test(callId)) return;
  const path = `users/${uid}/callHistory/${callId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'callHistory', callId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

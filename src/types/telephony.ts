export type CarrierType = 'DIALOG' | 'MOBITEL' | 'OTHER' | 'UNKNOWN';

export type CallDirection = 'INCOMING' | 'OUTGOING';

export type CallLifecycleStatus =
  | 'IDLE'
  | 'DIALING'
  | 'RINGING'
  | 'ACTIVE'
  | 'HOLDING'
  | 'DISCONNECTED'
  | 'FAILED'
  | 'REJECTED'
  | 'MISSED';

export type CallActionType =
  | 'ANSWER'
  | 'REJECT'
  | 'HANGUP'
  | 'HOLD'
  | 'UNHOLD'
  | 'OPEN_SYSTEM_DIALER';

export interface SimSubscriptionInfo {
  subscriptionId: number;
  slotIndex: number;
  displayName: string;
  carrierName: string;
  carrierType: CarrierType;
  phoneNumber: string | null;
  countryIso: string | null;
  isDefaultVoice: boolean;
  phoneAccountId: string | null;
  canSelectProgrammatically: boolean;
  networkSignalLevel: number | null;
}

export interface AndroidPermissionStatus {
  callPhone: boolean;
  readPhoneState: boolean;
  readPhoneNumbers: boolean;
  readCallLog: boolean;
  answerPhoneCalls: boolean;
  postNotifications: boolean;
  isDefaultDialer: boolean;
}

export interface AndroidSimInventory {
  deviceId: string;
  slots: SimSubscriptionInfo[];
  defaultVoiceSubscriptionId: number | null;
  supportsDualSimSelection: boolean;
  limitationNote: string | null;
  permissions: AndroidPermissionStatus;
  updatedAtMs: number;
}

export interface OnlineAndroidDevice {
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
  simInventory: AndroidSimInventory | null;
}

export interface LiveCallState {
  callId: string;
  deviceId: string;
  callerNumber: string;
  contactName: string | null;
  direction: CallDirection;
  carrier: CarrierType;
  simDisplayName: string;
  slotIndex: number;
  subscriptionId: number;
  status: CallLifecycleStatus;
  startedAtMs: number;
  connectedAtMs: number | null;
  endedAtMs: number | null;
  durationSeconds: number;
  disconnectReason: string | null;
  canAnswerProgrammatically: boolean;
  canRejectProgrammatically: boolean;
  requiresSystemUi: boolean;
}

export interface ContactItem {
  id: string;
  ownerId: string;
  name: string;
  phoneNumber: string;
  preferredCarrier: 'AUTO' | 'DIALOG' | 'MOBITEL';
  notes?: string;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export interface AuthorizedDeviceRecord {
  id: string;
  ownerId: string;
  deviceId: string;
  deviceName: string;
  manufacturer: string;
  model: string;
  androidVersion: string;
  appVersion: string;
  lastKnownCarriers?: string;
  revoked: boolean;
  pairedAtMs: number;
  lastSeenAtMs: number;
}

export interface CallHistoryRecord {
  id: string;
  ownerId: string;
  callId: string;
  deviceId: string;
  callerNumber: string;
  contactName?: string;
  direction: CallDirection;
  carrier: CarrierType;
  simDisplayName?: string;
  slotIndex?: number;
  subscriptionId?: number;
  status: CallLifecycleStatus;
  durationSeconds: number;
  disconnectReason?: string;
  startedAtMs: number;
  connectedAtMs?: number;
  endedAtMs?: number;
}

export interface UserTelephonySettings {
  ownerId: string;
  defaultCarrier: 'DIALOG' | 'MOBITEL' | 'ASK_EVERY_TIME';
  defaultSubscriptionId?: number;
  desktopNotifications: boolean;
  autoSyncDeviceLogs: boolean;
  countryDialCode: string;
}

export interface PairingSessionResponse {
  pairingToken: string;
  pairingCode: string;
  expiresAtMs: number;
  serverUrl: string;
  wsUrl: string;
  qrPayload: string;
}

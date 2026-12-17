import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import type {
  AndroidSimInventory,
  AuthorizedDeviceRecord,
  CallActionType,
  CarrierType,
  ContactItem,
  LiveCallState,
  OnlineAndroidDevice,
} from '../types/telephony';
import { syncCallEventToFirestore, upsertPairedDevice } from '../lib/firebase';

export type SocketConnectionState = 'DISCONNECTED' | 'CONNECTING' | 'AUTHENTICATED';

interface UseGatewaySocketOptions {
  user: User | null;
  emailVerified: boolean;
  authReady: boolean;
  authorizedDevices: AuthorizedDeviceRecord[];
  contacts: ContactItem[];
  desktopNotifications: boolean;
  onPairingSuccess?: (deviceName: string) => void;
}

export function useGatewaySocket({
  user,
  emailVerified,
  authReady,
  authorizedDevices,
  contacts,
  desktopNotifications,
  onPairingSuccess,
}: UseGatewaySocketOptions) {
  const [wsState, setWsState] = useState<SocketConnectionState>('DISCONNECTED');
  const [onlineDevices, setOnlineDevices] = useState<OnlineAndroidDevice[]>([]);
  const [activeCalls, setActiveCalls] = useState<LiveCallState[]>([]);
  const [lastError, setLastError] = useState<string | null>(null);

  const socketRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const contactsRef = useRef<ContactItem[]>(contacts);
  const authorizedRef = useRef<AuthorizedDeviceRecord[]>(authorizedDevices);
  const notificationsRef = useRef<boolean>(desktopNotifications);
  const notifiedCallIdsRef = useRef<Set<string>>(new Set());

  contactsRef.current = contacts;
  authorizedRef.current = authorizedDevices;
  notificationsRef.current = desktopNotifications;

  const findContactName = useCallback((phoneNumber: string): string | null => {
    const normalized = phoneNumber.replace(/\D/g, '').slice(-9);
    if (normalized.length < 7) return null;
    const match = contactsRef.current.find((c) => {
      const cNorm = c.phoneNumber.replace(/\D/g, '').slice(-9);
      return cNorm === normalized;
    });
    return match ? match.name : null;
  }, []);

  // Sync revoked device IDs to backend whenever Firestore device records update
  useEffect(() => {
    const ws = socketRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN || wsState !== 'AUTHENTICATED') return;
    const revokedIds = authorizedDevices.filter((d) => d.revoked).map((d) => d.deviceId);
    ws.send(JSON.stringify({ type: 'devices:sync_revoked', revokedDeviceIds: revokedIds }));
  }, [authorizedDevices, wsState]);

  useEffect(() => {
    if (!authReady || !user || !emailVerified) {
      setWsState('DISCONNECTED');
      setOnlineDevices([]);
      setActiveCalls([]);
      if (socketRef.current) {
        socketRef.current.close();
        socketRef.current = null;
      }
      return;
    }

    let cancelled = false;

    async function connect() {
      if (cancelled || !user) return;
      setWsState('CONNECTING');
      setLastError(null);

      try {
        const idToken = await user.getIdToken();
        if (cancelled) return;

        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${proto}//${window.location.host}/ws`;
        const ws = new WebSocket(wsUrl);
        socketRef.current = ws;

        ws.onopen = () => {
          const revokedIds = authorizedRef.current.filter((d) => d.revoked).map((d) => d.deviceId);
          ws.send(
            JSON.stringify({
              type: 'auth:browser',
              idToken,
              revokedDeviceIds: revokedIds,
            })
          );
        };

        ws.onmessage = (event) => {
          let msg: Record<string, unknown>;
          try {
            msg = JSON.parse(String(event.data)) as Record<string, unknown>;
          } catch {
            return;
          }

          const type = typeof msg.type === 'string' ? msg.type : '';

          if (type === 'gateway:snapshot') {
            setWsState('AUTHENTICATED');
            setOnlineDevices((msg.devices as OnlineAndroidDevice[]) ?? []);
            setActiveCalls((msg.activeCalls as LiveCallState[]) ?? []);
            return;
          }

          if (type === 'device:paired') {
            const dev = msg.device as {
              deviceId: string;
              deviceName: string;
              manufacturer: string;
              model: string;
              androidVersion: string;
              appVersion: string;
            };
            if (dev?.deviceId) {
              void upsertPairedDevice(user.uid, dev);
              onPairingSuccess?.(dev.deviceName);
            }
            return;
          }

          if (type === 'gateway:device_online') {
            const dev = msg.device as OnlineAndroidDevice;
            if (!dev?.deviceId) return;
            setOnlineDevices((prev) => {
              const filtered = prev.filter((d) => d.deviceId !== dev.deviceId);
              return [...filtered, dev];
            });
            void upsertPairedDevice(user.uid, {
              deviceId: dev.deviceId,
              deviceName: dev.deviceName,
              manufacturer: dev.manufacturer,
              model: dev.model,
              androidVersion: dev.androidVersion,
              appVersion: dev.appVersion,
            });
            return;
          }

          if (type === 'gateway:device_offline') {
            const offlineId = String(msg.deviceId ?? '');
            setOnlineDevices((prev) => prev.filter((d) => d.deviceId !== offlineId));
            setActiveCalls((prev) => prev.filter((c) => c.deviceId !== offlineId));
            return;
          }

          if (type === 'gateway:device_heartbeat') {
            const deviceId = String(msg.deviceId ?? '');
            setOnlineDevices((prev) =>
              prev.map((d) =>
                d.deviceId === deviceId
                  ? {
                      ...d,
                      lastSeenAtMs: Number(msg.lastSeenAtMs ?? Date.now()),
                      batteryPercent:
                        typeof msg.batteryPercent === 'number'
                          ? msg.batteryPercent
                          : d.batteryPercent,
                      networkTransport:
                        typeof msg.networkTransport === 'string'
                          ? msg.networkTransport
                          : d.networkTransport,
                    }
                  : d
              )
            );
            return;
          }

          if (type === 'sim:inventory') {
            const deviceId = String(msg.deviceId ?? '');
            const inventory = msg.inventory as AndroidSimInventory;
            setOnlineDevices((prev) =>
              prev.map((d) => (d.deviceId === deviceId ? { ...d, simInventory: inventory } : d))
            );
            const carrierSummary = inventory.slots
              .map((s) => `SIM ${s.slotIndex + 1}: ${s.carrierName}`)
              .join(' · ');
            const targetDev = authorizedRef.current.find((d) => d.deviceId === deviceId);
            if (targetDev && carrierSummary) {
              void upsertPairedDevice(user.uid, {
                deviceId: targetDev.deviceId,
                deviceName: targetDev.deviceName,
                manufacturer: targetDev.manufacturer,
                model: targetDev.model,
                androidVersion: targetDev.androidVersion,
                appVersion: targetDev.appVersion,
                lastKnownCarriers: carrierSummary,
              });
            }
            return;
          }

          if (type === 'call:state') {
            const call = msg.call as LiveCallState;
            if (!call?.callId) return;
            const matchedName = findContactName(call.callerNumber);
            const enriched: LiveCallState = {
              ...call,
              contactName: call.contactName ?? matchedName,
            };

            const isTerminal = ['DISCONNECTED', 'FAILED', 'REJECTED', 'MISSED'].includes(
              enriched.status
            );

            setActiveCalls((prev) => {
              if (isTerminal) {
                return prev.filter((c) => c.callId !== enriched.callId);
              }
              const exists = prev.some((c) => c.callId === enriched.callId);
              if (exists) {
                return prev.map((c) => (c.callId === enriched.callId ? enriched : c));
              }
              return [enriched, ...prev];
            });

            // Desktop notification for genuine incoming ringing call
            if (
              enriched.direction === 'INCOMING' &&
              enriched.status === 'RINGING' &&
              notificationsRef.current &&
              !notifiedCallIdsRef.current.has(enriched.callId) &&
              typeof Notification !== 'undefined' &&
              Notification.permission === 'granted'
            ) {
              notifiedCallIdsRef.current.add(enriched.callId);
              new Notification(`Incoming ${enriched.carrier} Call`, {
                body: `${enriched.contactName ? `${enriched.contactName} (${enriched.callerNumber})` : enriched.callerNumber} on ${enriched.simDisplayName}`,
              });
            }

            void syncCallEventToFirestore(user.uid, enriched, matchedName);
            return;
          }

          if (type === 'call:command_error' || type === 'gateway:error') {
            setLastError(String(msg.error ?? 'Gateway command failed.'));
          }
        };

        ws.onclose = () => {
          if (cancelled) return;
          setWsState('DISCONNECTED');
          setOnlineDevices([]);
          reconnectTimerRef.current = window.setTimeout(() => {
            void connect();
          }, 3000);
        };

        ws.onerror = () => {
          // Handled cleanly on close
        };
      } catch (err) {
        if (!cancelled) {
          setWsState('DISCONNECTED');
          setLastError(err instanceof Error ? err.message : 'Unable to connect to gateway.');
          reconnectTimerRef.current = window.setTimeout(() => {
            void connect();
          }, 5000);
        }
      }
    }

    void connect();

    return () => {
      cancelled = true;
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      if (socketRef.current) {
        socketRef.current.close();
        socketRef.current = null;
      }
    };
  }, [authReady, user, emailVerified, findContactName, onPairingSuccess]);

  const initiateCall = useCallback(
    (params: {
      deviceId: string;
      phoneNumber: string;
      subscriptionId?: number;
      slotIndex?: number;
      preferredCarrier?: CarrierType;
    }) => {
      const ws = socketRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN || wsState !== 'AUTHENTICATED') {
        setLastError('Gateway connection is offline. Wait for reconnection.');
        return false;
      }
      setLastError(null);
      const requestId = `req_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      ws.send(
        JSON.stringify({
          type: 'call:initiate',
          requestId,
          deviceId: params.deviceId,
          phoneNumber: params.phoneNumber,
          subscriptionId: params.subscriptionId ?? -1,
          slotIndex: params.slotIndex ?? -1,
          preferredCarrier: params.preferredCarrier ?? 'UNKNOWN',
        })
      );
      return true;
    },
    [wsState]
  );

  const sendCallAction = useCallback(
    (deviceId: string, callId: string, action: CallActionType) => {
      const ws = socketRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN || wsState !== 'AUTHENTICATED') {
        setLastError('Gateway connection is offline.');
        return;
      }
      setLastError(null);
      ws.send(
        JSON.stringify({
          type: 'call:action',
          deviceId,
          callId,
          action,
        })
      );
    },
    [wsState]
  );

  const refreshSimInventory = useCallback(
    (deviceId: string) => {
      const ws = socketRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN || wsState !== 'AUTHENTICATED') return;
      ws.send(JSON.stringify({ type: 'sim:refresh', deviceId }));
    },
    [wsState]
  );

  return {
    wsState,
    onlineDevices,
    activeCalls,
    lastError,
    clearError: () => setLastError(null),
    initiateCall,
    sendCallAction,
    refreshSimInventory,
  };
}

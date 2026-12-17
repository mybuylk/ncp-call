import { useEffect, useState } from 'react';
import {
  ExternalLink,
  Pause,
  Phone,
  PhoneForwarded,
  PhoneIncoming,
  PhoneOff,
  PhoneOutgoing,
  Play,
} from 'lucide-react';
import type { CallActionType, LiveCallState } from '../types/telephony';

interface ActiveCallBannerProps {
  call: LiveCallState;
  onAction: (deviceId: string, callId: string, action: CallActionType) => void;
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function ActiveCallBanner({ call, onAction }: ActiveCallBannerProps) {
  const [elapsedSeconds, setElapsedSeconds] = useState(call.durationSeconds);

  useEffect(() => {
    setElapsedSeconds(call.durationSeconds);
    if (call.status !== 'ACTIVE' || !call.connectedAtMs) return;

    const tick = () => {
      const diff = Math.max(0, Math.floor((Date.now() - call.connectedAtMs!) / 1000));
      setElapsedSeconds(diff);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [call.status, call.connectedAtMs, call.durationSeconds]);

  const isIncomingRinging = call.direction === 'INCOMING' && call.status === 'RINGING';
  const statusTone =
    call.status === 'ACTIVE'
      ? 'text-[#00D5C0]'
      : call.status === 'RINGING' || call.status === 'DIALING'
        ? 'text-[#2677FF]'
        : 'text-[#F5F7FA]/80';

  return (
    <div className="ncp-glass rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
      <div className="flex items-start sm:items-center gap-4 min-w-0">
        <div
          className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${
            isIncomingRinging
              ? 'bg-[#2677FF]/20 text-[#2677FF]'
              : call.status === 'ACTIVE'
                ? 'bg-[#00D5C0]/15 text-[#00D5C0]'
                : 'bg-white/5 text-[#F5F7FA]/80'
          }`}
        >
          {call.direction === 'INCOMING' ? (
            <PhoneIncoming className="w-6 h-6" />
          ) : (
            <PhoneOutgoing className="w-6 h-6" />
          )}
        </div>

        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#F5F7FA]/65">
            <span className={`font-semibold ${statusTone}`}>{call.status}</span>
            <span aria-hidden="true">·</span>
            <span>{call.direction === 'INCOMING' ? 'Incoming Cellular Call' : 'Outgoing Cellular Call'}</span>
            <span aria-hidden="true">·</span>
            <span>
              SIM {call.slotIndex >= 0 ? call.slotIndex + 1 : '?'} · {call.simDisplayName} ({call.carrier})
            </span>
          </div>

          <div className="flex flex-wrap items-baseline gap-3">
            <h3 className="text-xl font-semibold font-display text-[#F5F7FA] truncate">
              {call.contactName || call.callerNumber}
            </h3>
            {call.contactName && (
              <span className="font-mono-tabular text-sm text-[#F5F7FA]/65">
                {call.callerNumber}
              </span>
            )}
            {call.status === 'ACTIVE' && (
              <span className="font-mono-tabular text-sm font-medium text-[#00D5C0]">
                {formatDuration(elapsedSeconds)}
              </span>
            )}
          </div>

          {call.requiresSystemUi && (
            <p className="text-xs text-[#F5F7FA]/60">
              Android restricts remote call control unless NCP CALL is set as the default Phone app. Use the system call screen on your phone if remote buttons are unavailable.
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 shrink-0">
        {isIncomingRinging && (
          <>
            {call.canAnswerProgrammatically && (
              <button
                type="button"
                onClick={() => onAction(call.deviceId, call.callId, 'ANSWER')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#00D5C0] text-[#080D18] text-sm font-semibold hover:bg-[#00D5C0]/90 transition-colors whitespace-nowrap"
              >
                <Phone className="w-4 h-4" />
                Answer
              </button>
            )}
            {call.canRejectProgrammatically && (
              <button
                type="button"
                onClick={() => onAction(call.deviceId, call.callId, 'REJECT')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#FF4757] text-white text-sm font-semibold hover:bg-[#FF4757]/90 transition-colors whitespace-nowrap"
              >
                <PhoneOff className="w-4 h-4" />
                Reject
              </button>
            )}
          </>
        )}

        {call.status === 'ACTIVE' && (
          <button
            type="button"
            onClick={() => onAction(call.deviceId, call.callId, 'HOLD')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-white/10 text-[#F5F7FA] text-sm font-medium hover:bg-white/15 transition-colors whitespace-nowrap"
          >
            <Pause className="w-4 h-4" />
            Hold
          </button>
        )}

        {call.status === 'HOLDING' && (
          <button
            type="button"
            onClick={() => onAction(call.deviceId, call.callId, 'UNHOLD')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#2677FF] text-white text-sm font-medium hover:bg-[#2677FF]/90 transition-colors whitespace-nowrap"
          >
            <Play className="w-4 h-4" />
            Resume
          </button>
        )}

        {!isIncomingRinging && (
          <button
            type="button"
            onClick={() => onAction(call.deviceId, call.callId, 'HANGUP')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#FF4757] text-white text-sm font-semibold hover:bg-[#FF4757]/90 transition-colors whitespace-nowrap"
          >
            <PhoneOff className="w-4 h-4" />
            End Call
          </button>
        )}

        <button
          type="button"
          onClick={() => onAction(call.deviceId, call.callId, 'OPEN_SYSTEM_DIALER')}
          className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-white/15 text-[#F5F7FA]/85 text-sm font-medium hover:bg-white/5 transition-colors whitespace-nowrap"
          title="Open Android System Call Interface"
        >
          {isIncomingRinging ? <PhoneForwarded className="w-4 h-4" /> : <ExternalLink className="w-4 h-4" />}
          Open Phone UI
        </button>
      </div>
    </div>
  );
}

package com.ncpcall.companion.telephony

import android.os.Build
import android.telecom.Call
import android.telecom.InCallService
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * Official Android InCallService active when the user sets NCP CALL as the default Phone app.
 * Provides authentic call lifecycle events (DIALING, RINGING, ACTIVE, HOLDING, DISCONNECTED)
 * and direct call control (answer, reject, disconnect, hold, unhold).
 */
class NcpInCallService : InCallService() {

    private val callIds = ConcurrentHashMap<Call, String>()
    private val startedAtMap = ConcurrentHashMap<String, Long>()
    private val connectedAtMap = ConcurrentHashMap<String, Long>()
    private val callbacks = ConcurrentHashMap<Call, Call.Callback>()

    override fun onCreate() {
        super.onCreate()
        activeInstance = this
    }

    override fun onDestroy() {
        if (activeInstance === this) {
            activeInstance = null
        }
        for ((call, cb) in callbacks) {
            call.unregisterCallback(cb)
        }
        callbacks.clear()
        callIds.clear()
        super.onDestroy()
    }

    override fun onCallAdded(call: Call) {
        super.onCallAdded(call)
        val callId = "call_${UUID.randomUUID().toString().replace("-", "").take(16)}"
        callIds[call] = callId
        startedAtMap[callId] = System.currentTimeMillis()

        val callback = object : Call.Callback() {
            override fun onStateChanged(call: Call, state: Int) {
                emitState(call, state)
            }

            override fun onDetailsChanged(call: Call, details: Call.Details) {
                val currentState = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    details.state
                } else {
                    @Suppress("DEPRECATION")
                    call.state
                }
                emitState(call, currentState)
            }
        }

        callbacks[call] = callback
        call.registerCallback(callback)

        val initialState = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            call.details.state
        } else {
            @Suppress("DEPRECATION")
            call.state
        }
        emitState(call, initialState)
    }

    override fun onCallRemoved(call: Call) {
        super.onCallRemoved(call)
        val callId = callIds.remove(call)
        val cb = callbacks.remove(call)
        if (cb != null) {
            call.unregisterCallback(cb)
        }
        if (callId != null) {
            emitState(call, Call.STATE_DISCONNECTED, forceId = callId)
            startedAtMap.remove(callId)
            connectedAtMap.remove(callId)
        }
    }

    private fun emitState(call: Call, telecomState: Int, forceId: String? = null) {
        val callId = forceId ?: callIds[call] ?: return
        val details = call.details
        val number = details.handle?.schemeSpecificPart?.takeIf { it.isNotBlank() } ?: "Private/Unknown"

        val direction = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            if (details.callDirection == Call.Details.DIRECTION_INCOMING) "INCOMING" else "OUTGOING"
        } else {
            if (telecomState == Call.STATE_RINGING) "INCOMING" else "OUTGOING"
        }

        val slots = SimInventoryReader.readSlots(this)
        val matchedSlot = slots.firstOrNull { it.phoneAccountHandle == details.accountHandle }
            ?: slots.firstOrNull { it.isDefaultVoice }
            ?: slots.firstOrNull()

        val status = when (telecomState) {
            Call.STATE_DIALING, Call.STATE_CONNECTING -> "DIALING"
            Call.STATE_RINGING -> "RINGING"
            Call.STATE_ACTIVE -> {
                connectedAtMap.putIfAbsent(callId, System.currentTimeMillis())
                "ACTIVE"
            }
            Call.STATE_HOLDING -> "HOLDING"
            Call.STATE_DISCONNECTED -> {
                val code = details.disconnectCause?.code
                when (code) {
                    android.telecom.DisconnectCause.MISSED -> "MISSED"
                    android.telecom.DisconnectCause.REJECTED -> "REJECTED"
                    android.telecom.DisconnectCause.ERROR,
                    android.telecom.DisconnectCause.BUSY -> "FAILED"
                    else -> "DISCONNECTED"
                }
            }
            else -> "IDLE"
        }

        val startedAtMs = startedAtMap[callId] ?: System.currentTimeMillis()
        val connectedAtMs = connectedAtMap[callId]
        val isTerminal = status in setOf("DISCONNECTED", "FAILED", "REJECTED", "MISSED")
        val endedAtMs = if (isTerminal) System.currentTimeMillis() else null
        val durationSeconds = if (connectedAtMs != null) {
            val end = endedAtMs ?: System.currentTimeMillis()
            ((end - connectedAtMs) / 1000L).toInt().coerceAtLeast(0)
        } else {
            0
        }

        val disconnectReason = details.disconnectCause?.reason?.toString()?.take(120)

        CallController.onInCallStateUpdate(
            CallStateEvent(
                callId = callId,
                callerNumber = number,
                direction = direction,
                carrier = matchedSlot?.carrierType ?: "UNKNOWN",
                simDisplayName = matchedSlot?.carrierName ?: "Default SIM",
                slotIndex = matchedSlot?.slotIndex ?: -1,
                subscriptionId = matchedSlot?.subscriptionId ?: -1,
                status = status,
                startedAtMs = startedAtMs,
                connectedAtMs = connectedAtMs,
                endedAtMs = endedAtMs,
                durationSeconds = durationSeconds,
                disconnectReason = disconnectReason,
                canAnswerProgrammatically = status == "RINGING",
                canRejectProgrammatically = status == "RINGING",
                requiresSystemUi = false
            )
        )
    }

    fun performAction(callId: String, action: String): Boolean {
        val targetCall = callIds.entries.firstOrNull { it.value == callId }?.key ?: return false
        return when (action) {
            "ANSWER" -> {
                targetCall.answer(android.telecom.VideoProfile.STATE_AUDIO_ONLY)
                true
            }
            "REJECT" -> {
                targetCall.reject(false, null)
                true
            }
            "HANGUP" -> {
                targetCall.disconnect()
                true
            }
            "HOLD" -> {
                targetCall.hold()
                true
            }
            "UNHOLD" -> {
                targetCall.unhold()
                true
            }
            else -> false
        }
    }

    companion object {
        @Volatile
        var activeInstance: NcpInCallService? = null
            private set
    }
}

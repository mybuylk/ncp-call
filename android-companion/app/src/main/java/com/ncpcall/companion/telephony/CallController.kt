package com.ncpcall.companion.telephony

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.telecom.TelecomManager
import android.telephony.PhoneStateListener
import android.telephony.TelephonyCallback
import android.telephony.TelephonyManager
import org.json.JSONObject
import java.util.UUID

data class CallStateEvent(
    val callId: String,
    val callerNumber: String,
    val direction: String,
    val carrier: String,
    val simDisplayName: String,
    val slotIndex: Int,
    val subscriptionId: Int,
    val status: String,
    val startedAtMs: Long,
    val connectedAtMs: Long?,
    val endedAtMs: Long?,
    val durationSeconds: Int,
    val disconnectReason: String?,
    val canAnswerProgrammatically: Boolean,
    val canRejectProgrammatically: Boolean,
    val requiresSystemUi: Boolean
) {
    fun toJson(deviceId: String): JSONObject {
        return JSONObject().apply {
            put("callId", callId)
            put("deviceId", deviceId)
            put("callerNumber", callerNumber)
            put("direction", direction)
            put("carrier", carrier)
            put("simDisplayName", simDisplayName)
            put("slotIndex", slotIndex)
            put("subscriptionId", subscriptionId)
            put("status", status)
            put("startedAtMs", startedAtMs)
            put("connectedAtMs", connectedAtMs ?: JSONObject.NULL)
            put("endedAtMs", endedAtMs ?: JSONObject.NULL)
            put("durationSeconds", durationSeconds)
            put("disconnectReason", disconnectReason ?: JSONObject.NULL)
            put("canAnswerProgrammatically", canAnswerProgrammatically)
            put("canRejectProgrammatically", canRejectProgrammatically)
            put("requiresSystemUi", requiresSystemUi)
        }
    }
}

object CallController {

    private var stateSink: ((CallStateEvent) -> Unit)? = null
    private var fallbackCallId: String? = null
    private var fallbackStartedAtMs: Long = 0L
    private var fallbackConnectedAtMs: Long? = null
    private var fallbackDirection: String = "OUTGOING"
    private var fallbackNumber: String = "Unknown"
    private var fallbackSlot: ResolvedSimSlot? = null

    private var telephonyCallback: Any? = null
    @Suppress("DEPRECATION")
    private var legacyListener: PhoneStateListener? = null

    fun setStateSink(sink: ((CallStateEvent) -> Unit)?) {
        stateSink = sink
    }

    fun onInCallStateUpdate(event: CallStateEvent) {
        stateSink?.invoke(event)
    }

    @SuppressLint("MissingPermission")
    fun startFallbackTelephonyListener(context: Context) {
        if (!SimInventoryReader.hasPermission(context, Manifest.permission.READ_PHONE_STATE)) {
            return
        }
        val tm = context.getSystemService(TelephonyManager::class.java) ?: return

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            if (telephonyCallback != null) return
            val cb = object : TelephonyCallback(), TelephonyCallback.CallStateListener {
                override fun onCallStateChanged(state: Int) {
                    handleFallbackState(context, state, null)
                }
            }
            telephonyCallback = cb
            tm.registerTelephonyCallback(context.mainExecutor, cb)
        } else {
            if (legacyListener != null) return
            @Suppress("DEPRECATION")
            val listener = object : PhoneStateListener() {
                @Deprecated("Deprecated in API 31")
                override fun onCallStateChanged(state: Int, phoneNumber: String?) {
                    handleFallbackState(context, state, phoneNumber)
                }
            }
            legacyListener = listener
            @Suppress("DEPRECATION")
            tm.listen(listener, PhoneStateListener.LISTEN_CALL_STATE)
        }
    }

    fun stopFallbackTelephonyListener(context: Context) {
        val tm = context.getSystemService(TelephonyManager::class.java) ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val cb = telephonyCallback as? TelephonyCallback
            if (cb != null) {
                tm.unregisterTelephonyCallback(cb)
                telephonyCallback = null
            }
        } else {
            @Suppress("DEPRECATION")
            val listener = legacyListener
            if (listener != null) {
                @Suppress("DEPRECATION")
                tm.listen(listener, PhoneStateListener.LISTEN_NONE)
                legacyListener = null
            }
        }
    }

    private fun handleFallbackState(context: Context, state: Int, numberFromCallback: String?) {
        // If InCallService is running (Default Dialer), avoid duplicate emissions
        if (NcpInCallService.activeInstance != null) return

        val canAnswer = SimInventoryReader.hasPermission(context, Manifest.permission.ANSWER_PHONE_CALLS)
        val slots = SimInventoryReader.readSlots(context)
        val activeSlot = fallbackSlot ?: slots.firstOrNull { it.isDefaultVoice } ?: slots.firstOrNull()

        when (state) {
            TelephonyManager.CALL_STATE_RINGING -> {
                val id = "call_${UUID.randomUUID().toString().replace("-", "").take(16)}"
                fallbackCallId = id
                fallbackStartedAtMs = System.currentTimeMillis()
                fallbackConnectedAtMs = null
                fallbackDirection = "INCOMING"
                fallbackNumber = numberFromCallback?.takeIf { it.isNotBlank() } ?: "Incoming Call"

                stateSink?.invoke(
                    CallStateEvent(
                        callId = id,
                        callerNumber = fallbackNumber,
                        direction = "INCOMING",
                        carrier = activeSlot?.carrierType ?: "UNKNOWN",
                        simDisplayName = activeSlot?.carrierName ?: "Phone SIM",
                        slotIndex = activeSlot?.slotIndex ?: -1,
                        subscriptionId = activeSlot?.subscriptionId ?: -1,
                        status = "RINGING",
                        startedAtMs = fallbackStartedAtMs,
                        connectedAtMs = null,
                        endedAtMs = null,
                        durationSeconds = 0,
                        disconnectReason = null,
                        canAnswerProgrammatically = canAnswer,
                        canRejectProgrammatically = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && canAnswer,
                        requiresSystemUi = !canAnswer
                    )
                )
            }

            TelephonyManager.CALL_STATE_OFFHOOK -> {
                val id = fallbackCallId ?: "call_${UUID.randomUUID().toString().replace("-", "").take(16)}"
                if (fallbackCallId == null) {
                    fallbackCallId = id
                    fallbackStartedAtMs = System.currentTimeMillis()
                }
                val now = System.currentTimeMillis()
                if (fallbackConnectedAtMs == null) {
                    fallbackConnectedAtMs = now
                }
                val status = if (fallbackDirection == "INCOMING") "ACTIVE" else "DIALING"

                stateSink?.invoke(
                    CallStateEvent(
                        callId = id,
                        callerNumber = fallbackNumber,
                        direction = fallbackDirection,
                        carrier = activeSlot?.carrierType ?: "UNKNOWN",
                        simDisplayName = activeSlot?.carrierName ?: "Phone SIM",
                        slotIndex = activeSlot?.slotIndex ?: -1,
                        subscriptionId = activeSlot?.subscriptionId ?: -1,
                        status = status,
                        startedAtMs = fallbackStartedAtMs,
                        connectedAtMs = if (status == "ACTIVE") fallbackConnectedAtMs else null,
                        endedAtMs = null,
                        durationSeconds = 0,
                        disconnectReason = null,
                        canAnswerProgrammatically = false,
                        canRejectProgrammatically = false,
                        requiresSystemUi = true
                    )
                )
            }

            TelephonyManager.CALL_STATE_IDLE -> {
                val id = fallbackCallId ?: return
                val end = System.currentTimeMillis()
                val duration = fallbackConnectedAtMs?.let { ((end - it) / 1000L).toInt().coerceAtLeast(0) } ?: 0
                val finalStatus = if (fallbackDirection == "INCOMING" && fallbackConnectedAtMs == null) {
                    "MISSED"
                } else {
                    "DISCONNECTED"
                }

                stateSink?.invoke(
                    CallStateEvent(
                        callId = id,
                        callerNumber = fallbackNumber,
                        direction = fallbackDirection,
                        carrier = activeSlot?.carrierType ?: "UNKNOWN",
                        simDisplayName = activeSlot?.carrierName ?: "Phone SIM",
                        slotIndex = activeSlot?.slotIndex ?: -1,
                        subscriptionId = activeSlot?.subscriptionId ?: -1,
                        status = finalStatus,
                        startedAtMs = fallbackStartedAtMs,
                        connectedAtMs = fallbackConnectedAtMs,
                        endedAtMs = end,
                        durationSeconds = duration,
                        disconnectReason = null,
                        canAnswerProgrammatically = false,
                        canRejectProgrammatically = false,
                        requiresSystemUi = false
                    )
                )

                fallbackCallId = null
                fallbackConnectedAtMs = null
                fallbackSlot = null
            }
        }
    }

    @SuppressLint("MissingPermission")
    fun initiateRealCall(
        context: Context,
        phoneNumber: String,
        subscriptionId: Int,
        slotIndex: Int
    ): Result<Unit> {
        val cleaned = phoneNumber.replace(Regex("[^+0-9*#]"), "")
        if (!cleaned.matches(Regex("^\\+?[0-9*#]{3,20}$"))) {
            return Result.failure(IllegalArgumentException("Invalid phone number format."))
        }

        val slots = SimInventoryReader.readSlots(context)
        val selectedSlot = slots.firstOrNull { it.subscriptionId == subscriptionId }
            ?: slots.firstOrNull { it.slotIndex == slotIndex }
            ?: slots.firstOrNull { it.isDefaultVoice }
            ?: slots.firstOrNull()

        fallbackNumber = cleaned
        fallbackDirection = "OUTGOING"
        fallbackSlot = selectedSlot

        val uri = Uri.fromParts("tel", cleaned, null)
        val telecom = context.getSystemService(TelecomManager::class.java)

        if (SimInventoryReader.hasPermission(context, Manifest.permission.CALL_PHONE) && telecom != null) {
            val extras = Bundle()
            selectedSlot?.phoneAccountHandle?.let { handle ->
                extras.putParcelable(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, handle)
            }
            telecom.placeCall(uri, extras)
            return Result.success(Unit)
        }

        // Permission fallback: launch Android system dialer with prefilled number
        val dialIntent = Intent(Intent.ACTION_DIAL, uri).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(dialIntent)
        return Result.success(Unit)
    }

    @SuppressLint("MissingPermission")
    fun handleAction(context: Context, callId: String, action: String): Boolean {
        val inCall = NcpInCallService.activeInstance
        if (inCall != null && inCall.performAction(callId, action)) {
            return true
        }

        val telecom = context.getSystemService(TelecomManager::class.java)
        val hasAnswerPerm = SimInventoryReader.hasPermission(context, Manifest.permission.ANSWER_PHONE_CALLS)

        return when (action) {
            "ANSWER" -> {
                if (hasAnswerPerm && telecom != null) {
                    @Suppress("DEPRECATION")
                    telecom.acceptRingingCall()
                    true
                } else {
                    openSystemCallUi(context, telecom)
                    false
                }
            }
            "REJECT", "HANGUP" -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && hasAnswerPerm && telecom != null) {
                    @Suppress("DEPRECATION")
                    telecom.endCall()
                } else {
                    openSystemCallUi(context, telecom)
                    false
                }
            }
            "OPEN_SYSTEM_DIALER" -> {
                openSystemCallUi(context, telecom)
                true
            }
            else -> false
        }
    }

    @SuppressLint("MissingPermission")
    private fun openSystemCallUi(context: Context, telecom: TelecomManager?) {
        try {
            if (telecom != null && SimInventoryReader.hasPermission(context, Manifest.permission.READ_PHONE_STATE)) {
                telecom.showInCallScreen(false)
                return
            }
        } catch (_: Exception) {
            // Fallback to dialer intent
        }
        val intent = Intent(Intent.ACTION_DIAL).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
    }
}

package com.ncpcall.companion.telephony

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.telecom.PhoneAccount
import android.telecom.PhoneAccountHandle
import android.telecom.TelecomManager
import android.telephony.SubscriptionInfo
import android.telephony.SubscriptionManager
import android.telephony.TelephonyManager
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject

data class ResolvedSimSlot(
    val subscriptionId: Int,
    val slotIndex: Int,
    val displayName: String,
    val carrierName: String,
    val carrierType: String,
    val phoneNumber: String?,
    val countryIso: String?,
    val isDefaultVoice: Boolean,
    val phoneAccountHandle: PhoneAccountHandle?,
    val phoneAccountId: String?
)

object SimInventoryReader {

    fun hasPermission(context: Context, permission: String): Boolean {
        return ContextCompat.checkSelfPermission(context, permission) ==
            PackageManager.PERMISSION_GRANTED
    }

    fun isDefaultDialer(context: Context): Boolean {
        val telecom = context.getSystemService(TelecomManager::class.java) ?: return false
        return telecom.defaultDialerPackage == context.packageName
    }

    fun classifyCarrier(carrierName: String, displayName: String): String {
        val combined = "$carrierName $displayName".lowercase()
        return when {
            combined.contains("dialog") -> "DIALOG"
            combined.contains("mobitel") || combined.contains("slt") -> "MOBITEL"
            combined.isBlank() -> "UNKNOWN"
            else -> "OTHER"
        }
    }

    @SuppressLint("MissingPermission")
    fun readSlots(context: Context): List<ResolvedSimSlot> {
        if (!hasPermission(context, Manifest.permission.READ_PHONE_STATE)) {
            return emptyList()
        }

        val subManager = context.getSystemService(SubscriptionManager::class.java) ?: return emptyList()
        val telecomManager = context.getSystemService(TelecomManager::class.java)
        val telephonyManager = context.getSystemService(TelephonyManager::class.java)

        val activeSubs: List<SubscriptionInfo> = try {
            subManager.activeSubscriptionInfoList ?: emptyList()
        } catch (_: SecurityException) {
            emptyList()
        }

        val defaultVoiceSubId = SubscriptionManager.getDefaultVoiceSubscriptionId()
        val callCapableAccounts: List<PhoneAccountHandle> = try {
            if (hasPermission(context, Manifest.permission.READ_PHONE_STATE) && telecomManager != null) {
                telecomManager.callCapablePhoneAccounts
            } else {
                emptyList()
            }
        } catch (_: SecurityException) {
            emptyList()
        }

        return activeSubs.sortedBy { it.simSlotIndex }.map { sub ->
            val carrier = sub.carrierName?.toString()?.trim().orEmpty().ifEmpty { "Unknown Carrier" }
            val display = sub.displayName?.toString()?.trim().orEmpty().ifEmpty { carrier }
            val carrierType = classifyCarrier(carrier, display)

            val phoneNumber: String? = readPhoneNumberSafe(context, subManager, sub)
            val matchedHandle = matchPhoneAccountHandle(
                sub = sub,
                handles = callCapableAccounts,
                telecomManager = telecomManager,
                telephonyManager = telephonyManager
            )

            ResolvedSimSlot(
                subscriptionId = sub.subscriptionId,
                slotIndex = sub.simSlotIndex,
                displayName = display,
                carrierName = carrier,
                carrierType = carrierType,
                phoneNumber = phoneNumber,
                countryIso = sub.countryIso,
                isDefaultVoice = sub.subscriptionId == defaultVoiceSubId,
                phoneAccountHandle = matchedHandle,
                phoneAccountId = matchedHandle?.id
            )
        }
    }

    @SuppressLint("MissingPermission")
    private fun readPhoneNumberSafe(
        context: Context,
        subManager: SubscriptionManager,
        sub: SubscriptionInfo
    ): String? {
        val canReadNumbers = hasPermission(context, Manifest.permission.READ_PHONE_NUMBERS) ||
            hasPermission(context, Manifest.permission.READ_PHONE_STATE)
        if (!canReadNumbers) return null

        return try {
            val num = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                subManager.getPhoneNumber(sub.subscriptionId)
            } else {
                @Suppress("DEPRECATION")
                sub.number
            }
            num?.trim()?.takeIf { it.isNotEmpty() }
        } catch (_: SecurityException) {
            null
        }
    }

    @SuppressLint("MissingPermission")
    private fun matchPhoneAccountHandle(
        sub: SubscriptionInfo,
        handles: List<PhoneAccountHandle>,
        telecomManager: TelecomManager?,
        telephonyManager: TelephonyManager?
    ): PhoneAccountHandle? {
        if (handles.isEmpty() || telecomManager == null) return null

        // API 30+: Official TelephonyManager.getSubscriptionId(PhoneAccountHandle)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && telephonyManager != null) {
            for (handle in handles) {
                try {
                    val subId = telephonyManager.getSubscriptionId(handle)
                    if (subId == sub.subscriptionId) {
                        return handle
                    }
                } catch (_: SecurityException) {
                    // Fallback below
                }
            }
        }

        // Fallback matching via PhoneAccount label or handle ID
        for (handle in handles) {
            val account: PhoneAccount? = try {
                telecomManager.getPhoneAccount(handle)
            } catch (_: SecurityException) {
                null
            }
            val label = account?.label?.toString().orEmpty()
            if (handle.id.contains(sub.subscriptionId.toString()) ||
                (!sub.iccId.isNullOrBlank() && handle.id.contains(sub.iccId)) ||
                (label.isNotBlank() && label.equals(sub.displayName?.toString(), ignoreCase = true))
            ) {
                return handle
            }
        }
        return null
    }

    fun buildInventoryJson(context: Context, deviceId: String): JSONObject {
        val slots = readSlots(context)
        val hasReadPhoneState = hasPermission(context, Manifest.permission.READ_PHONE_STATE)
        val hasCallPhone = hasPermission(context, Manifest.permission.CALL_PHONE)
        val hasReadPhoneNumbers = hasPermission(context, Manifest.permission.READ_PHONE_NUMBERS)
        val hasReadCallLog = hasPermission(context, Manifest.permission.READ_CALL_LOG)
        val hasAnswerCalls = hasPermission(context, Manifest.permission.ANSWER_PHONE_CALLS)
        val hasPostNotif = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            hasPermission(context, Manifest.permission.POST_NOTIFICATIONS)
        } else {
            true
        }
        val defaultDialer = isDefaultDialer(context)

        val supportsDualSimSelection = hasCallPhone && slots.any { it.phoneAccountHandle != null }
        val limitationNote: String? = when {
            !hasReadPhoneState -> "READ_PHONE_STATE permission is required on Android to detect SIM subscriptions."
            !hasCallPhone -> "CALL_PHONE permission is not granted. Outgoing calls will open the Android system dialer (ACTION_DIAL)."
            slots.isNotEmpty() && slots.none { it.phoneAccountHandle != null } ->
                "This device did not expose per-SIM PhoneAccountHandles. Calls will use the Android system SIM selection prompt."
            else -> null
        }

        val slotsJson = JSONArray()
        for (slot in slots) {
            slotsJson.put(
                JSONObject().apply {
                    put("subscriptionId", slot.subscriptionId)
                    put("slotIndex", slot.slotIndex)
                    put("displayName", slot.displayName)
                    put("carrierName", slot.carrierName)
                    put("carrierType", slot.carrierType)
                    put("phoneNumber", slot.phoneNumber ?: JSONObject.NULL)
                    put("countryIso", slot.countryIso ?: JSONObject.NULL)
                    put("isDefaultVoice", slot.isDefaultVoice)
                    put("phoneAccountId", slot.phoneAccountId ?: JSONObject.NULL)
                    put("canSelectProgrammatically", hasCallPhone && slot.phoneAccountHandle != null)
                    put("networkSignalLevel", JSONObject.NULL)
                }
            )
        }

        val permissionsJson = JSONObject().apply {
            put("callPhone", hasCallPhone)
            put("readPhoneState", hasReadPhoneState)
            put("readPhoneNumbers", hasReadPhoneNumbers)
            put("readCallLog", hasReadCallLog)
            put("answerPhoneCalls", hasAnswerCalls)
            put("postNotifications", hasPostNotif)
            put("isDefaultDialer", defaultDialer)
        }

        val defaultVoiceSubId = SubscriptionManager.getDefaultVoiceSubscriptionId()
        return JSONObject().apply {
            put("deviceId", deviceId)
            put("slots", slotsJson)
            put("defaultVoiceSubscriptionId", defaultVoiceSubId)
            put("supportsDualSimSelection", supportsDualSimSelection)
            put("limitationNote", limitationNote ?: JSONObject.NULL)
            put("permissions", permissionsJson)
            put("updatedAtMs", System.currentTimeMillis())
        }
    }
}

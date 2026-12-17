package com.ncpcall.companion.data

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import java.util.UUID

data class PairedGatewayConfig(
    val deviceToken: String,
    val serverUrl: String,
    val wsUrl: String,
    val uid: String,
    val deviceId: String
)

class SecureCredentialStore(context: Context) {

    private val prefs: SharedPreferences by lazy {
        val masterKey = MasterKey.Builder(context.applicationContext)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()

        EncryptedSharedPreferences.create(
            context.applicationContext,
            "ncp_call_secure_prefs",
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        )
    }

    fun getOrCreateDeviceId(): String {
        val existing = prefs.getString(KEY_DEVICE_ID, null)
        if (!existing.isNullOrBlank()) return existing
        val generated = "android_${UUID.randomUUID().toString().replace("-", "").take(16)}"
        prefs.edit().putString(KEY_DEVICE_ID, generated).apply()
        return generated
    }

    fun savePairing(config: PairedGatewayConfig) {
        prefs.edit()
            .putString(KEY_DEVICE_TOKEN, config.deviceToken)
            .putString(KEY_SERVER_URL, config.serverUrl)
            .putString(KEY_WS_URL, config.wsUrl)
            .putString(KEY_UID, config.uid)
            .putString(KEY_DEVICE_ID, config.deviceId)
            .apply()
    }

    fun loadPairing(): PairedGatewayConfig? {
        val token = prefs.getString(KEY_DEVICE_TOKEN, null) ?: return null
        val serverUrl = prefs.getString(KEY_SERVER_URL, null) ?: return null
        val wsUrl = prefs.getString(KEY_WS_URL, null) ?: return null
        val uid = prefs.getString(KEY_UID, null) ?: return null
        val deviceId = prefs.getString(KEY_DEVICE_ID, null) ?: return null
        return PairedGatewayConfig(token, serverUrl, wsUrl, uid, deviceId)
    }

    fun clearPairing() {
        prefs.edit()
            .remove(KEY_DEVICE_TOKEN)
            .remove(KEY_SERVER_URL)
            .remove(KEY_WS_URL)
            .remove(KEY_UID)
            .apply()
    }

    companion object {
        private const val KEY_DEVICE_TOKEN = "device_token"
        private const val KEY_SERVER_URL = "server_url"
        private const val KEY_WS_URL = "ws_url"
        private const val KEY_UID = "uid"
        private const val KEY_DEVICE_ID = "device_id"
    }
}

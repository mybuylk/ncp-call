package com.ncpcall.companion.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import com.ncpcall.companion.MainActivity
import com.ncpcall.companion.data.PairedGatewayConfig
import com.ncpcall.companion.data.SecureCredentialStore
import com.ncpcall.companion.telephony.CallController
import com.ncpcall.companion.telephony.SimInventoryReader
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.util.concurrent.TimeUnit

class NcpGatewayService : Service() {

    private lateinit var store: SecureCredentialStore
    private val handler = Handler(Looper.getMainLooper())
    private val client = OkHttpClient.Builder()
        .pingInterval(20, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .build()

    private var webSocket: WebSocket? = null
    private var shouldReconnect = true
    private var reconnectDelayMs = 2000L

    private val heartbeatRunnable = object : Runnable {
        override fun run() {
            sendHeartbeat()
            handler.postDelayed(this, 30_000L)
        }
    }

    override fun onCreate() {
        super.onCreate()
        store = SecureCredentialStore(this)
        ensureNotificationChannel()
        startForeground(NOTIFICATION_ID, buildNotification("Connecting to NCP CALL gateway..."))

        CallController.setStateSink { event ->
            val config = store.loadPairing() ?: return@setStateSink
            val payload = JSONObject().apply {
                put("type", "call:state")
                put("call", event.toJson(config.deviceId))
            }
            webSocket?.send(payload.toString())
        }
        CallController.startFallbackTelephonyListener(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            shouldReconnect = false
            webSocket?.close(1000, "Stopped by user")
            stopSelf()
            return START_NOT_STICKY
        }
        shouldReconnect = true
        connectWebSocket()
        return START_STICKY
    }

    override fun onDestroy() {
        shouldReconnect = false
        handler.removeCallbacksAndMessages(null)
        CallController.setStateSink(null)
        CallController.stopFallbackTelephonyListener(this)
        webSocket?.close(1000, "Service destroyed")
        webSocket = null
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun connectWebSocket() {
        val config: PairedGatewayConfig = store.loadPairing() ?: run {
            updateNotification("Waiting for QR pairing...")
            return
        }

        webSocket?.cancel()
        val request = Request.Builder().url(config.wsUrl).build()

        webSocket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, response: Response) {
                reconnectDelayMs = 2000L
                val deviceInfo = JSONObject().apply {
                    put("deviceName", "${Build.MANUFACTURER} ${Build.MODEL}".trim())
                    put("manufacturer", Build.MANUFACTURER)
                    put("model", Build.MODEL)
                    put("androidVersion", Build.VERSION.RELEASE ?: "Unknown")
                    put("appVersion", "1.0.0")
                    put("batteryPercent", readBatteryPercent())
                    put("networkTransport", "TLS")
                }
                val authMsg = JSONObject().apply {
                    put("type", "auth:android")
                    put("deviceToken", config.deviceToken)
                    put("deviceInfo", deviceInfo)
                }
                ws.send(authMsg.toString())
            }

            override fun onMessage(ws: WebSocket, text: String) {
                val msg = try {
                    JSONObject(text)
                } catch (_: Exception) {
                    return
                }
                when (msg.optString("type")) {
                    "auth:ack" -> {
                        updateNotification("Connected · Dialog/Mobitel gateway ready")
                        sendSimInventory(ws, config.deviceId)
                        handler.removeCallbacks(heartbeatRunnable)
                        handler.postDelayed(heartbeatRunnable, 30_000L)
                    }
                    "sim:refresh" -> {
                        sendSimInventory(ws, config.deviceId)
                    }
                    "call:initiate" -> {
                        val requestId = msg.optString("requestId")
                        val phoneNumber = msg.optString("phoneNumber")
                        val subscriptionId = msg.optInt("subscriptionId", -1)
                        val slotIndex = msg.optInt("slotIndex", -1)
                        val result = CallController.initiateRealCall(
                            context = this@NcpGatewayService,
                            phoneNumber = phoneNumber,
                            subscriptionId = subscriptionId,
                            slotIndex = slotIndex
                        )
                        if (result.isFailure) {
                            val err = JSONObject().apply {
                                put("type", "call:command_error")
                                put("requestId", requestId)
                                put("error", result.exceptionOrNull()?.message ?: "Call initiation failed")
                            }
                            ws.send(err.toString())
                        }
                    }
                    "call:action" -> {
                        val callId = msg.optString("callId")
                        val action = msg.optString("action")
                        CallController.handleAction(this@NcpGatewayService, callId, action)
                    }
                }
            }

            override fun onClosed(ws: WebSocket, code: Int, reason: String) {
                handler.removeCallbacks(heartbeatRunnable)
                if (code == 4003) {
                    // Device revoked by owner on PC
                    store.clearPairing()
                    shouldReconnect = false
                    updateNotification("Access revoked by owner")
                    return
                }
                scheduleReconnect()
            }

            override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) {
                handler.removeCallbacks(heartbeatRunnable)
                updateNotification("Offline · Reconnecting to NCP CALL...")
                scheduleReconnect()
            }
        })
    }

    private fun scheduleReconnect() {
        if (!shouldReconnect) return
        handler.postDelayed({ connectWebSocket() }, reconnectDelayMs)
        reconnectDelayMs = (reconnectDelayMs * 2).coerceAtMost(30_000L)
    }

    private fun sendSimInventory(ws: WebSocket, deviceId: String) {
        val inventory = SimInventoryReader.buildInventoryJson(this, deviceId)
        val payload = JSONObject().apply {
            put("type", "sim:inventory")
            put("inventory", inventory)
        }
        ws.send(payload.toString())
    }

    private fun sendHeartbeat() {
        val ws = webSocket ?: return
        val msg = JSONObject().apply {
            put("type", "device:heartbeat")
            put("batteryPercent", readBatteryPercent())
            put("networkTransport", "TLS")
        }
        ws.send(msg.toString())
    }

    private fun readBatteryPercent(): Int {
        val bm = getSystemService(BatteryManager::class.java) ?: return -1
        return bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
    }

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "NCP CALL Gateway",
                NotificationManager.IMPORTANCE_LOW
            )
            val nm = getSystemService(NotificationManager::class.java)
            nm?.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(text: String): Notification {
        val intent = Intent(this, MainActivity::class.java)
        val pendingIntent = PendingIntent.getActivity(
            this,
            0,
            intent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("NCP CALL Cellular Gateway")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.sym_action_call)
            .setContentIntent(pendingIntent)
            .setOngoing(true)
            .build()
    }

    private fun updateNotification(text: String) {
        val nm = getSystemService(NotificationManager::class.java)
        nm?.notify(NOTIFICATION_ID, buildNotification(text))
    }

    companion object {
        private const val CHANNEL_ID = "ncp_call_gateway_channel"
        private const val NOTIFICATION_ID = 1001
        const val ACTION_START = "com.ncpcall.companion.START"
        const val ACTION_STOP = "com.ncpcall.companion.STOP"

        fun start(context: Context) {
            val intent = Intent(context, NcpGatewayService::class.java).apply { action = ACTION_START }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }
    }
}

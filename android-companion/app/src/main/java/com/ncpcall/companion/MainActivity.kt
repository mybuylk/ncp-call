package com.ncpcall.companion

import android.Manifest
import android.app.role.RoleManager
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.telecom.TelecomManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import com.ncpcall.companion.data.PairedGatewayConfig
import com.ncpcall.companion.data.SecureCredentialStore
import com.ncpcall.companion.service.NcpGatewayService
import com.ncpcall.companion.telephony.ResolvedSimSlot
import com.ncpcall.companion.telephony.SimInventoryReader
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import kotlin.concurrent.thread

class MainActivity : ComponentActivity() {

    private lateinit var store: SecureCredentialStore
    private val httpClient = OkHttpClient()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = SecureCredentialStore(this)

        setContent {
            NcpCompanionScreen()
        }
    }

    @Composable
    private fun NcpCompanionScreen() {
        var pairedConfig by remember { mutableStateOf(store.loadPairing()) }
        var simSlots by remember { mutableStateOf<List<ResolvedSimSlot>>(emptyList()) }
        var isDefaultDialer by remember { mutableStateOf(SimInventoryReader.isDefaultDialer(this)) }
        var serverUrlInput by remember { mutableStateOf("") }
        var pairingCodeInput by remember { mutableStateOf("") }
        var statusMessage by remember { mutableStateOf<String?>(null) }

        fun refreshDeviceState() {
            simSlots = SimInventoryReader.readSlots(this)
            isDefaultDialer = SimInventoryReader.isDefaultDialer(this)
            pairedConfig = store.loadPairing()
        }

        val permissionLauncher = rememberLauncherForActivityResult(
            ActivityResultContracts.RequestMultiplePermissions()
        ) {
            refreshDeviceState()
            if (store.loadPairing() != null) {
                NcpGatewayService.start(this)
            }
        }

        val roleLauncher = rememberLauncherForActivityResult(
            ActivityResultContracts.StartActivityForResult()
        ) {
            refreshDeviceState()
        }

        val qrLauncher = rememberLauncherForActivityResult(ScanContract()) { result ->
            val contents = result.contents ?: return@rememberLauncherForActivityResult
            try {
                val json = JSONObject(contents)
                val serverUrl = json.getString("serverUrl")
                val pairingToken = json.getString("pairingToken")
                exchangePairing(
                    serverUrl = serverUrl,
                    pairingToken = pairingToken,
                    pairingCode = null,
                    onSuccess = {
                        refreshDeviceState()
                        NcpGatewayService.start(this)
                        statusMessage = "Paired and connected to NCP CALL."
                    },
                    onError = { err -> statusMessage = err }
                )
            } catch (e: Exception) {
                statusMessage = "Invalid QR payload: ${e.message}"
            }
        }

        LaunchedEffect(Unit) {
            val perms = mutableListOf(
                Manifest.permission.CALL_PHONE,
                Manifest.permission.READ_PHONE_STATE,
                Manifest.permission.READ_PHONE_NUMBERS,
                Manifest.permission.READ_CALL_LOG,
                Manifest.permission.ANSWER_PHONE_CALLS,
                Manifest.permission.CAMERA
            )
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                perms.add(Manifest.permission.POST_NOTIFICATIONS)
            }
            permissionLauncher.launch(perms.toTypedArray())
        }

        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(Color(0xFF080D18))
                .padding(20.dp)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            Text(
                text = "NCP CALL Gateway",
                style = MaterialTheme.typography.headlineSmall,
                color = Color(0xFFF5F7FA)
            )

            Text(
                text = if (pairedConfig != null) {
                    "Paired to ${pairedConfig!!.serverUrl}"
                } else {
                    "Not paired. Scan the QR code from your PC browser."
                },
                color = Color(0xFF00D5C0)
            )

            statusMessage?.let {
                Text(text = it, color = Color(0xFFF5F7FA))
            }

            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Button(onClick = {
                    val options = ScanOptions().apply {
                        setPrompt("Scan NCP CALL Pairing QR")
                        setBeepEnabled(false)
                        setOrientationLocked(true)
                    }
                    qrLauncher.launch(options)
                }) {
                    Text("Scan Pairing QR")
                }

                OutlinedButton(onClick = {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        val rm = getSystemService(RoleManager::class.java)
                        if (rm != null && rm.isRoleAvailable(RoleManager.ROLE_DIALER)) {
                            roleLauncher.launch(rm.createRequestRoleIntent(RoleManager.ROLE_DIALER))
                        }
                    } else {
                        val intent = Intent(TelecomManager.ACTION_CHANGE_DEFAULT_DIALER).apply {
                            putExtra(TelecomManager.EXTRA_CHANGE_DEFAULT_DIALER_PACKAGE_NAME, packageName)
                        }
                        roleLauncher.launch(intent)
                    }
                }) {
                    Text(if (isDefaultDialer) "Default Dialer Active" else "Set Default Dialer")
                }
            }

            if (pairedConfig == null) {
                OutlinedTextField(
                    value = serverUrlInput,
                    onValueChange = { serverUrlInput = it },
                    label = { Text("Server URL (https://...)") },
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = pairingCodeInput,
                    onValueChange = { pairingCodeInput = it },
                    label = { Text("6-Digit Pairing Code") },
                    modifier = Modifier.fillMaxWidth()
                )
                Button(onClick = {
                    exchangePairing(
                        serverUrl = serverUrlInput.trim(),
                        pairingToken = null,
                        pairingCode = pairingCodeInput.trim(),
                        onSuccess = {
                            refreshDeviceState()
                            NcpGatewayService.start(this@MainActivity)
                            statusMessage = "Paired via code and connected."
                        },
                        onError = { err -> statusMessage = err }
                    )
                }) {
                    Text("Pair with Code")
                }
            } else {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Button(onClick = {
                        NcpGatewayService.start(this@MainActivity)
                        refreshDeviceState()
                        statusMessage = "Gateway service started."
                    }) {
                        Text("Reconnect Gateway")
                    }
                    OutlinedButton(onClick = {
                        stopService(Intent(this@MainActivity, NcpGatewayService::class.java))
                        store.clearPairing()
                        refreshDeviceState()
                        statusMessage = "Unpaired locally."
                    }) {
                        Text("Unpair Device")
                    }
                }
            }

            HorizontalDivider(color = Color(0x22FFFFFF))

            Text(
                text = "Detected Physical SIM Slots (${simSlots.size})",
                style = MaterialTheme.typography.titleMedium,
                color = Color(0xFFF5F7FA)
            )
            simSlots.forEach { slot ->
                Card(
                    colors = CardDefaults.cardColors(containerColor = Color(0xFF101827)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(14.dp)) {
                        Text(
                            text = "SIM ${slot.slotIndex + 1}: ${slot.carrierName} (${slot.carrierType})",
                            color = Color(0xFF00D5C0)
                        )
                        Text(
                            text = "Sub ID: ${slot.subscriptionId} · Number: ${slot.phoneNumber ?: "Hidden"}",
                            color = Color(0xFFF5F7FA)
                        )
                    }
                }
            }
        }
    }

    private fun exchangePairing(
        serverUrl: String,
        pairingToken: String?,
        pairingCode: String?,
        onSuccess: () -> Unit,
        onError: (String) -> Unit
    ) {
        thread {
            try {
                val deviceId = store.getOrCreateDeviceId()
                val bodyJson = JSONObject().apply {
                    if (!pairingToken.isNullOrBlank()) put("pairingToken", pairingToken)
                    if (!pairingCode.isNullOrBlank()) put("pairingCode", pairingCode)
                    put("deviceId", deviceId)
                    put("deviceName", "${Build.MANUFACTURER} ${Build.MODEL}".trim())
                    put("manufacturer", Build.MANUFACTURER)
                    put("model", Build.MODEL)
                    put("androidVersion", Build.VERSION.RELEASE ?: "Unknown")
                    put("appVersion", "1.0.0")
                }

                val endpoint = "${serverUrl.trimEnd('/')}/api/pairing/exchange"
                val req = Request.Builder()
                    .url(endpoint)
                    .post(bodyJson.toString().toRequestBody("application/json".toMediaType()))
                    .build()

                httpClient.newCall(req).execute().use { resp ->
                    val raw = resp.body?.string().orEmpty()
                    if (!resp.isSuccessful) {
                        val msg = try {
                            JSONObject(raw).optString("error", "HTTP ${resp.code}")
                        } catch (_: Exception) {
                            "HTTP ${resp.code}"
                        }
                        runOnUiThread { onError("Pairing failed: $msg") }
                        return@thread
                    }

                    val json = JSONObject(raw)
                    store.savePairing(
                        PairedGatewayConfig(
                            deviceToken = json.getString("deviceToken"),
                            serverUrl = json.getString("serverUrl"),
                            wsUrl = json.getString("wsUrl"),
                            uid = json.getString("uid"),
                            deviceId = json.getString("deviceId")
                        )
                    )
                    runOnUiThread { onSuccess() }
                }
            } catch (e: Exception) {
                runOnUiThread { onError("Network error: ${e.message}") }
            }
        }
    }
}

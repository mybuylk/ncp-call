# NCP CALL — Real SIM Cellular Calling Platform

NCP CALL bridges a desktop-first React web application with a native Kotlin Android companion app through an authenticated Node.js + WebSocket gateway and Firebase Authentication / Cloud Firestore. Calls originate directly from the physical Dialog and Mobitel SIM cards installed in your Android phone.

---

## 1. System Architecture

1. **Web Application (`/src`)**: React + TypeScript + Tailwind CSS interface for dialing, Dialog/Mobitel SIM selection, contacts, real call history, device QR pairing, and live incoming/active call controls.
2. **Backend Gateway (`/server.ts`)**: Express + WebSocket (`ws`) server on port 3000. Verifies Firebase ID tokens via `firebase-admin/auth`, issues short-lived single-use QR pairing tokens (120s TTL), signs HMAC-SHA256 Android device tokens, enforces rate limiting and device revocation, and relays real-time SIM inventory and call-state events between your browser and paired Android phone.
3. **Android Companion (`/android-companion`)**: Native Kotlin app using `SubscriptionManager`, `TelecomManager`, `InCallService`, `TelephonyCallback`, `EncryptedSharedPreferences`, and a `connectedDevice` foreground service (`OkHttp` TLS WebSocket).

---

## 2. Firebase Configuration

1. `firebase-applet-config.json` contains the provisioned Firebase web configuration (`projectId`, `firestoreDatabaseId`, `apiKey`, `authDomain`).
2. `firestore.rules` enforces strict per-user isolation under `/users/{userId}/...`, verified email checks (`email_verified == true`), terminal-state locking on `callHistory`, non-reversible device revocation, and strict schema/size limits.
3. Google Sign-In is enabled via Firebase Authentication (`signInWithPopup`).

---

## 3. Android Permissions & OS Restrictions

The companion app declares and requests:
- `CALL_PHONE`: Required for `TelecomManager.placeCall(...)` to initiate cellular calls without user tap. Without it, the app falls back to `ACTION_DIAL`.
- `READ_PHONE_STATE` & `READ_PHONE_NUMBERS`: Required by `SubscriptionManager.activeSubscriptionInfoList` and `TelecomManager.callCapablePhoneAccounts` to read actual Dialog and Mobitel SIM slots.
- `READ_CALL_LOG`: Required on Android 9+ to read incoming caller phone numbers in `PhoneStateListener` / `TelephonyCallback` when not acting as the Default Dialer.
- `ANSWER_PHONE_CALLS`: Allows `TelecomManager.acceptRingingCall()` and `endCall()` on Android 8–15 when supported by the OEM.
- `POST_NOTIFICATIONS` & `FOREGROUND_SERVICE_CONNECTED_DEVICE`: Keeps the WebSocket bridge active reliably in the background.

### Default Phone App Role (`InCallService`)
Android restricts full remote call lifecycle states (`DIALING`, `RINGING`, `ACTIVE`, `HOLDING`, `DISCONNECTED`) and reliable remote `Answer` / `Reject` / `Hold` controls to the **Default Phone App** (`RoleManager.ROLE_DIALER`).
- Tap **Set Default Dialer** inside the Android companion app for full two-way call state sync and remote Answer/Reject/Hold.
- If you prefer to keep your OEM dialer as default, NCP CALL still initiates outgoing dual-SIM calls via `TelecomManager.placeCall` and notifies your PC on incoming calls, displaying an **Open Phone UI** button when Android restricts background answering.

---

## 4. Building the Android APK (Cloud Builder — No Android Studio Required)

NCP CALL includes an integrated **Android APK Builder** backed by `.github/workflows/android-build.yml`:

1. Push this repository to GitHub.
2. Generate an Android release keystore and base64-encode it:
   ```bash
   keytool -genkeypair -v -keystore ncp-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias ncpcall
   base64 -w 0 ncp-release.jks
   ```
3. In your GitHub repository **Settings -> Secrets and variables -> Actions**, add:
   - `ANDROID_KEYSTORE_BASE64`
   - `ANDROID_KEYSTORE_PASSWORD`
   - `ANDROID_KEY_ALIAS`
   - `ANDROID_KEY_PASSWORD`
4. In your NCP CALL server Secrets / environment variables, configure:
   - `GITHUB_TOKEN` (Personal Access Token with Actions Read/Write and Contents Read)
   - `GITHUB_REPOSITORY` (`owner/repo`)
   - `GITHUB_BRANCH` (optional, default `main`)
5. Open **APK Builder** inside NCP CALL, click **Build Android APK**, monitor live GitHub Actions steps and logs, and click **Download Signed APK** once `apksigner` and package ID (`com.ncpcall.companion`) verification pass.

### Local Android Studio Alternative (Optional)
1. Open `/android-companion` in **Android Studio** (Jellyfish or newer, JDK 17, Android SDK 34).
2. Build via **Build -> Build Bundle(s) / APK(s) -> Build APK(s)** and install on Android 8.0+ (API 26+).
3. On first launch, grant the requested telephony/camera/notification permissions, optionally tap **Set Default Dialer**, and disable battery optimization for **NCP CALL Gateway** so the background WebSocket stays connected when the screen is off.

---

## 5. PC Browser Setup & Secure QR Pairing

1. Open the NCP CALL web application in Chrome, Edge, or Firefox on your PC and sign in with Google.
2. Navigate to **Connected Devices** and click **Pair Android Phone** to generate a single-use 120-second QR code and 6-digit fallback code.
3. Open **NCP CALL Gateway** on your Android phone, tap **Scan Pairing QR** (or enter the HTTPS server URL + 6-digit code), and point the camera at your PC screen.
4. Your phone exchanges the short-lived pairing token for an HMAC-signed device token stored in Android Keystore (`EncryptedSharedPreferences`) and connects over TLS WebSocket (`/ws`).
5. Your Dialog and Mobitel SIM slots appear automatically in **SIM Manager** and **Dialer**.

---

## 6. Production Deployment

1. Set environment variables in production:
   - `NODE_ENV=production`
   - `APP_URL=https://your-domain.example.com` (TLS required so Android uses `https://` and `wss://`)
   - `DEVICE_TOKEN_SECRET=<strong-random-64-char-hex-secret>` (persists paired Android tokens across server restarts)
2. Build and start:
   ```bash
   npm install
   npm run build
   npm start
   ```
3. Ensure reverse proxies forward WebSocket upgrades (`Upgrade` and `Connection` headers) on `/ws` and set `X-Forwarded-Proto: https` and `X-Forwarded-Host`.

---

## 7. Real Hardware Acceptance Testing Checklist

1. **TEST 1**: Pair Android phone with PC web application via QR code.
2. **TEST 2**: Verify both Dialog and Mobitel subscriptions are detected dynamically in SIM Manager.
3. **TEST 3**: Select Dialog SIM and initiate a real cellular call from PC Dialer.
4. **TEST 4**: Confirm the recipient's phone displays your actual Dialog caller ID.
5. **TEST 5**: Confirm Dialog call package minutes or balance is charged by the carrier.
6. **TEST 6**: Repeat TEST 3–5 using the Mobitel SIM.
7. **TEST 7**: Call your Android phone from another phone and verify the incoming call panel appears on the PC.
8. **TEST 8**: End the call and verify real call duration and Call History record in Firestore.
9. **TEST 9**: Disconnect the Android phone (toggle airplane mode or stop gateway service) and confirm the web app reports **Phone Offline**.
10. **TEST 10**: Reconnect the Android phone and confirm the authorized connection and live SIM inventory restore automatically.

# NCP CALL — මුල සිට Phone එක Connect කරන තැන දක්වා සම්පූර්ණ මාර්ගෝපදේශය

Signed Android APK එක build කරගෙන, WebSocket server එක host කරලා, ඔයාගේ Dual-SIM Android phone එක PC browser එකට connect කරන්න පහත පියවර පිළිවෙලින් අනුගමනය කරන්න.

---

## පියවර 1: Project එක GitHub වෙත Push කරන්න

1. GitHub එකේ අලුත් repository එකක් හදන්න (උදා: `ncp-call`).
2. මේ සම්පූර්ණ project එකම (`.github/workflows/android-build.yml`, `android-companion/`, `server.ts`, `src/`, `package.json`, `render.yaml`, `vercel.json`, `.env.example` ඇතුළුව) `main` branch එකට push / sync කරන්න.

---

## පියවර 2: Android Release Keystore එක හදලා GitHub Secrets Add කරන්න

Android Studio නැතුව GitHub Actions මගින් `com.ncpcall.companion` APK එක build කරලා sign කරගන්න මේ ටික කරන්න:

### 2A. `keytool` Install කරගන්න (Windows — දැනටමත් තියෙනවා නම් මඟහරින්න)
**Windows PowerShell** open කරලා OpenJDK 17 install කරන්න:
```powershell
winget install Microsoft.OpenJDK.17
```
Install වුණාට පස්සේ PowerShell close කරලා අලුතින් open කරන්න.

### 2B. Release Keystore File එක (`.jks`) හදන්න
PowerShell එකේ මේ command එක run කරන්න (ඔයා දෙන password එක මතක තියාගන්න):
```powershell
keytool -genkey -v -keystore "$PWD\ncp-release.jks" -keyalg RSA -keysize 2048 -validity 10000 -alias ncpcall
```
අහන විස්තර (Password, Name, City ආදිය) දීලා අන්තිමට `yes` type කරන්න.

### 2C. Keystore එක Base64 වලට Convert කරලා Clipboard එකට Copy කරගන්න
```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\ncp-release.jks")) | Set-Clipboard
```

> **Linux / macOS පාවිච්චි කරනවා නම්:** `base64 -w 0 ncp-release.jks` (Linux) හෝ `base64 -i ncp-release.jks | pbcopy` (macOS).

### 2D. GitHub Repository Secrets 4 Add කරන්න
ඔයාගේ GitHub repo එකේ **Settings → Secrets and variables → Actions → New repository secret** වෙත ගොස් මේ Secrets 4 add කරන්න:

| Secret නම | Value (ඇතුළත් කළ යුතු දේ) |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | පියවර 2C එකෙන් copy කරගත් Base64 text එක |
| `ANDROID_KEYSTORE_PASSWORD` | ඔයා Keystore එකට දුන්න Password එක |
| `ANDROID_KEY_ALIAS` | `ncpcall` |
| `ANDROID_KEY_PASSWORD` | Key password එක (බොහෝවිට keystore password එකමයි) |

> **ආරක්ෂාව:** `ncp-release.jks` file එක හෝ `.env` file එක කිසිම විටෙක GitHub වෙත upload කරන්න එපා.

---

## පියවර 3: Signed Android APK එක Build කරලා Download කරගන්න

1. GitHub repo එකේ **Actions** tab එක open කරන්න.
2. **Build Signed NCP CALL Android APK** workflow එක select කරලා **Run workflow** click කරන්න *(නැත්නම් `android-companion/` වලට commit එකක් දැම්මම auto run වෙනවා)*.
3. කොළ පාට හරි ලකුණ (✅) වැටෙනකල් ඉන්න. *(උඩින් පෙන්වන කහ පාට Node.js deprecation warnings ගණන් ගන්න එපා — ඒවා errors නෙවෙයි).*
4. Workflow run එකේ **පහළටම scroll කරන්න** → **Artifacts** යටතේ තියෙන **`ncp-call-gateway-apk`** click කරලා download කරගන්න.
5. Download වුණ `.zip` file එක Extract (Unzip) කළාම **`ncp-call-gateway-v...-signed.apk`** file එක ලැබෙනවා.

---

## පියවර 4: Server එක Host කරන්න (Web UI + WebSocket Gateway)

Phone එක connect වෙන්නේ persistent WebSocket (`wss://<your-domain>/ws`) හරහා නිසා, backend (`server.ts`) එක **Node.js server** එකක් විදිහට run වෙන්න ඕනෙ (Vercel විතරක් හෝ GitHub Pages වලින් `server.ts` run කරන්න බැහැ).

පහත ක්‍රම 3න් ඔයාට කැමති එකක් තෝරගන්න:

### ක්‍රමය A: Render / Railway / Koyeb වලින් එකම තැන Host කිරීම (වඩාත් සුදුසුයි)
Frontend සහ Backend දෙකම එකම URL එකකින් run වෙනවා:

1. [Render.com](https://render.com) (New → Web Service), [Railway.app](https://railway.app), හෝ [Koyeb.com](https://koyeb.com) වෙත ගොස් ඔයාගේ GitHub repo එක connect කරන්න.
2. Settings මේ විදිහට දෙන්න:
   - **Root Directory:** *(හිස්ව තියන්න)*
   - **Build Command:** `npm install --include=dev && npm run build`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
3. Server restart වුණත් phone එක disconnect නොවී තියාගන්න `DEVICE_TOKEN_SECRET` එකක් PowerShell එකෙන් හදාගන්න (අකුරු 64ක්):
   ```powershell
   -join ((1..64) | ForEach-Object { '{0:x}' -f (Get-Random -Maximum 16) })
   ```
4. Host dashboard එකේ **Environment Variables** වලට මේ ටික දාන්න:

| Variable නම | අත්‍යවශ්‍යද? | Value |
|---|---|---|
| `NODE_ENV` | ඔව් | `production` |
| `DEVICE_TOKEN_SECRET` | ඔව් | ඔයා හදාගත් අකුරු 64 secret එක *(පසුව වෙනස් කරන්න එපා)* |
| `APP_URL` | ඔව් | ඔයාට ලැබෙන live `https://...` URL එක (උදා: `https://ncp-call-gateway.onrender.com`) |
| `GITHUB_TOKEN` | අවශ්‍ය නම් පමණි | App එක ඇතුළේ APK Builder tab එකට GitHub PAT එක (Actions Read/Write, Contents Read) |
| `GITHUB_REPOSITORY` | අවශ්‍ය නම් පමණි | `your-username/ncp-call` |
| `GITHUB_BRANCH` | අවශ්‍ය නම් පමණි | `main` |
| `GITHUB_WORKFLOW_FILE` | අවශ්‍ය නම් පමණි | `android-build.yml` |

### ක්‍රමය B: Frontend එක Vercel + Backend එක Render වල Host කිරීම
1. මුලින්ම Render එකේ Backend එක deploy කරලා (ක්‍රමය A), Render Environment Variables වලට මේකත් add කරන්න:
   - `ALLOWED_ORIGINS` = `https://your-vercel-app.vercel.app`
2. [Vercel.com](https://vercel.com) එකට එම GitHub repo එකම import කරලා (`vercel.json` auto detect වෙයි) මේ Environment Variable එක add කරන්න:
   - `VITE_GATEWAY_URL` = `https://ncp-call-gateway.onrender.com` (ඔයාගේ Render URL එක)

### ක්‍රමය C: AI Studio Built-in Publish
AI Studio උඩ දකුණු කෙළවරේ තියෙන **Publish** button එක click කරලා deploy කරන්න. ඉන්පසු `ais-pre-...run.app` link එක පාවිච්චි කරන්න *(කවදාවත් `ais-dev-...` link එක phone pairing වලට ගන්න එපා)*.

---

## පියවර 5: Firebase එකේ Live Domain එක Allow කරන්න

1. [Firebase Console](https://console.firebase.google.com/) open කරලා ඔයාගේ project එක (`lookwayflora`) තෝරන්න.
2. **Authentication → Settings → Authorized domains → Add domain** වෙත යන්න.
3. ඔයාගේ live website domain එක add කරන්න (උදා: `ncp-call-gateway.onrender.com` හෝ `your-app.vercel.app`). *(මෙහෙම කළාම තමයි Google Sign-In වැඩ කරන්නේ).*

---

## පියවර 6: Phone එකේ APK එක Install කරලා Settings හදන්න

> ඇත්ත Dialog / Mobitel calls ගන්න නම් **ඇත්ත Dual-SIM Android phone එකක්** (Android 8.0+) ඕනෙ. Emulator වල real SIM නැහැ.

1. Download කරගත් **`ncp-call-gateway-...-signed.apk`** file එක phone එකට දාලා install කරන්න.
2. **NCP CALL Gateway** app එක open කරලා අහන permissions ඔක්කොම **Allow** කරන්න:
   - Phone / Call Phone (`CALL_PHONE`, `READ_PHONE_STATE`, `READ_PHONE_NUMBERS`)
   - Call Logs (`READ_CALL_LOG`)
   - Answer Phone Calls (`ANSWER_PHONE_CALLS`)
   - Camera (`CAMERA` — QR code scan කිරීමට)
   - Notifications (`POST_NOTIFICATIONS`)
3. **`Set Default Dialer`** button එක ඔබලා **NCP CALL Gateway** තෝරන්න *(PC එකෙන්ම Answer / Reject / Hold / Hangup වැඩ කරන්න මෙය අත්‍යවශ්‍යයි)*.
4. Background connection එක cut නොවෙන්න Battery Saver off කරන්න:
   - **Phone Settings → Apps → NCP CALL Gateway → Battery → Unrestricted** දාන්න.

---

## පියවර 7: Phone එක Connect කරලා Real Calls ගන්න

1. ඔයාගේ **live Web App URL** එක PC browser එකේ open කරලා login වෙන්න (Google හෝ verify කරපු Email/Password).
2. වම් පැත්තේ **Connected Devices** tab එකට ගිහින් **`Pair Android Phone`** click කරන්න.
   - තත්පර 120ක් වලංගු **QR Code** එකක් සහ **6-Digit Fallback Code** එකක් පෙන්වයි.
3. Android phone app එකේ **`Scan Pairing QR`** ඔබලා PC screen එකේ QR code එක scan කරන්න.
   - *QR scan කළාට පස්සේ Server URL හෝ 6-digit code type කරන්න අවශ්‍ය නැහැ — ඒ දෙකම QR එක ඇතුළේ තියෙනවා.*
   - *(Camera වැඩ නැත්නම් විතරක් Server URL + 6-Digit Code type කරලා **Pair with Code** ඔබන්න).*
4. තත්පර කිහිපයකින් phone එකේ **`Paired and connected to NCP CALL.`** කියලා වැටෙයි.
5. දැන් PC Web App එකේ:
   - උඩින් **`Android Online (1)`** කියලා කොළ පාටින් පෙන්වයි.
   - **SIM Manager** tab එකේ ඔයාගේ Dialog සහ Mobitel SIM දෙක පෙන්වයි.
   - **Dialer** tab එකට ගිහින් number එක ගහලා SIM එක select කරලා **Call** click කරන්න!

---

## වැදගත් කරුණු සහ ගැටළු විසඳාගැනීම (Troubleshooting)

* **Pairing එක කොච්චර කල් තියෙනවද?** එක පාරක් pair කළාට පස්සේ **දිගටම තියෙනවා** (expiry නෑ). Internet off/on වුණත්, server restart වුණත් (`DEVICE_TOKEN_SECRET` වෙනස් නොකළොත්) phone එක auto reconnect වෙනවා. ඔයා **Revoke** කළොත් හෝ app uninstall කළොත් විතරයි disconnect වෙන්නේ.
* **Voice Audio (කතා කරන හඬ) එන්නේ කොහෙන්ද?** Call එක real SIM එකෙන් dial/connect වුණාට පස්සේ, කතා කරන්න ඕනෙ **phone එකෙන් (හෝ phone එකට connect කරපු Bluetooth headset / speaker එකෙන්)**. Android security rules නිසා cellular voice audio internet හරහා PC එකට stream වෙන්නේ නැහැ.
* **QR code එක expire වුණොත් / fail වුණොත්:** PC එකේ **Regenerate QR** click කරලා තත්පර 120 ඇතුළත scan කරන්න. ඔයා open කරලා ඉන්නේ `ais-dev-...` හෝ `localhost` නොවන live `https://...` URL එකක් බව තහවුරු කරගන්න.
* **APK Builder tab එකේ `Missing GITHUB_TOKEN, GITHUB_REPOSITORY` වැටෙනවද?** ඒ variables දෙක දාන්න ඕනෙ GitHub Repository Secrets වල නෙවෙයි — **server එක host කරපු තැන Environment Variables** (Render / Railway / AI Studio Secrets) වලයි. *(ඔයා දැනටමත් GitHub Actions වලින් APK එක ගත්තා නම් APK Builder tab එක setup කරන්න අවශ්‍යම නෑ).*

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.ncpcall.companion"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.ncpcall.companion"
        minSdk = 26
        targetSdk = 34
        versionCode = (project.findProperty("ncpVersionCode") as String?)?.toIntOrNull() ?: 1
        versionName = (project.findProperty("ncpVersionName") as String?)?.takeIf { it.isNotBlank() } ?: "1.0.0"
    }

    signingConfigs {
        create("release") {
            val storeFilePath = project.findProperty("ncpStoreFile") as String?
            if (!storeFilePath.isNullOrBlank()) {
                storeFile = file(storeFilePath)
                storePassword = project.findProperty("ncpStorePassword") as String?
                keyAlias = project.findProperty("ncpKeyAlias") as String?
                keyPassword = project.findProperty("ncpKeyPassword") as String?
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            val storeFilePath = project.findProperty("ncpStoreFile") as String?
            if (!storeFilePath.isNullOrBlank()) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    buildFeatures {
        compose = true
    }
    composeOptions {
        kotlinCompilerExtensionVersion = "1.5.14"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.4")
    implementation("androidx.activity:activity-compose:1.9.1")
    implementation(platform("androidx.compose:compose-bom:2024.06.00"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui-tooling-preview")

    // Networking & TLS WebSocket
    implementation("com.squareup.okhttp3:okhttp:4.12.0")

    // Android Keystore-backed encrypted credential storage
    implementation("androidx.security:security-crypto:1.1.0-alpha06")

    // QR Code Scanner (ZXing Embedded)
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")
}

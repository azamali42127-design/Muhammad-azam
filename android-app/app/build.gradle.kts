plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("com.google.devtools.ksp")
}

val backendBaseUrl: String = project.findProperty("RANI_BACKEND_BASE_URL") as? String
    ?: "https://ais-pre-pi6wjttqkmaj3jbn7imh22-960087952807.asia-northeast1.run.app"
val picovoiceAccessKey: String = project.findProperty("PICOVOICE_ACCESS_KEY") as? String ?: ""
val firebaseProjectId: String = project.findProperty("FIREBASE_PROJECT_ID") as? String ?: "secret-quest-jv85f"
val firebaseAppId: String = project.findProperty("FIREBASE_APP_ID") as? String ?: "1:954627941479:web:84d2275404cd4c502720c2"
val firebaseApiKey: String = project.findProperty("FIREBASE_API_KEY") as? String ?: "AIzaSyAd2yeT9fdfyjwto4j8EfWAHBCitevtLjI"
val firebaseAuthDomain: String = project.findProperty("FIREBASE_AUTH_DOMAIN") as? String ?: "secret-quest-jv85f.firebaseapp.com"
val firebaseStorageBucket: String = project.findProperty("FIREBASE_STORAGE_BUCKET") as? String ?: "secret-quest-jv85f.firebasestorage.app"
val firebaseSenderId: String = project.findProperty("FIREBASE_SENDER_ID") as? String ?: "954627941479"
val googleWebClientId: String = project.findProperty("GOOGLE_WEB_CLIENT_ID") as? String ?: "954627941479-avd4mrmm4gt2qof6ev471lr8locm6gpv.apps.googleusercontent.com"

android {
    namespace = "com.ranai.assistant"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.ranai.assistant"
        minSdk = 26
        targetSdk = 35
        versionCode = 26
        versionName = "2.1.2"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        buildConfigField("String", "BACKEND_BASE_URL", "\"$backendBaseUrl\"")
        buildConfigField("String", "PICOVOICE_ACCESS_KEY", "\"$picovoiceAccessKey\"")
        buildConfigField("String", "FIREBASE_PROJECT_ID", "\"$firebaseProjectId\"")
        buildConfigField("String", "FIREBASE_APP_ID", "\"$firebaseAppId\"")
        buildConfigField("String", "FIREBASE_API_KEY", "\"$firebaseApiKey\"")
        buildConfigField("String", "FIREBASE_AUTH_DOMAIN", "\"$firebaseAuthDomain\"")
        buildConfigField("String", "FIREBASE_STORAGE_BUCKET", "\"$firebaseStorageBucket\"")
        buildConfigField("String", "FIREBASE_SENDER_ID", "\"$firebaseSenderId\"")
        buildConfigField("String", "GOOGLE_WEB_CLIENT_ID", "\"$googleWebClientId\"")
    }

    val keystorePath = System.getenv("RANI_KEYSTORE_PATH")
    val keystorePassword = System.getenv("RANI_KEYSTORE_PASSWORD")
    val releaseKeyAlias = System.getenv("RANI_KEY_ALIAS")
    val releaseKeyPassword = System.getenv("RANI_KEY_PASSWORD")
    val hasReleaseSigning = !keystorePath.isNullOrBlank()
        && file(keystorePath).exists()
        && !keystorePassword.isNullOrBlank()
        && !releaseKeyAlias.isNullOrBlank()
        && !releaseKeyPassword.isNullOrBlank()

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = file(keystorePath!!)
                storePassword = keystorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            if (hasReleaseSigning) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
        debug {
            applicationIdSuffix = ".debug"
            isDebuggable = true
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
        buildConfig = true
    }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.12.01")
    implementation(composeBom)
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.core:core-splashscreen:1.0.1")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.navigation:navigation-compose:2.8.5")

    // Networking & Secure WebSockets (no hardcoded AI keys on device)
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")

    // Encrypted Storage & Room Persistence
    implementation("androidx.security:security-crypto:1.1.0-alpha06")
    implementation("androidx.room:room-runtime:2.6.1")
    implementation("androidx.room:room-ktx:2.6.1")
    ksp("androidx.room:room-compiler:2.6.1")

    // WorkManager for Reminders
    implementation("androidx.work:work-runtime-ktx:2.10.0")

    // CameraX & Image Loading
    implementation("androidx.camera:camera-camera2:1.4.1")
    implementation("androidx.camera:camera-lifecycle:1.4.1")
    implementation("androidx.camera:camera-view:1.4.1")

    // Native Android Credential Manager + Google ID + Firebase Auth (no browser redirect)
    implementation("androidx.credentials:credentials:1.3.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.3.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.1.1")
    implementation(platform("com.google.firebase:firebase-bom:33.7.0"))
    implementation("com.google.firebase:firebase-auth")
    implementation("com.google.android.gms:play-services-location:21.3.0")
}

plugins {
    id("com.android.application") version "8.7.3" apply false
    id("org.jetbrains.kotlin.android") version "2.0.21" apply false
    id("org.jetbrains.kotlin.plugin.compose") version "2.0.21" apply false
    id("com.google.devtools.ksp") version "2.0.21-1.0.27" apply false
}

android {
    namespace = "com.rana.assistant"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.rana.assistant"
        minSdk = 24
        targetSdk = 34
        buildConfigField("String", "BACKEND_URL", "\"https://your.api.url/\"")



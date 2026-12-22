plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Versiya Windows dasturi bilan bir xil bo'ladi (package.json): build-release.ps1 uni -P bilan beradi.
val vName = (findProperty("appVersionName") as String?) ?: "4.1.0"
val vCode = ((findProperty("appVersionCode") as String?) ?: "40100").toInt()
val cloudUrl = (findProperty("mk.cloudUrl") as String?) ?: "https://ai-agent.makhsudov-ai-agent-cloud.workers.dev"

android {
    namespace = "uz.makhsudov.agents.mobile"
    compileSdk = 34

    defaultConfig {
        applicationId = "uz.makhsudov.agents.mobile"
        minSdk = 26
        targetSdk = 34
        versionCode = vCode
        versionName = vName
        buildConfigField("String", "CLOUD_URL", "\"$cloudUrl\"")
        // faqat lokal sinov uchun (-Pmk.cleartext=true): http server
        manifestPlaceholders["cleartext"] = (findProperty("mk.cleartext") as String?) ?: "false"
    }

    // Imzo kaliti repoda emas: mk.keystore, mk.keystorePassword, mk.keyAlias, mk.keyPassword (GRADLE_USER_HOME/gradle.properties)
    val ksFile = findProperty("mk.keystore") as String?
    if (ksFile != null) {
        signingConfigs {
            create("release") {
                storeFile = file(ksFile)
                storePassword = findProperty("mk.keystorePassword") as String
                keyAlias = findProperty("mk.keyAlias") as String
                keyPassword = findProperty("mk.keyPassword") as String
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (ksFile != null) signingConfig = signingConfigs.getByName("release")
        }
    }

    buildFeatures { buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.work:work-runtime-ktx:2.9.1")
}

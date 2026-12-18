import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
}

val localProps = Properties().apply {
    val file = rootProject.file("local.properties")
    if (file.isFile) {
        file.inputStream().use { load(it) }
    }
}

val keystoreProps = Properties().apply {
    val file = rootProject.file("keystore.properties")
    if (file.isFile) {
        file.inputStream().use { load(it) }
    }
}

fun resolveConfigValue(
    gradlePropName: String,
    localPropName: String,
    defaultValue: String,
): String {
    val fromGradle = project.findProperty(gradlePropName)?.toString()?.trim()
    if (fromGradle != null) return fromGradle
    val fromLocal = localProps.getProperty(localPropName)?.trim()
    if (fromLocal != null) return fromLocal
    return defaultValue
}

fun toBuildConfigStringLiteral(value: String): String {
    val escaped = value
        .replace("\\", "\\\\")
        .replace("\"", "\\\"")
        .replace("\n", "")
        .replace("\r", "")
    return "\"$escaped\""
}

val defaultHaBaseUrl = resolveConfigValue("HA_BASE_URL", "ha.baseUrl", "")
val defaultPanelPath = resolveConfigValue("HA_PANEL_PATH", "ha.panelPath", "/schichtplan")
val defaultLaunchMode = resolveConfigValue(
    "HA_LAUNCH_MODE",
    "ha.launchMode",
    "COMPANION_WITH_FALLBACK",
)

val releaseStorePath = project.findProperty("RELEASE_STORE_FILE")?.toString()?.trim()
    ?: System.getenv("RELEASE_STORE_FILE")?.trim()
    ?: keystoreProps.getProperty("storeFile")?.trim()
val releaseStorePassword = project.findProperty("RELEASE_STORE_PASSWORD")?.toString()
    ?: System.getenv("RELEASE_STORE_PASSWORD")
    ?: keystoreProps.getProperty("storePassword")
val releaseKeyAlias = project.findProperty("RELEASE_KEY_ALIAS")?.toString()?.trim()
    ?: System.getenv("RELEASE_KEY_ALIAS")?.trim()
    ?: keystoreProps.getProperty("keyAlias")?.trim()
val releaseKeyPassword = project.findProperty("RELEASE_KEY_PASSWORD")?.toString()
    ?: System.getenv("RELEASE_KEY_PASSWORD")
    ?: keystoreProps.getProperty("keyPassword")

val hasReleaseSigning = !releaseStorePath.isNullOrBlank() &&
    !releaseStorePassword.isNullOrBlank() &&
    !releaseKeyAlias.isNullOrBlank() &&
    !releaseKeyPassword.isNullOrBlank() &&
    rootProject.file(releaseStorePath).isFile

android {
    namespace = "de.vitals5.schichtplan"
    compileSdk = 35

    defaultConfig {
        applicationId = "de.vitals5.schichtplan"
        minSdk = 26
        targetSdk = 35
        versionCode = 10800
        versionName = "1.8.0"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"

        buildConfigField(
            "String",
            "DEFAULT_HA_BASE_URL",
            toBuildConfigStringLiteral(defaultHaBaseUrl),
        )
        buildConfigField(
            "String",
            "DEFAULT_PANEL_PATH",
            toBuildConfigStringLiteral(defaultPanelPath),
        )
        buildConfigField(
            "String",
            "DEFAULT_LAUNCH_MODE",
            toBuildConfigStringLiteral(defaultLaunchMode),
        )
    }

    if (hasReleaseSigning) {
        signingConfigs {
            create("release") {
                storeFile = rootProject.file(releaseStorePath!!)
                storePassword = releaseStorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
            }
        }
    }

    buildTypes {
        debug {
            versionNameSuffix = "-debug"
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
            signingConfigs.findByName("release")?.let {
                signingConfig = it
            }
        }
    }

    buildFeatures {
        buildConfig = true
        viewBinding = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    lint {
        abortOnError = true
        warningsAsErrors = false
        checkReleaseBuilds = true
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.appcompat)
    implementation(libs.material)
    implementation(libs.androidx.activity.ktx)
    implementation(libs.androidx.swiperefreshlayout)
    implementation(libs.androidx.core.splashscreen)

    testImplementation(libs.junit)
}

package de.vitals5.schichtplan.ui

import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import de.vitals5.schichtplan.companion.CompanionAppLauncher
import de.vitals5.schichtplan.config.AppConfig
import de.vitals5.schichtplan.config.ConfigRepository
import de.vitals5.schichtplan.config.LaunchMode
import de.vitals5.schichtplan.config.UrlValidationResult

class LauncherActivity : AppCompatActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)

        if (intent?.action == ACTION_OPEN_SETTINGS) {
            startActivity(SettingsActivity.createIntent(this, isFirstRun = false))
            finish()
            return
        }

        val configRepository = ConfigRepository(this)
        val isCompanionInstalled = CompanionAppLauncher.isInstalled(this)

        if (configRepository.needsInitialSetup(isCompanionInstalled)) {
            startActivity(SettingsActivity.createIntent(this, isFirstRun = true))
            finish()
            return
        }

        val config = configRepository.load()
        if (config.launchMode == LaunchMode.COMPANION_WITH_FALLBACK && isCompanionInstalled) {
            val launched = CompanionAppLauncher.launchSubpanel(
                context = this,
                panelPath = config.panelPath,
                serverName = config.companionServerName,
            )
            if (launched) {
                finish()
                return
            }
        }

        if (AppConfig.validateHttpsBaseUrl(config.haBaseUrl) is UrlValidationResult.Valid) {
            startActivity(MainWebViewActivity.createIntent(this))
        } else {
            startActivity(SettingsActivity.createIntent(this, isFirstRun = true))
        }
        finish()
    }

    companion object {
        const val ACTION_OPEN_SETTINGS = "de.vitals5.schichtplan.action.OPEN_SETTINGS"
    }
}

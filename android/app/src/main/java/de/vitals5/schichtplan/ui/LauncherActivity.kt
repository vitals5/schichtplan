package de.vitals5.schichtplan.ui

import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import de.vitals5.schichtplan.R
import de.vitals5.schichtplan.companion.CompanionAppLauncher
import de.vitals5.schichtplan.config.AppConfig
import de.vitals5.schichtplan.config.ConfigRepository
import de.vitals5.schichtplan.config.LastConnectionRoute
import de.vitals5.schichtplan.config.StartupRoute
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
        val config = configRepository.load()

        when (configRepository.resolveStartupRoute(isCompanionInstalled)) {
            StartupRoute.SHOW_SETUP_FIRST_RUN -> {
                startActivity(SettingsActivity.createIntent(this, isFirstRun = true))
                finish()
            }
            StartupRoute.LAUNCH_COMPANION -> {
                val launched = CompanionAppLauncher.launchSubpanel(
                    context = this,
                    panelPath = config.panelPath,
                    serverName = config.companionServerName,
                )
                if (launched) {
                    configRepository.recordLastSuccessfulRoute(LastConnectionRoute.COMPANION)
                    finishAndRemoveTask()
                } else if (AppConfig.validateHttpsBaseUrl(config.haBaseUrl) is UrlValidationResult.Valid) {
                    startActivity(MainWebViewActivity.createIntent(this))
                    finish()
                } else {
                    startActivity(
                        SettingsActivity.createConnectionErrorIntent(
                            context = this,
                            title = getString(R.string.error_companion_unavailable_title),
                            message = getString(R.string.error_companion_unavailable_msg),
                            detail = AppConfig.buildCompanionDeepLink(
                                config.panelPath,
                                config.companionServerName,
                            ),
                            allowRetry = true,
                        ),
                    )
                    finish()
                }
            }
            StartupRoute.LAUNCH_WEBVIEW -> {
                startActivity(MainWebViewActivity.createIntent(this))
                finish()
            }
            StartupRoute.SHOW_CONNECTION_ERROR -> {
                startActivity(
                    SettingsActivity.createConnectionErrorIntent(
                        context = this,
                        title = getString(R.string.error_config_incomplete_title),
                        message = getString(R.string.error_config_incomplete_msg),
                        detail = config.haBaseUrl.takeIf { it.isNotBlank() },
                        allowRetry = false,
                    ),
                )
                finish()
            }
        }
    }

    companion object {
        const val ACTION_OPEN_SETTINGS = "de.vitals5.schichtplan.action.OPEN_SETTINGS"
    }
}

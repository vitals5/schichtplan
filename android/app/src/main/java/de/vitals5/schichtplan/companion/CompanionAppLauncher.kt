package de.vitals5.schichtplan.companion

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import de.vitals5.schichtplan.config.AppConfig

object CompanionAppLauncher {

    val COMPANION_PACKAGES = listOf(
        "io.homeassistant.companion.android",
        "io.homeassistant.companion.android.minimal",
    )

    fun findInstalledPackage(context: Context): String? {
        val pm = context.packageManager
        for (pkg in COMPANION_PACKAGES) {
            if (isPackageInstalled(pm, pkg)) {
                return pkg
            }
        }
        return null
    }

    fun isInstalled(context: Context): Boolean = findInstalledPackage(context) != null

    fun launchSubpanel(
        context: Context,
        panelPath: String,
        serverName: String = "",
    ): Boolean {
        val deepLink = AppConfig.buildCompanionDeepLink(panelPath, serverName)
        val uri = Uri.parse(deepLink)
        val pm = context.packageManager
        val installedPkg = findInstalledPackage(context)

        if (installedPkg != null) {
            val targetedIntent = Intent(Intent.ACTION_VIEW, uri).apply {
                setPackage(installedPkg)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (tryStartResolvedIntent(context, pm, targetedIntent, expectedSelf = false)) {
                return true
            }
        }

        val fallbackIntent = Intent(Intent.ACTION_VIEW, uri).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return tryStartResolvedIntent(context, pm, fallbackIntent, expectedSelf = false)
    }

    private fun tryStartResolvedIntent(
        context: Context,
        pm: PackageManager,
        intent: Intent,
        expectedSelf: Boolean,
    ): Boolean {
        val resolved = intent.resolveActivity(pm) ?: return false
        if (!expectedSelf && resolved.packageName == context.packageName) {
            return false
        }
        return try {
            context.startActivity(intent)
            true
        } catch (_: ActivityNotFoundException) {
            false
        } catch (_: SecurityException) {
            false
        }
    }

    private fun isPackageInstalled(pm: PackageManager, packageName: String): Boolean {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getPackageInfo(packageName, PackageManager.PackageInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                pm.getPackageInfo(packageName, 0)
            }
            true
        } catch (_: PackageManager.NameNotFoundException) {
            false
        }
    }
}

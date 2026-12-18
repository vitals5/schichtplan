package de.vitals5.schichtplan.ui

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.view.View
import android.webkit.CookieManager
import android.webkit.WebStorage
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding
import androidx.core.widget.doAfterTextChanged
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.snackbar.Snackbar
import de.vitals5.schichtplan.BuildConfig
import de.vitals5.schichtplan.R
import de.vitals5.schichtplan.companion.CompanionAppLauncher
import de.vitals5.schichtplan.config.AppConfig
import de.vitals5.schichtplan.config.ConfigRepository
import de.vitals5.schichtplan.config.LaunchMode
import de.vitals5.schichtplan.config.UrlValidationError
import de.vitals5.schichtplan.config.UrlValidationResult
import de.vitals5.schichtplan.databinding.ActivitySettingsBinding
import kotlin.math.max

class SettingsActivity : AppCompatActivity() {

    private lateinit var binding: ActivitySettingsBinding
    private lateinit var configRepository: ConfigRepository
    private var isFirstRun: Boolean = false
    private var installedCompanionPackage: String? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        binding = ActivitySettingsBinding.inflate(layoutInflater)
        setContentView(binding.root)

        applySystemBarInsets()

        configRepository = ConfigRepository(this)
        isFirstRun = intent.getBooleanExtra(EXTRA_IS_FIRST_RUN, false)
        installedCompanionPackage = CompanionAppLauncher.findInstalledPackage(this)

        setupToolbar()
        bindCompanionStatusCard()
        populateForm()
        setupListeners()
        binding.versionFooter.text = getString(R.string.settings_version_format, BuildConfig.VERSION_NAME)
    }

    private fun applySystemBarInsets() {
        val initialToolbarTop = binding.toolbar.paddingTop
        val initialToolbarLeft = binding.toolbar.paddingLeft
        val initialToolbarRight = binding.toolbar.paddingRight
        val initialScrollBottom = binding.settingsScrollView.paddingBottom
        val initialScrollLeft = binding.settingsScrollView.paddingLeft
        val initialScrollRight = binding.settingsScrollView.paddingRight

        ViewCompat.setOnApplyWindowInsetsListener(binding.settingsRoot) { _, windowInsets ->
            val sysBars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
            )
            val ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime())
            binding.toolbar.updatePadding(
                left = initialToolbarLeft + sysBars.left,
                top = initialToolbarTop + sysBars.top,
                right = initialToolbarRight + sysBars.right,
            )
            binding.settingsScrollView.updatePadding(
                left = initialScrollLeft + sysBars.left,
                right = initialScrollRight + sysBars.right,
                bottom = initialScrollBottom + max(sysBars.bottom, ime.bottom),
            )
            windowInsets
        }
    }

    private fun setupToolbar() {
        if (isFirstRun) {
            binding.toolbar.title = getString(R.string.settings_setup_title)
            binding.sessionCard.visibility = View.GONE
        } else {
            binding.toolbar.title = getString(R.string.settings_title)
            binding.toolbar.setNavigationIcon(R.drawable.ic_arrow_back)
            binding.toolbar.setNavigationContentDescription(R.string.settings_nav_back_desc)
            binding.toolbar.setNavigationOnClickListener { finish() }
            binding.sessionCard.visibility = View.VISIBLE
        }
    }

    private fun bindCompanionStatusCard() {
        val pkg = installedCompanionPackage
        if (pkg != null) {
            binding.companionStatusIcon.setImageResource(R.drawable.ic_check_circle)
            binding.companionStatusIcon.setColorFilter(
                ContextCompat.getColor(this, R.color.sp_success),
            )
            binding.companionStatusTitle.text = getString(R.string.settings_companion_detected_title)
            binding.companionStatusSubtitle.text =
                getString(R.string.settings_companion_detected_desc, pkg)
        } else {
            binding.companionStatusIcon.setImageResource(R.drawable.ic_info)
            binding.companionStatusIcon.setColorFilter(
                ContextCompat.getColor(this, R.color.sp_on_surface_variant),
            )
            binding.companionStatusTitle.text = getString(R.string.settings_companion_missing_title)
            binding.companionStatusSubtitle.text = getString(R.string.settings_companion_missing_desc)
        }
    }

    private fun populateForm() {
        val current = configRepository.load()
        binding.haUrlEditText.setText(current.haBaseUrl)
        binding.panelPathEditText.setText(current.panelPath)
        binding.companionServerEditText.setText(current.companionServerName)

        if (current.launchMode == LaunchMode.WEBVIEW_ONLY) {
            binding.radioWebViewMode.isChecked = true
        } else {
            binding.radioCompanionMode.isChecked = true
        }
        updateModeDependentUi()
    }

    private fun setupListeners() {
        binding.haUrlEditText.doAfterTextChanged {
            binding.haUrlInputLayout.error = null
        }

        binding.launchModeGroup.setOnCheckedChangeListener { _, _ ->
            binding.haUrlInputLayout.error = null
            updateModeDependentUi()
        }

        binding.saveAndOpenButton.setOnClickListener {
            saveAndLaunch()
        }

        binding.clearSessionButton.setOnClickListener {
            confirmClearSession()
        }
    }

    private fun updateModeDependentUi() {
        val isCompanionSelected = binding.radioCompanionMode.isChecked
        val isCompanionInstalled = installedCompanionPackage != null

        binding.companionServerInputLayout.visibility =
            if (isCompanionSelected) View.VISIBLE else View.GONE

        binding.haUrlInputLayout.helperText = getString(
            if (isCompanionSelected && isCompanionInstalled) {
                R.string.settings_url_helper_optional_companion
            } else {
                R.string.settings_url_helper
            },
        )
    }

    private fun saveAndLaunch() {
        val rawUrl = binding.haUrlEditText.text?.toString().orEmpty().trim()
        val rawPath = binding.panelPathEditText.text?.toString().orEmpty()
        val selectedMode = if (binding.radioWebViewMode.isChecked) {
            LaunchMode.WEBVIEW_ONLY
        } else {
            LaunchMode.COMPANION_WITH_FALLBACK
        }
        val serverName = binding.companionServerEditText.text?.toString().orEmpty().trim()
        val isCompanionInstalled = installedCompanionPackage != null
        val urlRequired = selectedMode == LaunchMode.WEBVIEW_ONLY || !isCompanionInstalled

        val normalizedUrl: String = if (rawUrl.isEmpty()) {
            if (urlRequired) {
                binding.haUrlInputLayout.error = getString(R.string.error_url_empty)
                binding.haUrlEditText.requestFocus()
                return
            } else {
                ""
            }
        } else {
            when (val validation = AppConfig.validateHttpsBaseUrl(rawUrl)) {
                is UrlValidationResult.Valid -> validation.normalizedUrl
                is UrlValidationResult.Invalid -> {
                    binding.haUrlInputLayout.error = when (validation.reason) {
                        UrlValidationError.EMPTY -> getString(R.string.error_url_empty)
                        UrlValidationError.NOT_HTTPS -> getString(R.string.error_url_not_https)
                        UrlValidationError.MISSING_HOST -> getString(R.string.error_url_missing_host)
                        UrlValidationError.INVALID_FORMAT -> getString(R.string.error_url_invalid)
                    }
                    binding.haUrlEditText.requestFocus()
                    return
                }
            }
        }

        val normalizedPath = AppConfig.normalizePanelPath(rawPath)
        val newConfig = AppConfig(
            haBaseUrl = normalizedUrl,
            panelPath = normalizedPath,
            launchMode = selectedMode,
            companionServerName = serverName,
        )
        configRepository.save(newConfig)

        if (selectedMode == LaunchMode.COMPANION_WITH_FALLBACK && isCompanionInstalled) {
            val launched = CompanionAppLauncher.launchSubpanel(
                context = this,
                panelPath = newConfig.panelPath,
                serverName = newConfig.companionServerName,
            )
            if (launched) {
                setResult(RESULT_OK)
                finishAffinity()
                return
            }
            if (normalizedUrl.isEmpty()) {
                Snackbar.make(binding.root, R.string.msg_companion_launch_failed, Snackbar.LENGTH_LONG).show()
                return
            }
        }

        if (callingActivity != null) {
            setResult(RESULT_OK)
            finish()
        } else {
            startActivity(MainWebViewActivity.createIntent(this))
            finish()
        }
    }

    private fun confirmClearSession() {
        MaterialAlertDialogBuilder(this)
            .setTitle(R.string.settings_clear_session_confirm_title)
            .setMessage(R.string.settings_clear_session_confirm_msg)
            .setNegativeButton(R.string.settings_clear_session_confirm_neg, null)
            .setPositiveButton(R.string.settings_clear_session_confirm_pos) { _, _ ->
                val cookieManager = CookieManager.getInstance()
                cookieManager.removeAllCookies {
                    cookieManager.flush()
                }
                WebStorage.getInstance().deleteAllData()
                Snackbar.make(binding.root, R.string.settings_clear_session_done, Snackbar.LENGTH_SHORT)
                    .show()
            }
            .show()
    }

    companion object {
        private const val EXTRA_IS_FIRST_RUN = "extra_is_first_run"

        fun createIntent(context: Context, isFirstRun: Boolean): Intent {
            return Intent(context, SettingsActivity::class.java).apply {
                putExtra(EXTRA_IS_FIRST_RUN, isFirstRun)
            }
        }
    }
}

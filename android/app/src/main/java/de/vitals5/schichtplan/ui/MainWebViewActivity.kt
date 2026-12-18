package de.vitals5.schichtplan.ui

import android.Manifest
import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.net.http.SslError
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.DownloadListener
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding
import com.google.android.material.bottomsheet.BottomSheetDialog
import com.google.android.material.snackbar.Snackbar
import de.vitals5.schichtplan.BuildConfig
import de.vitals5.schichtplan.R
import de.vitals5.schichtplan.companion.CompanionAppLauncher
import de.vitals5.schichtplan.config.AppConfig
import de.vitals5.schichtplan.config.ConfigRepository
import de.vitals5.schichtplan.config.LastConnectionRoute
import de.vitals5.schichtplan.config.LaunchMode
import de.vitals5.schichtplan.config.UrlValidationResult
import de.vitals5.schichtplan.databinding.ActivityMainWebviewBinding
import de.vitals5.schichtplan.databinding.BottomSheetQuickMenuBinding
import de.vitals5.schichtplan.webview.NavigationDecision
import de.vitals5.schichtplan.webview.NavigationPolicy
import de.vitals5.schichtplan.webview.ScrollStateBridge
import de.vitals5.schichtplan.webview.WebErrorMapper
import de.vitals5.schichtplan.webview.WebErrorUiState

class MainWebViewActivity : AppCompatActivity() {

    private lateinit var binding: ActivityMainWebviewBinding
    private lateinit var configRepository: ConfigRepository
    private lateinit var currentConfig: AppConfig
    private lateinit var webView: WebView

    private var isWebContentAtTop: Boolean = true
    private var mainFrameFailed: Boolean = false
    private var hasOpenedConnectionPanelForCurrentError: Boolean = false
    private var lastErrorState: WebErrorUiState? = null
    private var lastFailingUrl: String = ""
    private var lastLoadedTargetUrl: String = ""
    private var threeFingerMenuTriggered: Boolean = false

    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingDownload: PendingDownload? = null

    private data class PendingDownload(
        val url: String,
        val userAgent: String,
        val contentDisposition: String,
        val mimeType: String,
    )

    private val settingsLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult(),
    ) { result ->
        if (result.resultCode == SettingsActivity.RESULT_RETRY) {
            reloadCurrentOrTargetPage()
            return@registerForActivityResult
        }
        if (result.resultCode != RESULT_OK) return@registerForActivityResult

        val updated = configRepository.load()
        val previousUrl = currentConfig.buildSubpanelUrl()
        currentConfig = updated

        if (updated.launchMode == LaunchMode.COMPANION_WITH_FALLBACK &&
            CompanionAppLauncher.isInstalled(this) &&
            CompanionAppLauncher.launchSubpanel(this, updated.panelPath, updated.companionServerName)
        ) {
            configRepository.recordLastSuccessfulRoute(LastConnectionRoute.COMPANION)
            finishAndRemoveTask()
            return@registerForActivityResult
        }

        if (AppConfig.validateHttpsBaseUrl(updated.haBaseUrl) !is UrlValidationResult.Valid) {
            openSettings(isFirstRun = true)
            return@registerForActivityResult
        }

        val nextTargetUrl = updated.buildSubpanelUrl()
        if (mainFrameFailed || nextTargetUrl != previousUrl || nextTargetUrl != lastLoadedTargetUrl) {
            loadConfiguredSubpanel()
        }
    }

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult(),
    ) { result ->
        val callback = filePathCallback
        filePathCallback = null
        if (callback == null) return@registerForActivityResult

        val uris = WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
            ?: extractMultipleClipUris(result.resultCode, result.data)
        callback.onReceiveValue(uris)
    }

    private val storagePermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        val queued = pendingDownload
        pendingDownload = null
        if (granted && queued != null) {
            enqueueDownload(queued)
        } else if (queued != null) {
            Snackbar.make(binding.root, R.string.msg_download_failed, Snackbar.LENGTH_SHORT).show()
        }
    }

    private val backPressedCallback = object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() {
            if (binding.errorOverlay.visibility == View.VISIBLE) {
                isEnabled = false
                onBackPressedDispatcher.onBackPressed()
                return
            }

            if (navigateWebViewBackSkippingAuth()) {
                return
            }

            isEnabled = false
            onBackPressedDispatcher.onBackPressed()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)

        configRepository = ConfigRepository(this)
        currentConfig = configRepository.load()
        if (AppConfig.validateHttpsBaseUrl(currentConfig.haBaseUrl) !is UrlValidationResult.Valid) {
            openSettings(isFirstRun = true)
            finish()
            return
        }

        binding = ActivityMainWebviewBinding.inflate(layoutInflater)
        setContentView(binding.root)

        applyEdgeToEdgeInsets()
        onBackPressedDispatcher.addCallback(this, backPressedCallback)

        webView = binding.webView
        configureWebView(webView)
        setupSwipeRefresh()
        setupErrorButtons()
        setupQuickMenuTrigger()

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState)
            lastLoadedTargetUrl = currentConfig.buildSubpanelUrl()
            if (webView.url.isNullOrBlank()) {
                loadConfiguredSubpanel()
            }
        } else {
            loadConfiguredSubpanel()
            showQuickMenuHintIfNeeded()
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        if (::webView.isInitialized) {
            webView.saveState(outState)
        }
    }

    override fun onPause() {
        super.onPause()
        CookieManager.getInstance().flush()
        if (::webView.isInitialized) {
            webView.onPause()
        }
    }

    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized) {
            webView.onResume()
        }
    }

    override fun onStop() {
        super.onStop()
        CookieManager.getInstance().flush()
    }

    override fun onDestroy() {
        filePathCallback?.onReceiveValue(null)
        filePathCallback = null
        if (::webView.isInitialized) {
            (webView.parent as? ViewGroup)?.removeView(webView)
            webView.stopLoading()
            webView.destroy()
        }
        super.onDestroy()
    }

    override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
        when (ev.actionMasked) {
            MotionEvent.ACTION_DOWN -> threeFingerMenuTriggered = false
            MotionEvent.ACTION_POINTER_DOWN -> {
                if (ev.pointerCount >= 3 && !threeFingerMenuTriggered) {
                    threeFingerMenuTriggered = true
                    showQuickMenu()
                    return true
                }
            }
        }
        return super.dispatchTouchEvent(ev)
    }

    private fun applyEdgeToEdgeInsets() {
        ViewCompat.setOnApplyWindowInsetsListener(binding.rootContainer) { view, windowInsets ->
            val insets = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars()
                    or WindowInsetsCompat.Type.displayCutout()
                    or WindowInsetsCompat.Type.ime(),
            )
            view.updatePadding(
                left = insets.left,
                top = insets.top,
                right = insets.right,
                bottom = insets.bottom,
            )
            windowInsets
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView(targetWebView: WebView) {
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)

        targetWebView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportMultipleWindows(false)
            javaScriptCanOpenWindowsAutomatically = false
            mediaPlaybackRequiresUserGesture = false
            useWideViewPort = true
            loadWithOverviewMode = true
            cacheMode = WebSettings.LOAD_DEFAULT
            builtInZoomControls = false
            displayZoomControls = false
            val defaultUa = userAgentString.orEmpty()
            if (!defaultUa.contains(APP_USER_AGENT_TOKEN)) {
                userAgentString = "$defaultUa $APP_USER_AGENT_TOKEN".trim()
            }
        }

        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(targetWebView, true)

        targetWebView.addJavascriptInterface(
            ScrollStateBridge { atTop ->
                runOnUiThread {
                    isWebContentAtTop = atTop
                }
            },
            ScrollStateBridge.JS_INTERFACE_NAME,
        )

        targetWebView.webViewClient = buildWebViewClient()
        targetWebView.webChromeClient = buildWebChromeClient()
        targetWebView.setDownloadListener(buildDownloadListener())
    }

    private fun buildWebViewClient(): WebViewClient {
        return object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?,
            ): Boolean {
                val uri = request?.url ?: return false
                val decision = NavigationPolicy.decideNavigation(
                    targetUrl = uri.toString(),
                    configuredBaseUrl = currentConfig.haBaseUrl,
                    isRedirect = request.isRedirect,
                    hasUserGesture = request.hasGesture(),
                    configuredPanelPath = currentConfig.panelPath,
                )
                return when (decision) {
                    NavigationDecision.ALLOW_IN_WEBVIEW -> false
                    NavigationDecision.OPEN_EXTERNAL_BROWSER,
                    NavigationDecision.OPEN_EXTERNAL_SCHEME -> {
                        openExternalUri(uri)
                        true
                    }
                    NavigationDecision.BLOCK_INSECURE -> {
                        Snackbar.make(binding.root, R.string.msg_insecure_blocked, Snackbar.LENGTH_LONG)
                            .show()
                        true
                    }
                }
            }

            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                if (!url.isNullOrBlank() && !url.equals("about:blank", ignoreCase = true)) {
                    mainFrameFailed = false
                    binding.errorOverlay.visibility = View.GONE
                }
                binding.progressBar.visibility = View.VISIBLE
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                binding.progressBar.visibility = View.GONE
                binding.swipeRefresh.isRefreshing = false
                CookieManager.getInstance().flush()

                if (!mainFrameFailed) {
                    lastErrorState = null
                    lastFailingUrl = ""
                    binding.errorOverlay.visibility = View.GONE
                    if (!url.isNullOrBlank() && NavigationPolicy.isSameOrigin(url, currentConfig.haBaseUrl)) {
                        configRepository.recordLastSuccessfulRoute(LastConnectionRoute.WEBVIEW)
                    }
                }
                if (!url.isNullOrBlank() && NavigationPolicy.isSameOrigin(url, currentConfig.haBaseUrl)) {
                    view?.evaluateJavascript(ScrollStateBridge.SCROLL_MONITOR_JS, null)
                }
            }

            override fun onReceivedSslError(
                view: WebView?,
                handler: SslErrorHandler?,
                error: SslError?,
            ) {
                handler?.cancel()
                val failingUrl = error?.url
                val currentMainUrl = view?.url
                val isPrimaryHost = failingUrl.isNullOrBlank() ||
                    NavigationPolicy.isSameOrigin(failingUrl, currentConfig.haBaseUrl) ||
                    failingUrl == currentMainUrl
                if (isPrimaryHost) {
                    val primaryCode = error?.primaryError ?: WebErrorMapper.SSL_INVALID
                    showErrorState(
                        errorState = WebErrorMapper.mapSslError(
                            context = this@MainWebViewActivity,
                            primaryError = primaryCode,
                        ),
                        failingUrl = failingUrl ?: currentConfig.buildSubpanelUrl(),
                    )
                }
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?,
            ) {
                if (request == null || !request.isForMainFrame) return
                val errorCode = error?.errorCode ?: WebErrorMapper.ERROR_UNKNOWN
                val description = error?.description?.toString()
                if (errorCode == ERROR_UNKNOWN &&
                    description?.contains("ERR_ABORTED", ignoreCase = true) == true
                ) {
                    return
                }
                val failingUrl = request.url?.toString() ?: currentConfig.buildSubpanelUrl()
                showErrorState(
                    errorState = WebErrorMapper.mapNetworkError(
                        context = this@MainWebViewActivity,
                        errorCode = errorCode,
                        isOffline = !isNetworkConnected(),
                        description = description,
                    ),
                    failingUrl = failingUrl,
                )
            }

            override fun onReceivedHttpError(
                view: WebView?,
                request: WebResourceRequest?,
                errorResponse: WebResourceResponse?,
            ) {
                if (request == null || !request.isForMainFrame || errorResponse == null) return
                val statusCode = errorResponse.statusCode
                if (statusCode == 404 || statusCode >= 500) {
                    showErrorState(
                        errorState = WebErrorMapper.mapHttpError(
                            context = this@MainWebViewActivity,
                            statusCode = statusCode,
                            reasonPhrase = errorResponse.reasonPhrase,
                        ),
                        failingUrl = request.url?.toString() ?: currentConfig.buildSubpanelUrl(),
                    )
                }
            }

            override fun onRenderProcessGone(
                view: WebView?,
                detail: RenderProcessGoneDetail?,
            ): Boolean {
                recreateWebViewAfterCrash()
                return true
            }
        }
    }

    private fun buildWebChromeClient(): WebChromeClient {
        return object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                binding.progressBar.progress = newProgress
                if (newProgress >= 100) {
                    binding.progressBar.visibility = View.GONE
                } else if (binding.errorOverlay.visibility != View.VISIBLE) {
                    binding.progressBar.visibility = View.VISIBLE
                }
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?,
            ): Boolean {
                this@MainWebViewActivity.filePathCallback?.onReceiveValue(null)
                this@MainWebViewActivity.filePathCallback = filePathCallback

                val chooserIntent = try {
                    fileChooserParams?.createIntent()
                } catch (_: Exception) {
                    null
                } ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "*/*"
                }

                return try {
                    fileChooserLauncher.launch(chooserIntent)
                    true
                } catch (_: ActivityNotFoundException) {
                    this@MainWebViewActivity.filePathCallback?.onReceiveValue(null)
                    this@MainWebViewActivity.filePathCallback = null
                    Snackbar.make(binding.root, R.string.msg_file_chooser_failed, Snackbar.LENGTH_SHORT)
                        .show()
                    false
                }
            }
        }
    }

    private fun buildDownloadListener(): DownloadListener {
        return DownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            val parsed = Uri.parse(url)
            if (parsed.scheme?.lowercase() != "https") {
                Snackbar.make(binding.root, R.string.msg_download_unsupported, Snackbar.LENGTH_LONG)
                    .show()
                return@DownloadListener
            }

            val request = PendingDownload(
                url = url,
                userAgent = userAgent.orEmpty(),
                contentDisposition = contentDisposition.orEmpty(),
                mimeType = mimeType.orEmpty(),
            )
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
                ContextCompat.checkSelfPermission(
                    this,
                    Manifest.permission.WRITE_EXTERNAL_STORAGE,
                ) != PackageManager.PERMISSION_GRANTED
            ) {
                pendingDownload = request
                storagePermissionLauncher.launch(Manifest.permission.WRITE_EXTERNAL_STORAGE)
                return@DownloadListener
            }
            enqueueDownload(request)
        }
    }

    private fun enqueueDownload(download: PendingDownload) {
        try {
            val uri = Uri.parse(download.url)
            val fileName = URLUtil.guessFileName(
                download.url,
                download.contentDisposition,
                download.mimeType,
            )
            val request = DownloadManager.Request(uri).apply {
                if (download.mimeType.isNotBlank()) {
                    setMimeType(download.mimeType)
                }
                val cookies = CookieManager.getInstance().getCookie(download.url)
                if (!cookies.isNullOrBlank()) {
                    addRequestHeader("Cookie", cookies)
                }
                if (download.userAgent.isNotBlank()) {
                    addRequestHeader("User-Agent", download.userAgent)
                }
                setTitle(fileName)
                setDescription(getString(R.string.app_name))
                setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)
            }
            val dm = getSystemService(Context.DOWNLOAD_SERVICE) as? DownloadManager
            if (dm == null) {
                Snackbar.make(binding.root, R.string.msg_download_failed, Snackbar.LENGTH_SHORT).show()
                return
            }
            dm.enqueue(request)
            Snackbar.make(
                binding.root,
                getString(R.string.msg_download_started, fileName),
                Snackbar.LENGTH_SHORT,
            ).show()
        } catch (_: Exception) {
            Snackbar.make(binding.root, R.string.msg_download_failed, Snackbar.LENGTH_SHORT).show()
        }
    }

    private fun setupSwipeRefresh() {
        binding.swipeRefresh.setColorSchemeResources(R.color.sp_primary)
        binding.swipeRefresh.setOnChildScrollUpCallback { _, _ ->
            webView.scrollY > 0 || !isWebContentAtTop
        }
        binding.swipeRefresh.setOnRefreshListener {
            reloadCurrentOrTargetPage()
        }
    }

    private fun setupErrorButtons() {
        binding.retryButton.setOnClickListener {
            reloadCurrentOrTargetPage()
        }
        binding.errorSettingsButton.setOnClickListener {
            val activeError = lastErrorState
            if (activeError != null) {
                openConnectionPanelForError(activeError, lastFailingUrl)
            } else {
                openSettings(isFirstRun = false)
            }
        }
        binding.errorCompanionButton.setOnClickListener {
            openInCompanionAppOnce()
        }
    }

    private fun setupQuickMenuTrigger() {
        binding.quickMenuTrigger.setOnLongClickListener {
            showQuickMenu()
            true
        }
    }

    private fun loadConfiguredSubpanel() {
        val targetUrl = currentConfig.buildSubpanelUrl()
        lastLoadedTargetUrl = targetUrl
        mainFrameFailed = false
        hasOpenedConnectionPanelForCurrentError = false
        lastErrorState = null
        lastFailingUrl = ""
        isWebContentAtTop = true
        binding.errorOverlay.visibility = View.GONE
        binding.progressBar.visibility = View.VISIBLE
        webView.loadUrl(targetUrl)
    }

    private fun reloadCurrentOrTargetPage() {
        mainFrameFailed = false
        hasOpenedConnectionPanelForCurrentError = false
        lastErrorState = null
        lastFailingUrl = ""
        binding.errorOverlay.visibility = View.GONE
        binding.progressBar.visibility = View.VISIBLE
        val currentUrl = webView.url
        if (currentUrl.isNullOrBlank() ||
            currentUrl.equals("about:blank", ignoreCase = true) ||
            NavigationPolicy.decideNavigation(
                targetUrl = currentUrl,
                configuredBaseUrl = currentConfig.haBaseUrl,
                isRedirect = false,
                hasUserGesture = false,
            ) != NavigationDecision.ALLOW_IN_WEBVIEW
        ) {
            loadConfiguredSubpanel()
        } else {
            webView.reload()
        }
    }

    private fun showErrorState(errorState: WebErrorUiState, failingUrl: String) {
        mainFrameFailed = true
        lastErrorState = errorState
        lastFailingUrl = failingUrl
        binding.progressBar.visibility = View.GONE
        binding.swipeRefresh.isRefreshing = false
        binding.errorTitle.text = errorState.title
        binding.errorMessage.text = errorState.message
        binding.errorUrlText.text = getString(R.string.error_target_url, failingUrl)
        binding.errorCodeText.text = getString(R.string.error_code_label, errorState.detailCode)
        binding.errorCompanionButton.visibility =
            if (CompanionAppLauncher.isInstalled(this)) View.VISIBLE else View.GONE
        binding.errorOverlay.visibility = View.VISIBLE

        if (!hasOpenedConnectionPanelForCurrentError && !isFinishing && !isDestroyed) {
            hasOpenedConnectionPanelForCurrentError = true
            openConnectionPanelForError(errorState, failingUrl)
        }
    }

    private fun openConnectionPanelForError(errorState: WebErrorUiState, failingUrl: String) {
        val detailParts = buildString {
            if (failingUrl.isNotBlank()) {
                append(getString(R.string.error_target_url, failingUrl))
                append('\n')
            }
            append(getString(R.string.error_code_label, errorState.detailCode))
        }
        settingsLauncher.launch(
            SettingsActivity.createConnectionErrorIntent(
                context = this,
                title = errorState.title,
                message = errorState.message,
                detail = detailParts,
                allowRetry = true,
            ),
        )
    }

    private fun openInCompanionAppOnce() {
        val launched = CompanionAppLauncher.launchSubpanel(
            context = this,
            panelPath = currentConfig.panelPath,
            serverName = currentConfig.companionServerName,
        )
        if (!launched) {
            Snackbar.make(binding.root, R.string.msg_companion_launch_failed, Snackbar.LENGTH_SHORT)
                .show()
        }
    }

    private fun showQuickMenu() {
        val dialog = BottomSheetDialog(this)
        val sheetBinding = BottomSheetQuickMenuBinding.inflate(layoutInflater)
        sheetBinding.quickMenuTargetInfo.text = currentConfig.buildSubpanelUrl()

        sheetBinding.quickActionReload.setOnClickListener {
            dialog.dismiss()
            reloadCurrentOrTargetPage()
        }

        sheetBinding.quickActionGoPanel.setOnClickListener {
            dialog.dismiss()
            loadConfiguredSubpanel()
        }

        val companionInstalled = CompanionAppLauncher.isInstalled(this)
        sheetBinding.quickActionCompanion.visibility =
            if (companionInstalled) View.VISIBLE else View.GONE
        sheetBinding.quickActionCompanion.setOnClickListener {
            dialog.dismiss()
            openInCompanionAppOnce()
        }

        sheetBinding.quickActionSettings.setOnClickListener {
            dialog.dismiss()
            openSettings(isFirstRun = false)
        }

        dialog.setContentView(sheetBinding.root)
        dialog.show()
    }

    private fun showQuickMenuHintIfNeeded() {
        if (configRepository.hasShownQuickMenuHint()) return
        configRepository.markQuickMenuHintShown()
        Snackbar.make(binding.root, R.string.msg_quick_menu_hint, Snackbar.LENGTH_LONG)
            .setAction(R.string.msg_quick_menu_hint_action) {}
            .show()
    }

    private fun openSettings(isFirstRun: Boolean) {
        settingsLauncher.launch(SettingsActivity.createIntent(this, isFirstRun = isFirstRun))
    }

    private fun openExternalUri(uri: Uri) {
        val intent = Intent(Intent.ACTION_VIEW, uri)
        try {
            startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            Snackbar.make(binding.root, R.string.msg_no_external_app, Snackbar.LENGTH_SHORT).show()
        }
    }

    private fun navigateWebViewBackSkippingAuth(): Boolean {
        val history = webView.copyBackForwardList()
        var targetIndex = history.currentIndex - 1
        while (targetIndex >= 0 && NavigationPolicy.shouldSkipHistoryUrl(history.getItemAtIndex(targetIndex).url)) {
            targetIndex--
        }
        if (targetIndex < 0) return false
        val steps = targetIndex - history.currentIndex
        if (!webView.canGoBackOrForward(steps)) return false
        webView.goBackOrForward(steps)
        return true
    }

    private fun recreateWebViewAfterCrash() {
        val parent = webView.parent as? ViewGroup ?: return
        val index = parent.indexOfChild(webView)
        val layoutParams = webView.layoutParams
        parent.removeView(webView)
        webView.destroy()

        val replacement = WebView(this)
        replacement.id = R.id.webView
        replacement.layoutParams = layoutParams
        parent.addView(replacement, index)
        webView = replacement
        configureWebView(webView)
        loadConfiguredSubpanel()
    }

    private fun isNetworkConnected(): Boolean {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return false
        val network = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(network) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    private fun extractMultipleClipUris(resultCode: Int, data: Intent?): Array<Uri>? {
        if (resultCode != RESULT_OK || data == null) return null
        val clipData = data.clipData ?: return null
        if (clipData.itemCount <= 0) return null
        return Array(clipData.itemCount) { i -> clipData.getItemAt(i).uri }
    }

    companion object {
        const val APP_USER_AGENT_TOKEN = "SchichtPlanAndroidApp"

        fun createIntent(context: Context): Intent {
            return Intent(context, MainWebViewActivity::class.java)
        }
    }
}

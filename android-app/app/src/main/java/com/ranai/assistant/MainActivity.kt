package com.ranai.assistant

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.view.View
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ProgressBar
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import java.io.File
import java.io.IOException

class MainActivity : AppCompatActivity() {

    private lateinit var myWebView: WebView
    private lateinit var loadingSpinner: ProgressBar
    private lateinit var offlineOverlay: LinearLayout

    private var pendingWebPermissionRequest: PermissionRequest? = null
    private var pendingGeoOrigin: String? = null
    private var pendingGeoCallback: GeolocationPermissions.Callback? = null

    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null
    private var pendingFileChooserParams: WebChromeClient.FileChooserParams? = null
    private var pendingCameraImageUri: Uri? = null

    private val reconnectHandler = Handler(Looper.getMainLooper())
    private var reconnectAttempts = 0
    private val maxReconnectAttempts = 4
    private val reconnectRunnable = Runnable {
        if (::myWebView.isInitialized && offlineOverlay.visibility == View.VISIBLE) {
            offlineOverlay.visibility = View.GONE
            loadingSpinner.visibility = View.VISIBLE
            myWebView.loadUrl(appUrl)
        }
    }

    private val appUrl: String = BuildConfig.BACKEND_BASE_URL
        .takeIf { it.startsWith("https://") }
        ?: "https://ais-pre-pi6wjttqkmaj3jbn7imh22-960087952807.asia-northeast1.run.app"
    private val appHost: String = Uri.parse(appUrl).host?.lowercase().orEmpty()

    private val runtimePermissionsLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { results ->
            pendingWebPermissionRequest?.let { req ->
                pendingWebPermissionRequest = null
                val grantable = mutableListOf<String>()
                for (res in req.resources) {
                    if (res == PermissionRequest.RESOURCE_AUDIO_CAPTURE &&
                        (results[Manifest.permission.RECORD_AUDIO] ?: hasPermission(Manifest.permission.RECORD_AUDIO))
                    ) {
                        grantable.add(res)
                    } else if (res == PermissionRequest.RESOURCE_VIDEO_CAPTURE &&
                        (results[Manifest.permission.CAMERA] ?: hasPermission(Manifest.permission.CAMERA))
                    ) {
                        grantable.add(res)
                    }
                }
                if (grantable.isNotEmpty()) {
                    req.grant(grantable.toTypedArray())
                } else {
                    req.deny()
                }
            }

            pendingGeoCallback?.let { cb ->
                val origin = pendingGeoOrigin
                pendingGeoCallback = null
                pendingGeoOrigin = null
                val granted = hasPermission(Manifest.permission.ACCESS_FINE_LOCATION) ||
                    hasPermission(Manifest.permission.ACCESS_COARSE_LOCATION)
                cb.invoke(origin, granted, false)
            }

            val deferredCallback = fileChooserCallback
            val deferredParams = pendingFileChooserParams
            if (deferredCallback != null && deferredParams != null) {
                pendingFileChooserParams = null
                launchFileChooser(deferredParams)
            }
        }

    private val fileChooserLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val callback = fileChooserCallback ?: return@registerForActivityResult
            var uris: Array<Uri>? = null
            if (result.resultCode == Activity.RESULT_OK) {
                val data = result.data
                val clipData = data?.clipData
                if (clipData != null && clipData.itemCount > 0) {
                    uris = Array(clipData.itemCount) { index -> clipData.getItemAt(index).uri }
                } else if (data?.data != null) {
                    uris = arrayOf(data.data!!)
                } else if (pendingCameraImageUri != null) {
                    uris = arrayOf(pendingCameraImageUri!!)
                }
            }
            callback.onReceiveValue(uris)
            fileChooserCallback = null
            pendingCameraImageUri = null
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        myWebView = findViewById(R.id.webview)
        loadingSpinner = findViewById(R.id.loadingSpinner)
        offlineOverlay = findViewById(R.id.offlineOverlay)
        val retryButton: Button = findViewById(R.id.retryButton)

        retryButton.setOnClickListener {
            reconnectHandler.removeCallbacks(reconnectRunnable)
            reconnectAttempts = 0
            offlineOverlay.visibility = View.GONE
            loadingSpinner.visibility = View.VISIBLE
            myWebView.loadUrl(appUrl)
        }

        configureWebView()

        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (myWebView.canGoBack()) {
                        myWebView.goBack()
                    } else {
                        finish()
                    }
                }
            }
        )

        requestInitialPermissions()

        if (savedInstanceState != null) {
            myWebView.restoreState(savedInstanceState)
        } else {
            myWebView.loadUrl(appUrl)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        myWebView.setBackgroundColor(Color.parseColor("#081330"))
        myWebView.settings.apply {
            javaScriptEnabled = true
            javaScriptCanOpenWindowsAutomatically = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            setGeolocationEnabled(true)
            allowFileAccess = false
            allowContentAccess = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            cacheMode = WebSettings.LOAD_DEFAULT
            useWideViewPort = true
            loadWithOverviewMode = true
            userAgentString = userAgentString
                ?.replace("; wv)", ")")
                ?.replace("; wv;", ";")
                ?.plus(" RaniAIWebView/1.0")
        }

        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(myWebView, true)

        myWebView.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                offlineOverlay.visibility = View.GONE
                loadingSpinner.visibility = View.VISIBLE
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                if (url != null && (url.contains("__cookie_check.html") || url.contains("applet-auth-bridge"))) {
                    return
                }
                reconnectHandler.removeCallbacks(reconnectRunnable)
                reconnectAttempts = 0
                loadingSpinner.visibility = View.GONE
                CookieManager.getInstance().flush()
            }

            override fun onRenderProcessGone(
                view: WebView?,
                detail: RenderProcessGoneDetail?
            ): Boolean {
                loadingSpinner.visibility = View.GONE
                offlineOverlay.visibility = View.VISIBLE
                scheduleReconnect()
                return true
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                if (request != null && request.isForMainFrame) {
                    val code = error?.errorCode ?: 0
                    if (code == WebViewClient.ERROR_UNKNOWN || code == WebViewClient.ERROR_UNSUPPORTED_SCHEME) {
                        return
                    }
                    loadingSpinner.visibility = View.GONE
                    offlineOverlay.visibility = View.VISIBLE
                    scheduleReconnect()
                }
            }

            override fun onReceivedHttpError(
                view: WebView?,
                request: WebResourceRequest?,
                errorResponse: WebResourceResponse?
            ) {
                if (request != null && request.isForMainFrame &&
                    errorResponse != null && errorResponse.statusCode >= 500
                ) {
                    loadingSpinner.visibility = View.GONE
                    offlineOverlay.visibility = View.VISIBLE
                    scheduleReconnect()
                }
            }

            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val uri = request?.url ?: return false
                val scheme = uri.scheme?.lowercase().orEmpty()
                val host = uri.host?.lowercase().orEmpty()

                if (scheme == "javascript" || scheme == "file" || scheme == "content") {
                    return true
                }

                if (scheme == "geo" || scheme == "mailto" || scheme == "tel" ||
                    host.contains("maps.app.goo.gl") ||
                    (host.contains("google.com") && uri.path?.startsWith("/maps") == true)
                ) {
                    openExternalUri(uri)
                    return true
                }

                if (scheme == "https") {
                    if ((appHost.isNotBlank() && host == appHost) ||
                        host.endsWith(".run.app") ||
                        host.endsWith(".railway.app") ||
                        host.endsWith(".up.railway.app") ||
                        host == "aistudio.google.com" ||
                        host.endsWith(".aistudio.google.com") ||
                        host.contains("accounts.google.com") ||
                        host.contains("apis.google.com") ||
                        host.contains("oauth2.googleapis.com") ||
                        host.endsWith(".firebaseapp.com") ||
                        host.endsWith(".web.app") ||
                        host.contains("googleapis.com") ||
                        host.contains("gstatic.com") ||
                        host.contains("googleusercontent.com")
                    ) {
                        return false
                    }
                    openExternalUri(uri)
                    return true
                }

                return true
            }
        }

        myWebView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest?) {
                val req = request ?: return
                runOnUiThread {
                    val neededAndroidPerms = mutableListOf<String>()
                    val alreadyGrantable = mutableListOf<String>()

                    for (res in req.resources) {
                        when (res) {
                            PermissionRequest.RESOURCE_AUDIO_CAPTURE -> {
                                if (hasPermission(Manifest.permission.RECORD_AUDIO)) {
                                    alreadyGrantable.add(res)
                                } else {
                                    neededAndroidPerms.add(Manifest.permission.RECORD_AUDIO)
                                }
                            }
                            PermissionRequest.RESOURCE_VIDEO_CAPTURE -> {
                                if (hasPermission(Manifest.permission.CAMERA)) {
                                    alreadyGrantable.add(res)
                                } else {
                                    neededAndroidPerms.add(Manifest.permission.CAMERA)
                                }
                            }
                        }
                    }

                    if (neededAndroidPerms.isEmpty()) {
                        if (alreadyGrantable.isNotEmpty()) {
                            req.grant(alreadyGrantable.toTypedArray())
                        } else {
                            req.deny()
                        }
                    } else {
                        pendingWebPermissionRequest?.deny()
                        pendingWebPermissionRequest = req
                        runtimePermissionsLauncher.launch(neededAndroidPerms.toTypedArray())
                    }
                }
            }

            override fun onGeolocationPermissionsShowPrompt(
                origin: String?,
                callback: GeolocationPermissions.Callback?
            ) {
                if (callback == null || origin == null) return
                if (hasPermission(Manifest.permission.ACCESS_FINE_LOCATION) ||
                    hasPermission(Manifest.permission.ACCESS_COARSE_LOCATION)
                ) {
                    callback.invoke(origin, true, false)
                } else {
                    pendingGeoOrigin = origin
                    pendingGeoCallback = callback
                    runtimePermissionsLauncher.launch(
                        arrayOf(
                            Manifest.permission.ACCESS_FINE_LOCATION,
                            Manifest.permission.ACCESS_COARSE_LOCATION
                        )
                    )
                }
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                fileChooserCallback?.onReceiveValue(null)
                fileChooserCallback = filePathCallback

                if (fileChooserParams?.isCaptureEnabled == true && !hasPermission(Manifest.permission.CAMERA)) {
                    pendingFileChooserParams = fileChooserParams
                    runtimePermissionsLauncher.launch(arrayOf(Manifest.permission.CAMERA))
                    return true
                }

                return launchFileChooser(fileChooserParams)
            }
        }
    }

    private fun launchFileChooser(fileChooserParams: WebChromeClient.FileChooserParams?): Boolean {
        val cameraIntent = createCameraIntent()
        if (fileChooserParams?.isCaptureEnabled == true && cameraIntent != null) {
            return try {
                fileChooserLauncher.launch(cameraIntent)
                true
            } catch (_: ActivityNotFoundException) {
                clearPendingFileChooser()
                false
            }
        }

        val contentIntent = fileChooserParams?.createIntent()
            ?: Intent(Intent.ACTION_GET_CONTENT).setType("image/*")

        val chooser = Intent(Intent.ACTION_CHOOSER).apply {
            putExtra(Intent.EXTRA_INTENT, contentIntent)
            if (cameraIntent != null) {
                putExtra(Intent.EXTRA_INITIAL_INTENTS, arrayOf(cameraIntent))
            }
        }

        return try {
            fileChooserLauncher.launch(chooser)
            true
        } catch (_: ActivityNotFoundException) {
            clearPendingFileChooser()
            false
        }
    }

    private fun clearPendingFileChooser() {
        fileChooserCallback?.onReceiveValue(null)
        fileChooserCallback = null
        pendingFileChooserParams = null
        pendingCameraImageUri = null
    }

    private fun createCameraIntent(): Intent? {
        if (!hasPermission(Manifest.permission.CAMERA)) {
            return null
        }
        return try {
            val photoFile = File.createTempFile("rani_cam_", ".jpg", externalCacheDir ?: cacheDir)
            val uri = FileProvider.getUriForFile(
                this,
                "$packageName.fileprovider",
                photoFile
            )
            pendingCameraImageUri = uri
            Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                putExtra(MediaStore.EXTRA_OUTPUT, uri)
                addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
        } catch (_: IOException) {
            pendingCameraImageUri = null
            null
        } catch (_: IllegalArgumentException) {
            pendingCameraImageUri = null
            null
        }
    }

    private fun requestInitialPermissions() {
        val toRequest = mutableListOf<String>()
        if (!hasPermission(Manifest.permission.RECORD_AUDIO)) {
            toRequest.add(Manifest.permission.RECORD_AUDIO)
        }
        if (!hasPermission(Manifest.permission.CAMERA)) {
            toRequest.add(Manifest.permission.CAMERA)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            !hasPermission(Manifest.permission.POST_NOTIFICATIONS)
        ) {
            toRequest.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        if (toRequest.isNotEmpty()) {
            runtimePermissionsLauncher.launch(toRequest.toTypedArray())
        }
    }

    private fun hasPermission(permission: String): Boolean {
        return ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED
    }

    private fun openExternalUri(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (_: ActivityNotFoundException) {
            // No external handler installed for this URI scheme
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        if (::myWebView.isInitialized) {
            myWebView.saveState(outState)
        }
    }

    override fun onResume() {
        super.onResume()
        if (::myWebView.isInitialized) {
            myWebView.onResume()
        }
    }

    private fun scheduleReconnect() {
        if (reconnectAttempts >= maxReconnectAttempts) return
        val delaysMs = longArrayOf(3_000L, 6_000L, 12_000L, 20_000L)
        val delay = delaysMs[reconnectAttempts.coerceAtMost(delaysMs.lastIndex)]
        reconnectAttempts += 1
        reconnectHandler.removeCallbacks(reconnectRunnable)
        reconnectHandler.postDelayed(reconnectRunnable, delay)
    }

    override fun onPause() {
        reconnectHandler.removeCallbacks(reconnectRunnable)
        if (::myWebView.isInitialized) {
            myWebView.onPause()
        }
        super.onPause()
    }

    override fun onDestroy() {
        reconnectHandler.removeCallbacks(reconnectRunnable)
        if (::myWebView.isInitialized) {
            myWebView.destroy()
        }
        super.onDestroy()
    }
}

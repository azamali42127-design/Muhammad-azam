package com.ranai.assistant;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends AppCompatActivity {

    private WebView webView;
    private ProgressBar loadingSpinner;
    private LinearLayout offlineOverlay;

    private PermissionRequest pendingWebPermissionRequest;
    private String pendingGeoOrigin;
    private GeolocationPermissions.Callback pendingGeoCallback;

    private ValueCallback<Uri[]> fileChooserCallback;
    private WebChromeClient.FileChooserParams pendingFileChooserParams;
    private Uri pendingCameraImageUri;

    private final ActivityResultLauncher<String[]> runtimePermissionsLauncher =
        registerForActivityResult(
            new ActivityResultContracts.RequestMultiplePermissions(),
            results -> {
                if (pendingWebPermissionRequest != null) {
                    PermissionRequest req = pendingWebPermissionRequest;
                    pendingWebPermissionRequest = null;
                    List<String> grantable = new ArrayList<>();
                    for (String res : req.getResources()) {
                        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)
                            && Boolean.TRUE.equals(results.getOrDefault(
                                Manifest.permission.RECORD_AUDIO,
                                hasPermission(Manifest.permission.RECORD_AUDIO)))) {
                            grantable.add(res);
                        } else if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)
                            && Boolean.TRUE.equals(results.getOrDefault(
                                Manifest.permission.CAMERA,
                                hasPermission(Manifest.permission.CAMERA)))) {
                            grantable.add(res);
                        }
                    }
                    if (!grantable.isEmpty()) {
                        req.grant(grantable.toArray(new String[0]));
                    } else {
                        req.deny();
                    }
                }

                if (pendingGeoCallback != null) {
                    GeolocationPermissions.Callback cb = pendingGeoCallback;
                    String origin = pendingGeoOrigin;
                    pendingGeoCallback = null;
                    pendingGeoOrigin = null;
                    boolean granted = hasPermission(Manifest.permission.ACCESS_FINE_LOCATION)
                        || hasPermission(Manifest.permission.ACCESS_COARSE_LOCATION);
                    cb.invoke(origin, granted, false);
                }

                if (fileChooserCallback != null && pendingFileChooserParams != null) {
                    WebChromeClient.FileChooserParams params = pendingFileChooserParams;
                    pendingFileChooserParams = null;
                    launchFileChooser(params);
                }
            }
        );

    private final ActivityResultLauncher<Intent> fileChooserLauncher =
        registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                if (fileChooserCallback == null) {
                    return;
                }
                Uri[] uris = null;
                if (result.getResultCode() == Activity.RESULT_OK) {
                    Intent data = result.getData();
                    if (data != null && data.getClipData() != null && data.getClipData().getItemCount() > 0) {
                        int count = data.getClipData().getItemCount();
                        uris = new Uri[count];
                        for (int i = 0; i < count; i++) {
                            uris[i] = data.getClipData().getItemAt(i).getUri();
                        }
                    } else if (data != null && data.getData() != null) {
                        uris = new Uri[] { data.getData() };
                    } else if (pendingCameraImageUri != null) {
                        uris = new Uri[] { pendingCameraImageUri };
                    }
                }
                fileChooserCallback.onReceiveValue(uris);
                fileChooserCallback = null;
                pendingCameraImageUri = null;
            }
        );

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        webView = findViewById(R.id.raniWebView);
        loadingSpinner = findViewById(R.id.loadingSpinner);
        offlineOverlay = findViewById(R.id.offlineOverlay);
        Button retryButton = findViewById(R.id.retryButton);

        retryButton.setOnClickListener(v -> {
            offlineOverlay.setVisibility(View.GONE);
            loadingSpinner.setVisibility(View.VISIBLE);
            webView.loadUrl(BuildConfig.APP_URL);
        });

        configureWebView();

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack();
                } else {
                    finish();
                }
            }
        });

        requestInitialVoicePermissions();

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            boolean startLive = getIntent() != null && getIntent().getBooleanExtra("extra_start_live_call", false);
            webView.loadUrl(startLive ? BuildConfig.APP_URL + "?wake=1" : BuildConfig.APP_URL);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent != null && intent.getBooleanExtra("extra_start_live_call", false) && webView != null) {
            webView.loadUrl(BuildConfig.APP_URL + "?wake=1");
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView() {
        webView.setBackgroundColor(Color.parseColor("#081330"));

        android.content.SharedPreferences prefs = getSharedPreferences("rani_apk_prefs", MODE_PRIVATE);
        int savedVersionCode = prefs.getInt("last_version_code", 0);
        if (savedVersionCode != BuildConfig.VERSION_CODE) {
            webView.clearCache(true);
            webView.clearFormData();
            prefs.edit().putInt("last_version_code", BuildConfig.VERSION_CODE).apply();
        }

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setGeolocationEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        String defaultUa = settings.getUserAgentString();
        if (defaultUa != null) {
            settings.setUserAgentString(defaultUa.replace("; wv)", ")").replace("; wv;", ";") + " RaniAIWebView/" + BuildConfig.VERSION_NAME);
        }

        webView.addJavascriptInterface(new RaniAndroidBridge(this), "RaniAndroidBridge");

        webView.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) -> {
            if (url != null && (url.startsWith("https://") || url.startsWith("http://"))) {
                openExternalUri(Uri.parse(url));
            }
        });

        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(webView, true);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                offlineOverlay.setVisibility(View.GONE);
                loadingSpinner.setVisibility(View.VISIBLE);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (url != null && (url.contains("__cookie_check.html") || url.contains("applet-auth-bridge"))) {
                    return;
                }
                loadingSpinner.setVisibility(View.GONE);
                CookieManager.getInstance().flush();
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                loadingSpinner.setVisibility(View.GONE);
                offlineOverlay.setVisibility(View.VISIBLE);
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    loadingSpinner.setVisibility(View.GONE);
                    offlineOverlay.setVisibility(View.VISIBLE);
                }
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request, android.webkit.WebResourceResponse errorResponse) {
                if (request != null && request.isForMainFrame() && errorResponse != null && errorResponse.getStatusCode() >= 500) {
                    loadingSpinner.setVisibility(View.GONE);
                    offlineOverlay.setVisibility(View.VISIBLE);
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null) {
                    return false;
                }
                String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase() : "";
                String host = uri.getHost() != null ? uri.getHost().toLowerCase() : "";

                if ("javascript".equals(scheme) || "file".equals(scheme) || "content".equals(scheme)) {
                    return true;
                }

                if ("geo".equals(scheme) || "mailto".equals(scheme) || "tel".equals(scheme)
                    || host.contains("maps.app.goo.gl")
                    || (host.contains("google.com") && uri.getPath() != null && uri.getPath().startsWith("/maps"))) {
                    openExternalUri(uri);
                    return true;
                }

                if ("https".equals(scheme)) {
                    if (host.endsWith(".run.app")
                        || host.equals("aistudio.google.com")
                        || host.endsWith(".aistudio.google.com")
                        || host.contains("accounts.google.com")
                        || host.contains("apis.google.com")
                        || host.contains("oauth2.googleapis.com")
                        || host.contains("gstatic.com")
                        || host.contains("googleusercontent.com")) {
                        return false;
                    }
                    openExternalUri(uri);
                    return true;
                }

                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> {
                    List<String> neededAndroidPerms = new ArrayList<>();
                    List<String> alreadyGrantable = new ArrayList<>();

                    for (String res : request.getResources()) {
                        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                            if (hasPermission(Manifest.permission.RECORD_AUDIO)) {
                                alreadyGrantable.add(res);
                            } else {
                                neededAndroidPerms.add(Manifest.permission.RECORD_AUDIO);
                            }
                        } else if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)) {
                            if (hasPermission(Manifest.permission.CAMERA)) {
                                alreadyGrantable.add(res);
                            } else {
                                neededAndroidPerms.add(Manifest.permission.CAMERA);
                            }
                        }
                    }

                    if (neededAndroidPerms.isEmpty()) {
                        if (!alreadyGrantable.isEmpty()) {
                            request.grant(alreadyGrantable.toArray(new String[0]));
                        } else {
                            request.deny();
                        }
                    } else {
                        if (pendingWebPermissionRequest != null) {
                            pendingWebPermissionRequest.deny();
                        }
                        pendingWebPermissionRequest = request;
                        runtimePermissionsLauncher.launch(neededAndroidPerms.toArray(new String[0]));
                    }
                });
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                if (hasPermission(Manifest.permission.ACCESS_FINE_LOCATION)
                    || hasPermission(Manifest.permission.ACCESS_COARSE_LOCATION)) {
                    callback.invoke(origin, true, false);
                } else {
                    pendingGeoOrigin = origin;
                    pendingGeoCallback = callback;
                    runtimePermissionsLauncher.launch(new String[] {
                        Manifest.permission.ACCESS_FINE_LOCATION,
                        Manifest.permission.ACCESS_COARSE_LOCATION
                    });
                }
            }

            @Override
            public boolean onShowFileChooser(
                WebView view,
                ValueCallback<Uri[]> filePathCallback,
                FileChooserParams fileChooserParams
            ) {
                if (fileChooserCallback != null) {
                    fileChooserCallback.onReceiveValue(null);
                    fileChooserCallback = null;
                }
                fileChooserCallback = filePathCallback;

                if (fileChooserParams != null && fileChooserParams.isCaptureEnabled()
                    && !hasPermission(Manifest.permission.CAMERA)) {
                    pendingFileChooserParams = fileChooserParams;
                    runtimePermissionsLauncher.launch(new String[] { Manifest.permission.CAMERA });
                    return true;
                }

                return launchFileChooser(fileChooserParams);
            }
        });
    }

    private boolean launchFileChooser(WebChromeClient.FileChooserParams fileChooserParams) {
        Intent cameraIntent = createCameraIntent();
        if (fileChooserParams != null && fileChooserParams.isCaptureEnabled() && cameraIntent != null) {
            try {
                fileChooserLauncher.launch(cameraIntent);
                return true;
            } catch (ActivityNotFoundException ex) {
                clearPendingFileChooser();
                return false;
            }
        }

        Intent contentIntent = fileChooserParams != null
            ? fileChooserParams.createIntent()
            : new Intent(Intent.ACTION_GET_CONTENT).setType("image/*");

        Intent chooser = new Intent(Intent.ACTION_CHOOSER);
        chooser.putExtra(Intent.EXTRA_INTENT, contentIntent);
        if (cameraIntent != null) {
            chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[] { cameraIntent });
        }

        try {
            fileChooserLauncher.launch(chooser);
            return true;
        } catch (ActivityNotFoundException ex) {
            clearPendingFileChooser();
            return false;
        }
    }

    private void clearPendingFileChooser() {
        if (fileChooserCallback != null) {
            fileChooserCallback.onReceiveValue(null);
            fileChooserCallback = null;
        }
        pendingFileChooserParams = null;
        pendingCameraImageUri = null;
    }

    private Intent createCameraIntent() {
        if (!hasPermission(Manifest.permission.CAMERA)) {
            return null;
        }
        try {
            File photoFile = File.createTempFile("rani_cam_", ".jpg", getExternalCacheDir());
            pendingCameraImageUri = FileProvider.getUriForFile(
                this,
                getPackageName() + ".fileprovider",
                photoFile
            );
            Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            intent.putExtra(MediaStore.EXTRA_OUTPUT, pendingCameraImageUri);
            intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            return intent;
        } catch (IOException | IllegalArgumentException ex) {
            pendingCameraImageUri = null;
            return null;
        }
    }

    private void requestInitialVoicePermissions() {
        List<String> toRequest = new ArrayList<>();
        if (!hasPermission(Manifest.permission.RECORD_AUDIO)) {
            toRequest.add(Manifest.permission.RECORD_AUDIO);
        }
        if (!hasPermission(Manifest.permission.CAMERA)) {
            toRequest.add(Manifest.permission.CAMERA);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && !hasPermission(Manifest.permission.POST_NOTIFICATIONS)) {
            toRequest.add(Manifest.permission.POST_NOTIFICATIONS);
        }
        if (!toRequest.isEmpty()) {
            runtimePermissionsLauncher.launch(toRequest.toArray(new String[0]));
        }
    }

    private boolean hasPermission(String permission) {
        return ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED;
    }

    private void openExternalUri(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException ignored) {
            // No external handler installed for this URI scheme
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) {
            webView.saveState(outState);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
        }
    }

    @Override
    protected void onPause() {
        if (webView != null) {
            webView.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}

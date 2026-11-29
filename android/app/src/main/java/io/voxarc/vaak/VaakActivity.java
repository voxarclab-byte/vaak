package io.voxarc.vaak;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Bundle;
import android.net.Uri;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.util.ArrayList;

public class VaakActivity extends Activity {
    private static final int PROJECTION_REQUEST = 42;
    private static final int PERMISSION_REQUEST = 43;
    private static final int PENDING_NONE = 0;
    private static final int PENDING_MIC = 1;
    private static final int PENDING_CALL = 2;
    private static final int PENDING_WEB = 3;

    private WebView webView;
    private PermissionRequest pendingWebPermission;
    private int pendingAction = PENDING_NONE;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        webView = new WebView(this);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return routeNavigation(request == null ? null : request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return routeNavigation(url == null ? null : Uri.parse(url));
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> handleWebPermission(request));
            }
        });
        webView.addJavascriptInterface(new NativeBridge(this, webView), "VaakNative");
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }
        setContentView(webView);
        webView.loadUrl(startUrl());
    }

    private String startUrl() {
        return LaunchPolicy.url(this, getIntent());
    }

    private static boolean httpUrl(Uri uri) {
        if (uri == null) return false;
        String scheme = uri.getScheme();
        return "https".equalsIgnoreCase(scheme) || "http".equalsIgnoreCase(scheme);
    }

    /** True when the URL belongs to the page this app ships with (the only origin that may use VaakNative). */
    private boolean ownPage(Uri uri) {
        if (!httpUrl(uri) || uri.getHost() == null) return false;
        Uri home = Uri.parse(LaunchPolicy.url(this, null));
        if (uri.getHost().equalsIgnoreCase(home.getHost())) return "https".equalsIgnoreCase(uri.getScheme());
        // Debug builds may browse the local dev server; release builds never get here.
        return LaunchPolicy.allowsHost(uri.getHost());
    }

    /**
     * Returns true to cancel the WebView navigation. The app's own pages load in place.
     * Any other web link opens in the user's browser, so the WebView and its native bridge
     * never render a page from another site. Non-web schemes are dropped.
     */
    private boolean routeNavigation(Uri uri) {
        if (ownPage(uri)) return false;
        if (httpUrl(uri)) {
            try {
                Intent view = new Intent(Intent.ACTION_VIEW, uri);
                view.addCategory(Intent.CATEGORY_BROWSABLE);
                startActivity(view);
            } catch (RuntimeException ignored) {
                // No browser installed: the link is simply not opened.
            }
        }
        return true;
    }

    void beginMic() {
        if (!ensureCapturePermissions(PENDING_MIC)) return;
        RecordService.startMic(this, webView);
    }

    void beginCallAudio() {
        if (!ensureCapturePermissions(PENDING_CALL)) return;
        requestProjection();
    }

    private boolean ensureCapturePermissions(int action) {
        ArrayList<String> missing = new ArrayList<>();
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            missing.add(Manifest.permission.RECORD_AUDIO);
        }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            missing.add(Manifest.permission.POST_NOTIFICATIONS);
        }
        if (missing.isEmpty()) return true;
        pendingAction = action;
        requestPermissions(missing.toArray(new String[0]), PERMISSION_REQUEST);
        return false;
    }

    private void handleWebPermission(PermissionRequest request) {
        boolean audio = false;
        for (String resource : request.getResources()) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) audio = true;
        }
        if (!audio) {
            request.deny();
            return;
        }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            pendingWebPermission = request;
            ensureCapturePermissions(PENDING_WEB);
            return;
        }
        request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != PERMISSION_REQUEST) return;
        boolean micGranted = checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        int action = pendingAction;
        pendingAction = PENDING_NONE;
        if (!micGranted) {
            if (pendingWebPermission != null) {
                pendingWebPermission.deny();
                pendingWebPermission = null;
            }
            NativeBridge.deliver(webView, null, "Microphone permission was denied. Allow the microphone for Vaak, then tap Record again.");
            return;
        }
        if (action == PENDING_WEB && pendingWebPermission != null) {
            pendingWebPermission.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
            pendingWebPermission = null;
            return;
        }
        if (action == PENDING_MIC) RecordService.startMic(this, webView);
        if (action == PENDING_CALL) requestProjection();
    }

    void requestProjection() {
        if (Build.VERSION.SDK_INT < 29) {
            NativeBridge.deliver(webView, null, "Call audio needs Android 10 or newer. The microphone still works.");
            return;
        }
        MediaProjectionManager manager = (MediaProjectionManager) getSystemService(MEDIA_PROJECTION_SERVICE);
        startActivityForResult(manager.createScreenCaptureIntent(), PROJECTION_REQUEST);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != PROJECTION_REQUEST) return;
        if (resultCode == RESULT_OK && data != null) {
            RecordService.startPlayback(this, webView, resultCode, data);
        } else {
            NativeBridge.deliver(webView, null, "Call audio was cancelled. Vaak did not start capturing.");
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }
}

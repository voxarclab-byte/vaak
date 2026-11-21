package io.voxarc.vaak;

import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

public class NativeBridge {
    private final VaakActivity activity;
    private final WebView webView;

    NativeBridge(VaakActivity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
    }

    @JavascriptInterface
    public boolean isAvailable() {
        return true;
    }

    @JavascriptInterface
    public void startMic() {
        activity.runOnUiThread(() -> RecordService.startMic(activity));
    }

    @JavascriptInterface
    public void startCallAudio() {
        activity.runOnUiThread(activity::requestProjection);
    }

    @JavascriptInterface
    public void stop() {
        activity.runOnUiThread(() -> RecordService.stop(activity, webView));
    }

    static void deliver(WebView webView, byte[] bytes, String note) {
        if (webView == null) return;
        String payload = bytes == null ? "" : Base64.encodeToString(bytes, Base64.NO_WRAP);
        String safeNote = note == null ? "" : note.replace("'", "");
        webView.post(() -> webView.evaluateJavascript(
            "window.vaakOnNativeAudio && window.vaakOnNativeAudio('" + payload + "','" + safeNote + "')",
            null
        ));
    }
}

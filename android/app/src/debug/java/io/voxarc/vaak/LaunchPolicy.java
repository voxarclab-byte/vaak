package io.voxarc.vaak;

import android.app.Activity;
import android.content.Intent;

/**
 * Debug builds may point at the local dev server. Only loopback hosts are accepted.
 * This class is not in the release APK.
 */
final class LaunchPolicy {
    private LaunchPolicy() {}

    static String url(Activity activity, Intent intent) {
        String extra = intent == null ? null : intent.getStringExtra("url");
        if (extra != null && (extra.startsWith("http://127.0.0.1:") || extra.startsWith("http://10.0.2.2:"))) {
            return extra;
        }
        return activity.getString(R.string.launchUrl);
    }

    static boolean allowsHost(String host) {
        return "127.0.0.1".equals(host) || "10.0.2.2".equals(host);
    }
}

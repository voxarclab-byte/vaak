package io.voxarc.vaak;

import android.app.Activity;
import android.content.Intent;

/**
 * Release builds always open the baked-in site. Intent extras and VIEW data are ignored
 * so another app cannot choose the page loaded into the WebView.
 */
final class LaunchPolicy {
    private LaunchPolicy() {}

    static String url(Activity activity, Intent intent) {
        return activity.getString(R.string.launchUrl);
    }

    static boolean allowsHost(String host) {
        return false;
    }
}

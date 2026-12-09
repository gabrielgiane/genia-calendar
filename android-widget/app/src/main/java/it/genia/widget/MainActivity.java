package it.genia.widget;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import androidx.browser.customtabs.CustomTabsIntent;

public class MainActivity extends Activity {
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        String mode = getIntent().getStringExtra("genia_mode");
        if (!"voice".equals(mode)) mode = "chat";
        Uri uri = Uri.parse("https://gabriele-gianelli.github.io/genia-calendar/?geniaWidget=" + mode);
        CustomTabsIntent tabs = new CustomTabsIntent.Builder()
                .setShowTitle(true)
                .setUrlBarHidingEnabled(true)
                .build();
        tabs.launchUrl(this, uri);
        finish();
    }
}
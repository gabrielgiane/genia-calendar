package it.genia.widget;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.graphics.Color;
import android.graphics.Typeface;
import android.view.Gravity;
import android.widget.LinearLayout;
import android.widget.ImageView;
import android.widget.Button;
import android.graphics.drawable.Drawable;

import androidx.browser.customtabs.CustomTabsIntent;

public class MainActivity extends Activity {
    private static final int REQUEST_AUDIO = 701;
    private static final String APP_URL = "https://gabrielgiane.github.io/genia-calendar/";
    private WebView webView;
    private ProgressBar progress;
    private boolean voiceOnOpen = false;
    private boolean pageReady = false;
    private boolean wakeEnabled = false;
    private Button wakeButton;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(8,19,41));
        getWindow().setNavigationBarColor(Color.rgb(8,19,41));
        buildScreen();
        handleLaunchIntent(getIntent());
        if (state == null) webView.loadUrl(APP_URL);
        else webView.restoreState(state);
        if (!voiceOnOpen) ensureWakeWordPermissionAndStart();
    }

    private void buildScreen() {
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(8,19,41));
        webView = new WebView(this);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setSupportMultipleWindows(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setLoadsImagesAutomatically(true);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);
        webView.addJavascriptInterface(new GeniaBridge(), "GeniaNative");
        webView.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUrl(request.getUrl());
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUrl(Uri.parse(url));
            }
            @Override public void onPageFinished(WebView view, String url) {
                pageReady = true;
                if (voiceOnOpen) startVoiceFromPage();
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView view, int value) {
                progress.setProgress(value);
                progress.setVisibility(value >= 100 ? View.GONE : View.VISIBLE);
            }
            @Override public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> {
                    boolean audio = false;
                    for (String resource : request.getResources()) {
                        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) audio = true;
                    }
                    if (audio && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED)
                        request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                    else request.deny();
                });
            }
        });
        root.addView(webView, new FrameLayout.LayoutParams(-1,-1));
        wakeButton = new Button(this);
        wakeButton.setText("🎙 Ciao Genia: attivo");
        wakeButton.setTextSize(12);
        wakeButton.setOnClickListener(v -> toggleWakeWord());
        FrameLayout.LayoutParams wp = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.END);
        wp.setMargins(0, 0, dp(16), dp(20));
        root.addView(wakeButton, wp);

        LinearLayout loading = new LinearLayout(this);
        loading.setOrientation(LinearLayout.VERTICAL);
        loading.setGravity(Gravity.CENTER);
        loading.setBackgroundColor(Color.rgb(8,19,41));
        TextView mark = new TextView(this);
        mark.setText("G✦");
        mark.setTextColor(Color.rgb(53,223,255));
        mark.setTextSize(54);
        mark.setTypeface(Typeface.DEFAULT_BOLD);
        mark.setGravity(Gravity.CENTER);
        loading.addView(mark, new LinearLayout.LayoutParams(-1, -2));
        TextView title = new TextView(this);
        title.setText("GENIA AI");
        title.setTextColor(Color.WHITE);
        title.setTextSize(20);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setGravity(Gravity.CENTER);
        loading.addView(title);
        TextView sub = new TextView(this);
        sub.setText("Il tuo assistente personale");
        sub.setTextColor(Color.rgb(174,194,220));
        sub.setTextSize(13);
        sub.setGravity(Gravity.CENTER);
        loading.addView(sub);
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        FrameLayout.LayoutParams pp = new FrameLayout.LayoutParams(-1, 4, Gravity.BOTTOM);
        root.addView(progress, pp);
        setContentView(root);
        webView.setBackgroundColor(Color.rgb(8,19,41));
    }

    private boolean handleUrl(Uri uri) {
        String scheme = uri.getScheme() == null ? "" : uri.getScheme();
        if ("it.genia.widget".equals(scheme) && "auth-callback".equals(uri.getHost())) {
            String code = uri.getQueryParameter("code");
            if (code != null) exchangeNativeAuthCode(code);
            return true;
        }
        if ("http".equals(scheme) || "https".equals(scheme)) {
            String host = uri.getHost() == null ? "" : uri.getHost();
            if (host.equals("accounts.google.com") || host.equals("oauth2.googleapis.com")) {
                try { new CustomTabsIntent.Builder().build().launchUrl(this, uri); }
                catch (Exception ignored) { }
                return true;
            }
            return false;
        }
        try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); } catch (Exception ignored) { }
        return true;
    }

    private void exchangeNativeAuthCode(String code) {
        String safe = org.json.JSONObject.quote(code);
        webView.evaluateJavascript("(async()=>{try{if(window.geniaHandleNativeAuthCallback){await window.geniaHandleNativeAuthCallback(" + safe + ");}else{window.__geniaPendingAuthCode=" + safe + ";}}catch(e){console.error('Genia OAuth callback',e);}})();", null);
    }

    private int dp(int value) { return (int)(value * getResources().getDisplayMetrics().density + 0.5f); }

    private void ensureWakeWordPermissionAndStart() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) startWakeWordService();
        else if (Build.VERSION.SDK_INT >= 23) requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQUEST_AUDIO);
    }

    private void toggleWakeWord() {
        if (wakeEnabled) {
            stopService(new Intent(this, WakeWordService.class));
            wakeEnabled = false;
            wakeButton.setText("🎙 Attiva «Ciao Genia»");
        } else if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            startWakeWordService();
        } else requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQUEST_AUDIO);
    }

    private void startWakeWordService() {
        Intent i = new Intent(this, WakeWordService.class).setAction(WakeWordService.ACTION_START);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(i); else startService(i);
        wakeEnabled = true;
        if (wakeButton != null) wakeButton.setText("🎙 Ciao Genia: attivo");
    }

    private void handleLaunchIntent(Intent intent) {
        if (intent == null) return;
        voiceOnOpen = "voice".equals(intent.getStringExtra("genia_mode"));
        if (voiceOnOpen) { stopService(new Intent(this, WakeWordService.class)); wakeEnabled = false; if (wakeButton != null) wakeButton.setText("🎙 Attiva «Ciao Genia»"); }
        if (voiceOnOpen && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQUEST_AUDIO);
        }
    }

    private void startVoiceFromPage() {
        voiceOnOpen = false;
        webView.postDelayed(() -> webView.evaluateJavascript(
            "(function(){var b=document.getElementById('geniaAIMic');if(b){b.click();}})();", null), 900);
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent.getData() != null && "it.genia.widget".equals(intent.getData().getScheme())) {
            Uri data = intent.getData();
            if (data != null && "auth-callback".equals(data.getHost())) {
                String code = data.getQueryParameter("code");
                if (code != null) exchangeNativeAuthCode(code);
                return;
            }
        }
        handleLaunchIntent(intent);
        if (pageReady && voiceOnOpen) startVoiceFromPage();
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == REQUEST_AUDIO && results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
            if (voiceOnOpen) { if (pageReady) startVoiceFromPage(); }
            else startWakeWordService();
        }
    }

    @Override protected void onSaveInstanceState(Bundle outState) {
        if (webView != null) webView.saveState(outState);
        super.onSaveInstanceState(outState);
    }

    @Override public void onBackPressed() {
        if (webView != null && webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    private class GeniaBridge {
        @android.webkit.JavascriptInterface public void openAuthUrl(String url) {
            runOnUiThread(() -> {
                try { new CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(MainActivity.this, Uri.parse(url)); }
                catch (Exception e) { webView.evaluateJavascript("alert('Non riesco ad aprire Google.');", null); }
            });
        }
        @android.webkit.JavascriptInterface public void startWakeWord() {
            runOnUiThread(() -> {
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQUEST_AUDIO);
                    return;
                }
                startWakeWordService();
            });
        }
        @android.webkit.JavascriptInterface public void stopWakeWord() {
            runOnUiThread(() -> { stopService(new Intent(MainActivity.this, WakeWordService.class)); wakeEnabled = false; if (wakeButton != null) wakeButton.setText("🎙 Attiva «Ciao Genia»"); });
        }
        @android.webkit.JavascriptInterface public void openExternal(String url) {
            runOnUiThread(() -> {
                try { new CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(MainActivity.this, Uri.parse(url)); }
                catch (Exception ignored) { }
            });
        }
    }
}

package it.genia.widget;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.provider.ContactsContract;
import android.provider.MediaStore;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.util.Base64;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.RecognizerIntent;
import android.speech.RecognitionListener;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.WebChromeClient;
import android.webkit.ValueCallback;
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
import android.graphics.drawable.GradientDrawable;
import android.widget.ScrollView;
import android.widget.Toast;

import androidx.browser.customtabs.CustomTabsIntent;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

public class MainActivity extends Activity {
    private static final int REQUEST_AUDIO = 701;
    private static final int REQUEST_NOTIFICATIONS = 702;
    private static final int REQUEST_APP_NOTIFICATIONS = 703;
    private static final int REQUEST_FILE_CHOOSER = 704;
    private static final int REQUEST_CONTACT_PICKER = 705;
    private static final String STATE_CONTACT_PICKER_TARGET = "genia_contact_picker_target";
    private ValueCallback<Uri[]> pendingFileChooserCallback;
    // Modulo che ha chiesto la rubrica: "messages" oppure "birthday".
    private String pendingContactPickerTarget;
    private String pendingNativeEventId;
    private String pendingNativeEventDate;
    private String pendingNativeSection;
    private String pendingNativeSectionId;
    // Download blob: (backup) in attesa del contenuto letto via JavaScript:
    // il bridge accetta il salvataggio solo subito dopo una richiesta vera.
    private String pendingBlobDownloadName;
    private String pendingBlobDownloadMime;
    private long pendingBlobDownloadAt = 0;
    private static final String APP_URL = "https://gabrielgiane.github.io/genia-calendar/";
    private WebView webView;
    private ProgressBar progress;
    private LinearLayout loadingView;
    private TextView loadingSub;
    private boolean loadingFailed = false;
    private boolean voiceOnOpen = false;
    private boolean chatOnOpen = false;
    private boolean pageReady = false;
    private boolean wakeEnabled = false;
    private Button wakeButton;
    private LinearLayout setupPanel;
    private TextView wakeStatus;
    private SpeechRecognizer speechRecognizer;
    private TextToSpeech textToSpeech;
    private boolean textToSpeechReady = false;
    private String pendingSpeechText;
    private String pendingAuthCode;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (state != null) {
            pendingContactPickerTarget = state.getString(STATE_CONTACT_PICKER_TARGET);
        }
        // Disattiva eventuali vecchie sessioni di ascolto continuo rimaste attive dopo l'aggiornamento.
        stopService(new Intent(this, WakeWordService.class));
        getWindow().setStatusBarColor(Color.rgb(8,19,41));
        getWindow().setNavigationBarColor(Color.rgb(8,19,41));
        textToSpeech = new TextToSpeech(this, status -> {
            if (status == TextToSpeech.SUCCESS) {
                int language = textToSpeech.setLanguage(Locale.ITALY);
                textToSpeechReady = language != TextToSpeech.LANG_MISSING_DATA && language != TextToSpeech.LANG_NOT_SUPPORTED;
                if (textToSpeechReady) {
                    textToSpeech.setSpeechRate(1.0f);
                    textToSpeech.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                        @Override public void onStart(String utteranceId) { }
                        @Override public void onDone(String utteranceId) {
                            runOnUiThread(() -> { if (webView != null) webView.evaluateJavascript("if(window.geniaNativeSpeechFinished)window.geniaNativeSpeechFinished(true);", null); });
                        }
                        @Override public void onError(String utteranceId) {
                            runOnUiThread(() -> { if (webView != null) webView.evaluateJavascript("if(window.geniaNativeSpeechFinished)window.geniaNativeSpeechFinished(false);", null); });
                        }
                    });
                    if (pendingSpeechText != null) {
                        String queued = pendingSpeechText;
                        pendingSpeechText = null;
                        speakNativeText(queued);
                    }
                } else {
                    textToSpeechReady = false;
                    if (webView != null) webView.evaluateJavascript("if(window.geniaNativeSpeechFinished)window.geniaNativeSpeechFinished(false);", null);
                }
            }
        });
        buildScreen();
        handleDeepLinkIntent(getIntent());
        handleLaunchIntent(getIntent());
        handleOpenIntent(getIntent());
        if (state == null) webView.loadUrl(APP_URL);
        else webView.restoreState(state);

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
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                pageReady = false;
                loadingFailed = false;
            }
            @Override public void onPageFinished(WebView view, String url) {
                pageReady = true;
                if (loadingView != null && !loadingFailed) loadingView.setVisibility(View.GONE);
                if (pendingAuthCode != null) { String code = pendingAuthCode; pendingAuthCode = null; exchangeNativeAuthCode(code); }
                if (voiceOnOpen) startVoiceFromPage();
                if (chatOnOpen) openChatFromPage();
                if (pendingNativeEventId != null) { String eventId = pendingNativeEventId; String date = pendingNativeEventDate; pendingNativeEventId = null; pendingNativeEventDate = null; openNativeEvent(eventId, date); }
                if (pendingNativeSection != null) { String section = pendingNativeSection; String sectionId = pendingNativeSectionId; pendingNativeSection = null; pendingNativeSectionId = null; openNativeSection(section, sectionId); }
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request,
                    android.webkit.WebResourceError error) {
                if (request != null && request.isForMainFrame() && loadingView != null) {
                    loadingFailed = true;
                    loadingView.setVisibility(View.VISIBLE);
                    if (loadingSub != null) loadingSub.setText(
                            "Non riesco a caricare l'app. Controlla la connessione e tocca qui per riprovare.");
                }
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
            @Override public boolean onShowFileChooser(WebView view,
                    ValueCallback<Uri[]> filePathCallback,
                    WebChromeClient.FileChooserParams fileChooserParams) {
                if (pendingFileChooserCallback != null) {
                    pendingFileChooserCallback.onReceiveValue(null);
                }
                pendingFileChooserCallback = filePathCallback;
                try {
                    Intent chooserIntent = fileChooserParams.createIntent();
                    startActivityForResult(chooserIntent, REQUEST_FILE_CHOOSER);
                    return true;
                } catch (RuntimeException error) {
                    pendingFileChooserCallback = null;
                    filePathCallback.onReceiveValue(null);
                    return true;
                }
            }
        });
        // Senza DownloadListener i download della pagina (APK, backup)
        // fallirebbero in silenzio dentro la WebView.
        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) ->
                handleDownload(url, contentDisposition, mimeType));
        root.addView(webView, new FrameLayout.LayoutParams(-1,-1));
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
        title.setText("Giemia Calendario");
        title.setTextColor(Color.WHITE);
        title.setTextSize(20);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setGravity(Gravity.CENTER);
        loading.addView(title);
        loadingSub = new TextView(this);
        loadingSub.setText("Caricamento in corso…");
        loadingSub.setTextColor(Color.rgb(174,194,220));
        loadingSub.setTextSize(13);
        loadingSub.setGravity(Gravity.CENTER);
        loading.addView(loadingSub);
        // Schermata di caricamento vera: copre la WebView finché la pagina
        // non è pronta (onPageFinished la nasconde). Toccarla ricarica.
        loadingView = loading;
        loading.setOnClickListener(v -> {
            // Ricarica solo dopo un errore di caricamento, non a ogni tocco.
            if (loadingSub != null && loadingSub.getText().toString().startsWith("Non riesco")) {
                loadingSub.setText("Caricamento in corso…");
                if (webView != null) webView.loadUrl(APP_URL);
            }
        });
        root.addView(loading, new FrameLayout.LayoutParams(-1, -1));
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        FrameLayout.LayoutParams pp = new FrameLayout.LayoutParams(-1, 4, Gravity.BOTTOM);
        root.addView(progress, pp);
        // L'app si apre direttamente sul calendario: l'ascolto continuo non viene richiesto né avviato.
        setContentView(root);
        webView.setBackgroundColor(Color.rgb(8,19,41));
    }

    private GradientDrawable rounded(int color, int strokeColor) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(color);
        d.setCornerRadius(dp(22));
        if (strokeColor != 0) d.setStroke(dp(1), strokeColor);
        return d;
    }

    private TextView setupText(String value, int size, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(value);
        t.setTextSize(size);
        t.setTextColor(color);
        if (bold) t.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        t.setGravity(Gravity.CENTER);
        return t;
    }

    private Button setupButton(String value) {
        Button b = new Button(this);
        b.setText(value);
        b.setAllCaps(false);
        b.setTextSize(15);
        b.setTextColor(Color.WHITE);
        b.setBackground(rounded(Color.rgb(20,126,190), 0));
        return b;
    }

    private void buildVoiceSetupPanel(FrameLayout root) {
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        setupPanel = new LinearLayout(this);
        setupPanel.setOrientation(LinearLayout.VERTICAL);
        setupPanel.setGravity(Gravity.CENTER);
        setupPanel.setPadding(dp(24), dp(28), dp(24), dp(28));
        setupPanel.setBackgroundColor(Color.rgb(7,17,38));

        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.ic_launcher_foreground);
        logo.setScaleType(ImageView.ScaleType.FIT_CENTER);
        LinearLayout.LayoutParams logoParams = new LinearLayout.LayoutParams(dp(104), dp(104));
        logoParams.gravity = Gravity.CENTER_HORIZONTAL;
        logoParams.bottomMargin = dp(8);
        setupPanel.addView(logo, logoParams);
        TextView eyebrow = setupText("GIEMIA  •  ASSISTENTE PERSONALE", 11, Color.rgb(104,205,235), true);
        setupPanel.addView(eyebrow, new LinearLayout.LayoutParams(-1, dp(30)));
        TextView heading = setupText("La tua voce.\nIl tuo assistente.", 29, Color.WHITE, true);
        LinearLayout.LayoutParams hp = new LinearLayout.LayoutParams(-1, -2);
        hp.setMargins(0, dp(4), 0, dp(10));
        setupPanel.addView(heading, hp);
        TextView intro = setupText("Configura l’attivazione vocale e poi entra in Giemia Calendario. Installerai e userai una sola applicazione.", 15, Color.rgb(180,198,222), false);
        intro.setPadding(dp(4), 0, dp(4), dp(22));
        setupPanel.addView(intro, new LinearLayout.LayoutParams(-1, -2));

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(20), dp(20), dp(20), dp(20));
        card.setBackground(rounded(Color.rgb(15,35,65), Color.rgb(37,76,112)));
        TextView cardTitle = setupText("ATTIVAZIONE VOCALE", 12, Color.rgb(95,210,245), true);
        cardTitle.setGravity(Gravity.START);
        card.addView(cardTitle);
        TextView phrase = setupText("«Ciao Giemia»", 25, Color.WHITE, true);
        phrase.setGravity(Gravity.START);
        LinearLayout.LayoutParams phraseP = new LinearLayout.LayoutParams(-1, -2);
        phraseP.setMargins(0, dp(8), 0, dp(4));
        card.addView(phrase, phraseP);
        TextView details = setupText("Il telefono riconosce la frase in locale. Non è prevista una registrazione biometrica della tua voce in questa versione.", 13, Color.rgb(178,197,221), false);
        details.setGravity(Gravity.START);
        card.addView(details);
        wakeStatus = setupText("Microfono non ancora attivato", 13, Color.rgb(255,205,120), true);
        wakeStatus.setGravity(Gravity.START);
        LinearLayout.LayoutParams sp = new LinearLayout.LayoutParams(-1, -2);
        sp.setMargins(0, dp(18), 0, dp(8));
        card.addView(wakeStatus, sp);
        Button activate = setupButton("Attiva ascolto «Ciao Giemia»");
        card.addView(activate, new LinearLayout.LayoutParams(-1, dp(54)));
        activate.setOnClickListener(v -> {
            wakeStatus.setText("Richiesta di attivazione in corso…");
            ensureWakeWordPermissionAndStart();
        });
        LinearLayout.LayoutParams cp = new LinearLayout.LayoutParams(-1, -2);
        cp.setMargins(0, dp(4), 0, dp(18));
        setupPanel.addView(card, cp);

        Button exactAlarms = setupButton("Attiva promemoria puntuali");
        exactAlarms.setBackground(rounded(Color.rgb(42,72,108), Color.rgb(65,111,153)));
        LinearLayout.LayoutParams alarmParams = new LinearLayout.LayoutParams(-1, dp(50));
        alarmParams.setMargins(0, 0, 0, dp(12));
        setupPanel.addView(exactAlarms, alarmParams);
        exactAlarms.setOnClickListener(v -> requestExactAlarmPermission());

        Button enter = setupButton("Entra in Giemia Calendario");
        enter.setBackground(rounded(Color.rgb(29,171,139), 0));
        setupPanel.addView(enter, new LinearLayout.LayoutParams(-1, dp(56)));
        enter.setOnClickListener(v -> {
            getSharedPreferences("genia_native", MODE_PRIVATE).edit().putBoolean("voice_setup_seen", true).apply();
            showSetupPanel(false);
        });
        TextView foot = setupText("Giemia Calendario usa Internet per chat, calendario e sincronizzazione. L’ascolto della frase di attivazione avviene sul telefono quando il servizio è attivo.", 12, Color.rgb(135,157,187), false);
        foot.setPadding(dp(8), dp(18), dp(8), 0);
        setupPanel.addView(foot, new LinearLayout.LayoutParams(-1, -2));

        scroll.addView(setupPanel);
        root.addView(scroll, new FrameLayout.LayoutParams(-1, -1));
        boolean seen = getSharedPreferences("genia_native", MODE_PRIVATE).getBoolean("voice_setup_seen", false);
        scroll.setVisibility(seen ? View.GONE : View.VISIBLE);
        setupPanel.setTag(scroll);
    }

    private void showSetupPanel(boolean show) {
        if (setupPanel == null) return;
        View scroll = (View) setupPanel.getTag();
        if (scroll != null) scroll.setVisibility(show ? View.VISIBLE : View.GONE);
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
            if (host.equals("wa.me") || host.equals("api.whatsapp.com")) {
                openWhatsApp(uri);
                return true;
            }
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
        webView.evaluateJavascript("(async()=>{try{if(window.geniaHandleNativeAuthCallback){await window.geniaHandleNativeAuthCallback(" + safe + ");}else{window.__geniaPendingAuthCode=" + safe + ";}}catch(e){console.error('Giemia OAuth callback',e);}})();", null);
    }

    private int dp(int value) { return (int)(value * getResources().getDisplayMetrics().density + 0.5f); }

    private void requestExactAlarmPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            if (wakeStatus != null) wakeStatus.setText("Su questa versione di Android i promemoria puntuali sono già supportati.");
            notifyNotificationStatusToPage();
            return;
        }
        android.app.AlarmManager alarms = (android.app.AlarmManager) getSystemService(ALARM_SERVICE);
        if (alarms == null || alarms.canScheduleExactAlarms()) {
            if (wakeStatus != null) wakeStatus.setText("Promemoria puntuali già autorizzati.");
            notifyNotificationStatusToPage();
            return;
        }
        // Prima spiega perché serve: aprire le impostazioni senza contesto
        // lascia l'utente davanti a una schermata Android senza sapere
        // cosa attivare.
        if (isFinishing() || isDestroyed()) return;
        new AlertDialog.Builder(this)
                .setTitle("Promemoria puntuali")
                .setMessage("Per avvisarti all'ora giusta (appuntamenti, compleanni, scadenze e riepilogo del mattino) anche quando il telefono risparmia energia, Android chiede un permesso speciale: «Sveglie e promemoria».\n\nSenza questo permesso i promemoria arrivano lo stesso, ma possono ritardare.\n\nTocca «Apri impostazioni» e attiva l'interruttore per Giemia Calendario.")
                .setPositiveButton("Apri impostazioni", (dialog, which) -> {
                    try {
                        Intent settings = new Intent(android.provider.Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                                Uri.parse("package:" + getPackageName()));
                        startActivity(settings);
                    } catch (Exception error) {
                        Toast.makeText(this, "Apri Impostazioni Android → Accesso speciale → Sveglie e promemoria → Giemia Calendario.", Toast.LENGTH_LONG).show();
                        if (wakeStatus != null) wakeStatus.setText("Apri Impostazioni Android → Accesso speciale → Sveglie e promemoria → Giemia Calendario.");
                    }
                })
                .setNegativeButton("Non ora", (dialog, which) -> notifyNotificationStatusToPage())
                .setOnCancelListener(dialog -> notifyNotificationStatusToPage())
                .show();
    }

    // Stato vero delle notifiche, per l'interfaccia web (contratto bridge):
    // permesso Android, canale promemoria attivo, sveglie esatte.
    private String notificationStatusJson() {
        boolean permission = Build.VERSION.SDK_INT < 33
                || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
        boolean channelEnabled = false;
        android.app.NotificationManager manager =
                (android.app.NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (manager != null && manager.areNotificationsEnabled()) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                android.app.NotificationChannel channel =
                        manager.getNotificationChannel("genia_appointments");
                // Canale non ancora creato: verrà creato attivo alla prima
                // notifica, quindi conta come abilitato.
                channelEnabled = channel == null
                        || channel.getImportance() != android.app.NotificationManager.IMPORTANCE_NONE;
            } else {
                channelEnabled = true;
            }
        }
        boolean exactAlarms = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            android.app.AlarmManager alarms = (android.app.AlarmManager) getSystemService(ALARM_SERVICE);
            exactAlarms = alarms != null && alarms.canScheduleExactAlarms();
        }
        return "{\"permission\":" + permission
                + ",\"channelEnabled\":" + channelEnabled
                + ",\"exactAlarms\":" + exactAlarms + "}";
    }

    private boolean notificationsUsable() {
        try {
            org.json.JSONObject status = new org.json.JSONObject(notificationStatusJson());
            return status.optBoolean("permission", false) && status.optBoolean("channelEnabled", false);
        } catch (Exception error) {
            return false;
        }
    }

    // Dopo permesso/impostazioni: aggiorna l'interfaccia web con lo stato
    // vero (al ritorno dalle impostazioni ci pensa anche onResume).
    private void notifyNotificationStatusToPage() {
        if (webView == null || !pageReady) return;
        String json = notificationStatusJson();
        webView.evaluateJavascript(
                "if(window.geniaNativeNotificationPermission)window.geniaNativeNotificationPermission("
                        + notificationsUsable() + ");"
                        + "if(window.geniaNativeNotificationStatus)window.geniaNativeNotificationStatus("
                        + json + ");", null);
    }

    private void openAppNotificationSettings() {
        try {
            Intent settings = new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS);
            settings.putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName());
            startActivity(settings);
        } catch (Exception error) {
            try {
                startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:" + getPackageName())));
            } catch (Exception ignored) {
                Toast.makeText(this, "Apri le impostazioni Android di Giemia Calendario e attiva le notifiche.", Toast.LENGTH_LONG).show();
            }
        }
    }

    private void ensureWakeWordPermissionAndStart() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQUEST_AUDIO);
            return;
        }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQUEST_NOTIFICATIONS);
            return;
        }
        if (!areGeniaNotificationsEnabled()) {
            if (wakeStatus != null) wakeStatus.setText("Le notifiche di Giemia Calendario sono disattivate. Attivale nelle impostazioni e poi ripremi il pulsante.");
            openGeniaNotificationSettings();
            return;
        }
        startWakeWordService();
    }

    private boolean areGeniaNotificationsEnabled() {
        android.app.NotificationManager manager = (android.app.NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (manager == null || !manager.areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            android.app.NotificationChannel channel = manager.getNotificationChannel("genia_wake_word");
            return channel == null || channel.getImportance() != android.app.NotificationManager.IMPORTANCE_NONE;
        }
        return true;
    }

    private void openGeniaNotificationSettings() {
        try {
            Intent settings;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                settings = new Intent(android.provider.Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS);
                settings.putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName());
                settings.putExtra(android.provider.Settings.EXTRA_CHANNEL_ID, "genia_wake_word");
            } else if (Build.VERSION.SDK_INT >= 26) {
                settings = new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                settings.putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName());
            } else {
                settings = new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:" + getPackageName()));
            }
            startActivity(settings);
        } catch (Exception error) {
            try {
                startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:" + getPackageName())));
            } catch (Exception ignored) { }
        }
    }

    private void toggleWakeWord() {
        if (wakeEnabled) {
            stopService(new Intent(this, WakeWordService.class));
            wakeEnabled = false;
            wakeButton.setText("🎙 Impostazioni voce");
            if (wakeStatus != null) wakeStatus.setText("Ascolto disattivato");
        } else {
            ensureWakeWordPermissionAndStart();
        }
    }

    private void startWakeWordService() {
        Intent i = new Intent(this, WakeWordService.class).setAction(WakeWordService.ACTION_START);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(i); else startService(i);
            wakeEnabled = true;
            if (wakeButton != null) wakeButton.setText("🎙 Impostazioni voce");
            if (wakeStatus != null) wakeStatus.setText("Avvio del servizio richiesto. Attendi il caricamento del modello vocale e verifica la notifica di Giemia Calendario.");
            Toast.makeText(this, "Giemia sta avviando l’ascolto vocale…", Toast.LENGTH_LONG).show();
        } catch (SecurityException error) {
            wakeEnabled = false;
            String detail = error.getMessage() == null ? "" : " " + error.getMessage();
            String message = "Android ha bloccato l’avvio del microfono." + detail;
            if (wakeStatus != null) wakeStatus.setText(message);
            Toast.makeText(this, message, Toast.LENGTH_LONG).show();
        } catch (RuntimeException error) {
            wakeEnabled = false;
            String message = "Impossibile avviare il servizio vocale: " +
                    (error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage());
            if (wakeStatus != null) wakeStatus.setText(message);
            Toast.makeText(this, message, Toast.LENGTH_LONG).show();
        }
    }

    private void handleLaunchIntent(Intent intent) {
        if (intent == null) return;
        chatOnOpen = "chat".equals(intent.getStringExtra("genia_mode"));
        voiceOnOpen = "voice".equals(intent.getStringExtra("genia_mode"));
        if (voiceOnOpen) { stopService(new Intent(this, WakeWordService.class)); wakeEnabled = false; if (wakeButton != null) wakeButton.setText("🎙 Impostazioni voce"); }
        if (voiceOnOpen && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQUEST_AUDIO);
        }
    }

    private void openWhatsApp(Uri uri) {
        Intent intent = new Intent(Intent.ACTION_VIEW, uri);
        if (NativeReminderReceiver.isWhatsAppInstalled(this)) intent.setPackage("com.whatsapp");
        try { startActivity(intent); }
        catch (Exception error) {
            try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); } catch (Exception ignored) { }
        }
    }

    // Percorso unico per le notifiche (e simili): stesso codice ad app
    // chiusa (onCreate, in attesa che la pagina sia pronta) e già aperta
    // (onNewIntent, chiamata immediata). L'evento ha la precedenza sulla
    // sezione perché porta già sul giorno giusto del Calendario.
    private void handleOpenIntent(Intent intent) {
        if (intent == null) return;
        String eventId = intent.getStringExtra("genia_open_event_id");
        if (eventId != null && !eventId.isEmpty()) {
            openNativeEvent(eventId, intent.getStringExtra("genia_open_event_date"));
            return;
        }
        String section = intent.getStringExtra("genia_open_section");
        if (section == null) return;
        if (!"home".equals(section) && !"calendar".equals(section)
                && !"birthdays".equals(section) && !"deadlines".equals(section)
                && !"messages".equals(section) && !"shifts".equals(section)
                && !"cycle".equals(section)) return;
        String sectionId = intent.getStringExtra("genia_open_section_id");
        if (sectionId == null) sectionId = intent.getStringExtra("genia_open_birthday_id");
        openNativeSection(section, sectionId);
    }

    private void openNativeSection(String section, String sectionId) {
        if (pageReady && webView != null) {
            webView.evaluateJavascript("if(window.geniaOpenNativeSection)window.geniaOpenNativeSection("
                    + org.json.JSONObject.quote(section) + ","
                    + org.json.JSONObject.quote(sectionId == null ? "" : sectionId) + ");", null);
        } else {
            pendingNativeSection = section;
            pendingNativeSectionId = sectionId;
        }
    }

    private void openNativeEvent(String eventId, String dateStr) {
        if (pageReady && webView != null) {
            webView.evaluateJavascript("if(window.geniaOpenNativeEvent)window.geniaOpenNativeEvent("
                    + org.json.JSONObject.quote(eventId) + ","
                    + org.json.JSONObject.quote(dateStr == null ? "" : dateStr) + ");", null);
        } else {
            pendingNativeEventId = eventId;
            pendingNativeEventDate = dateStr;
        }
    }

    // Pulsante "Scrivi" del widget: porta alla chat con Giemia e mette il
    // cursore nel campo messaggio. Se la pagina non ha quel campo, non
    // succede nulla di male: l'app si apre e basta.
    private void openChatFromPage() {
        chatOnOpen = false;
        if (webView == null) return;
        webView.postDelayed(() -> {
            if (webView != null) webView.evaluateJavascript(
                    "(function(){var i=document.getElementById('geniaAIInput');"
                            + "if(i){i.scrollIntoView({block:'center'});i.focus();}})();", null);
        }, 600);
    }

    // Download dalla pagina. https (es. APK): DownloadManager, così il
    // file arriva nella cartella Download con notifica di avanzamento e
    // fine, senza uscire dall'app. blob:/data: (es. backup JSON creato
    // dalla pagina): il contenuto va letto e salvato da noi, perché
    // DownloadManager non sa scaricare un blob. In ogni caso l'utente
    // vede un esito: mai fallimenti silenziosi.
    private void handleDownload(String url, String contentDisposition, String mimeType) {
        if (url == null || url.isEmpty()) {
            Toast.makeText(this, "Download non riuscito: indirizzo mancante.", Toast.LENGTH_LONG).show();
            return;
        }
        if (url.startsWith("blob:")) {
            String fileName = downloadFileName(url, contentDisposition, mimeType);
            pendingBlobDownloadName = fileName;
            pendingBlobDownloadMime = mimeType;
            pendingBlobDownloadAt = System.currentTimeMillis();
            Toast.makeText(this, "Sto salvando il file…", Toast.LENGTH_SHORT).show();
            if (webView == null) {
                Toast.makeText(this, "Salvataggio non riuscito: riprova.", Toast.LENGTH_LONG).show();
                return;
            }
            // Legge subito il blob (la pagina lo revoca dopo poco) e lo
            // passa in base64 al bridge, che lo salva in Download.
            webView.evaluateJavascript(
                    "(async function(){try{"
                            + "var r=await fetch(" + org.json.JSONObject.quote(url) + ");"
                            + "var b=await r.blob();"
                            + "var reader=new FileReader();"
                            + "reader.onload=function(){var s=String(reader.result||'');"
                            + "var comma=s.indexOf(',');"
                            + "window.GeniaNative.saveBase64Download(comma>=0?s.slice(comma+1):'',"
                            + org.json.JSONObject.quote(fileName) + ","
                            + org.json.JSONObject.quote(mimeType == null ? "" : mimeType) + ");};"
                            + "reader.onerror=function(){window.GeniaNative.saveBase64Download('',"
                            + org.json.JSONObject.quote(fileName) + ",'');};"
                            + "reader.readAsDataURL(b);"
                            + "}catch(e){window.GeniaNative.saveBase64Download('',"
                            + org.json.JSONObject.quote(fileName) + ",'');}})();", null);
            return;
        }
        if (url.startsWith("data:")) {
            saveDataUrlDownload(url, downloadFileName(url, contentDisposition, mimeType), mimeType);
            return;
        }
        if (url.startsWith("https://") || url.startsWith("http://")) {
            String fileName = downloadFileName(url, contentDisposition, mimeType);
            try {
                DownloadManager manager = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
                if (manager == null) throw new IllegalStateException("DownloadManager assente");
                DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
                request.setTitle(fileName);
                request.setDescription("Download di Giemia Calendario");
                if (mimeType != null && !mimeType.isEmpty()) request.setMimeType(mimeType);
                request.setNotificationVisibility(
                        DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName);
                manager.enqueue(request);
                Toast.makeText(this, "Download avviato: lo trovi nella cartella Download, segui la notifica.", Toast.LENGTH_LONG).show();
            } catch (Exception error) {
                // Ripiego: browser esterno, sempre con un messaggio chiaro.
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                    Toast.makeText(this, "Apro il download nel browser.", Toast.LENGTH_LONG).show();
                } catch (Exception ignored) {
                    Toast.makeText(this, "Download non riuscito. Controlla la connessione e riprova.", Toast.LENGTH_LONG).show();
                }
            }
            return;
        }
        Toast.makeText(this, "Questo download non è supportato nell'app.", Toast.LENGTH_LONG).show();
    }

    private String downloadFileName(String url, String contentDisposition, String mimeType) {
        // Per blob:/data: l'URL non contiene il nome (guessFileName
        // restituirebbe l'UUID del blob): vale solo un nome dichiarato
        // nella Content-Disposition, altrimenti il nome predefinito sotto.
        boolean inlineContent = url != null && (url.startsWith("blob:") || url.startsWith("data:"));
        String guessed = null;
        if (!inlineContent || (contentDisposition != null
                && contentDisposition.toLowerCase(Locale.US).contains("filename"))) {
            try { guessed = URLUtil.guessFileName(url, contentDisposition, mimeType); }
            catch (Exception ignored) { }
        }
        if (guessed != null && !guessed.trim().isEmpty()
                && !"downloadfile.bin".equals(guessed) && !guessed.startsWith("blob")) {
            return guessed.replaceAll("[\\\\/:*?\"<>|]", "_");
        }
        String today = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
        if (mimeType != null && mimeType.contains("json")) return "giemia-calendario-backup-" + today + ".json";
        if (url != null && url.toLowerCase(Locale.US).contains(".apk")) return "genia-calendar-android.apk";
        return "giemia-download-" + today;
    }

    private void saveDataUrlDownload(String url, String fileName, String mimeType) {
        try {
            int comma = url.indexOf(',');
            if (comma < 0) throw new IllegalArgumentException("data URL senza contenuto");
            String header = url.substring(0, comma).toLowerCase(Locale.US);
            String payload = url.substring(comma + 1);
            byte[] bytes = header.contains(";base64")
                    ? Base64.decode(payload, Base64.DEFAULT)
                    : Uri.decode(payload).getBytes(StandardCharsets.UTF_8);
            saveBytesToDownloads(bytes, fileName, mimeType);
        } catch (Exception error) {
            Toast.makeText(this, "Salvataggio non riuscito: il file non è leggibile.", Toast.LENGTH_LONG).show();
        }
    }

    // Salva nella cartella Download pubblica senza permessi di scrittura:
    // MediaStore da Android 10 in poi; prima, cartella Download dell'app.
    private void saveBytesToDownloads(byte[] bytes, String fileName, String mimeType) {
        String safeName = (fileName == null || fileName.trim().isEmpty())
                ? downloadFileName("", null, mimeType)
                : fileName.replaceAll("[\\\\/:*?\"<>|]", "_");
        String type = mimeType == null || mimeType.isEmpty() ? "application/octet-stream" : mimeType;
        String what = safeName.toLowerCase(Locale.US).contains("backup") ? "Backup" : "File";
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                values.put(MediaStore.Downloads.MIME_TYPE, type);
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                values.put(MediaStore.Downloads.IS_PENDING, 1);
                Uri item = getContentResolver().insert(
                        MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (item == null) throw new IllegalStateException("MediaStore non disponibile");
                try (OutputStream out = getContentResolver().openOutputStream(item)) {
                    if (out == null) throw new IllegalStateException("Scrittura non disponibile");
                    out.write(bytes);
                }
                ContentValues done = new ContentValues();
                done.put(MediaStore.Downloads.IS_PENDING, 0);
                getContentResolver().update(item, done, null, null);
                Toast.makeText(this, what + " salvato in Download: " + safeName, Toast.LENGTH_LONG).show();
            } else {
                File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (dir == null) throw new IllegalStateException("Cartella Download non disponibile");
                if (!dir.exists()) dir.mkdirs();
                try (FileOutputStream out = new FileOutputStream(new File(dir, safeName))) {
                    out.write(bytes);
                }
                Toast.makeText(this, what + " salvato nella cartella Download dell'app: " + safeName, Toast.LENGTH_LONG).show();
            }
        } catch (Exception error) {
            Toast.makeText(this, "Salvataggio del backup non riuscito. Riprova.", Toast.LENGTH_LONG).show();
        }
    }

    private void startNativeSpeechInput() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQUEST_AUDIO);
            return;
        }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            webView.evaluateJavascript("if(window.geniaNativeVoiceError)window.geniaNativeVoiceError('unavailable');", null);
            return;
        }
        try {
            if (speechRecognizer != null) { speechRecognizer.destroy(); speechRecognizer = null; }
            speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this);
            speechRecognizer.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle params) { webView.evaluateJavascript("if(window.geniaNativeVoiceStatus)window.geniaNativeVoiceStatus('Ti ascolto… parla adesso.');", null); }
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float rmsdB) {}
                @Override public void onBufferReceived(byte[] buffer) {}
                @Override public void onEndOfSpeech() { webView.evaluateJavascript("if(window.geniaNativeVoiceStatus)window.geniaNativeVoiceStatus('Sto elaborando…');", null); }
                @Override public void onError(int error) { webView.evaluateJavascript("if(window.geniaNativeVoiceError)window.geniaNativeVoiceError(" + error + ");", null); }
                @Override public void onResults(Bundle results) {
                    java.util.ArrayList<String> matches = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    if (matches != null && !matches.isEmpty()) {
                        String value = org.json.JSONObject.quote(matches.get(0));
                        webView.evaluateJavascript("if(window.geniaNativeVoiceInput)window.geniaNativeVoiceInput(" + value + ");", null);
                    } else webView.evaluateJavascript("if(window.geniaNativeVoiceError)window.geniaNativeVoiceError('empty');", null);
                }
                @Override public void onPartialResults(Bundle partialResults) {}
                @Override public void onEvent(int eventType, Bundle params) {}
            });
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "it-IT");
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "it-IT");
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
            intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false);
            intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "Parla con Giemia");
            intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1700L);
            speechRecognizer.startListening(intent);
        } catch (Exception e) { webView.evaluateJavascript("if(window.geniaNativeVoiceError)window.geniaNativeVoiceError('start');", null); }
    }

    private void speakNativeText(String text) {
        if (textToSpeech == null || !textToSpeechReady) {
            if (webView != null) webView.evaluateJavascript("if(window.geniaNativeSpeechFinished)window.geniaNativeSpeechFinished(false);", null);
            return;
        }
        int result = textToSpeech.speak(text, TextToSpeech.QUEUE_FLUSH, null, "genia_reply_" + System.currentTimeMillis());
        if (result == TextToSpeech.ERROR && webView != null)
            webView.evaluateJavascript("if(window.geniaNativeSpeechFinished)window.geniaNativeSpeechFinished(false);", null);
    }

    private void stopNativeSpeechInput() {
        if (speechRecognizer != null) {
            try { speechRecognizer.cancel(); } catch (Exception ignored) {}
            try { speechRecognizer.destroy(); } catch (Exception ignored) {}
            speechRecognizer = null;
        }
    }

    private void startVoiceFromPage() {
        voiceOnOpen = false;
        webView.postDelayed(() -> webView.evaluateJavascript("if(window.geniaStartNativeVoiceSession)window.geniaStartNativeVoiceSession();", null), 900);
    }

    private void handleDeepLinkIntent(Intent intent) {
        if (intent == null || intent.getData() == null) return;
        Uri data = intent.getData();
        if ("it.genia.widget".equals(data.getScheme()) && "auth-callback".equals(data.getHost())) {
            String code = data.getQueryParameter("code");
            if (code != null) {
                if (pageReady) exchangeNativeAuthCode(code);
                else pendingAuthCode = code;
            }
        }
    }

    // Rubrica del telefono: ACTION_PICK sui numeri di telefono mostra
    // nome e numero, e chi ha più numeri sceglie quello giusto. Il
    // selettore concede l'accesso temporaneo al solo contatto scelto,
    // quindi non serve il permesso READ_CONTACTS.
    private void openContactPicker(String target) {
        String safeTarget = "messages".equals(target) ? "messages" : "birthday";
        pendingContactPickerTarget = safeTarget;
        try {
            Intent intent = new Intent(Intent.ACTION_PICK,
                    ContactsContract.CommonDataKinds.Phone.CONTENT_URI);
            startActivityForResult(intent, REQUEST_CONTACT_PICKER);
        } catch (Exception error) {
            pendingContactPickerTarget = null;
            notifyContactPickerError(safeTarget,
                    "Non è stato possibile aprire la rubrica del telefono. Scrivi nome e numero a mano.");
        }
    }

    private void notifyContactPickerCancelled(String target) {
        if (webView == null) return;
        webView.evaluateJavascript(
                "if(window.geniaContactPickerCancelled)window.geniaContactPickerCancelled("
                        + org.json.JSONObject.quote(target) + ");",
                null);
    }

    private void notifyContactPickerError(String target, String message) {
        if (webView == null) {
            Toast.makeText(this, message, Toast.LENGTH_LONG).show();
            return;
        }
        webView.evaluateJavascript(
                "if(window.geniaContactPickerError)window.geniaContactPickerError("
                        + org.json.JSONObject.quote(message) + ","
                        + org.json.JSONObject.quote(target) + ");",
                null);
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQUEST_FILE_CHOOSER) {
            if (pendingFileChooserCallback == null) {
                super.onActivityResult(requestCode, resultCode, data);
                return;
            }
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
            }
            pendingFileChooserCallback.onReceiveValue(results);
            pendingFileChooserCallback = null;
            return;
        }
        if (requestCode == REQUEST_CONTACT_PICKER) {
            String target = "messages".equals(pendingContactPickerTarget)
                    ? "messages" : "birthday";
            pendingContactPickerTarget = null;
            if (resultCode != RESULT_OK) {
                // Annullamento: la pagina lascia nome e numero com'erano.
                notifyContactPickerCancelled(target);
                return;
            }
            if (data == null || data.getData() == null) {
                notifyContactPickerError(target,
                        "Non è stato scelto nessun contatto. Tocca di nuovo “Scegli dalla rubrica” oppure scrivi nome e numero a mano.");
                return;
            }
            String name = "";
            String phone = "";
            boolean found = false;
            try (Cursor cursor = getContentResolver().query(data.getData(),
                    new String[]{ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                            ContactsContract.CommonDataKinds.Phone.NUMBER},
                    null, null, null)) {
                if (cursor != null && cursor.moveToFirst()) {
                    found = true;
                    int nameIndex = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME);
                    int phoneIndex = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                    if (nameIndex >= 0) name = cursor.getString(nameIndex);
                    if (phoneIndex >= 0) phone = cursor.getString(phoneIndex);
                }
            } catch (Exception error) {
                notifyContactPickerError(target,
                        "Non riesco a leggere il contatto scelto dalla rubrica. Scrivi nome e numero a mano.");
                return;
            }
            if (!found) {
                notifyContactPickerError(target,
                        "Non riesco a leggere il contatto scelto dalla rubrica. Scrivi nome e numero a mano.");
                return;
            }
            if (webView != null) {
                webView.evaluateJavascript(
                        "if(window.geniaContactPicked)window.geniaContactPicked("
                                + org.json.JSONObject.quote(name == null ? "" : name) + ","
                                + org.json.JSONObject.quote(phone == null ? "" : phone) + ","
                                + org.json.JSONObject.quote(target) + ");",
                        null);
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent.getData() != null && "it.genia.widget".equals(intent.getData().getScheme())) {
            handleDeepLinkIntent(intent);
            return;
        }
        handleLaunchIntent(intent);
        handleOpenIntent(intent);
        if (pageReady && voiceOnOpen) startVoiceFromPage();
        if (pageReady && chatOnOpen) openChatFromPage();
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == REQUEST_AUDIO) {
            boolean granted = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
            if (voiceOnOpen) {
                if (granted && pageReady) startVoiceFromPage();
            } else if (webView != null) {
                webView.evaluateJavascript(
                        granted
                                ? "if(window.geniaNativeVoicePermissionGranted)window.geniaNativeVoicePermissionGranted();"
                                : "if(window.geniaNativeVoicePermissionDenied)window.geniaNativeVoicePermissionDenied();",
                        null);
            }
        } else if (requestCode == REQUEST_APP_NOTIFICATIONS) {
            boolean granted = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
            if (granted) requestExactAlarmPermission();
            notifyNotificationStatusToPage();
        } else if (requestCode == REQUEST_NOTIFICATIONS) {
            notifyNotificationStatusToPage();
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED
                    && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED && !voiceOnOpen) {
                ensureWakeWordPermissionAndStart();
            } else {
                if (wakeStatus != null) wakeStatus.setText("Android non ha autorizzato le notifiche. Apri le impostazioni di Giemia Calendario, attiva le notifiche e poi riprova.");
                openGeniaNotificationSettings();
            }
        }
    }

    @Override protected void onResume() {
        super.onResume();
        // Riattiva gli allarmi dopo il ritorno dalle impostazioni delle sveglie esatte
        // e riallinea il riepilogo anche dopo che Android ha sospeso l'attività.
        NativeReminderScheduler.rescheduleAfterBoot(this);
        // Al ritorno da impostazioni/permessi l'interfaccia si riallinea
        // con lo stato vero, anche se le notifiche sono state spente.
        notifyNotificationStatusToPage();
    }

    @Override protected void onDestroy() {
        stopNativeSpeechInput();
        if (textToSpeech != null) { textToSpeech.stop(); textToSpeech.shutdown(); textToSpeech = null; }
        if (webView != null) webView.destroy();
        super.onDestroy();
    }

    @Override protected void onSaveInstanceState(Bundle outState) {
        if (webView != null) webView.saveState(outState);
        outState.putString(STATE_CONTACT_PICKER_TARGET, pendingContactPickerTarget);
        super.onSaveInstanceState(outState);
    }

    @Override public void onBackPressed() {
        // Prima chiede alla pagina: chiude dialoghi/menu o torna alla
        // Schermata iniziale. Solo se la pagina dice di no (siamo già in
        // Home) si esce, come prima.
        if (webView == null || !pageReady || isFinishing() || isDestroyed()) {
            backFallback();
            return;
        }
        try {
            webView.evaluateJavascript(
                    "(function(){try{return !!(window.geniaHandleBack&&window.geniaHandleBack());}"
                            + "catch(e){return false;}})()",
                    value -> {
                        if (!"true".equals(value)) backFallback();
                    });
        } catch (Exception error) {
            backFallback();
        }
    }

    private void backFallback() {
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
        @android.webkit.JavascriptInterface public void openContactPicker(String target) {
            runOnUiThread(() -> MainActivity.this.openContactPicker(target));
        }
        // Compatibilità con la pagina precedente, che conosceva solo
        // il pulsante rubrica dei compleanni.
        @android.webkit.JavascriptInterface public void pickBirthdayContact() {
            runOnUiThread(() -> MainActivity.this.openContactPicker("birthday"));
        }
        @android.webkit.JavascriptInterface public void startWakeWord() {
            runOnUiThread(() -> {
                ensureWakeWordPermissionAndStart();
            });
        }
        @android.webkit.JavascriptInterface public void stopWakeWord() {
            runOnUiThread(() -> { stopService(new Intent(MainActivity.this, WakeWordService.class)); wakeEnabled = false; if (wakeButton != null) wakeButton.setText("🎙 Impostazioni voce"); if (wakeStatus != null) wakeStatus.setText("Ascolto disattivato"); });
        }
        @android.webkit.JavascriptInterface public void requestNotificationPermission() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQUEST_APP_NOTIFICATIONS);
                    return;
                }
                if (!notificationsUsable()) {
                    // Permesso ok ma notifiche/canale spenti nelle
                    // impostazioni: senza riattivarle non arriva nulla.
                    Toast.makeText(MainActivity.this,
                            "Le notifiche di Giemia Calendario sono spente: attivale nelle impostazioni.",
                            Toast.LENGTH_LONG).show();
                    openAppNotificationSettings();
                    return;
                }
                // I riepiloghi richiedono sveglie puntuali: senza questo
                // accesso Android può rinviare gli allarmi durante il
                // risparmio energetico. La richiesta è spiegata prima.
                requestExactAlarmPermission();
            });
        }
        @android.webkit.JavascriptInterface public String getNotificationStatus() {
            return notificationStatusJson();
        }
        @android.webkit.JavascriptInterface public void openNotificationSettings() {
            runOnUiThread(() -> openAppNotificationSettings());
        }
        // Contenuto di un download blob: (backup) letto dalla pagina.
        // Accettato solo subito dopo una richiesta di download vera e
        // solo dalla pagina dell'app, così altre pagine aperte nella
        // WebView non possono scrivere file in Download.
        @android.webkit.JavascriptInterface public void saveBase64Download(
                String base64, String fileName, String mimeType) {
            runOnUiThread(() -> {
                boolean expected = pendingBlobDownloadAt > 0
                        && System.currentTimeMillis() - pendingBlobDownloadAt < 30000;
                String expectedName = pendingBlobDownloadName;
                String expectedMime = pendingBlobDownloadMime;
                pendingBlobDownloadAt = 0;
                pendingBlobDownloadName = null;
                pendingBlobDownloadMime = null;
                String pageUrl = webView == null ? "" : String.valueOf(webView.getUrl());
                if (!expected || !pageUrl.startsWith(APP_URL)) {
                    Toast.makeText(MainActivity.this,
                            "Salvataggio non riuscito: riprova dal pulsante di esportazione.",
                            Toast.LENGTH_LONG).show();
                    return;
                }
                if (base64 == null || base64.isEmpty()) {
                    Toast.makeText(MainActivity.this,
                            "Salvataggio del backup non riuscito: il file è vuoto. Riprova.",
                            Toast.LENGTH_LONG).show();
                    return;
                }
                if (base64.length() > 40 * 1024 * 1024) {
                    Toast.makeText(MainActivity.this,
                            "Salvataggio non riuscito: il file è troppo grande.",
                            Toast.LENGTH_LONG).show();
                    return;
                }
                try {
                    byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                    saveBytesToDownloads(bytes,
                            expectedName != null ? expectedName : fileName,
                            expectedMime != null && !expectedMime.isEmpty() ? expectedMime : mimeType);
                } catch (Exception error) {
                    Toast.makeText(MainActivity.this,
                            "Salvataggio del backup non riuscito. Riprova.",
                            Toast.LENGTH_LONG).show();
                }
            });
        }
        @android.webkit.JavascriptInterface public void showTestNotification() {
            runOnUiThread(() -> NativeReminderReceiver.showTestNotification(MainActivity.this));
        }
        @android.webkit.JavascriptInterface public void syncLocalReminders(String payload) {
            NativeReminderScheduler.sync(MainActivity.this, payload);
        }
        @android.webkit.JavascriptInterface public void speakText(String text) {
            runOnUiThread(() -> {
                if (text == null || text.trim().isEmpty()) return;
                if (textToSpeech == null) {
                    if (webView != null) webView.evaluateJavascript("if(window.geniaNativeSpeechFinished)window.geniaNativeSpeechFinished(false);", null);
                    return;
                }
                if (!textToSpeechReady) {
                    pendingSpeechText = text;
                    return;
                }
                speakNativeText(text);
            });
        }
        @android.webkit.JavascriptInterface public void stopSpeechOutput() {
            runOnUiThread(() -> { if (textToSpeech != null) textToSpeech.stop(); });
        }
        @android.webkit.JavascriptInterface public void startSpeechInput() {
            runOnUiThread(() -> startNativeSpeechInput());
        }
        @android.webkit.JavascriptInterface public void stopSpeechInput() {
            runOnUiThread(() -> stopNativeSpeechInput());
        }
        @android.webkit.JavascriptInterface public void openExternal(String url) {
            runOnUiThread(() -> {
                Uri uri = Uri.parse(url);
                String host = uri.getHost() == null ? "" : uri.getHost();
                if (host.equals("wa.me") || host.equals("api.whatsapp.com")) { openWhatsApp(uri); return; }
                try { new CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(MainActivity.this, uri); }
                catch (Exception ignored) { }
            });
        }
    }
}

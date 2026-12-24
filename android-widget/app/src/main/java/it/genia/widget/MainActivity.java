package it.genia.widget;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.provider.ContactsContract;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.RecognizerIntent;
import android.speech.RecognitionListener;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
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

import java.util.Locale;

public class MainActivity extends Activity {
    private static final int REQUEST_AUDIO = 701;
    private static final int REQUEST_NOTIFICATIONS = 702;
    private static final int REQUEST_APP_NOTIFICATIONS = 703;
    private static final int REQUEST_FILE_CHOOSER = 704;
    private static final int REQUEST_BIRTHDAY_CONTACT = 705;
    private ValueCallback<Uri[]> pendingFileChooserCallback;
    private String pendingNativeEventId;
    private String pendingNativeSection;
    private String pendingNativeBirthdayId;
    private static final String APP_URL = "https://gabrielgiane.github.io/genia-calendar/";
    private WebView webView;
    private ProgressBar progress;
    private boolean voiceOnOpen = false;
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
        String initialEventId = getIntent() == null ? null : getIntent().getStringExtra("genia_open_event_id");
        if (initialEventId != null) openNativeEvent(initialEventId);
        if (getIntent() != null && getIntent().getStringExtra("genia_open_section") != null) {
            openNativeSection(getIntent().getStringExtra("genia_open_section"),
                    getIntent().getStringExtra("genia_open_birthday_id"));
        }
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
            @Override public void onPageFinished(WebView view, String url) {
                pageReady = true;
                if (pendingAuthCode != null) { String code = pendingAuthCode; pendingAuthCode = null; exchangeNativeAuthCode(code); }
                if (voiceOnOpen) startVoiceFromPage();
                if (pendingNativeEventId != null) { String eventId = pendingNativeEventId; pendingNativeEventId = null; openNativeEvent(eventId); }
                if (pendingNativeSection != null) { String section = pendingNativeSection; String birthdayId = pendingNativeBirthdayId; pendingNativeSection = null; pendingNativeBirthdayId = null; openNativeSection(section, birthdayId); }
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
        title.setText("GIEMIA AI");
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
        logo.setImageResource(R.drawable.genia_logo);
        logo.setScaleType(ImageView.ScaleType.FIT_CENTER);
        LinearLayout.LayoutParams logoParams = new LinearLayout.LayoutParams(dp(104), dp(104));
        logoParams.gravity = Gravity.CENTER_HORIZONTAL;
        logoParams.bottomMargin = dp(8);
        setupPanel.addView(logo, logoParams);
        TextView eyebrow = setupText("GIEMIA AI  •  ASSISTENTE PERSONALE", 11, Color.rgb(104,205,235), true);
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
            return;
        }
        android.app.AlarmManager alarms = (android.app.AlarmManager) getSystemService(ALARM_SERVICE);
        if (alarms == null || alarms.canScheduleExactAlarms()) {
            if (wakeStatus != null) wakeStatus.setText("Promemoria puntuali già autorizzati.");
            return;
        }
        try {
            Intent settings = new Intent(android.provider.Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                    Uri.parse("package:" + getPackageName()));
            startActivity(settings);
        } catch (Exception error) {
            if (wakeStatus != null) wakeStatus.setText("Apri Impostazioni Android → Accesso speciale → Sveglie e promemoria → Giemia Calendario.");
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

    private void openNativeSection(String section, String birthdayId) {
        if (pageReady && webView != null) {
            webView.evaluateJavascript("if(window.geniaOpenNativeSection)window.geniaOpenNativeSection("
                    + org.json.JSONObject.quote(section) + ","
                    + org.json.JSONObject.quote(birthdayId == null ? "" : birthdayId) + ");", null);
        } else {
            pendingNativeSection = section;
            pendingNativeBirthdayId = birthdayId;
        }
    }

    private void openNativeEvent(String eventId) {
        String safe = org.json.JSONObject.quote(eventId);
        if (pageReady && webView != null) webView.evaluateJavascript("if(window.geniaOpenNativeEvent)window.geniaOpenNativeEvent(" + safe + ");", null);
        else pendingNativeEventId = eventId;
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
        if (requestCode == REQUEST_BIRTHDAY_CONTACT) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                String name = "";
                String phone = "";
                try (Cursor cursor = getContentResolver().query(data.getData(),
                        new String[]{ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                                ContactsContract.CommonDataKinds.Phone.NUMBER},
                        null, null, null)) {
                    if (cursor != null && cursor.moveToFirst()) {
                        int nameIndex = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME);
                        int phoneIndex = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                        if (nameIndex >= 0) name = cursor.getString(nameIndex);
                        if (phoneIndex >= 0) phone = cursor.getString(phoneIndex);
                    }
                } catch (Exception error) {
                    Toast.makeText(this, "Non riesco a leggere il contatto selezionato.", Toast.LENGTH_LONG).show();
                }
                if (webView != null) {
                    webView.evaluateJavascript("if(window.geniaNativeBirthdayContact)window.geniaNativeBirthdayContact("
                            + org.json.JSONObject.quote(name) + "," + org.json.JSONObject.quote(phone) + ");", null);
                }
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
        String eventId = intent.getStringExtra("genia_open_event_id");
        if (eventId != null) openNativeEvent(eventId);
        String section = intent.getStringExtra("genia_open_section");
        if (section != null) openNativeSection(section, intent.getStringExtra("genia_open_birthday_id"));
        if (pageReady && voiceOnOpen) startVoiceFromPage();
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
            if (webView != null) webView.evaluateJavascript("if(window.geniaNativeNotificationPermission)window.geniaNativeNotificationPermission(" + granted + ");", null);
        } else if (requestCode == REQUEST_NOTIFICATIONS) {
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
        if (webView != null && pageReady
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
            webView.evaluateJavascript("if(window.geniaNativeNotificationPermission)window.geniaNativeNotificationPermission(true);", null);
        }
    }

    @Override protected void onDestroy() {
        stopNativeSpeechInput();
        if (textToSpeech != null) { textToSpeech.stop(); textToSpeech.shutdown(); textToSpeech = null; }
        if (webView != null) webView.destroy();
        super.onDestroy();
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
        @android.webkit.JavascriptInterface public void pickBirthdayContact() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_PICK, ContactsContract.CommonDataKinds.Phone.CONTENT_URI);
                    startActivityForResult(intent, REQUEST_BIRTHDAY_CONTACT);
                } catch (Exception error) {
                    Toast.makeText(MainActivity.this, "Impossibile aprire la rubrica. Inserisci il numero manualmente.", Toast.LENGTH_LONG).show();
                }
            });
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
                // I riepiloghi delle 7 richiedono sveglie puntuali: senza questo accesso
                // Android può rinviare gli allarmi durante il risparmio energetico.
                requestExactAlarmPermission();
                if (webView != null) {
                    webView.evaluateJavascript("if(window.geniaNativeNotificationPermission)window.geniaNativeNotificationPermission(true);", null);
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

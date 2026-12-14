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
import android.widget.Toast;

import androidx.browser.customtabs.CustomTabsIntent;

import java.util.Locale;

public class MainActivity extends Activity {
    private static final int REQUEST_AUDIO = 701;
    private static final int REQUEST_APP_NOTIFICATIONS = 703;
    private static final int REQUEST_FILE_CHOOSER = 704;
    private static final int REQUEST_BIRTHDAY_CONTACT = 705;
    private ValueCallback<Uri[]> pendingFileChooserCallback;
    private String pendingNativeEventId;
    private static final String APP_URL = "https://gabrielgiane.github.io/genia-calendar/";
    private WebView webView;
    private ProgressBar progress;
    private boolean pageReady = false;
    private SpeechRecognizer speechRecognizer;
    private TextToSpeech textToSpeech;
    private boolean textToSpeechReady = false;
    private String pendingSpeechText;
    private String pendingAuthCode;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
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
        String initialEventId = getIntent() == null ? null : getIntent().getStringExtra("genia_open_event_id");
        if (initialEventId != null) openNativeEvent(initialEventId);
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
                if (pendingNativeEventId != null) { String eventId = pendingNativeEventId; pendingNativeEventId = null; openNativeEvent(eventId); }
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

    private void requestExactAlarmPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            Toast.makeText(this, "I promemoria puntuali sono già supportati su questa versione di Android.", Toast.LENGTH_LONG).show();
            return;
        }
        android.app.AlarmManager alarms = (android.app.AlarmManager) getSystemService(ALARM_SERVICE);
        if (alarms == null || alarms.canScheduleExactAlarms()) {
            Toast.makeText(this, "I promemoria puntuali sono già autorizzati.", Toast.LENGTH_SHORT).show();
            return;
        }
        try {
            Intent settings = new Intent(android.provider.Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                    Uri.parse("package:" + getPackageName()));
            startActivity(settings);
        } catch (Exception error) {
            Toast.makeText(this, "Apri Impostazioni Android → Accesso speciale → Sveglie e promemoria → Genia.", Toast.LENGTH_LONG).show();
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
            intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "Parla con Genia");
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
        String eventId = intent.getStringExtra("genia_open_event_id");
        if (eventId != null) openNativeEvent(eventId);
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == REQUEST_AUDIO) {
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
                startNativeSpeechInput();
            } else if (webView != null) {
                webView.evaluateJavascript("if(window.geniaNativeVoiceError)window.geniaNativeVoiceError('permission');", null);
            }
        } else if (requestCode == REQUEST_APP_NOTIFICATIONS) {
            boolean granted = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
            if (webView != null) webView.evaluateJavascript("if(window.geniaNativeNotificationPermission)window.geniaNativeNotificationPermission(" + granted + ");", null);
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
        @android.webkit.JavascriptInterface public void requestExactAlarmPermission() {
            runOnUiThread(() -> MainActivity.this.requestExactAlarmPermission());
        }
        @android.webkit.JavascriptInterface public void requestNotificationPermission() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQUEST_APP_NOTIFICATIONS);
                } else if (webView != null) {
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
                try { new CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(MainActivity.this, Uri.parse(url)); }
                catch (Exception ignored) { }
            });
        }
    }
}

package it.genia.widget;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.media.AudioManager;
import android.media.ToneGenerator;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import org.vosk.LibVosk;
import org.vosk.LogLevel;
import org.vosk.Model;
import org.vosk.Recognizer;
import org.vosk.android.RecognitionListener;
import org.vosk.android.SpeechService;
import org.vosk.android.StorageService;

import java.util.Locale;

public class WakeWordService extends Service implements RecognitionListener {
    public static final String ACTION_START = "it.genia.widget.START_WAKE_WORD";
    public static final String ACTION_STOP = "it.genia.widget.STOP_WAKE_WORD";
    private static final String CHANNEL_ID = "genia_wake_word";
    private static final int NOTIFICATION_ID = 4101;
    private static final String TAG = "GiemiaWakeWord";

    private Model model;
    private SpeechService speechService;
    private boolean detected = false;
    private boolean loading = false;
    private int retryCount = 0;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private PowerManager.WakeLock cpuWakeLock;

    @Override public void onCreate() {
        super.onCreate();
        createChannel();
        startForeground(NOTIFICATION_ID, notification("Avvio dell’ascolto vocale…"));
        LibVosk.setLogLevel(LogLevel.WARNINGS);
        PowerManager power = (PowerManager) getSystemService(POWER_SERVICE);
        if (power != null) {
            cpuWakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "GiemiaAI:WakeWord");
            cpuWakeLock.setReferenceCounted(false);
            cpuWakeLock.acquire();
        }
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (model != null) {
            startRecognition();
        } else if (!loading) {
            loading = true;
            updateNotification("Caricamento del modello vocale italiano…");
            try {
                StorageService.unpack(this, "model-it", "model-it",
                        loaded -> {
                            model = loaded;
                            loading = false;
                            startRecognition();
                        },
                        error -> {
                            Log.e(TAG, "Impossibile preparare il modello italiano", error);
                            loading = false;
                            releaseCpuWakeLock();
                            updateNotification("Errore nel modello vocale. Apri Giemia e riprova.");
                        });
            } catch (RuntimeException error) {
                Log.e(TAG, "Avvio caricamento modello non riuscito", error);
                loading = false;
                releaseCpuWakeLock();
                updateNotification("Caricamento modello non riuscito. Apri Giemia e riprova.");
            }
        }
        return START_STICKY;
    }

    private void startRecognition() {
        if (detected || speechService != null || model == null) return;
        try {
            Recognizer recognizer = new Recognizer(model, 16000.0f, "[\"ciao giemia\"]");
            speechService = new SpeechService(recognizer, 16000.0f);
            speechService.startListening(this);
            retryCount = 0;
            updateNotification("In ascolto di «Ciao Giemia»");
        } catch (Exception error) {
            Log.e(TAG, "Avvio riconoscimento non riuscito", error);
            releaseCpuWakeLock();
            updateNotification("Non riesco ad avviare il microfono. Apri Giemia e riprova.");
        }
    }

    private boolean isWakePhrase(String hypothesis) {
        if (hypothesis == null) return false;
        String normalized = hypothesis.toLowerCase(Locale.ROOT)
                .replaceAll("[^\\p{L}\\p{N} ]", " ")
                .replaceAll("\\s+", " ").trim();
        return normalized.contains("ciao giemia");
    }

    private void onPossibleWake(String hypothesis) {
        if (detected || !isWakePhrase(hypothesis)) return;
        detected = true;
        if (speechService != null) {
            speechService.stop();
            speechService.shutdown();
            speechService = null;
        }
        try {
            ToneGenerator tone = new ToneGenerator(AudioManager.STREAM_NOTIFICATION, 85);
            tone.startTone(ToneGenerator.TONE_PROP_BEEP, 180);
            tone.release();
        } catch (Exception error) {
            Log.w(TAG, "Beep non riprodotto", error);
        }
        updateNotification("«Ciao Giemia» riconosciuto. Tocca qui per aprire Giemia.");
    }

    @Override public void onPartialResult(String hypothesis) { onPossibleWake(hypothesis); }
    @Override public void onResult(String hypothesis) { onPossibleWake(hypothesis); }
    @Override public void onFinalResult(String hypothesis) { onPossibleWake(hypothesis); }
    @Override public void onError(Exception error) {
        Log.e(TAG, "Errore riconoscimento vocale", error);
        if (!detected) {
            updateNotification("Ascolto in ripristino…");
            releaseSpeechService();
            if (retryCount++ < 5) handler.postDelayed(this::startRecognition, 1800);
            else {
                releaseCpuWakeLock();
                updateNotification("Ascolto interrotto per un errore. Apri Giemia e riattivalo.");
            }
        }
    }
    @Override public void onTimeout() {
        if (!detected) {
            releaseSpeechService();
            handler.postDelayed(this::startRecognition, 350);
        }
    }

    private void releaseCpuWakeLock() {
        if (cpuWakeLock != null && cpuWakeLock.isHeld()) cpuWakeLock.release();
    }

    private void releaseSpeechService() {
        if (speechService != null) {
            try { speechService.stop(); } catch (Exception ignored) { }
            try { speechService.shutdown(); } catch (Exception ignored) { }
            speechService = null;
        }
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID, "Ascolto vocale Giemia", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("Notifica persistente quando Giemia ascolta la parola di attivazione.");
            getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
    }

    private Notification notification(String message) {
        Intent open = new Intent(this, MainActivity.class);
        if (detected) open.putExtra("genia_mode", "voice");
        open.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pending = PendingIntent.getActivity(this, 4102, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, CHANNEL_ID) : new Notification.Builder(this);
        return builder.setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setContentTitle("Giemia")
                .setContentText(message)
                .setContentIntent(pending)
                .setOngoing(true)
                .setCategory(Notification.CATEGORY_SERVICE)
                .build();
    }

    private void updateNotification(String message) {
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        manager.notify(NOTIFICATION_ID, notification(message));
    }

    @Override public void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        releaseSpeechService();
        releaseCpuWakeLock();
        if (model != null) {
            model.close();
            model = null;
        }
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}

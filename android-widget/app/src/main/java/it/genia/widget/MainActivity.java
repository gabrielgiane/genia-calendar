package it.genia.widget;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.browser.customtabs.CustomTabsIntent;

public class MainActivity extends Activity {
    private static final int REQUEST_AUDIO = 701;
    private TextView status;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);

        String mode = getIntent().getStringExtra("genia_mode");
        if (mode != null) {
            openGenia("voice".equals(mode) ? "voice" : "chat");
            finish();
            return;
        }

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER_HORIZONTAL);
        root.setPadding(36, 56, 36, 36);
        root.setBackgroundColor(0xFF101820);

        TextView title = new TextView(this);
        title.setText("Genia");
        title.setTextColor(0xFFFFFFFF);
        title.setTextSize(32);
        title.setGravity(Gravity.CENTER);
        root.addView(title, new LinearLayout.LayoutParams(-1, -2));

        TextView subtitle = new TextView(this);
        subtitle.setText("Il tuo assistente personale");
        subtitle.setTextColor(0xFFB8C6D1);
        subtitle.setTextSize(16);
        subtitle.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams subParams = new LinearLayout.LayoutParams(-1, -2);
        subParams.bottomMargin = 36;
        root.addView(subtitle, subParams);

        status = new TextView(this);
        status.setText("Attiva l'ascolto per provare «Ciao Genia».");
        status.setTextColor(0xFFFFFFFF);
        status.setTextSize(15);
        status.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams statusParams = new LinearLayout.LayoutParams(-1, -2);
        statusParams.bottomMargin = 24;
        root.addView(status, statusParams);

        Button start = new Button(this);
        start.setText("Attiva ascolto «Ciao Genia»");
        start.setOnClickListener(v -> requestAndStart());
        root.addView(start, new LinearLayout.LayoutParams(-1, -2));

        Button stop = new Button(this);
        stop.setText("Disattiva ascolto");
        stop.setOnClickListener(v -> {
            stopService(new Intent(this, WakeWordService.class));
            status.setText("Ascolto disattivato.");
        });
        root.addView(stop, new LinearLayout.LayoutParams(-1, -2));

        Button chat = new Button(this);
        chat.setText("Apri Genia AI");
        chat.setOnClickListener(v -> openGenia("chat"));
        LinearLayout.LayoutParams chatParams = new LinearLayout.LayoutParams(-1, -2);
        chatParams.topMargin = 28;
        root.addView(chat, chatParams);

        setContentView(root);
    }

    private void requestAndStart() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            if (Build.VERSION.SDK_INT >= 23) {
                requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQUEST_AUDIO);
            }
            return;
        }
        startWakeService();
    }

    private void startWakeService() {
        Intent intent = new Intent(this, WakeWordService.class).setAction(WakeWordService.ACTION_START);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(intent);
        else startService(intent);
        status.setText("Preparazione del modello italiano. La prima attivazione può richiedere qualche secondo.");
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == REQUEST_AUDIO && results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
            startWakeService();
        } else if (requestCode == REQUEST_AUDIO) {
            status.setText("Serve il permesso microfono per riconoscere «Ciao Genia».");
        }
    }

    private void openGenia(String mode) {
        Uri uri = Uri.parse("https://gabrielgiane.github.io/genia-calendar/?geniaWidget=" + mode);
        CustomTabsIntent tabs = new CustomTabsIntent.Builder()
                .setShowTitle(true)
                .setUrlBarHidingEnabled(true)
                .build();
        tabs.launchUrl(this, uri);
    }
}

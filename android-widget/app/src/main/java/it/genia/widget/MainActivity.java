package it.genia.widget;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

public class MainActivity extends Activity {
    private static final String GENIA_URL = "https://gabriele-gianelli.github.io/genia-calendar/?geniaWidget=chat";

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(48, 64, 48, 48);
        root.setBackgroundColor(0xFF101B2D);
        TextView title = new TextView(this);
        title.setText("Genia AI Widget"); title.setTextColor(0xFFFFFFFF); title.setTextSize(25);
        root.addView(title);
        TextView info = new TextView(this);
        info.setText("Aggiungi il widget Genia AI alla schermata Home: tieni premuto uno spazio vuoto, apri Widget e scegli Genia AI Widget.");
        info.setTextColor(0xFFD4DEEF); info.setTextSize(16);
        LinearLayout.LayoutParams ip = new LinearLayout.LayoutParams(-1, -2); ip.topMargin = 24; root.addView(info, ip);
        Button open = new Button(this); open.setText("Apri Genia AI");
        open.setOnClickListener(v -> openGenia("chat"));
        LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(-1, -2); bp.topMargin = 28; root.addView(open, bp);
        setContentView(root);
    }

    private void openGenia(String mode) {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse("https://gabriele-gianelli.github.io/genia-calendar/?geniaWidget=" + mode));
        startActivity(intent);
    }
}

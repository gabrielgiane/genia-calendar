package it.genia.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

public class GeniaWidgetProvider extends AppWidgetProvider {
    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.genia_widget);
            views.setOnClickPendingIntent(R.id.genia_widget_open, pending(context, "chat", id * 10 + 1));
            views.setOnClickPendingIntent(R.id.genia_widget_write, pending(context, "chat", id * 10 + 2));
            views.setOnClickPendingIntent(R.id.genia_widget_voice, pending(context, "voice", id * 10 + 3));
            manager.updateAppWidget(id, views);
        }
    }

    private PendingIntent pending(Context context, String mode, int requestCode) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.putExtra("genia_mode", mode);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(context, requestCode, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
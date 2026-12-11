package it.genia.widget;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

public class NativeReminderReceiver extends android.content.BroadcastReceiver {
    private static final String CHANNEL_ID = "genia_appointments";

    @Override public void onReceive(Context context, Intent intent) {
        String eventId = intent.getStringExtra("event_id");
        String title = intent.getStringExtra("event_title");
        int offset = intent.getIntExtra("offset_minutes", 0);
        String body = offset <= 0 ? "L'appuntamento sta per iniziare."
                : offset >= 1440 ? "Inizia tra " + (offset / 1440) + " giorni."
                : offset >= 60 ? "Inizia tra " + (offset / 60) + " ore."
                : "Inizia tra " + offset + " minuti.";
        show(context, "Promemoria: " + (title == null ? "Appuntamento" : title), body,
                eventId, (eventId == null ? 0 : eventId.hashCode()) ^ offset);
    }

    public static void showTestNotification(Context context) {
        show(context, "Genia AI · Notifica di prova",
                "Perfetto! Le notifiche Android di Genia funzionano.", null, 4109);
    }

    private static void show(Context context, String title, String body, String eventId, int id) {
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Promemoria appuntamenti Genia",
                    NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription("Avvisi locali per gli appuntamenti salvati in Genia.");
            channel.enableVibration(true);
            manager.createNotificationChannel(channel);
        }
        Intent open = new Intent(context, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (eventId != null) open.putExtra("genia_open_event_id", eventId);
        PendingIntent pending = PendingIntent.getActivity(context, id & 0x7fffffff, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(context, CHANNEL_ID) : new Notification.Builder(context);
        Notification notification = builder.setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle(title).setContentText(body).setAutoCancel(true)
                .setContentIntent(pending).setCategory(Notification.CATEGORY_REMINDER)
                .setPriority(Notification.PRIORITY_HIGH).build();
        manager.notify(id, notification);
    }
}
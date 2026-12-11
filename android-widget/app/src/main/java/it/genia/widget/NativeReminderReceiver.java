package it.genia.widget;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import org.json.JSONArray;
import org.json.JSONObject;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;

public class NativeReminderReceiver extends android.content.BroadcastReceiver {
    private static final String CHANNEL_ID = "genia_appointments";

    @Override public void onReceive(Context context, Intent intent) {
        String kind = intent.getStringExtra("kind");
        if ("birthday".equals(kind)) {
            String name = intent.getStringExtra("birthday_name");
            show(context, "Oggi è il compleanno di " + (name == null ? "una persona" : name) + " 🎂",
                    "Non dimenticare di fare gli auguri!", null, intent.hashCode());
            NativeReminderScheduler.rescheduleAfterBoot(context);
            return;
        }
        if ("summary".equals(kind)) {
            show(context, "Il tuo riepilogo di oggi", dailySummary(context),
                    null, (int) (System.currentTimeMillis() / 60000L));
            NativeReminderScheduler.rescheduleAfterBoot(context);
            return;
        }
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

    private String dailySummary(Context context) {
        try {
            JSONObject root = new JSONObject(NativeReminderScheduler.getSavedPayload(context));
            JSONArray events = root.optJSONArray("events");
            Calendar today = Calendar.getInstance();
            java.util.ArrayList<String> lines = new java.util.ArrayList<>();
            if (events != null) for (int i = 0; i < events.length(); i++) {
                JSONObject event = events.optJSONObject(i);
                if (event == null) continue;
                long startsAt = event.optLong("startsAt", 0);
                if (startsAt <= 0) continue;
                Calendar eventDay = Calendar.getInstance();
                eventDay.setTimeInMillis(startsAt);
                if (eventDay.get(Calendar.YEAR) != today.get(Calendar.YEAR)
                        || eventDay.get(Calendar.DAY_OF_YEAR) != today.get(Calendar.DAY_OF_YEAR)) continue;
                String time = event.optBoolean("allDay", false) ? "Tutto il giorno"
                        : new SimpleDateFormat("HH:mm", Locale.ITALY).format(new Date(startsAt));
                lines.add(time + " " + event.optString("title", "Appuntamento"));
            }
            if (lines.isEmpty()) return "Oggi non hai appuntamenti in calendario.";
            StringBuilder body = new StringBuilder("Oggi hai ").append(lines.size()).append(" impegni: ");
            for (int i = 0; i < Math.min(4, lines.size()); i++) {
                if (i > 0) body.append(" · ");
                body.append(lines.get(i));
            }
            if (lines.size() > 4) body.append(" · …");
            return body.toString();
        } catch (Exception error) {
            return "Apri Genia per controllare gli appuntamenti di oggi.";
        }
    }

    public static void showTestNotification(Context context) {
        show(context, "Genia AI · Notifica di prova",
                "Perfetto! Le notifiche Android di Genia funzionano.", null, 4109);
    }

    private static void show(Context context, String title, String body, String eventId, int id) {
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Promemoria e avvisi Genia",
                    NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription("Promemoria locali, compleanni e riepiloghi di Genia.");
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
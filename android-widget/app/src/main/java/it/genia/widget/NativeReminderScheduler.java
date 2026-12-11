package it.genia.widget;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import org.json.JSONArray;
import org.json.JSONObject;

public final class NativeReminderScheduler {
    private static final String PREFS = "genia_native_reminders";
    private static final String PAYLOAD = "payload";
    private static final String CODES = "request_codes";
    private NativeReminderScheduler() {}

    public static synchronized void sync(Context context, String payload) {
        Context app = context.getApplicationContext();
        cancelStored(app);
        String safePayload = payload == null ? "[]" : payload;
        app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(PAYLOAD, safePayload).apply();
        JSONArray scheduled = new JSONArray();
        try {
            JSONArray events = new JSONArray(safePayload);
            AlarmManager alarms = (AlarmManager) app.getSystemService(Context.ALARM_SERVICE);
            if (alarms == null) return;
            long now = System.currentTimeMillis();
            for (int i = 0; i < events.length(); i++) {
                JSONObject event = events.optJSONObject(i);
                if (event == null) continue;
                String eventId = event.optString("id", "");
                String title = event.optString("title", "Appuntamento");
                long startsAt = event.optLong("startsAt", 0);
                JSONArray offsets = event.optJSONArray("offsets");
                if (eventId.isEmpty() || startsAt <= now || offsets == null) continue;
                for (int j = 0; j < offsets.length(); j++) {
                    int offset = offsets.optInt(j, -1);
                    if (offset < 0 || offset > 40320) continue;
                    long triggerAt = startsAt - offset * 60000L;
                    if (triggerAt <= now) continue;
                    int requestCode = (eventId + ":" + offset).hashCode() & 0x7fffffff;
                    Intent intent = new Intent(app, NativeReminderReceiver.class);
                    intent.putExtra("event_id", eventId);
                    intent.putExtra("event_title", title);
                    intent.putExtra("offset_minutes", offset);
                    intent.putExtra("starts_at", startsAt);
                    PendingIntent pending = PendingIntent.getBroadcast(app, requestCode, intent,
                            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pending);
                    } else {
                        alarms.set(AlarmManager.RTC_WAKEUP, triggerAt, pending);
                    }
                    scheduled.put(requestCode);
                }
            }
        } catch (Exception error) {
            android.util.Log.e("GeniaReminders", "Impossibile programmare i promemoria locali", error);
        }
        app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(CODES, scheduled.toString()).apply();
    }

    private static void cancelStored(Context context) {
        String raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(CODES, "[]");
        try {
            JSONArray codes = new JSONArray(raw);
            AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            for (int i = 0; i < codes.length(); i++) {
                int requestCode = codes.optInt(i, -1);
                if (requestCode < 0) continue;
                Intent intent = new Intent(context, NativeReminderReceiver.class);
                PendingIntent pending = PendingIntent.getBroadcast(context, requestCode, intent,
                        PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE);
                if (pending != null) {
                    if (alarms != null) alarms.cancel(pending);
                    pending.cancel();
                }
            }
        } catch (Exception error) {
            android.util.Log.w("GeniaReminders", "Annullamento promemoria precedenti non riuscito", error);
        }
    }

    public static void rescheduleAfterBoot(Context context) {
        String payload = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(PAYLOAD, "[]");
        sync(context, payload);
    }
}
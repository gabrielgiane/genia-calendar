package it.genia.widget;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.Calendar;

public final class NativeReminderScheduler {
    private static final String PREFS = "genia_native_reminders";
    private static final String PAYLOAD = "payload";
    private static final String CODES = "request_codes";
    private NativeReminderScheduler() {}

    public static synchronized void sync(Context context, String payload) {
        Context app = context.getApplicationContext();
        cancelStored(app);
        String safePayload = payload == null ? "{}" : payload;
        app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(PAYLOAD, safePayload).apply();
        JSONArray scheduled = new JSONArray();
        try {
            JSONObject root = new JSONObject(safePayload);
            JSONArray events = root.optJSONArray("events");
            JSONArray birthdays = root.optJSONArray("birthdays");
            AlarmManager alarms = (AlarmManager) app.getSystemService(Context.ALARM_SERVICE);
            if (alarms == null) return;
            long now = System.currentTimeMillis();

            if (events != null) for (int i = 0; i < events.length(); i++) {
                JSONObject event = events.optJSONObject(i);
                if (event == null) continue;
                String eventId = event.optString("id", "");
                long startsAt = event.optLong("startsAt", 0);
                JSONArray offsets = event.optJSONArray("offsets");
                if (eventId.isEmpty() || startsAt <= now || offsets == null) continue;
                for (int j = 0; j < offsets.length(); j++) {
                    int offset = offsets.optInt(j, -1);
                    if (offset < 0 || offset > 40320) continue;
                    long triggerAt = startsAt - offset * 60000L;
                    if (triggerAt <= now) continue;
                    int requestCode = ("event:" + eventId + ":" + offset).hashCode() & 0x7fffffff;
                    Intent intent = new Intent(app, NativeReminderReceiver.class);
                    intent.putExtra("kind", "event");
                    intent.putExtra("event_id", eventId);
                    intent.putExtra("event_title", event.optString("title", "Appuntamento"));
                    intent.putExtra("offset_minutes", offset);
                    intent.putExtra("starts_at", startsAt);
                    schedule(app, alarms, intent, requestCode, triggerAt);
                    scheduled.put(requestCode);
                }
            }

            if (birthdays != null) for (int i = 0; i < birthdays.length(); i++) {
                JSONObject person = birthdays.optJSONObject(i);
                if (person == null) continue;
                String id = person.optString("id", "");
                String birthDate = person.optString("birthDate", "");
                long triggerAt = nextBirthdayAtSeven(birthDate, now);
                if (id.isEmpty() || triggerAt <= now) continue;
                Calendar trigger = Calendar.getInstance();
                trigger.setTimeInMillis(triggerAt);
                int year = trigger.get(Calendar.YEAR);
                int requestCode = ("birthday:" + id + ":" + year).hashCode() & 0x7fffffff;
                Intent intent = new Intent(app, NativeReminderReceiver.class);
                intent.putExtra("kind", "birthday");
                intent.putExtra("birthday_id", id);
                intent.putExtra("birthday_name", person.optString("name", "Compleanno"));
                intent.putExtra("birthday_phone", person.optString("phone", ""));
                intent.putExtra("birthday_message", person.optString("message", ""));
                intent.putExtra("birthday_notification_id", requestCode);
                schedule(app, alarms, intent, requestCode, triggerAt);
                scheduled.put(requestCode);
            }

            JSONArray deadlines = root.optJSONArray("deadlines");
            if (deadlines != null) for (int i = 0; i < deadlines.length(); i++) {
                JSONObject deadline = deadlines.optJSONObject(i);
                if (deadline == null) continue;
                String id = deadline.optString("id", "");
                long dueAt = deadline.optLong("dueAt", 0);
                int reminderDays = deadline.optInt("reminderDays", 0);
                if (id.isEmpty() || dueAt <= 0) continue;
                // Avviso anticipato scelto dall'utente (se ancora futuro)
                if (reminderDays > 0) {
                    long triggerAt = dueAt - reminderDays * 86400000L;
                    if (triggerAt > now) {
                        int requestCode = ("deadline:" + id + ":pre").hashCode() & 0x7fffffff;
                        Intent intent = new Intent(app, NativeReminderReceiver.class);
                        intent.putExtra("kind", "deadline");
                        intent.putExtra("deadline_id", id);
                        intent.putExtra("deadline_title", deadline.optString("title", "Scadenza"));
                        intent.putExtra("deadline_days", reminderDays);
                        schedule(app, alarms, intent, requestCode, triggerAt);
                        scheduled.put(requestCode);
                    }
                }
                // Avviso il giorno della scadenza
                if (dueAt > now) {
                    int requestCode = ("deadline:" + id + ":due").hashCode() & 0x7fffffff;
                    Intent intent = new Intent(app, NativeReminderReceiver.class);
                    intent.putExtra("kind", "deadline");
                    intent.putExtra("deadline_id", id);
                    intent.putExtra("deadline_title", deadline.optString("title", "Scadenza"));
                    intent.putExtra("deadline_days", 0);
                    schedule(app, alarms, intent, requestCode, dueAt);
                    scheduled.put(requestCode);
                }
            }

            // Messaggi programmati WhatsApp: stessa logica dei compleanni,
            // ma con data, ora e ripetizione scelte dall'utente. Telefono e
            // messaggio arrivano già pronti da app.js; la notifica apre
            // WhatsApp con il testo già scritto (invio manuale).
            JSONArray messages = root.optJSONArray("messages");
            if (messages != null) for (int i = 0; i < messages.length(); i++) {
                JSONObject item = messages.optJSONObject(i);
                if (item == null) continue;
                String id = item.optString("id", "");
                long triggerAt = nextMessageOccurrence(item.optString("date", ""),
                        item.optString("time", ""), item.optString("repeat", "none"), now);
                if (id.isEmpty() || triggerAt <= now) continue;
                int requestCode = ("message:" + id + ":" + triggerAt).hashCode() & 0x7fffffff;
                Intent intent = new Intent(app, NativeReminderReceiver.class);
                intent.putExtra("kind", "message");
                intent.putExtra("message_id", id);
                intent.putExtra("message_name", item.optString("name", ""));
                intent.putExtra("message_phone", item.optString("phone", ""));
                intent.putExtra("message_text", item.optString("message", ""));
                intent.putExtra("message_repeat", item.optString("repeat", "none"));
                intent.putExtra("message_notification_id", requestCode);
                intent.setData(android.net.Uri.parse("giemia://message/"
                        + android.net.Uri.encode(id) + "/" + triggerAt));
                schedule(app, alarms, intent, requestCode, triggerAt);
                scheduled.put(requestCode);
            }

            JSONObject summary = root.optJSONObject("summary");
            if (summary != null && summary.optBoolean("enabled", false)) {
                String time = summary.optString("time", "08:00");
                JSONArray days = summary.optJSONArray("days");
                Calendar day = Calendar.getInstance();
                for (int d = 0; d <= 8; d++) {
                    Calendar target = (Calendar) day.clone();
                    target.add(Calendar.DAY_OF_YEAR, d);
                    int isoDay = ((target.get(Calendar.DAY_OF_WEEK) + 5) % 7) + 1;
                    if (days != null && !containsDay(days, isoDay)) continue;
                    String[] hm = time.split(":");
                    target.set(Calendar.HOUR_OF_DAY, hm.length > 0 ? Integer.parseInt(hm[0]) : 8);
                    target.set(Calendar.MINUTE, hm.length > 1 ? Integer.parseInt(hm[1]) : 0);
                    target.set(Calendar.SECOND, 0);
                    target.set(Calendar.MILLISECOND, 0);
                    long triggerAt = target.getTimeInMillis();
                    if (triggerAt <= now) continue;
                    String dateKey = target.get(Calendar.YEAR) + "-" + target.get(Calendar.DAY_OF_YEAR);
                    int requestCode = ("summary:" + dateKey).hashCode() & 0x7fffffff;
                    Intent intent = new Intent(app, NativeReminderReceiver.class);
                    intent.putExtra("kind", "summary");
                    schedule(app, alarms, intent, requestCode, triggerAt);
                    scheduled.put(requestCode);
                }
            }
        } catch (Exception error) {
            android.util.Log.e("GeniaReminders", "Impossibile programmare i promemoria locali", error);
        }
        app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(CODES, scheduled.toString()).apply();
    }

    private static boolean containsDay(JSONArray days, int day) {
        for (int i = 0; i < days.length(); i++) if (days.optInt(i, -1) == day) return true;
        return false;
    }

    // Prossima occorrenza di un messaggio programmato. Per le ripetizioni
    // avanza finché non supera "now": così, dopo l'avviso, il risincronizza
    // programma automaticamente l'occorrenza successiva.
    static long nextMessageOccurrence(String date, String time, String repeat, long now) {
        try {
            String[] dateParts = date.split("-");
            String[] timeParts = time.split(":");
            int year = Integer.parseInt(dateParts[0]);
            int month = Integer.parseInt(dateParts[1]) - 1;
            int day = Integer.parseInt(dateParts[2]);
            int hour = Integer.parseInt(timeParts[0]);
            int minute = Integer.parseInt(timeParts[1]);
            Calendar target = Calendar.getInstance();
            target.set(Calendar.YEAR, year);
            target.set(Calendar.MONTH, month);
            target.set(Calendar.DAY_OF_MONTH, day);
            target.set(Calendar.HOUR_OF_DAY, hour);
            target.set(Calendar.MINUTE, minute);
            target.set(Calendar.SECOND, 0);
            target.set(Calendar.MILLISECOND, 0);
            if (!"daily".equals(repeat) && !"weekly".equals(repeat)
                    && !"monthly".equals(repeat) && !"yearly".equals(repeat)) {
                return target.getTimeInMillis();
            }
            int guard = 0;
            while (target.getTimeInMillis() <= now && guard < 5000) {
                guard++;
                if ("daily".equals(repeat)) {
                    target.add(Calendar.DAY_OF_YEAR, 1);
                } else if ("weekly".equals(repeat)) {
                    target.add(Calendar.DAY_OF_YEAR, 7);
                } else if ("monthly".equals(repeat)) {
                    target.set(Calendar.DAY_OF_MONTH, 1);
                    target.add(Calendar.MONTH, 1);
                    int maxDay = target.getActualMaximum(Calendar.DAY_OF_MONTH);
                    target.set(Calendar.DAY_OF_MONTH, Math.min(day, maxDay));
                } else { // yearly
                    target.set(Calendar.DAY_OF_MONTH, 1);
                    target.set(Calendar.MONTH, month);
                    target.add(Calendar.YEAR, 1);
                    int maxDay = target.getActualMaximum(Calendar.DAY_OF_MONTH);
                    target.set(Calendar.DAY_OF_MONTH, Math.min(day, maxDay));
                }
                target.set(Calendar.HOUR_OF_DAY, hour);
                target.set(Calendar.MINUTE, minute);
                target.set(Calendar.SECOND, 0);
                target.set(Calendar.MILLISECOND, 0);
            }
            return target.getTimeInMillis();
        } catch (Exception ignored) { return 0; }
    }

    private static long nextBirthdayAtSeven(String birthDate, long now) {
        try {
            String[] parts = birthDate.split("-");
            int month = Integer.parseInt(parts[1]) - 1;
            int day = Integer.parseInt(parts[2]);
            if (month < 0 || month > 11 || day < 1 || day > 31) return 0;
            int startYear = Calendar.getInstance().get(Calendar.YEAR);
            // Come nella griglia web: chi è nato il 29/2 festeggia il 28/2
            // negli anni non bisestili (non il 1/3, dove Calendar farebbe
            // slittare la data). Il giorno va ricalcolato per ogni anno,
            // così l'anno bisestile successivo torna il 29/2.
            for (int year = startYear; year <= startYear + 1; year++) {
                Calendar target = Calendar.getInstance();
                target.set(Calendar.YEAR, year);
                target.set(Calendar.DAY_OF_MONTH, 1);
                target.set(Calendar.MONTH, month);
                target.set(Calendar.DAY_OF_MONTH,
                        Math.min(day, target.getActualMaximum(Calendar.DAY_OF_MONTH)));
                target.set(Calendar.HOUR_OF_DAY, 7);
                target.set(Calendar.MINUTE, 0);
                target.set(Calendar.SECOND, 0);
                target.set(Calendar.MILLISECOND, 0);
                if (target.getTimeInMillis() > now) return target.getTimeInMillis();
            }
            return 0;
        } catch (Exception ignored) { return 0; }
    }

    private static void schedule(Context context, AlarmManager alarms, Intent intent, int requestCode, long triggerAt) {
        PendingIntent pending = PendingIntent.getBroadcast(context, requestCode, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            if (alarms.canScheduleExactAlarms()) {
                try {
                    alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pending);
                } catch (SecurityException denied) {
                    alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pending);
                }
            } else {
                // Fallback: resta attivo anche senza accesso agli allarmi esatti,
                // ma Android può ritardare la consegna durante il risparmio energetico.
                alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pending);
            }
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pending);
        } else {
            alarms.setExact(AlarmManager.RTC_WAKEUP, triggerAt, pending);
        }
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

    public static String getSavedPayload(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(PAYLOAD, "{}");
    }

    public static void rescheduleAfterBoot(Context context) {
        sync(context, getSavedPayload(context));
    }
}
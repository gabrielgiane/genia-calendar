package it.genia.widget;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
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
            String birthdayId = intent.getStringExtra("birthday_id");
            String name = intent.getStringExtra("birthday_name");
            String displayName = name == null || name.trim().isEmpty() ? "una persona" : name.trim();
            String phone = normalizeWhatsAppPhone(intent.getStringExtra("birthday_phone"));
            String message = intent.getStringExtra("birthday_message");
            if (message == null || message.trim().isEmpty()) {
                String firstName = displayName.split(" ")[0];
                message = "Tanti auguri " + firstName + "! Ti auguro una splendida giornata 🎂";
            }
            // ID univoco per persona e anno (impostato dallo scheduler): così
            // notifiche di compleanni diversi non si sovrascrivono né riusano
            // il PendingIntent di un'altra persona.
            int notificationId = intent.getIntExtra("birthday_notification_id", 0);
            if (notificationId == 0) {
                notificationId = ("birthday:" + birthdayId + ":"
                        + Calendar.getInstance().get(Calendar.YEAR)).hashCode() & 0x7fffffff;
            }
            Intent open;
            String body;
            if (!phone.isEmpty()) {
                // Tocco sulla notifica: apre WhatsApp sulla chat della persona
                // con gli auguri già scritti, pronti da inviare a mano.
                Uri whatsappUri = Uri.parse("https://wa.me/" + phone + "?text=" + Uri.encode(message.trim()));
                open = new Intent(Intent.ACTION_VIEW, whatsappUri);
                if (isWhatsAppInstalled(context)) open.setPackage("com.whatsapp");
                body = "Tocca «Invia auguri» per aprire WhatsApp con gli auguri già scritti, poi premi invio tu.";
            } else {
                // Senza numero: apri la sezione Compleanni (con la scheda della
                // persona) invece di non fare nulla.
                open = new Intent(context, MainActivity.class);
                open.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                open.putExtra("genia_open_section", "birthdays");
                if (birthdayId != null) open.putExtra("genia_open_section_id", birthdayId);
                body = "Tocca per aprire la sezione Compleanni e aggiungere il numero WhatsApp.";
                // Dati univoci nell'intent: i PendingIntent si distinguono anche
                // per i dati, non solo per gli extra (che Android ignora nel
                // confronto). Per WhatsApp i dati sono già l'URL wa.me della
                // persona, quindi non vanno sovrascritti.
                open.setData(Uri.parse("giemia://birthday/" + Uri.encode(String.valueOf(birthdayId))
                        + "/" + notificationId));
            }
            // Pulsante "Invia auguri": stesso percorso del tocco (WhatsApp
            // se c'è un numero valido, scheda compleanno se manca).
            showWithIntent(context, "Oggi è il compleanno di " + displayName + " 🎂",
                    body, open, notificationId, "Invia auguri", open);
            NativeReminderScheduler.rescheduleAfterBoot(context);
            return;
        }
        if ("message".equals(kind)) {
            String messageId = intent.getStringExtra("message_id");
            String name = intent.getStringExtra("message_name");
            String displayName = name == null || name.trim().isEmpty() ? "una persona" : name.trim();
            String phone = normalizeWhatsAppPhone(intent.getStringExtra("message_phone"));
            String text = intent.getStringExtra("message_text");
            if (text == null) text = "";
            text = text.trim();
            int notificationId = intent.getIntExtra("message_notification_id", 0);
            if (notificationId == 0) {
                notificationId = ("message:" + messageId + ":"
                        + System.currentTimeMillis()).hashCode() & 0x7fffffff;
            }
            Intent open;
            String actionLabel;
            String body;
            if (!phone.isEmpty()) {
                // Tocco sulla notifica o pulsante "Invia messaggio": apre
                // WhatsApp sulla chat con il testo già scritto, pronto da
                // inviare a mano (WhatsApp non permette l'invio automatico).
                Uri whatsappUri = Uri.parse("https://wa.me/" + phone + "?text=" + Uri.encode(text));
                open = new Intent(Intent.ACTION_VIEW, whatsappUri);
                if (isWhatsAppInstalled(context)) open.setPackage("com.whatsapp");
                actionLabel = "Invia messaggio";
                body = (text.isEmpty() ? "" : "“" + text + "”\n")
                        + "Tocca Invia messaggio: si apre WhatsApp con il testo già pronto, poi premi invio tu.";
            } else {
                // Senza numero valido: apri la sezione Messaggi programmati
                // per correggere il numero, invece di non fare nulla.
                open = new Intent(context, MainActivity.class);
                open.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                open.putExtra("genia_open_section", "messages");
                open.setData(Uri.parse("giemia://message-open/"
                        + Uri.encode(String.valueOf(messageId)) + "/" + notificationId));
                actionLabel = "Apri messaggi";
                body = "Manca un numero WhatsApp valido per " + displayName
                        + ". Tocca per aprire i Messaggi programmati e correggerlo.";
            }
            showWithIntent(context, "Messaggio per " + displayName + " 💬",
                    body, open, notificationId, actionLabel, open);
            // Ripetizioni: riprogramma la prossima occorrenza dal payload
            // salvato (per "una volta" l'occorrenza passata viene saltata).
            NativeReminderScheduler.rescheduleAfterBoot(context);
            return;
        }
        if ("deadline".equals(kind)) {
            String title = intent.getStringExtra("deadline_title");
            String deadlineId = intent.getStringExtra("deadline_id");
            int days = intent.getIntExtra("deadline_days", 0);
            String body = days <= 0 ? "Scade oggi. Tocca per aprire le Scadenze."
                    : days == 1 ? "Scade domani. Tocca per aprire le Scadenze."
                    : "Scade tra " + days + " giorni. Tocca per aprire le Scadenze.";
            showSection(context, "⏳ Scadenza: " + (title == null ? "Scadenza" : title), body,
                    "deadlines", deadlineId,
                    (title == null ? 0 : title.hashCode()) ^ (days * 7919));
            NativeReminderScheduler.rescheduleAfterBoot(context);
            return;
        }
        if ("summary".equals(kind)) {
            showSection(context, "Il tuo riepilogo di oggi", dailySummary(context),
                    "home", null, (int) (System.currentTimeMillis() / 60000L));
            NativeReminderScheduler.rescheduleAfterBoot(context);
            return;
        }
        String eventId = intent.getStringExtra("event_id");
        String title = intent.getStringExtra("event_title");
        int offset = intent.getIntExtra("offset_minutes", 0);
        long startsAt = intent.getLongExtra("starts_at", 0);
        // Data dell'evento (yyyy-MM-dd): il Calendario si apre su quel giorno.
        String eventDate = startsAt > 0
                ? new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date(startsAt)) : "";
        String body = offset <= 0 ? "L'appuntamento sta per iniziare."
                : offset >= 1440 ? "Inizia tra " + (offset / 1440) + " giorni."
                : offset >= 60 ? "Inizia tra " + (offset / 60) + " ore."
                : "Inizia tra " + offset + " minuti.";
        showEvent(context, "Promemoria: " + (title == null ? "Appuntamento" : title), body,
                eventId, eventDate, (eventId == null ? 0 : eventId.hashCode()) ^ offset);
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
            JSONArray deadlines = root.optJSONArray("deadlines");
            if (deadlines != null) for (int i = 0; i < deadlines.length(); i++) {
                JSONObject deadline = deadlines.optJSONObject(i);
                if (deadline == null) continue;
                long dueAt = deadline.optLong("dueAt", 0);
                if (dueAt <= 0) continue;
                Calendar dueDay = Calendar.getInstance();
                dueDay.setTimeInMillis(dueAt);
                if (dueDay.get(Calendar.YEAR) != today.get(Calendar.YEAR)
                        || dueDay.get(Calendar.DAY_OF_YEAR) != today.get(Calendar.DAY_OF_YEAR)) continue;
                lines.add("⏳ " + deadline.optString("title", "Scadenza"));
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
            return "Apri Giemia Calendario per controllare gli appuntamenti di oggi.";
        }
    }

    public static void showTestNotification(Context context) {
        showSection(context, "Giemia Calendario · Notifica di prova",
                "Perfetto! Le notifiche Android di Giemia Calendario funzionano.", "home", null, 4109);
    }

    static String normalizeWhatsAppPhone(String value) {
        if (value == null) return "";
        String digits = value.replaceAll("[^0-9]", "");
        if (digits.startsWith("00")) digits = digits.substring(2);
        // Numero italiano senza prefisso internazionale (es. 333 1234567):
        // wa.me richiede il prefisso del Paese, quindi aggiungi 39.
        if (digits.matches("3\\d{8,9}")) digits = "39" + digits;
        return digits.length() >= 8 && digits.length() <= 15 ? digits : "";
    }

    static boolean isWhatsAppInstalled(Context context) {
        try {
            context.getPackageManager().getPackageInfo("com.whatsapp", 0);
            return true;
        } catch (PackageManager.NameNotFoundException error) {
            return false;
        }
    }

    // Apertura di una sezione dell'app (MainActivity chiama
    // geniaOpenNativeSection(section, id) sia ad app chiusa sia già aperta).
    private static void showSection(Context context, String title, String body,
                                    String section, String sectionId, int id) {
        Intent open = new Intent(context, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        open.putExtra("genia_open_section", section);
        if (sectionId != null) open.putExtra("genia_open_section_id", sectionId);
        // Dati univoci: i PendingIntent si distinguono anche per i dati,
        // non solo per gli extra.
        open.setData(Uri.parse("giemia://section/" + Uri.encode(section) + "/"
                + Uri.encode(String.valueOf(sectionId)) + "/" + id));
        showWithIntent(context, title, body, open, id);
    }

    private static void showEvent(Context context, String title, String body,
                                  String eventId, String eventDate, int id) {
        Intent open = new Intent(context, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (eventId != null) {
            open.putExtra("genia_open_event_id", eventId);
            open.putExtra("genia_open_event_date", eventDate == null ? "" : eventDate);
            open.setData(Uri.parse("giemia://event/" + Uri.encode(eventId) + "/" + id));
        }
        showWithIntent(context, title, body, open, id);
    }

    private static void showWithIntent(Context context, String title, String body, Intent open, int id) {
        showWithIntent(context, title, body, open, id, null, null);
    }

    private static void showWithIntent(Context context, String title, String body, Intent open, int id,
                                       String actionLabel, Intent actionIntent) {
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Promemoria e avvisi Giemia Calendario",
                    NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription("Promemoria locali, scadenze, compleanni, messaggi programmati e riepiloghi di Giemia Calendario.");
            channel.enableVibration(true);
            manager.createNotificationChannel(channel);
        }
        PendingIntent pending = PendingIntent.getActivity(context, id & 0x7fffffff, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(context, CHANNEL_ID) : new Notification.Builder(context);
        builder.setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle(title).setContentText(body).setAutoCancel(true)
                .setContentIntent(pending).setCategory(Notification.CATEGORY_REMINDER)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setColor(0xFF5B9CFF).setVisibility(Notification.VISIBILITY_PUBLIC)
                .setPriority(Notification.PRIORITY_HIGH);
        if (actionLabel != null && actionIntent != null) {
            // Pulsante d'azione (es. "Invia messaggio"): stesso percorso del
            // tocco sulla notifica, ma PendingIntent distinto.
            PendingIntent actionPending = PendingIntent.getActivity(context,
                    (id ^ 0x5eed) & 0x7fffffff, actionIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            builder.addAction(new Notification.Action.Builder(
                    android.R.drawable.ic_menu_send, actionLabel, actionPending).build());
        }
        manager.notify(id, builder.build());
    }
}
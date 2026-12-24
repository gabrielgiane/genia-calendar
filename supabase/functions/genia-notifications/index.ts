import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import webpush from "npm:web-push@3.6.7";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-genia-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function reply(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: cors });
}
function b64url(bytes: Uint8Array) {
  let raw = "";
  for (const byte of bytes) raw += String.fromCharCode(byte);
  return btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function getEnvKey(name: string, jsonName: string) {
  const direct = Deno.env.get(name);
  if (direct) return direct;
  try { return JSON.parse(Deno.env.get(jsonName) || "{}").default || ""; } catch { return ""; }
}
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_KEY = getEnvKey("SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEYS");
const PUBLIC_KEY = getEnvKey("SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEYS");
const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

async function readSecrets() {
  const { data, error } = await admin.rpc("genia_read_push_secrets");
  if (error) throw error;
  return (data || {}) as Record<string, string>;
}
async function ensureKeys() {
  let secrets = await readSecrets();
  if (secrets.genia_vapid_public_key && secrets.genia_vapid_private_key && secrets.genia_notification_cron_secret) return secrets;
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  if (!privateJwk.d) throw new Error("Impossibile generare la chiave VAPID.");
  const generated = {
    genia_vapid_public_key: b64url(publicRaw),
    genia_vapid_private_key: privateJwk.d,
    genia_notification_cron_secret: b64url(crypto.getRandomValues(new Uint8Array(32))),
  };
  const { error } = await admin.rpc("genia_store_push_secrets", {
    p_vapid_public: generated.genia_vapid_public_key,
    p_vapid_private: generated.genia_vapid_private_key,
    p_cron_secret: generated.genia_notification_cron_secret,
  });
  if (error) throw error;
  secrets = await readSecrets();
  return secrets;
}
function romeParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  return Object.fromEntries(parts.map(p => [p.type, p.value])) as Record<string, string>;
}
function romeDate(date: Date) {
  const p = romeParts(date);
  return p.year + "-" + p.month + "-" + p.day;
}
function romeTime(date: Date) {
  const p = romeParts(date);
  return p.hour + ":" + p.minute;
}
function cleanPhone(value: string) {
  let digits = String(value || "").replace(/[^0-9]/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  // Numero italiano senza prefisso internazionale: wa.me richiede il 39.
  if (/^3\d{8,9}$/.test(digits)) digits = "39" + digits;
  return digits.length >= 8 && digits.length <= 15 ? digits : "";
}

async function sendToUser(userId: string, payload: Record<string, unknown>, secrets: Record<string, string>) {
  const { data: subscriptions, error } = await admin.from("push_subscriptions")
    .select("id,endpoint,p256dh,auth").eq("user_id", userId);
  if (error) throw error;
  if (!subscriptions?.length) return 0;
  webpush.setVapidDetails(
    "mailto:genia-calendar@users.noreply.github.com",
    secrets.genia_vapid_public_key,
    secrets.genia_vapid_private_key,
  );
  let sent = 0;
  for (const sub of subscriptions) {
    try {
      await webpush.sendNotification({
        endpoint: sub.endpoint,
        keys: { p256dh: sub.p256dh, auth: sub.auth },
      }, JSON.stringify(payload), { TTL: 86400, urgency: "normal" });
      sent++;
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        await admin.from("push_subscriptions").delete().eq("id", sub.id);
      } else {
        console.error("Genia push send failed", status || "unknown");
      }
    }
  }
  return sent;
}
async function wasSent(userId: string, key: string) {
  const { data, error } = await admin.from("notification_dispatches")
    .select("id").eq("user_id", userId).eq("notification_key", key).maybeSingle();
  if (error) throw error;
  return !!data;
}
async function markSent(userId: string, key: string) {
  const { error } = await admin.from("notification_dispatches")
    .insert({ user_id: userId, notification_key: key });
  if (error && !String(error.code || "").includes("23505")) throw error;
}
async function getPreferences(userId: string) {
  const { data, error } = await admin.from("user_notification_preferences")
    .select("*").eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return data || {
    event_notifications_enabled: true,
    birthday_notifications_enabled: true,
    daily_summary_enabled: false,
    daily_summary_time: "07:30:00",
    daily_summary_days: [1, 2, 3, 4, 5],
  };
}
async function calendarEnabled(userId: string, calendarId: string) {
  const { data, error } = await admin.from("calendar_notification_settings")
    .select("enabled").eq("user_id", userId).eq("calendar_key", calendarId).maybeSingle();
  if (error) throw error;
  return data?.enabled !== false;
}
async function dispatchReminders(secrets: Record<string, string>) {
  const now = new Date().toISOString();
  const { data: reminders, error } = await admin.from("reminders")
    .select("id,user_id,event_id,remind_at").is("delivered_at", null)
    .lte("remind_at", now).order("remind_at").limit(100);
  if (error) throw error;
  let delivered = 0;
  for (const reminder of reminders || []) {
    const prefs = await getPreferences(reminder.user_id);
    if (prefs.event_notifications_enabled === false) continue;
    const { data: ev, error: eventError } = await admin.from("events")
      .select("id,title,starts_at,calendar_id").eq("id", reminder.event_id).maybeSingle();
    if (eventError) throw eventError;
    if (!ev) continue;
    if (new Date(ev.starts_at).getTime() <= Date.now()) {
      await admin.from('reminders').update({ delivered_at: new Date().toISOString() }).eq('id', reminder.id);
      continue;
    }
    if (!(await calendarEnabled(reminder.user_id, ev.calendar_id))) continue;
    const startParts = romeParts(new Date(ev.starts_at));
    const dateLabel = new Intl.DateTimeFormat("it-IT", {
      timeZone: "Europe/Rome", weekday: "long", day: "numeric", month: "long",
    }).format(new Date(ev.starts_at));
    const offsetMinutes = Math.max(0, Math.round((new Date(ev.starts_at).getTime() - new Date(reminder.remind_at).getTime()) / 60000));
    const offsetLabel = offsetMinutes >= 1440
      ? (offsetMinutes / 1440) + " giorni"
      : offsetMinutes >= 60
        ? (offsetMinutes / 60) + " ore"
        : offsetMinutes + " minuti";
    const sent = await sendToUser(reminder.user_id, {
      title: "Promemoria appuntamento",
      body: ev.title + " · " + dateLabel + " alle " + startParts.hour + ":" + startParts.minute + " · inizia tra " + offsetLabel,
      tag: "genia-reminder-" + reminder.id,
      url: "./?openEvent=" + encodeURIComponent(ev.id),
    }, secrets);
    if (sent > 0) {
      await admin.from("reminders").update({ delivered_at: new Date().toISOString() }).eq("id", reminder.id);
      delivered++;
    }
  }
  return delivered;
}
async function dispatchBirthdays(secrets: Record<string, string>, today: string) {
  if (romeTime(new Date()) !== "07:00") return 0;
  const { data: people, error } = await admin.from("birthdays")
    .select("id,user_id,first_name,last_name,birth_date,phone,whatsapp_message");
  if (error) throw error;
  let delivered = 0;
  for (const person of people || []) {
    const birthday = String(person.birth_date || "").slice(5);
    if (birthday !== today.slice(5)) continue;
    const prefs = await getPreferences(person.user_id);
    if (prefs.birthday_notifications_enabled === false || !(await calendarEnabled(person.user_id, 'birthdays'))) continue;
    const key = "birthday:" + person.id + ":" + today;
    if (await wasSent(person.user_id, key)) continue;
    const fullName = [person.first_name, person.last_name].filter(Boolean).join(" ");
    const message = person.whatsapp_message || ("Tanti auguri " + person.first_name + "! Ti auguro una splendida giornata 🎂");
    const phone = cleanPhone(person.phone || "");
    const url = phone ? "https://wa.me/" + phone + "?text=" + encodeURIComponent(message) : "./?openSection=birthdays&birthdayId=" + encodeURIComponent(person.id);
    const sent = await sendToUser(person.user_id, {
      title: "Oggi è il compleanno di " + person.first_name + " 🎂",
      body: "Non dimenticare di fare gli auguri a " + fullName + "!",
      tag: "genia-birthday-" + person.id + "-" + today,
      url,
    }, secrets);
    if (sent > 0) {
      await markSent(person.user_id, key);
      delivered++;
    }
  }
  return delivered;
}
async function dispatchDailySummaries(secrets: Record<string, string>, now: Date, today: string, time: string, dow: number) {
  const { data: prefsRows, error } = await admin.from("user_notification_preferences")
    .select("user_id,daily_summary_enabled,daily_summary_time,daily_summary_days")
    .eq("daily_summary_enabled", true);
  if (error) throw error;
  let delivered = 0;
  const localStart = new Date(Date.UTC(Number(today.slice(0,4)), Number(today.slice(5,7))-1, Number(today.slice(8,10))) - 3*60*60*1000).toISOString();
  const localEnd = new Date(Date.UTC(Number(today.slice(0,4)), Number(today.slice(5,7))-1, Number(today.slice(8,10))+1) + 3*60*60*1000).toISOString();
  for (const prefs of prefsRows || []) {
    if (String(prefs.daily_summary_time || "07:30").slice(0,5) !== time) continue;
    const days = (prefs.daily_summary_days || [1,2,3,4,5]).map(Number);
    if (!days.includes(dow)) continue;
    const key = "daily-summary:" + today;
    if (await wasSent(prefs.user_id, key)) continue;
    const { data: owned, error: ownedError } = await admin.from("calendars").select("id").eq("owner_id", prefs.user_id);
    if (ownedError) throw ownedError;
    const { data: memberships, error: memberError } = await admin.from("calendar_members").select("calendar_id").eq("user_id", prefs.user_id);
    if (memberError) throw memberError;
    const calendarIds = [...new Set([...(owned || []).map(x => x.id), ...(memberships || []).map(x => x.calendar_id)])];
    let events: any[] = [];
    if (calendarIds.length) {
      const { data, error: eventsError } = await admin.from("events").select("id,title,starts_at,all_day,calendar_id")
        .in("calendar_id", calendarIds).gte("starts_at", localStart).lt("starts_at", localEnd).order("starts_at");
      if (eventsError) throw eventsError;
      events = (data || []).filter(ev => romeDate(new Date(ev.starts_at)) === today);
    }
    const settings = await admin.from("calendar_notification_settings").select("calendar_key,enabled").eq("user_id", prefs.user_id);
    if (settings.error) throw settings.error;
    const disabled = new Set((settings.data || []).filter(x => x.enabled === false).map(x => x.calendar_key));
    events = events.filter(ev => !disabled.has(ev.calendar_id));
    const lines = events.slice(0,4).map(ev => {
      const p = romeParts(new Date(ev.starts_at));
      return (ev.all_day ? "• " : "• " + p.hour + ":" + p.minute + " ") + ev.title;
    });
    const body = events.length
      ? "Oggi hai " + events.length + " impegni: " + lines.join(" · ") + (events.length > 4 ? " · …" : "")
      : "Oggi non hai appuntamenti in calendario.";
    const sent = await sendToUser(prefs.user_id, {
      title: "Il tuo riepilogo di oggi",
      body,
      tag: "genia-daily-" + today,
      url: "./",
    }, secrets);
    if (sent > 0) {
      await markSent(prefs.user_id, key);
      delivered++;
    }
  }
  return delivered;
}
async function dispatch() {
  const secrets = await readSecrets();
  if (!secrets.genia_vapid_public_key || !secrets.genia_vapid_private_key) throw new Error("Chiavi push non inizializzate");
  const now = new Date();
  const today = romeDate(now);
  const time = romeTime(now);
  const dow = ((new Date(today + 'T12:00:00Z').getUTCDay() + 6) % 7) + 1;
  const reminders = await dispatchReminders(secrets);
  const birthdays = await dispatchBirthdays(secrets, today);
  const summaries = await dispatchDailySummaries(secrets, now, today, time, dow);
  return { reminders, birthdays, summaries, checked_at: now.toISOString() };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Metodo non supportato" }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    if (body.action === "public-key") {
      const auth = req.headers.get("Authorization") || "";
      const token = auth.replace(/^Bearer\s+/i, "");
      if (!token) return reply({ error: "Accesso richiesto" }, 401);
      const userClient = createClient(SUPABASE_URL, PUBLIC_KEY, { global: { headers: { Authorization: "Bearer " + token } }, auth: { persistSession: false, autoRefreshToken: false } });
      const { data: userData, error: userError } = await userClient.auth.getUser(token);
      if (userError || !userData.user) return reply({ error: "Sessione non valida" }, 401);
      const secrets = await ensureKeys();
      return reply({ publicKey: secrets.genia_vapid_public_key });
    }
    if (body.action === "test") {
      const auth = req.headers.get("Authorization") || "";
      const token = auth.replace(/^Bearer\s+/i, "");
      if (!token) return reply({ error: "Accesso richiesto" }, 401);
      const userClient = createClient(SUPABASE_URL, PUBLIC_KEY, {
        global: { headers: { Authorization: "Bearer " + token } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data: userData, error: userError } = await userClient.auth.getUser(token);
      if (userError || !userData.user) return reply({ error: "Sessione non valida" }, 401);
      const secrets = await readSecrets();
      if (!secrets.genia_vapid_public_key || !secrets.genia_vapid_private_key) {
        throw new Error("Chiavi push non inizializzate");
      }
      const sent = await sendToUser(userData.user.id, {
        title: "Giemia Calendario · Notifica di prova",
        body: "Perfetto! Il telefono sta ricevendo le notifiche di Giemia Calendario.",
        tag: "genia-test-" + crypto.randomUUID(),
        url: "./",
      }, secrets);
      return reply({
        ok: sent > 0,
        sent,
        error: sent > 0 ? undefined : "Nessun dispositivo registrato per questo account.",
      });
    }
    if (body.action === "dispatch") {
      const secrets = await readSecrets();
      const supplied = req.headers.get("x-genia-cron-secret") || "";
      if (!secrets.genia_notification_cron_secret) return reply({ ok: true, waiting_for_push_setup: true });
      if (supplied !== secrets.genia_notification_cron_secret) return reply({ error: "Non autorizzato" }, 401);
      return reply(await dispatch());
    }
    return reply({ error: "Azione non riconosciuta" }, 400);
  } catch (error) {
    console.error("Genia notifications error:", error);
    return reply({ error: error instanceof Error ? error.message : "Errore interno" }, 500);
  }
});

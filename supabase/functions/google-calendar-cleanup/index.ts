import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

function reply(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
function decodeB64Url(value: string) {
  const s = value.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(s + "=".repeat((4 - s.length % 4) % 4));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}
async function decryptRefreshToken(ciphertext: string) {
  const encoded = Deno.env.get("TOKEN_ENCRYPTION_KEY");
  if (!encoded) throw new Error("TOKEN_ENCRYPTION_KEY non configurata");
  const raw = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
  if (raw.length !== 32) throw new Error("Chiave di cifratura non valida");
  const payload = JSON.parse(ciphertext);
  if (payload.v !== 1 || !payload.iv || !payload.data) throw new Error("Token Google salvato in formato non valido");
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  const clear = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decodeB64Url(payload.iv) }, key, decodeB64Url(payload.data));
  return new TextDecoder().decode(clear);
}
async function googleRequest(accessToken: string, path: string, init: RequestInit = {}) {
  const delays = [500, 1000, 2000, 4000, 8000];
  for (let attempt = 0; ; attempt++) {
    const response = await fetch("https://www.googleapis.com/calendar/v3" + path, {
      ...init,
      headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json", ...(init.headers || {}) },
    });
    if (response.status === 204 || response.status === 404 || response.status === 410) return null;
    const body = await response.json().catch(() => ({}));
    if (response.ok) return body;
    const message = body?.error?.message || "Errore Google Calendar (" + response.status + ")";
    const reasons = (body?.error?.errors || []).map((x: any) => x.reason || "");
    const rateLimited = response.status === 429 || (response.status === 403 && (reasons.some((x: string) => ["rateLimitExceeded", "userRateLimitExceeded"].includes(x)) || /rate.?limit/i.test(message)));
    if (!rateLimited || attempt >= delays.length) {
      const err = new Error(message);
      (err as any).status = response.status;
      throw err;
    }
    await new Promise(resolve => setTimeout(resolve, delays[attempt]));
  }
}
async function fetchAllRows(query: any, pageSize = 500) {
  const rows: any[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await query.range(from, from + pageSize - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}
function duplicateSignature(ev: any, localCalendarId: string) {
  const allDay = !!ev.start?.date;
  const start = allDay ? String(ev.start.date) : (ev.start?.dateTime ? new Date(ev.start.dateTime).toISOString() : "");
  const end = allDay ? String(ev.end?.date || ev.start.date) : (ev.end?.dateTime ? new Date(ev.end.dateTime).toISOString() : "");
  const isWorkShift = /turno/i.test(String(ev.summary || "")) || String(ev.description || "").includes("Turno di lavoro importato da Genia");
  const title = isWorkShift ? (allDay ? "Riposo" : "Turno di lavoro") : (ev.summary || "(Senza titolo)");
  const description = isWorkShift ? "Turno di lavoro importato da Genia" : (ev.description || "");
  return JSON.stringify([
    localCalendarId, title, start, end, allDay,
    description, isWorkShift ? "" : (ev.location || ""), ev.eventType || "DEFAULT",
  ]);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return reply({ error: "Metodo non supportato" }, 405);

  let admin: any = null;
  let userId: string | null = null;
  let lockClaimed = false;
  try {
    const auth = req.headers.get("Authorization") || "";
    const jwt = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!jwt) return reply({ error: "Accesso richiesto" }, 401);
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const clientId = Deno.env.get("GOOGLE_CLIENT_ID");
    const clientSecret = Deno.env.get("GOOGLE_CLIENT_SECRET");
    if (!supabaseUrl || !anonKey || !serviceKey || !clientId || !clientSecret) throw new Error("Configurazione server incompleta");

    const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: "Bearer " + jwt } } });
    const { data: { user }, error: authError } = await userClient.auth.getUser(jwt);
    if (authError || !user) return reply({ error: "Sessione Genia non valida" }, 401);
    userId = user.id;
    admin = createClient(supabaseUrl, serviceKey);

    const body = await req.json().catch(() => ({}));
    const requestedBatch = Number(body?.batch_size || 1200);
    const batchSize = Math.min(1200, Math.max(100, Number.isFinite(requestedBatch) ? Math.floor(requestedBatch) : 1200));

    const { data: connection, error: connectionError } = await admin.from("google_calendar_connections")
      .select("*").eq("user_id", user.id).maybeSingle();
    if (connectionError) throw connectionError;
    if (!connection?.refresh_token_ciphertext) return reply({ error: "Collega prima Google Calendar." }, 409);

    const lockNow = new Date().toISOString();
    const lockUntil = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const { data: lock, error: lockError } = await admin.from("google_calendar_connections")
      .update({ sync_lock_until: lockUntil, sync_status: "syncing" })
      .eq("user_id", user.id)
      .or("sync_lock_until.is.null,sync_lock_until.lt." + lockNow)
      .select("user_id").maybeSingle();
    if (lockError) throw lockError;
    if (!lock) return reply({ error: "Sincronizzazione già in corso. Attendi qualche minuto e riprova." }, 409);
    lockClaimed = true;

    const refreshToken = await decryptRefreshToken(connection.refresh_token_ciphertext);
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: "refresh_token" }),
    });
    const tokenData = await tokenResponse.json();
    if (!tokenResponse.ok || !tokenData.access_token) throw new Error("Autorizzazione Google scaduta o revocata. Ricollega Google Calendar.");
    const accessToken = tokenData.access_token as string;

    const events: any[] = [];
    let pageToken: string | undefined;
    let nextSyncToken: string | undefined;
    do {
      const params = new URLSearchParams({ maxResults: "2500", showDeleted: "false", singleEvents: "true" });
      if (pageToken) params.set("pageToken", pageToken);
      const page = await googleRequest(accessToken, "/calendars/primary/events?" + params.toString());
      events.push(...(page?.items || []));
      pageToken = page?.nextPageToken;
      if (page?.nextSyncToken) nextSyncToken = page.nextSyncToken;
    } while (pageToken);

    const links = await fetchAllRows(admin.from("google_calendar_event_links")
      .select("id,google_event_id,event_id,calendar_id,google_calendar_id,sync_state")
      .eq("user_id", user.id).eq("google_calendar_id", "primary").neq("sync_state", "deleted_remote"));
    const linksByRemote = new Map(links.map((l: any) => [l.google_event_id, l]));

    const groups = new Map<string, any[]>();
    for (const ev of events) {
      if (!ev?.id || ev.status === "cancelled" || ev.recurringEventId) continue;
      if (ev.eventType && ev.eventType !== "DEFAULT") continue;
      const link = linksByRemote.get(ev.id);
      if (!link) continue;
      const isWorkShift = /turno/i.test(String(ev.summary || "")) || String(ev.description || "").includes("Turno di lavoro importato da Genia");
      if (!isWorkShift) continue;
      if (!ev.start || (!ev.start.date && !ev.start.dateTime) || !ev.end || (!ev.end.date && !ev.end.dateTime)) continue;
      const sig = duplicateSignature(ev, String(link.calendar_id || ""));
      const group = groups.get(sig) || [];
      group.push(ev);
      groups.set(sig, group);
    }

    const duplicateIds: string[] = [];
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      group.sort((a: any, b: any) => {
        const aLinked = linksByRemote.has(a.id) ? 1 : 0;
        const bLinked = linksByRemote.has(b.id) ? 1 : 0;
        if (aLinked !== bLinked) return bLinked - aLinked;
        const ac = new Date(a.created || 0).getTime();
        const bc = new Date(b.created || 0).getTime();
        if (ac !== bc) return ac - bc;
        return String(a.id).localeCompare(String(b.id));
      });
      for (const extra of group.slice(1)) duplicateIds.push(extra.id);
    }

    const batch = duplicateIds.slice(0, batchSize);
    const deletedIds: string[] = [];
    const failed: Array<{ id: string; error: string }> = [];
    for (let i = 0; i < batch.length; i += 8) {
      const chunk = batch.slice(i, i + 8);
      const results = await Promise.all(chunk.map(async (id) => {
        try {
          await googleRequest(accessToken, "/calendars/primary/events/" + encodeURIComponent(id) + "?sendUpdates=none", { method: "DELETE" });
          return { id, ok: true };
        } catch (err) {
          return { id, ok: false, error: err instanceof Error ? err.message : "Errore Google" };
        }
      }));
      for (const result of results) {
        if (result.ok) deletedIds.push(result.id);
        else failed.push({ id: result.id, error: result.error || "Errore Google" });
      }
    }

    for (let i = 0; i < deletedIds.length; i += 200) {
      const ids = deletedIds.slice(i, i + 200);
      const { error } = await admin.from("google_calendar_event_links").update({
        event_id: null, sync_state: "deleted_remote", last_synced_at: new Date().toISOString(),
      }).eq("user_id", user.id).eq("google_calendar_id", "primary").in("google_event_id", ids);
      if (error) throw error;
    }

    const remaining = Math.max(0, duplicateIds.length - deletedIds.length);
    const { error: saveError } = await admin.from("google_calendar_connections").update({
      sync_status: "active", sync_lock_until: null, last_error: failed.length ? (failed[0].error || "Errore pulizia duplicati") : null,
      ...(nextSyncToken ? { sync_token: nextSyncToken } : {}),
    }).eq("user_id", user.id);
    if (saveError) throw saveError;
    lockClaimed = false;

    return reply({
      ok: true, deleted: deletedIds.length, remaining,
      duplicate_candidates: duplicateIds.length, scanned_events: events.length,
      failed: failed.length, sample_errors: failed.slice(0, 5),
      message: remaining === 0 ? "Pulizia duplicati completata." : "Pulizia in corso: ripetere il lotto successivo.",
    });
  } catch (err) {
    console.error("Google Calendar duplicate cleanup error:", err);
    if (lockClaimed && admin && userId) {
      try {
        await admin.from("google_calendar_connections").update({
          sync_status: "error", last_error: err instanceof Error ? err.message.slice(0, 400) : "Errore pulizia duplicati",
          sync_lock_until: null,
        }).eq("user_id", userId);
      } catch (_) {}
    }
    return reply({ error: err instanceof Error ? err.message : "Errore durante la pulizia dei duplicati" }, 500);
  }
});

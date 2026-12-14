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
function encodeB64Url(bytes: Uint8Array) {
  let s = "";
  bytes.forEach(b => s += String.fromCharCode(b));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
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
function romeDateTimeToIso(date: string, time = "00:00") {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const target = Date.UTC(y, m - 1, d, hh || 0, mm || 0, 0);
  const fmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  let guess = target;
  for (let i = 0; i < 2; i++) {
    const parts = Object.fromEntries(fmt.formatToParts(new Date(guess)).map(p => [p.type, p.value]));
    const represented = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
    guess += target - represented;
  }
  return new Date(guess).toISOString();
}
function romeDateParts(iso: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso));
  const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
  return { date: p.year + "-" + p.month + "-" + p.day, time: p.hour + ":" + p.minute };
}
function googleToLocal(ev: any) {
  const allDay = !!ev.start?.date;
  const start = allDay ? romeDateTimeToIso(ev.start.date, "00:00") : new Date(ev.start.dateTime).toISOString();
  let end: string;
  if (allDay) end = romeDateTimeToIso(ev.end?.date || ev.start.date, "00:00");
  else end = ev.end?.dateTime ? new Date(ev.end.dateTime).toISOString() : new Date(new Date(start).getTime() + 60 * 60000).toISOString();
  return { starts_at: start, ends_at: end, all_day: allDay };
}
function localToGoogle(ev: any) {
  const offsets: number[] = Array.isArray(ev.reminder_offsets)
    ? Array.from(new Set<number>((ev.reminder_offsets as unknown[])
        .map((value: unknown) => Number(value))
        .filter((n: number) => Number.isInteger(n) && n >= 0 && n <= 40320)))
    : [];
  const reminders = { useDefault: false, overrides: offsets.map((minutes: number) => ({ method: "popup", minutes })) };
  if (ev.all_day) {
    const s = romeDateParts(ev.starts_at).date;
    const e = ev.ends_at ? romeDateParts(ev.ends_at).date : new Date(new Date(ev.starts_at).getTime() + 86400000).toISOString().slice(0, 10);
    return { summary: ev.title, description: ev.description || undefined, location: ev.location || undefined, start: { date: s }, end: { date: e }, reminders };
  }
  const start = new Date(ev.starts_at);
  const end = ev.ends_at ? new Date(ev.ends_at) : new Date(start.getTime() + 60 * 60000);
  return { summary: ev.title, description: ev.description || undefined, location: ev.location || undefined, start: { dateTime: start.toISOString(), timeZone: "Europe/Rome" }, end: { dateTime: end.toISOString(), timeZone: "Europe/Rome" }, reminders };
}
function googleReminderOffsets(ev: any, defaultReminders: any[] = []): number[] {
  const source: any[] = ev?.reminders?.useDefault === true
    ? defaultReminders
    : (Array.isArray(ev?.reminders?.overrides) ? ev.reminders.overrides : []);
  const offsets: number[] = source
    .filter((r: any) => r && (r.method === "popup" || r.method === "email"))
    .map((r: any) => Number(r.minutes))
    .filter((n: number) => Number.isInteger(n) && n >= 0 && n <= 40320);
  return Array.from(new Set<number>(offsets)).sort((a, b) => a - b);
}
function stableGoogleEventId(localEventId: string) {
  // Google Calendar event IDs accept lowercase base32hex characters only.
  // Local event IDs are UUIDs; removing separators gives a stable, valid ID.
  const compact = String(localEventId || "").toLowerCase().replace(/[^0-9a-v]/g, "");
  if (compact.length < 5) throw new Error("Identificativo Genia non valido per la sincronizzazione Google");
  return ("g" + compact).slice(0, 1024);
}
function eventSignature(ev: any) {
  const start = ev.starts_at ? new Date(ev.starts_at).toISOString() : "";
  const end = ev.ends_at ? new Date(ev.ends_at).toISOString() : "";
  return JSON.stringify([ev.calendar_id || "", ev.title || "", start, end, ev.description || "", ev.location || "", ev.timezone || "Europe/Rome", !!ev.all_day]);
}
async function googleRequest(accessToken: string, path: string, init: RequestInit = {}) {
  const delays = [500, 1000, 2000, 4000];
  for (let attempt = 0; ; attempt++) {
    const response = await fetch("https://www.googleapis.com/calendar/v3" + path, {
      ...init,
      headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json", ...(init.headers || {}) },
    });
    if (response.status === 204) return null;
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

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return reply({ error: "Metodo non supportato" }, 405);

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

    const admin = createClient(supabaseUrl, serviceKey);
    const { data: connection, error: connectionError } = await admin.from("google_calendar_connections").select("*").eq("user_id", user.id).maybeSingle();
    if (connectionError) throw connectionError;
    if (!connection?.refresh_token_ciphertext) return reply({ error: "Collega prima Google Calendar." }, 409);
    const lockNow = new Date().toISOString();
    const lockUntil = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const { data: lockClaim, error: lockError } = await admin.from("google_calendar_connections")
      .update({ sync_lock_until: lockUntil, sync_status: "syncing" })
      .eq("user_id", user.id)
      .or("sync_lock_until.is.null,sync_lock_until.lt." + lockNow)
      .select("user_id").maybeSingle();
    if (lockError) throw lockError;
    if (!lockClaim) return reply({ error: "Sincronizzazione già in corso. Attendi qualche minuto e riprova." }, 409);

    const refreshToken = await decryptRefreshToken(connection.refresh_token_ciphertext);
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: "refresh_token" }),
    });
    const tokenData = await tokenResponse.json();
    if (!tokenResponse.ok || !tokenData.access_token) {
      console.error("Google refresh token failed", tokenData.error || tokenResponse.status);
      await admin.from("google_calendar_connections").update({ sync_status: "error", last_error: "Autorizzazione Google da rinnovare", sync_lock_until: null }).eq("user_id", user.id);
      return reply({ error: "Autorizzazione Google scaduta o revocata. Ricollega Google Calendar." }, 401);
    }
    const accessToken = tokenData.access_token as string;
    const calendarListEntry = await googleRequest(accessToken, "/users/me/calendarList/primary");
    const defaultGoogleReminders = Array.isArray(calendarListEntry?.defaultReminders) ? calendarListEntry.defaultReminders : [];

    const { data: ownedCalendars, error: calendarsError } = await admin.from("calendars").select("id,name,owner_id").eq("owner_id", user.id).order("created_at");
    if (calendarsError) throw calendarsError;
    let calendars = ownedCalendars || [];
    if (!calendars.length) {
      const { data: created, error } = await admin.from("calendars").insert({ owner_id: user.id, name: "Personale", is_personal: true }).select("id,name,owner_id").single();
      if (error) throw error;
      calendars = [created];
    }
    const importCalendarId = calendars.find(c => c.name.toLocaleLowerCase("it-IT") === "personale")?.id || calendars[0].id;
    const calendarIds = calendars.map(c => c.id);

    const initialEvents = await fetchAllRows(admin.from("events").select("*").in("calendar_id", calendarIds).order("created_at"));
    const localById = new Map((initialEvents || []).map(e => [e.id, e]));
    const initialLinks = await fetchAllRows(admin.from("google_calendar_event_links").select("*").eq("user_id", user.id).order("id"));
    const linksByRemote = new Map((initialLinks || []).map(l => [l.google_event_id, l]));
    const linksByLocal = new Map<string, any[]>();
    for (const l of initialLinks || []) {
      if (!l.event_id) continue;
      const arr = linksByLocal.get(l.event_id) || [];
      arr.push(l);
      linksByLocal.set(l.event_id, arr);
    }
    const canonicalBySignature = new Map<string, any>();
    const canonicalIdByLocalId = new Map<string, string>();
    for (const ev of initialEvents || []) {
      const sig = eventSignature(ev);
      const canonical = canonicalBySignature.get(sig);
      if (!canonical) canonicalBySignature.set(sig, ev);
      else canonicalIdByLocalId.set(ev.id, canonical.id);
    }
    for (const ev of initialEvents || []) {
      if (!canonicalIdByLocalId.has(ev.id)) canonicalIdByLocalId.set(ev.id, ev.id);
    }
    for (const l of initialLinks || []) {
      if (l.event_id && canonicalIdByLocalId.has(l.event_id)) l.event_id = canonicalIdByLocalId.get(l.event_id);
    }
    const orphanCandidates = new Map<string, any[]>();
    for (const ev of (initialEvents || [])) {
      if (canonicalIdByLocalId.get(ev.id) !== ev.id) continue;
      if (ev.sync_origin === "local" || linksByLocal.has(ev.id)) continue;
      const sig = eventSignature(ev);
      const list = orphanCandidates.get(sig) || [];
      list.push(ev);
      orphanCandidates.set(sig, list);
    }

    let syncToken = connection.sync_token as string | null;
    let fullSync = !syncToken;
    const allGoogleEvents: any[] = [];
    let nextPageToken: string | undefined;
    let nextSyncToken: string | undefined;

    async function listGoogleEvents(useToken: boolean) {
      allGoogleEvents.length = 0;
      nextPageToken = undefined;
      nextSyncToken = undefined;
      do {
        const params = new URLSearchParams({ maxResults: "2500", showDeleted: "true", singleEvents: "true" });
        if (useToken && syncToken) params.set("syncToken", syncToken);
        if (nextPageToken) params.set("pageToken", nextPageToken);
        const page = await googleRequest(accessToken, "/calendars/primary/events?" + params.toString());
        allGoogleEvents.push(...(page.items || []));
        nextPageToken = page.nextPageToken;
        if (page.nextSyncToken) nextSyncToken = page.nextSyncToken;
      } while (nextPageToken);
    }
    try {
      await listGoogleEvents(!fullSync);
    } catch (err) {
      if ((err as any).status === 410 && syncToken) {
        fullSync = true;
        syncToken = null;
        await listGoogleEvents(false);
      } else throw err;
    }

    let imported = 0, updatedFromGoogle = 0, removedFromGoogle = 0, uploaded = 0, updatedInGoogle = 0, deletedInGoogle = 0;
    const eventUpserts = new Map<string, any>();
    const linkUpserts: any[] = [];
    const forceUploadIds = new Set<string>();

    // Completa prima le eliminazioni richieste da Genia/AI. Se si importasse
    // prima la lista Google, un evento appena eliminato verrebbe ricreato.
    for (const link of (initialLinks || []).filter((item: any) => item.sync_state === "pending_delete" && !item.event_id)) {
      try {
        await googleRequest(accessToken, "/calendars/" + encodeURIComponent(link.google_calendar_id) + "/events/" + encodeURIComponent(link.google_event_id), { method: "DELETE" });
      } catch (err) {
        if (![404, 410].includes((err as any).status)) throw err;
      }
      const { error } = await admin.from("google_calendar_event_links").update({
        sync_state: "deleted_remote", last_synced_at: new Date().toISOString(),
      }).eq("id", link.id).eq("user_id", user.id);
      if (error) throw error;
      link.sync_state = "deleted_remote";
      link.event_id = null;
    }

    for (const ge of allGoogleEvents) {
      let link = linksByRemote.get(ge.id);
      if (link?.sync_state === "deleted_remote") continue;
      if (ge.status === "cancelled") {
        if (link) {
          const formerLocalId = link.event_id;
          const { error } = await admin.from("google_calendar_event_links").update({ event_id: null, sync_state: "deleted_remote", google_etag: ge.etag || link.google_etag, google_updated_at: ge.updated || new Date().toISOString(), last_synced_at: new Date().toISOString() }).eq("id", link.id);
          if (error) throw error;
          link.event_id = null; link.sync_state = "deleted_remote";
          if (formerLocalId) {
            const { count, error: countError } = await admin.from("google_calendar_event_links").select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("event_id", formerLocalId).neq("sync_state", "deleted_remote");
            if (countError) throw countError;
            if (!count) {
              const { error: deleteError } = await admin.from("events").delete().eq("id", formerLocalId);
              if (deleteError) throw deleteError;
              localById.delete(formerLocalId);
              removedFromGoogle++;
            }
          }
        }
        continue;
      }
      if (!ge.id || !ge.start || (!ge.start.date && !ge.start.dateTime)) continue;
      const converted = googleToLocal(ge);
      const sig = eventSignature({ calendar_id: importCalendarId, title: ge.summary || "(Senza titolo)", description: ge.description || null, location: ge.location || null, starts_at: converted.starts_at, ends_at: converted.ends_at, all_day: converted.all_day });
      let local = link?.event_id ? localById.get(link.event_id) : null;
      // Se un collegamento esiste, il suo evento locale ha precedenza sul solo confronto per firma.
      local = local || canonicalBySignature.get(sig) || null;
      if (!local) {
        const candidates = orphanCandidates.get(sig);
        if (candidates?.length) local = candidates.shift();
      }
      const localId = local?.id || crypto.randomUUID();
      const googleOffsets = googleReminderOffsets(ge, defaultGoogleReminders);
      const localUpdatedAt = local?.updated_at ? new Date(local.updated_at).getTime() : 0;
      const lastLinkedSync = link?.last_synced_at ? new Date(link.last_synced_at).getTime() : 0;
      const googleUpdatedAt = ge.updated ? new Date(ge.updated).getTime() : 0;
      // Conflitto risolto con "ultima modifica vince": una modifica Genia non ancora
      // sincronizzata non deve essere sovrascritta dalla vecchia copia Google.
      const localDataIsNewer = !!local && (
        (!!link && localUpdatedAt > Math.max(lastLinkedSync, googleUpdatedAt) + 1000) ||
        (!link && local.sync_origin === "local")
      );
      const reminderOffsets: number[] = localDataIsNewer && Array.isArray(local?.reminder_offsets)
        ? (local.reminder_offsets as number[])
        : googleOffsets;
      if (localDataIsNewer) forceUploadIds.add(localId);
      const row = {
        id: localId,
        calendar_id: local?.calendar_id || importCalendarId,
        created_by: local?.created_by || user.id,
        title: localDataIsNewer ? local.title : (ge.summary || "(Senza titolo)"),
        description: localDataIsNewer ? local.description : (ge.description || null),
        location: localDataIsNewer ? local.location : (ge.location || null),
        starts_at: localDataIsNewer ? local.starts_at : converted.starts_at,
        ends_at: localDataIsNewer ? local.ends_at : converted.ends_at,
        all_day: localDataIsNewer ? !!local.all_day : converted.all_day,
        timezone: localDataIsNewer ? (local.timezone || "Europe/Rome") : "Europe/Rome",
        reminder_offsets: reminderOffsets,
        sync_origin: local?.sync_origin || (localDataIsNewer ? "local" : "google"),
      };
      eventUpserts.set(localId, row);
      if (local) updatedFromGoogle++; else imported++;
      const savedLocal = { ...(local || {}), ...row };
      localById.set(localId, savedLocal);
      canonicalBySignature.set(sig, savedLocal);
      const linkRow = {
        user_id: user.id, calendar_id: row.calendar_id, event_id: localId,
        google_calendar_id: "primary", google_event_id: ge.id, google_etag: ge.etag || null,
        google_updated_at: ge.updated || null, sync_state: "synced", last_synced_at: new Date().toISOString(),
      };
      linkUpserts.push(linkRow);
    }
    const eventUpsertRows = Array.from(eventUpserts.values());
    for (let i = 0; i < eventUpsertRows.length; i += 100) {
      const { error } = await admin.from("events").upsert(eventUpsertRows.slice(i, i + 100), { onConflict: "id" });
      if (error) throw error;
    }
    // Mantiene allineata la coda push di Genia con gli avvisi effettivi arrivati da Google.
    const reminderRows: any[] = [];
    const reminderNow = Date.now();
    for (const ev of eventUpsertRows) {
      const offsets = Array.isArray(ev.reminder_offsets) ? ev.reminder_offsets : [];
      const startMs = new Date(ev.starts_at).getTime();
      for (const offset of offsets) {
        const remindAt = new Date(startMs - Number(offset) * 60000);
        if (Number.isFinite(remindAt.getTime()) && remindAt.getTime() > reminderNow) {
          reminderRows.push({ event_id: ev.id, user_id: user.id, remind_at: remindAt.toISOString() });
        }
      }
      const { error: deleteReminderError } = await admin.from("reminders")
        .delete().eq("event_id", ev.id).eq("user_id", user.id).is("delivered_at", null);
      if (deleteReminderError) throw deleteReminderError;
    }
    for (let i = 0; i < reminderRows.length; i += 500) {
      const { error } = await admin.from("reminders").insert(reminderRows.slice(i, i + 500));
      if (error) throw error;
    }
    for (let i = 0; i < linkUpserts.length; i += 100) {
      const { error } = await admin.from("google_calendar_event_links").upsert(linkUpserts.slice(i, i + 100), { onConflict: "user_id,google_calendar_id,google_event_id" });
      if (error) throw error;
    }

    const currentEvents = await fetchAllRows(admin.from("events").select("*").in("calendar_id", calendarIds).order("id"));
    const currentLinks = await fetchAllRows(admin.from("google_calendar_event_links").select("*").eq("user_id", user.id).order("id"));
    const currentLinksByLocal = new Map<string, any[]>();
    for (const l of currentLinks || []) {
      if (!l.event_id) continue;
      const arr = currentLinksByLocal.get(l.event_id) || [];
      arr.push(l);
      currentLinksByLocal.set(l.event_id, arr);
    }

    for (const link of (currentLinks || []).filter(l => l.sync_state === "pending_delete" && !l.event_id)) {
      try {
        await googleRequest(accessToken, "/calendars/" + encodeURIComponent(link.google_calendar_id) + "/events/" + encodeURIComponent(link.google_event_id), { method: "DELETE" });
      } catch (err) {
        if (![404, 410].includes((err as any).status)) throw err;
      }
      const { error } = await admin.from("google_calendar_event_links").update({ sync_state: "deleted_remote", last_synced_at: new Date().toISOString() }).eq("id", link.id);
      if (error) throw error;
      deletedInGoogle++;
    }

    const signaturesAlreadyLinked = new Set<string>();
    for (const ev of (currentEvents || [])) {
      if ((currentLinksByLocal.get(ev.id) || []).length) signaturesAlreadyLinked.add(eventSignature(ev));
    }
    const uploadedUnlinkedSignatures = new Set<string>();
    for (const ev of (currentEvents || [])) {
      const links = currentLinksByLocal.get(ev.id) || [];
      if (!links.length && ev.sync_origin !== "local") continue;
      const signature = eventSignature(ev);
      // Durante una sincronizzazione completa non creare nuovi eventi Google
      // per copie locali già rappresentate da un evento collegato.
      if (!links.length && signaturesAlreadyLinked.has(signature)) continue;
      if (!links.length && uploadedUnlinkedSignatures.has(signature)) continue;
      if (!links.length) uploadedUnlinkedSignatures.add(signature);
      const localUpdated = new Date(ev.updated_at || ev.created_at).getTime();
      const lastSynced = links.length ? Math.max(...links.map(l => l.last_synced_at ? new Date(l.last_synced_at).getTime() : 0)) : 0;
      if (links.length && !forceUploadIds.has(ev.id) && localUpdated <= lastSynced + 1000) continue;
      const body = localToGoogle(ev);
      if (!links.length) {
        // Use the same Google ID for every retry of this Genia event. If Google
        // accepted the insert but saving the link failed, the next sync recovers
        // the existing event instead of creating a second copy.
        const stableId = stableGoogleEventId(ev.id);
        const stablePath = "/calendars/primary/events/" + encodeURIComponent(stableId);
        let created: any;
        try {
          created = await googleRequest(accessToken, "/calendars/primary/events", {
            method: "POST",
            body: JSON.stringify({ ...body, id: stableId }),
          });
        } catch (insertError) {
          if ((insertError as any)?.status !== 409) throw insertError;
          created = await googleRequest(accessToken, stablePath);
          if (!created || created.status === "cancelled") throw insertError;
          if (String(created.eventType || "").toLowerCase() !== "birthday") {
            created = await googleRequest(accessToken, stablePath, { method: "PATCH", body: JSON.stringify(body) });
          }
        }
        if (!created?.id) throw new Error("Google non ha restituito l'identificativo dell'appuntamento");
        const linkRow = {
          user_id: user.id, calendar_id: ev.calendar_id, event_id: ev.id,
          google_calendar_id: "primary", google_event_id: created.id, google_etag: created.etag || null,
          google_updated_at: created.updated || null, sync_state: "synced", last_synced_at: new Date().toISOString(),
        };
        const { data, error } = await admin.from("google_calendar_event_links").upsert(linkRow, { onConflict: "user_id,google_calendar_id,google_event_id" }).select().single();
        if (error) throw error;
        currentLinksByLocal.set(ev.id, [data]);
        uploaded++;
      } else {
        // Un solo aggiornamento remoto per calendario Google collegato.
        // Le copie storiche restano intatte: la sincronizzazione ordinaria non le elimina.
        const canonicalLinks = [...new Map(
          [...links].sort((a: any, b: any) =>
            new Date(a.last_synced_at || 0).getTime() - new Date(b.last_synced_at || 0).getTime()
          ).map((link: any) => [link.google_calendar_id, link])
        ).values()];
        for (const link of canonicalLinks) {
          const eventPath = "/calendars/" + encodeURIComponent(link.google_calendar_id) + "/events/" + encodeURIComponent(link.google_event_id);
          // Google Calendar birthday events are managed by Google Contacts and cannot
          // be edited through the normal events PATCH payload.
          const existingGoogleEvent = await googleRequest(accessToken, eventPath);
          if (String(existingGoogleEvent.eventType || "").toLowerCase() === "birthday") {
            const { error } = await admin.from("google_calendar_event_links").update({
              google_etag: existingGoogleEvent.etag || link.google_etag,
              google_updated_at: existingGoogleEvent.updated || link.google_updated_at,
              sync_state: "synced",
              last_synced_at: new Date().toISOString()
            }).eq("id", link.id);
            if (error) throw error;
            continue;
          }
          const updated = await googleRequest(accessToken, eventPath, { method: "PATCH", body: JSON.stringify(body) });
          const { error } = await admin.from("google_calendar_event_links").update({ google_etag: updated.etag || link.google_etag, google_updated_at: updated.updated || null, sync_state: "synced", last_synced_at: new Date().toISOString() }).eq("id", link.id);
          if (error) throw error;
          updatedInGoogle++;
        }
      }
    }

    const finalSyncToken = nextSyncToken || connection.sync_token || null;
    const { error: saveError } = await admin.from("google_calendar_connections").update({
      sync_token: finalSyncToken, last_synced_at: new Date().toISOString(), sync_status: "active", last_error: null, sync_lock_until: null,
    }).eq("user_id", user.id);
    if (saveError) throw saveError;

    return reply({ ok: true, full_sync: fullSync, imported, updated_from_google: updatedFromGoogle, removed_from_google: removedFromGoogle, uploaded, updated_in_google: updatedInGoogle, deleted_in_google: deletedInGoogle, message: "Sincronizzazione completata" });
  } catch (err) {
    console.error("Google Calendar sync error:", err);
    try {
      const supabaseUrl = Deno.env.get("SUPABASE_URL");
      const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
      const auth = req.headers.get("Authorization") || "";
      const jwt = auth.startsWith("Bearer ") ? auth.slice(7) : "";
      const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
      if (supabaseUrl && serviceKey && anonKey && jwt) {
        const u = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: "Bearer " + jwt } } });
        const { data: { user } } = await u.auth.getUser(jwt);
        if (user) await createClient(supabaseUrl, serviceKey).from("google_calendar_connections").update({ sync_status: "error", last_error: err instanceof Error ? err.message.slice(0, 400) : "Errore sincronizzazione", sync_lock_until: null }).eq("user_id", user.id);
      }
    } catch (_) {}
    return reply({ error: err instanceof Error ? err.message : "Errore durante la sincronizzazione Google" }, 500);
  }
});
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const APP_URL = "https://gabrielgiane.github.io/genia-calendar/";
const REDIRECT_URI = "https://imhuiwzyrucesxtdfpdj.supabase.co/functions/v1/google-calendar-oauth";
const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
].join(" ");

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
function b64url(bytes: Uint8Array) {
  let s = "";
  bytes.forEach((b) => s += String.fromCharCode(b));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function unb64url(s: string) {
  const base = s.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base + "=".repeat((4 - base.length % 4) % 4));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
async function hmacKey(secret: string) {
  return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
async function makeState(userId: string) {
  const secret = Deno.env.get("STATE_SECRET");
  if (!secret) throw new Error("STATE_SECRET non configurato");
  const payload = b64url(new TextEncoder().encode(JSON.stringify({ sub: userId, exp: Date.now() + 10 * 60 * 1000, nonce: crypto.randomUUID() })));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), new TextEncoder().encode(payload)));
  return payload + "." + b64url(sig);
}
async function readState(state: string) {
  const secret = Deno.env.get("STATE_SECRET");
  if (!secret) throw new Error("STATE_SECRET non configurato");
  const parts = state.split(".");
  if (parts.length !== 2) throw new Error("Stato OAuth non valido");
  const valid = await crypto.subtle.verify("HMAC", await hmacKey(secret), unb64url(parts[1]), new TextEncoder().encode(parts[0]));
  if (!valid) throw new Error("Verifica di sicurezza OAuth non riuscita");
  const payload = JSON.parse(new TextDecoder().decode(unb64url(parts[0])));
  if (!payload.sub || !payload.exp || payload.exp < Date.now()) throw new Error("Richiesta OAuth scaduta");
  return payload as { sub: string; exp: number; nonce: string };
}
async function encryptToken(token: string) {
  const encoded = Deno.env.get("TOKEN_ENCRYPTION_KEY");
  if (!encoded) throw new Error("TOKEN_ENCRYPTION_KEY non configurata");
  const raw = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  if (raw.length !== 32) throw new Error("TOKEN_ENCRYPTION_KEY deve essere una chiave Base64 da 32 byte");
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(token));
  return JSON.stringify({ v: 1, iv: b64url(iv), data: b64url(new Uint8Array(ciphertext)) });
}
function redirect(status: string, message?: string) {
  const url = new URL(APP_URL);
  url.searchParams.set("google_calendar", status);
  if (message) url.searchParams.set("message", message.slice(0, 180));
  return Response.redirect(url.toString(), 302);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });

  const clientId = Deno.env.get("GOOGLE_CLIENT_ID");
  const clientSecret = Deno.env.get("GOOGLE_CLIENT_SECRET");
  if (!clientId || !clientSecret) return json({ error: "Credenziali Google mancanti" }, 500);

  if (req.method === "POST") {
    const auth = req.headers.get("Authorization") || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!token) return json({ error: "Accesso richiesto" }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!supabaseUrl || !anonKey) return json({ error: "Configurazione Supabase incompleta" }, 500);
    const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: "Bearer " + token } } });
    const { data: { user }, error } = await userClient.auth.getUser(token);
    if (error || !user) return json({ error: "Sessione non valida o scaduta" }, 401);

    const state = await makeState(user.id);
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("redirect_uri", REDIRECT_URI);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", GOOGLE_SCOPES);
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent");
    url.searchParams.set("include_granted_scopes", "true");
    url.searchParams.set("state", state);
    return json({ url: url.toString() });
  }

  if (req.method === "GET") {
    const url = new URL(req.url);
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    const providerError = url.searchParams.get("error");
    if (providerError) return redirect("error", providerError);
    if (!code || !state) return redirect("error", "Parametri Google mancanti");
    try {
      const payload = await readState(state);
      const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code, client_id: clientId, client_secret: clientSecret,
          redirect_uri: REDIRECT_URI, grant_type: "authorization_code",
        }),
      });
      const tokens = await tokenResponse.json();
      if (!tokenResponse.ok || !tokens.refresh_token) {
        console.error("Google token exchange failed", tokens.error || tokenResponse.status);
        return redirect("error", "Google non ha restituito il token di aggiornamento. Riprova autorizzando l'accesso.");
      }
      const ciphertext = await encryptToken(tokens.refresh_token);
      const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
      const supabaseUrl = Deno.env.get("SUPABASE_URL");
      if (!serviceKey || !supabaseUrl) throw new Error("Configurazione server Supabase incompleta");
      const admin = createClient(supabaseUrl, serviceKey);
      const { error: dbError } = await admin.from("google_calendar_connections").upsert({
        user_id: payload.sub,
        refresh_token_ciphertext: ciphertext,
        granted_scopes: String(tokens.scope || GOOGLE_SCOPES).split(" "),
        sync_status: "pending",
        last_error: null,
      }, { onConflict: "user_id" });
      if (dbError) throw dbError;
      return redirect("connected");
    } catch (err) {
      console.error("Google Calendar OAuth callback:", err);
      return redirect("error", err instanceof Error ? err.message : "Errore OAuth");
    }
  }

  return json({ error: "Metodo non supportato" }, 405);
});

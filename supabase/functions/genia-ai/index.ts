import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const SUPABASE_URL = "https://imhuiwzyrucesxtdfpdj.supabase.co";
const MODEL_URL = "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent";
const corsHeaders = {
  "Access-Control-Allow-Origin": "https://gabrielgiane.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });

function datePartsInRome(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function romeMidnightUtc(dateText: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateText);
  if (!match) throw new Error("Data non valida.");
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    throw new Error("Data non valida.");
  }
  const utcGuess = new Date(Date.UTC(year, month - 1, day));
  const offsetText = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Rome", timeZoneName: "longOffset", hour: "2-digit",
  }).formatToParts(utcGuess).find((p) => p.type === "timeZoneName")?.value || "GMT+01:00";
  const offset = /GMT([+-])(\d{2}):(\d{2})/.exec(offsetText);
  if (!offset) throw new Error("Impossibile calcolare il fuso orario.");
  const minutes = (Number(offset[2]) * 60 + Number(offset[3])) * (offset[1] === "+" ? 1 : -1);
  return new Date(Date.UTC(year, month - 1, day) - minutes * 60000).toISOString();
}

function addDays(dateText: string, days: number): string {
  const [y, m, d] = dateText.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return [date.getUTCFullYear(), String(date.getUTCMonth() + 1).padStart(2, "0"), String(date.getUTCDate()).padStart(2, "0")].join("-");
}

function romeLocalDateTimeToIso(dateText: string, timeText: string): string {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateText);
  const tm = /^(\d{2}):(\d{2})$/.exec(timeText);
  if (!dm || !tm) throw new Error("Data o orario non validi.");
  const year = Number(dm[1]), month = Number(dm[2]), day = Number(dm[3]);
  const hour = Number(tm[1]), minute = Number(tm[2]);
  const checkDate = new Date(Date.UTC(year, month - 1, day));
  if (checkDate.getUTCFullYear() !== year || checkDate.getUTCMonth() !== month - 1 || checkDate.getUTCDate() !== day || hour > 23 || minute > 59) {
    throw new Error("Data o orario non validi.");
  }
  const target = Date.UTC(year, month - 1, day, hour, minute, 0);
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(guess)).map((p) => [p.type, p.value]));
    const represented = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
    guess += target - represented;
  }
  const finalParts = Object.fromEntries(formatter.formatToParts(new Date(guess)).map((p) => [p.type, p.value]));
  if (Number(finalParts.year) !== year || Number(finalParts.month) !== month || Number(finalParts.day) !== day || Number(finalParts.hour) !== hour || Number(finalParts.minute) !== minute) {
    throw new Error("Questo orario non esiste nel fuso Europe/Rome per il cambio dell'ora legale.");
  }
  return new Date(guess).toISOString();
}

async function createCalendarEvent(args: Record<string, unknown>, authHeader: string, apiKey: string, userId: string) {
  const title = typeof args.title === "string" ? args.title.trim() : "";
  const dateText = typeof args.date === "string" ? args.date : "";
  const allDay = args.all_day === true;
  if (!title || title.length > 200) throw new Error("Indica un titolo valido (massimo 200 caratteri).");
  const startTime = allDay ? "00:00" : (typeof args.start_time === "string" ? args.start_time : "");
  if (!allDay && !startTime) throw new Error("Per creare l'appuntamento mi serve anche l'ora di inizio.");
  const startsAt = romeLocalDateTimeToIso(dateText, startTime);
  let endsAt: string;
  if (allDay) {
    endsAt = romeLocalDateTimeToIso(addDays(dateText, 1), "00:00");
  } else {
    let endDate = dateText;
    const requestedEndTime = typeof args.end_time === "string" ? args.end_time.trim() : "";
    const endsAtMidnight = requestedEndTime === "24:00";
    let endTime = endsAtMidnight ? "00:00" : requestedEndTime;
    if (!endTime) {
      endsAt = new Date(Date.parse(startsAt) + 60 * 60000).toISOString();
    } else {
      const startMinutes = Number(startTime.slice(0, 2)) * 60 + Number(startTime.slice(3, 5));
      const endMinutes = Number(endTime.slice(0, 2)) * 60 + Number(endTime.slice(3, 5));
      if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(endTime)) throw new Error("Ora di fine non valida.");
      if (endsAtMidnight || endMinutes <= startMinutes) endDate = addDays(dateText, 1);
      endsAt = romeLocalDateTimeToIso(endDate, endTime);
    }
    const duration = (Date.parse(endsAt) - Date.parse(startsAt)) / 60000;
    if (!Number.isFinite(duration) || duration <= 0 || duration > 1440) throw new Error("La durata dell'appuntamento deve essere compresa tra 1 minuto e 24 ore.");
  }

  const headers = { apikey: apiKey, Authorization: authHeader };
  const calendarsUrl = new URL(SUPABASE_URL + "/rest/v1/calendars");
  calendarsUrl.searchParams.set("select", "id,name,is_personal");
  calendarsUrl.searchParams.set("order", "is_personal.desc,name.asc");
  calendarsUrl.searchParams.set("limit", "200");
  const calendarsResponse = await fetch(calendarsUrl, { headers });
  if (!calendarsResponse.ok) throw new Error("Non riesco a verificare i tuoi calendari. Riprova.");
  const calendars = await calendarsResponse.json();
  if (!Array.isArray(calendars) || calendars.length === 0) throw new Error("Non trovo calendari accessibili per il tuo account.");
  const requestedCalendar = typeof args.calendar_name === "string" ? args.calendar_name.trim().toLocaleLowerCase("it-IT") : "";
  let matches = requestedCalendar
    ? calendars.filter((c: any) => String(c.name || "").toLocaleLowerCase("it-IT") === requestedCalendar)
    : calendars.filter((c: any) => c.is_personal === true);
  if (matches.length !== 1) {
    if (matches.length > 1) throw new Error("Ci sono più calendari personali. Dimmi in quale calendario vuoi inserire l'appuntamento.");
    throw new Error(requestedCalendar ? "Non trovo un calendario chiamato \"" + String(args.calendar_name) + "\". Dimmi il nome esatto di un calendario disponibile." : "Non trovo un calendario personale predefinito. Dimmi in quale calendario vuoi inserire l'appuntamento.");
  }
  const calendar = matches[0];
  const description = typeof args.description === "string" ? args.description.trim().slice(0, 4000) : "";
  const location = typeof args.location === "string" ? args.location.trim().slice(0, 500) : "";
  const reminderOffsets = Array.isArray(args.reminder_offsets)
    ? [...new Set(args.reminder_offsets.map(Number).filter((n: number) => Number.isInteger(n) && n >= 0 && n <= 40320))]
    : [30];

  const duplicateUrl = new URL(SUPABASE_URL + "/rest/v1/events");
  duplicateUrl.searchParams.set("select", "id,title,description,starts_at,ends_at,calendar_id");
  duplicateUrl.searchParams.set("calendar_id", "eq." + calendar.id);
  duplicateUrl.searchParams.set("starts_at", "eq." + startsAt);
  duplicateUrl.searchParams.set("ends_at", "eq." + endsAt);
  duplicateUrl.searchParams.set("limit", "100");
  const duplicateResponse = await fetch(duplicateUrl, { headers });
  if (!duplicateResponse.ok) throw new Error("Non riesco a controllare se l'appuntamento esiste già.");
  const duplicates = await duplicateResponse.json();
  const isWorkShift = title.toLocaleLowerCase("it-IT").includes("turno di lavoro") || description.includes("Turno di lavoro importato da Genia");
  const existingDuplicate = Array.isArray(duplicates) && duplicates.some((event: any) =>
    String(event.title || "").trim().toLocaleLowerCase("it-IT") === title.toLocaleLowerCase("it-IT") ||
    (isWorkShift && (
      String(event.title || "").toLocaleLowerCase("it-IT").includes("turno di lavoro") ||
      String(event.description || "").includes("Turno di lavoro importato da Genia")
    ))
  );
  if (existingDuplicate) {
    return { created: false, duplicate: true, title, date: dateText, start_time: startTime, end_time: typeof args.end_time === "string" ? args.end_time : null, calendar: calendar.name };
  }

  const insertResponse = await fetch(SUPABASE_URL + "/rest/v1/events", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({
      calendar_id: calendar.id, created_by: userId, title,
      description: description || null, location: location || null,
      starts_at: startsAt, ends_at: endsAt, all_day: allDay,
      timezone: "Europe/Rome", reminder_offsets: reminderOffsets, sync_origin: "local",
    }),
  });
  const inserted = await insertResponse.json().catch(() => []);
  if (!insertResponse.ok || !Array.isArray(inserted) || !inserted[0]?.id) {
    console.error("Genia event insert failed", insertResponse.status, inserted);
    throw new Error("Non sono riuscita a salvare l'appuntamento nel calendario. Verifica i permessi e riprova.");
  }
  const event = inserted[0];
  let reminderWarning: string | null = null;
  if (reminderOffsets.length) {
    const reminderRows = reminderOffsets.map((offset: number) => ({
      event_id: event.id, user_id: userId,
      remind_at: new Date(Date.parse(startsAt) - offset * 60000).toISOString(),
    }));
    const reminderUrl = new URL(SUPABASE_URL + "/rest/v1/reminders");
    reminderUrl.searchParams.set("on_conflict", "event_id,user_id,remind_at");
    const reminderResponse = await fetch(reminderUrl, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json", Prefer: "resolution=ignore-duplicates,return=minimal" },
      body: JSON.stringify(reminderRows),
    });
    if (!reminderResponse.ok) {
      reminderWarning = "L'appuntamento è stato salvato, ma non sono riuscita a registrare i promemoria.";
      console.error("Genia reminder insert failed", reminderResponse.status, await reminderResponse.text());
    }
  }
  return {
    created: true, event_id: event.id, title, date: dateText,
    start_time: allDay ? null : startTime,
    end_time: allDay ? null : (typeof args.end_time === "string" ? args.end_time : null),
    all_day: allDay, calendar: calendar.name, reminder_offsets: reminderOffsets,
    reminder_warning: reminderWarning,
  };
}

async function readCalendarEvents(args: Record<string, unknown>, authHeader: string, apiKey: string) {
  const today = datePartsInRome();
  const fromDate = typeof args.from_date === "string" ? args.from_date : today;
  const toDate = typeof args.to_date === "string" ? args.to_date : addDays(today, 14);
  const fromStart = romeMidnightUtc(fromDate);
  const toStart = romeMidnightUtc(addDays(toDate, 1));
  const span = (Date.parse(toStart) - Date.parse(fromStart)) / 86400000;
  if (span <= 0 || span > 367) throw new Error("Per consultare il calendario scegli un intervallo massimo di un anno.");
  const headers = { "apikey": apiKey, "Authorization": authHeader };
  const calendarsUrl = new URL(SUPABASE_URL + "/rest/v1/calendars");
  calendarsUrl.searchParams.set("select", "id,name");
  calendarsUrl.searchParams.set("limit", "200");
  const calendarsResponse = await fetch(calendarsUrl, { headers });
  if (!calendarsResponse.ok) throw new Error("Non riesco a leggere i tuoi calendari in questo momento.");
  const calendars = await calendarsResponse.json();
  if (!Array.isArray(calendars) || calendars.length === 0) {
    return { from_date: fromDate, to_date: toDate, events: [], total: 0 };
  }
  const ids = calendars.map((c: any) => c.id).filter((id: unknown) =>
    typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id)
  );
  if (!ids.length) return { from_date: fromDate, to_date: toDate, events: [], total: 0 };
  const eventsUrl = new URL(SUPABASE_URL + "/rest/v1/events");
  eventsUrl.searchParams.set("select", "id,title,description,location,starts_at,ends_at,all_day,timezone,calendar_id");
  eventsUrl.searchParams.set("calendar_id", "in.(" + ids.join(",") + ")");
  eventsUrl.searchParams.set("and", "(starts_at.gte." + fromStart + ",starts_at.lt." + toStart + ")");
  eventsUrl.searchParams.set("order", "starts_at.asc");
  eventsUrl.searchParams.set("limit", "250");
  const eventsResponse = await fetch(eventsUrl, { headers });
  if (!eventsResponse.ok) throw new Error("Non riesco a leggere gli appuntamenti in questo momento.");
  const rows = await eventsResponse.json();
  const searchText = typeof args.search_text === "string" ? args.search_text.trim().toLocaleLowerCase("it-IT") : "";
  const filtered = (Array.isArray(rows) ? rows : []).filter((event: any) => {
    if (!searchText) return true;
    return [event.title, event.description, event.location].some((value) =>
      typeof value === "string" && value.toLocaleLowerCase("it-IT").includes(searchText)
    );
  });
  return {
    from_date: fromDate,
    to_date: toDate,
    total: filtered.length,
    truncated: (Array.isArray(rows) && rows.length === 250) || filtered.length > 100,
    events: filtered.slice(0, 100).map((event: any) => ({
      id: event.id,
      title: event.title,
      start: (() => { const p = romeDateTimeParts(event.starts_at); return p.date + " " + p.time; })(),
      end: event.ends_at ? (() => { const p = romeDateTimeParts(event.ends_at); return p.date + " " + p.time; })() : null,
      timezone: "Europe/Rome",
      all_day: !!event.all_day,
      location: event.location || null,
      description: String(event.description || '').replace(/^\[GENIA_SCADENZA\]\s*/, '').trim() || null,
    })),
  };
}




async function readBirthdays(args:Record<string,unknown>,auth:string,key:string){
 const today=datePartsInRome(),from=typeof args.from_date==="string"?args.from_date:today,to=typeof args.to_date==="string"?args.to_date:addDays(today,365);
 romeMidnightUtc(from);romeMidnightUtc(to);if(to<from||(Date.parse(romeMidnightUtc(to))-Date.parse(romeMidnightUtc(from)))/86400000>367)throw Error("Intervallo compleanni non valido: massimo un anno.");
 const u=new URL(SUPABASE_URL+"/rest/v1/birthdays");u.searchParams.set("select","id,first_name,last_name,birth_date,phone,whatsapp_message");u.searchParams.set("order","birth_date.asc");u.searchParams.set("limit","500");
 const r=await fetch(u,{headers:{apikey:key,Authorization:auth}});if(!r.ok)throw Error("Non riesco a leggere i compleanni in questo momento.");const rows=await r.json();
 const search=typeof args.search_text==="string"?args.search_text.trim().toLocaleLowerCase("it-IT"):"";
 const base=new Date(from+"T12:00:00Z");
 const out=(Array.isArray(rows)?rows:[]).filter((b:any)=>!search||[b.first_name,b.last_name,b.phone].some(v=>String(v||"").toLocaleLowerCase("it-IT").includes(search))).map((b:any)=>{
  const born=new Date(b.birth_date+"T12:00:00Z");let next=new Date(Date.UTC(base.getUTCFullYear(),born.getUTCMonth(),born.getUTCDate()));
  if(next<base)next=new Date(Date.UTC(base.getUTCFullYear()+1,born.getUTCMonth(),born.getUTCDate()));
  return{birthday_id:b.id,name:[b.first_name,b.last_name].filter(Boolean).join(" "),birth_date:b.birth_date,next_birthday:next.toISOString().slice(0,10),turning_age:next.getUTCFullYear()-born.getUTCFullYear(),phone:b.phone||null,whatsapp_message:b.whatsapp_message||null};
 }).filter((b:any)=>b.next_birthday>=from&&b.next_birthday<=to).sort((a:any,b:any)=>a.next_birthday.localeCompare(b.next_birthday));
 return{from_date:from,to_date:to,total:out.length,birthdays:out};
}
async function createBirthday(a:Record<string,unknown>,auth:string,key:string,userId:string){
 const first=typeof a.first_name==="string"?a.first_name.trim():"",last=typeof a.last_name==="string"?a.last_name.trim():"",date=typeof a.birth_date==="string"?a.birth_date:"";
 if(!first||first.length>100)throw Error("Per il compleanno mi serve un nome valido.");romeMidnightUtc(date);
 const phone=typeof a.phone==="string"?a.phone.trim().slice(0,80):"",message=typeof a.whatsapp_message==="string"?a.whatsapp_message.trim().slice(0,1000):"";
 const u=new URL(SUPABASE_URL+"/rest/v1/birthdays");u.searchParams.set("select","id,first_name,last_name,birth_date");u.searchParams.set("first_name","ilike."+first);u.searchParams.set("birth_date","eq."+date);u.searchParams.set("limit","10");
 const check=await fetch(u,{headers:{apikey:key,Authorization:auth}});if(!check.ok)throw Error("Non riesco a controllare se il compleanno esiste già.");const existing=await check.json();
 if(Array.isArray(existing)&&existing.some((b:any)=>String(b.first_name).toLocaleLowerCase("it-IT")===first.toLocaleLowerCase("it-IT")&&String(b.last_name||"").toLocaleLowerCase("it-IT")===last.toLocaleLowerCase("it-IT")))return{created:false,duplicate:true,birthday:existing[0]};
 const r=await fetch(SUPABASE_URL+"/rest/v1/birthdays",{method:"POST",headers:{apikey:key,Authorization:auth,"Content-Type":"application/json",Prefer:"return=representation"},body:JSON.stringify({user_id:userId,first_name:first,last_name:last,birth_date:date,phone:phone||null,whatsapp_message:message||null})});
 const rows=await r.json().catch(()=>[]);if(!r.ok||!Array.isArray(rows)||!rows[0]?.id)throw Error("Non sono riuscita a salvare il compleanno.");return{created:true,birthday:rows[0]};
}
async function prepareBirthdayChange(a:Record<string,unknown>,auth:string,key:string,userId:string,secret:string,remove=false){
 const id=typeof a.birthday_id==="string"?a.birthday_id:"";if(!/^[0-9a-f-]{36}$/i.test(id))throw Error("Non ho identificato con certezza il compleanno.");
 const u=new URL(SUPABASE_URL+"/rest/v1/birthdays");u.searchParams.set("select","id,first_name,last_name,birth_date,phone,whatsapp_message");u.searchParams.set("id","eq."+id);u.searchParams.set("limit","2");
 const r=await fetch(u,{headers:{apikey:key,Authorization:auth}});if(!r.ok)throw Error("Non riesco a verificare il compleanno.");const rows=await r.json();if(!Array.isArray(rows)||rows.length!==1)throw Error("Non trovo un unico compleanno con questi dati.");
 const b=rows[0];if(remove){const token=await signAction({kind:"birthday_delete",user_id:userId,birthday_id:id,exp:Date.now()+300000},secret);return{prepared:true,token,kind:"birthday_delete",before:b};}
 const patch:any={updated_at:new Date().toISOString()};
 if(Object.prototype.hasOwnProperty.call(a,"first_name")){if(typeof a.first_name!=="string"||!a.first_name.trim())throw Error("Il nome non può essere vuoto.");patch.first_name=a.first_name.trim().slice(0,100);}
 if(Object.prototype.hasOwnProperty.call(a,"last_name"))patch.last_name=typeof a.last_name==="string"?a.last_name.trim().slice(0,100):"";
 if(Object.prototype.hasOwnProperty.call(a,"birth_date")){
  if(typeof a.birth_date!=="string")throw Error("Data di nascita non valida.");
  const raw=a.birth_date.trim();
  const match=/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(raw);
  const normalized=/^\d{4}-\d{2}-\d{2}$/.test(raw)?raw:(match?match[3]+"-"+match[2].padStart(2,"0")+"-"+match[1].padStart(2,"0"):raw);
  romeMidnightUtc(normalized);patch.birth_date=normalized;
}
 if(Object.prototype.hasOwnProperty.call(a,"phone"))patch.phone=typeof a.phone==="string"?(a.phone.trim().slice(0,80)||null):null;
 if(Object.prototype.hasOwnProperty.call(a,"whatsapp_message"))patch.whatsapp_message=typeof a.whatsapp_message==="string"?(a.whatsapp_message.trim().slice(0,1000)||null):null;
 if(Object.keys(patch).length===1)throw Error("Dimmi quale dato del compleanno vuoi modificare.");
 const token=await signAction({kind:"birthday_update",user_id:userId,birthday_id:id,patch,exp:Date.now()+300000},secret);
 return{prepared:true,token,kind:"birthday_update",before:b,after:{...b,...patch}};
}
async function prepareCalendarEventDelete(a:Record<string,unknown>,auth:string,key:string,userId:string,secret:string){
 const id=typeof a.event_id==="string"?a.event_id:"";if(!/^[0-9a-f-]{36}$/i.test(id))throw Error("Non ho identificato con certezza l'appuntamento.");
 const u=new URL(SUPABASE_URL+"/rest/v1/events");u.searchParams.set("select","id,title,starts_at,ends_at,all_day");u.searchParams.set("id","eq."+id);u.searchParams.set("limit","2");
 const r=await fetch(u,{headers:{apikey:key,Authorization:auth}});if(!r.ok)throw Error("Non riesco a verificare l'appuntamento.");const rows=await r.json();if(!Array.isArray(rows)||rows.length!==1)throw Error("Non trovo un unico appuntamento accessibile.");
 const e=rows[0],start=romeDateTimeParts(e.starts_at),end=e.ends_at?romeDateTimeParts(e.ends_at):null;
 const token=await signAction({kind:"calendar_event_delete",user_id:userId,event_id:id,exp:Date.now()+300000},secret);
 return{prepared:true,token,kind:"calendar_event_delete",before:{title:e.title,date:start.date,start:e.all_day?null:start.time,end:end?.time||null}};
}
async function applyConfirmedAction(d:any,auth:string,key:string){
 const h={apikey:key,Authorization:auth,"Content-Type":"application/json",Prefer:"return=representation"};
 if(!d.kind||d.kind==="calendar_event_update"){const u=await applyCalendarEventUpdate(d,auth,key);return{type:"updated",event_id:u.event_id,reminder_warning:u.reminder_warning};}
 if(d.kind==="birthday_update"){
  const u=new URL(SUPABASE_URL+"/rest/v1/birthdays");u.searchParams.set("id","eq."+d.birthday_id);
  const r=await fetch(u,{method:"PATCH",headers:h,body:JSON.stringify(d.patch)});const rows=await r.json().catch(()=>[]);
  if(!r.ok||!Array.isArray(rows)||rows.length!==1)throw Error("Non sono riuscita ad aggiornare il compleanno.");return{type:"birthday_updated"};
 }
 if(d.kind==="birthday_delete"){
  const u=new URL(SUPABASE_URL+"/rest/v1/birthdays");u.searchParams.set("id","eq."+d.birthday_id);
  const r=await fetch(u,{method:"DELETE",headers:{apikey:key,Authorization:auth,Prefer:"return=representation"}});const rows=await r.json().catch(()=>[]);
  if(!r.ok||!Array.isArray(rows)||rows.length!==1)throw Error("Non sono riuscita a eliminare il compleanno.");return{type:"birthday_deleted"};
 }
 if(d.kind==="calendar_event_delete"){
  const linksUrl=new URL(SUPABASE_URL+"/rest/v1/google_calendar_event_links");linksUrl.searchParams.set("select","id,event_id,sync_state");linksUrl.searchParams.set("event_id","eq."+d.event_id);linksUrl.searchParams.set("user_id","eq."+d.user_id);
  const lr=await fetch(linksUrl,{headers:{apikey:key,Authorization:auth}});if(!lr.ok)throw Error("Non riesco a verificare il collegamento Google dell'appuntamento.");const links=await lr.json();
  if(Array.isArray(links)&&links.length){
   const ids=links.map((x:any)=>x.id).filter(Boolean);
   const patchUrl=new URL(SUPABASE_URL+"/rest/v1/google_calendar_event_links");patchUrl.searchParams.set("id","in.("+ids.join(",")+")");patchUrl.searchParams.set("user_id","eq."+d.user_id);
   const pr=await fetch(patchUrl,{method:"PATCH",headers:h,body:JSON.stringify({event_id:null,sync_state:"pending_delete",updated_at:new Date().toISOString()})});
   if(!pr.ok)throw Error("Non riesco a preparare la rimozione dell'evento da Google.");
  }
  const ev=new URL(SUPABASE_URL+"/rest/v1/events");ev.searchParams.set("id","eq."+d.event_id);
  const er=await fetch(ev,{method:"DELETE",headers:{apikey:key,Authorization:auth,Prefer:"return=representation"}});
  const deletedRows=await er.json().catch(()=>[]);
  if(!er.ok||!Array.isArray(deletedRows)||deletedRows.length!==1){if(Array.isArray(links)&&links.length){const ids=links.map((x:any)=>x.id).filter(Boolean);const rollback=new URL(SUPABASE_URL+"/rest/v1/google_calendar_event_links");rollback.searchParams.set("id","in.("+ids.join(",")+")");rollback.searchParams.set("user_id","eq."+d.user_id);await fetch(rollback,{method:"PATCH",headers:h,body:JSON.stringify({event_id:d.event_id,sync_state:"synced"})});}throw Error("Non sono riuscita a eliminare l'appuntamento.");}
  const rem=new URL(SUPABASE_URL+"/rest/v1/reminders");rem.searchParams.set("event_id","eq."+d.event_id);rem.searchParams.set("user_id","eq."+d.user_id);
  const rr=await fetch(rem,{method:"DELETE",headers:{apikey:key,Authorization:auth}});if(!rr.ok)console.error("Genia event deleted but reminder cleanup failed",await rr.text());
  return{type:"deleted",event_id:d.event_id};
 }
 throw Error("Tipo di conferma non riconosciuto. Ripeti la richiesta.");
}

function romeDateTimeParts(iso:string){const p=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Rome",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(iso));const v=Object.fromEntries(p.map(x=>[x.type,x.value]));return{date:`${v.year}-${v.month}-${v.day}`,time:`${v.hour}:${v.minute}`};}
function b64url(b:Uint8Array){let s="";for(const x of b)s+=String.fromCharCode(x);return btoa(s).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");}
function fromB64url(s:string){const p=s.replace(/-/g,"+").replace(/_/g,"/");return Uint8Array.from(atob(p+"=".repeat((4-p.length%4)%4)),c=>c.charCodeAt(0));}
async function signAction(d:Record<string,unknown>,secret:string){const k=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);const e=b64url(new TextEncoder().encode(JSON.stringify(d)));const sig=new Uint8Array(await crypto.subtle.sign("HMAC",k,new TextEncoder().encode(e)));return e+"."+b64url(sig);}
async function verifyAction(t:string,secret:string,userId:string){const p=t.split(".");if(p.length!==2)throw Error("Conferma non valida. Ripeti la richiesta.");const k=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["verify"]);if(!await crypto.subtle.verify("HMAC",k,fromB64url(p[1]),new TextEncoder().encode(p[0])))throw Error("Conferma non valida o scaduta. Ripeti la richiesta.");const d=JSON.parse(new TextDecoder().decode(fromB64url(p[0])));if(d.user_id!==userId||d.exp<Date.now())throw Error("La conferma è scaduta. Ripeti la richiesta di modifica.");return d;}
async function prepareCalendarEventUpdate(a:Record<string,unknown>,auth:string,key:string,userId:string,secret:string){
 const id=typeof a.event_id==="string"?a.event_id:"";if(!/^[0-9a-f-]{36}$/i.test(id))throw Error("Non ho identificato con certezza l'appuntamento.");
 const h={apikey:key,Authorization:auth},u=new URL(SUPABASE_URL+"/rest/v1/events");u.searchParams.set("select","id,title,description,location,starts_at,ends_at,all_day,reminder_offsets");u.searchParams.set("id","eq."+id);u.searchParams.set("limit","2");
 const r=await fetch(u,{headers:h});if(!r.ok)throw Error("Non riesco a verificare l'appuntamento.");const rows=await r.json();if(!Array.isArray(rows)||rows.length!==1)throw Error("Non trovo un unico appuntamento accessibile. Specifica meglio quale vuoi modificare.");
 const c=rows[0],st=romeDateTimeParts(c.starts_at),en=c.ends_at?romeDateTimeParts(c.ends_at):{date:st.date,time:""},date=typeof a.date==="string"&&a.date?a.date:st.date,all=typeof a.all_day==="boolean"?a.all_day:!!c.all_day,start=all?"00:00":(typeof a.start_time==="string"&&a.start_time?a.start_time:st.time),starts_at=romeLocalDateTimeToIso(date,start);
 let ends_at:string|null;if(all)ends_at=romeLocalDateTimeToIso(addDays(date,1),"00:00");else{let end=typeof a.end_time==="string"&&a.end_time?a.end_time:en.time;if(!end)end=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Rome",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(Date.parse(starts_at)+3600000));const endDate=end<=start?addDays(date,1):date;ends_at=romeLocalDateTimeToIso(endDate,end);const duration=(Date.parse(ends_at)-Date.parse(starts_at))/60000;if(!Number.isFinite(duration)||duration<=0||duration>1440)throw Error("La durata deve essere compresa tra 1 minuto e 24 ore.");}
 const title=typeof a.title==="string"&&a.title.trim()?a.title.trim().slice(0,200):c.title,proposedDescription=typeof a.description==="string"?(a.description.trim().slice(0,4000)||null):c.description,description=String(c.description||'').includes('[GENIA_SCADENZA]')&&!String(proposedDescription||'').includes('[GENIA_SCADENZA]')?'[GENIA_SCADENZA]'+(proposedDescription?'\n'+proposedDescription:''):proposedDescription,location=typeof a.location==="string"?(a.location.trim().slice(0,500)||null):c.location,offsets=Array.isArray(a.reminder_offsets)?[...new Set(a.reminder_offsets.map(Number).filter((n:number)=>Number.isInteger(n)&&n>=0&&n<=40320))]:(Array.isArray(c.reminder_offsets)?c.reminder_offsets:[30]);
 const patch={title,description,location,starts_at,ends_at,all_day:all,timezone:"Europe/Rome",reminder_offsets:offsets,updated_at:new Date().toISOString()},token=await signAction({kind:"calendar_event_update",user_id:userId,event_id:id,patch,offsets,exp:Date.now()+300000},secret);
 return{prepared:true,token,event_id:id,before:{title:c.title,date:st.date,start:st.time,end:en.time},after:{title,date,start:all?null:start,end:all?null:romeDateTimeParts(ends_at).time,all_day:all}};
}
async function applyCalendarEventUpdate(d:any,auth:string,key:string){const h={apikey:key,Authorization:auth},u=new URL(SUPABASE_URL+"/rest/v1/events");u.searchParams.set("id","eq."+d.event_id);const r=await fetch(u,{method:"PATCH",headers:{...h,"Content-Type":"application/json",Prefer:"return=representation"},body:JSON.stringify(d.patch)});const rows=await r.json().catch(()=>[]);if(!r.ok||!Array.isArray(rows)||rows.length!==1)throw Error("Non sono riuscita ad aggiornare l'appuntamento. Non ho modificato altri eventi.");const del=new URL(SUPABASE_URL+"/rest/v1/reminders");del.searchParams.set("event_id","eq."+d.event_id);del.searchParams.set("user_id","eq."+d.user_id);del.searchParams.set("delivered_at","is.null");const dr=await fetch(del,{method:"DELETE",headers:h});let warning=null;if(!dr.ok)warning="L'appuntamento è aggiornato, ma non ho potuto rigenerare tutti i promemoria.";else if(Array.isArray(d.offsets)&&d.offsets.length){const rr=d.offsets.map((n:number)=>({event_id:d.event_id,user_id:d.user_id,remind_at:new Date(Date.parse(d.patch.starts_at)-n*60000).toISOString()})),ru=new URL(SUPABASE_URL+"/rest/v1/reminders");ru.searchParams.set("on_conflict","event_id,user_id,remind_at");const ir=await fetch(ru,{method:"POST",headers:{...h,"Content-Type":"application/json",Prefer:"resolution=ignore-duplicates,return=minimal"},body:JSON.stringify(rr)});if(!ir.ok)warning="L'appuntamento è aggiornato, ma non ho potuto rigenerare tutti i promemoria.";}return{updated:true,event_id:d.event_id,reminder_warning:warning};}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Metodo non consentito." }, 405);

  const apiKeyGemini = Deno.env.get("GEMINI_API_KEY");
  const authHeader = req.headers.get("Authorization");
  const supabaseApiKey = req.headers.get("apikey");
  if (!apiKeyGemini) return json({ error: "Genia AI non è configurata: manca la chiave Gemini sul server." }, 503);
  if (!authHeader?.startsWith("Bearer ") || !supabaseApiKey) return json({ error: "Accedi al tuo account Genia per continuare." }, 401);

  try {
    const verify = await fetch(SUPABASE_URL + "/auth/v1/user", {
      headers: { "apikey": supabaseApiKey, "Authorization": authHeader },
    });
    if (!verify.ok) return json({ error: "Sessione non valida. Esci e accedi nuovamente." }, 401);
    const authUser = await verify.json().catch(() => null);
    if (!authUser?.id) return json({ error: "Non riesco a identificare l'account Genia." }, 401);

    const raw = await req.text();
    if (raw.length > 10000000) return json({ error: "Il file è troppo grande. Usa un file più leggero (massimo 6 MB)." }, 413);
    const payload = JSON.parse(raw);
    if(payload.confirm_action&&typeof payload.confirm_action==="string"){const d=await verifyAction(payload.confirm_action,apiKeyGemini,authUser.id);const u=await applyConfirmedAction(d,authHeader,supabaseApiKey);const labels:any={updated:"Appuntamento aggiornato correttamente.",deleted:"Appuntamento eliminato. La rimozione da Google verrà completata con la sincronizzazione.",birthday_updated:"Compleanno aggiornato correttamente.",birthday_deleted:"Compleanno eliminato correttamente."};return json({reply:(labels[u.type]||"Operazione completata.")+(u.reminder_warning?" "+u.reminder_warning:""),action:u});}
if (!Array.isArray(payload.messages) || payload.messages.length === 0) {
      return json({ error: "Invia almeno un messaggio." }, 400);
    }
    const messages = payload.messages.slice(-16).map((item: any) => {
      const role = item?.role === "model" ? "model" : item?.role === "user" ? "user" : null;
      const messageText = typeof item?.text === "string" ? item.text.trim().slice(0, 4000) : "";
      if (!role || !messageText) throw new Error("Formato messaggio non valido.");
      return { role, parts: [{ text: messageText }] };
    });
    while (messages.length && messages[0].role !== "user") messages.shift();
    if (!messages.length) return json({ error: "Non ho trovato un messaggio valido." }, 400);
    const attachmentText = typeof payload.attachment_text === "string" ? payload.attachment_text.slice(0, 120000) : "";
    const attachments = Array.isArray(payload.attachments) ? payload.attachments.slice(0, 2) : [];
    const lastUser = [...messages].reverse().find((m: any) => m.role === "user");
    if (attachmentText && lastUser) lastUser.parts.push({ text: "\n\nCONTENUTO DEL FILE ALLEGATO:\n" + attachmentText });
    for (const file of attachments) {
      const mimeType = typeof file?.mimeType === "string" ? file.mimeType : "";
      const data = typeof file?.data === "string" ? file.data : "";
      if (!lastUser || !["image/jpeg", "image/png", "application/pdf"].includes(mimeType) || !data || data.length > 8500000 || !/^[A-Za-z0-9+/]+=*$/.test(data)) {
        throw new Error("Allegato non valido o troppo grande. Sono supportati JPG, PNG e PDF fino a 6 MB.");
      }
      lastUser.parts.push({ inlineData: { mimeType, data } });
    }

    const today = datePartsInRome();
    const systemText = `Sei Genia, assistente personale digitale che parla italiano in modo chiaro, pratico e diretto. Oggi è ${today} e il fuso orario è Europe/Rome. Puoi aiutare su argomenti generali. Hai accesso al calendario dell'utente. Usa search_calendar_events ogni volta che l'utente chiede appuntamenti, impegni, disponibilità o dettagli dell'agenda. Interpreta oggi, domani e i giorni della settimana rispetto alla data odierna e al fuso Europe/Rome; verifica sempre che il nome del giorno corrisponda alla data e non confondere i giorni. Non inventare mai appuntamenti: usa solo i risultati dello strumento. Parla in modo naturale, cordiale e spontaneo, come un'assistente personale attenta: usa frasi semplici e complete, non risposte telegrafiche o formule da computer. Per esempio, invece di elencare soltanto 'Turno lavoro: 16:00-00:00', dì 'Venerdì lavori dalle 16:00 fino a mezzanotte'. Quando l'utente chiede quante ore ha lavorato in un giorno, settimana o mese, usa search_calendar_events con search_text 'Turno di lavoro' e l'intervallo esatto richiesto; considera solo gli eventi che hanno la dicitura 'Turno di lavoro importato da Genia' nella descrizione oppure un titolo che identifica chiaramente un turno, escludi i giorni di riposo e gli eventi tutto il giorno, calcola la durata dalla data e ora di inizio alla data e ora di fine tenendo conto dei turni che superano la mezzanotte. Se i risultati sono troncati, dillo chiaramente e non presentare il totale come completo. Quando l'utente chiede cosa farà domani o in un giorno preciso, rispondi in modo discorsivo e diretto: 'Domani lavori dalle 16:00 a mezzanotte' oppure 'Domani non hai impegni in agenda'. Usa gli orari nel formato chiaro a 24 ore (16:00, non 4:00, per evitare ambiguità) e, quando aiuta la naturalezza, esprimili anche a parole ('quattro del pomeriggio', 'mezzanotte'). Quando fai un riepilogo dell’agenda, mantienilo breve ma gradevole da leggere: introduci con una frase naturale, raggruppa gli impegni per giorno e descrivi gli eventi con frasi semplici. Non ripetere il nome del calendario accanto a ogni evento e non citare i calendari di provenienza, salvo che l’utente lo chieda o sia indispensabile per chiarire un’ambiguità. Se lo stesso impegno compare più volte o in più calendari, mostrane una sola voce. Per un riepilogo settimanale mostra solo gli impegni futuri, ometti i giorni senza impegni e segnala chiaramente eventuali sovrapposizioni di orario. Evita elenchi eccessivamente lunghi, ripetizioni, intestazioni inutili e formule fredde come 'Calendario:' o 'Nessun appuntamento' quando puoi dirlo in modo più naturale. Sii cordiale senza essere prolissa, non inventare dettagli e non sacrificare la precisione per sembrare più umana. Puoi CREARE un nuovo appuntamento con create_calendar_event solo quando l'utente lo chiede chiaramente e hai almeno titolo, data e ora di inizio; se manca un dato essenziale, chiedilo prima. Se l'ora di fine non viene indicata, viene impostata a un'ora dopo l'inizio e devi dirlo. Se l'utente non specifica il calendario, usa il suo calendario personale predefinito; se specifica un calendario, rispettalo. Per impostazione predefinita inserisci un promemoria 30 minuti prima. Dopo una creazione riuscita, conferma titolo, data, orario e calendario usando il risultato dello strumento. Se il risultato indica un duplicato, non dire che hai creato una nuova copia: informa che l'appuntamento esiste già. Puoi preparare modifiche con prepare_calendar_event_update, ma non applicarle mai subito. Prima mostra appuntamento attuale e nuova versione e chiedi conferma esplicita. Il server applica la modifica solo dopo una conferma separata. Puoi preparare l’eliminazione di un appuntamento con prepare_calendar_event_delete, ma devi prima mostrare i dettagli e chiedere conferma esplicita. Puoi consultare i compleanni con search_birthdays, creare un compleanno con create_birthday, e preparare modifiche o eliminazioni con prepare_birthday_update e prepare_birthday_delete. Per modificare o eliminare un compleanno cerca prima la persona e usa l’ID esatto. Non applicare mai modifiche o eliminazioni prima di una conferma separata. I compleanni ricorrono ogni anno: usa la data di nascita originale e calcola la prossima ricorrenza. Per richieste WhatsApp prepara il testo usando il numero e il messaggio salvati, ma non inviare messaggi al posto dell’utente. Non inventare informazioni, prezzi o fonti. Non chiedere né divulgare password o chiavi API. Per i turni di lavoro, la sigla 'C' o 'chiusura' indica la fine alle 24:00 (mezzanotte) del giorno indicato: non è un dato mancante e non va interpretata come un turno fino alle 23:00. Se devi chiamare create_calendar_event per un turno che termina a mezzanotte, imposta end_time a '00:00'; il server lo interpreta come mezzanotte del giorno successivo. Non inventare orari e chiedi conferma se la scritta non è leggibile. Quando ricevi un file o un contenuto importato, analizzalo con attenzione. Per turni di lavoro estrai ogni data, ora di inizio e fine, distinguendo riposi e note. Quando l'utente conferma l'importazione, crea ogni turno come evento con titolo riconoscibile che contenga sempre la dicitura 'Turno di lavoro' (anche se il documento riporta un nome diverso); inserisci nella descrizione la dicitura esatta 'Turno di lavoro importato da Genia' e conserva lì eventuali note utili. Per un giorno di riposo crea un evento tutto il giorno con titolo 'Riposo' e la stessa dicitura nella descrizione. In questo modo il registro Turni di lavoro può riconoscere e conteggiare correttamente gli eventi importati. Per compleanni estrai nome, cognome e data di nascita. Non inventare mai dati mancanti: indica chiaramente quelli incerti e chiedi chiarimenti. Al primo invio di un file NON creare ancora nulla: mostra un riepilogo completo e chiedi conferma esplicita. Solo quando l'utente conferma chiaramente l'importazione, crea gli elementi usando gli strumenti esistenti, senza duplicare quelli già presenti. Per importazioni numerose procedi in gruppi e comunica se restano elementi da importare.`;
    const tools = [{
      functionDeclarations: [{
        name: "search_calendar_events",
        description: "Legge gli appuntamenti presenti nei calendari Genia accessibili all'utente. Restituisce data e orari già convertiti nel fuso Europe/Rome (ora italiana): non riconvertirli. Usa questa funzione per domande su agenda, appuntamenti, impegni, date, luoghi o dettagli degli eventi. Non modifica mai i dati.",
        parameters: {
          type: "OBJECT",
          properties: {
            from_date: { type: "STRING", description: "Primo giorno da includere, formato YYYY-MM-DD nel fuso Europe/Rome." },
            to_date: { type: "STRING", description: "Ultimo giorno da includere, formato YYYY-MM-DD nel fuso Europe/Rome." },
            search_text: { type: "STRING", description: "Parola facoltativa da cercare nel titolo, descrizione o luogo." },
          },
          required: ["from_date", "to_date"],
        },
}, {
        name: "search_birthdays",
        description: "Consulta la rubrica compleanni. Usala per sapere quando compie gli anni una persona, i compleanni di oggi, domani, settimana o mese. Non modifica dati.",
        parameters:{type:"OBJECT",properties:{from_date:{type:"STRING",description:"Inizio intervallo YYYY-MM-DD, Europe/Rome."},to_date:{type:"STRING",description:"Fine intervallo YYYY-MM-DD, Europe/Rome."},search_text:{type:"STRING",description:"Nome, cognome o telefono da cercare."}}},
      }, {
        name: "create_birthday",
        description: "Aggiunge una persona alla rubrica compleanni solo se l'utente lo chiede chiaramente e hai nome e data di nascita.",
        parameters:{type:"OBJECT",properties:{first_name:{type:"STRING"},last_name:{type:"STRING"},birth_date:{type:"STRING",description:"Data di nascita YYYY-MM-DD."},phone:{type:"STRING"},whatsapp_message:{type:"STRING"}},required:["first_name","birth_date"]},
      }, {
        name: "prepare_birthday_update",
        description: "Prepara una modifica a un compleanno senza applicarla. Cerca prima la persona con search_birthdays e usa il suo birthday_id. Chiedi conferma esplicita.",
        parameters:{type:"OBJECT",properties:{birthday_id:{type:"STRING"},first_name:{type:"STRING"},last_name:{type:"STRING"},birth_date:{type:"STRING",description:"Nuova data di nascita nel formato YYYY-MM-DD. Esempio: 2027-01-15, non scrivere il mese in lettere."},phone:{type:"STRING"},whatsapp_message:{type:"STRING"}},required:["birthday_id"]},
      }, {
        name: "prepare_birthday_delete",
        description: "Prepara l'eliminazione di un compleanno senza applicarla. Cerca prima la persona con search_birthdays, usa il suo birthday_id e chiedi conferma esplicita.",
        parameters:{type:"OBJECT",properties:{birthday_id:{type:"STRING"}},required:["birthday_id"]},
      }, {
        name: "prepare_calendar_event_delete",
        description: "Prepara l'eliminazione di un appuntamento senza applicarla. Cerca prima l'evento con search_calendar_events e usa il suo event_id. Chiedi conferma esplicita.",
        parameters:{type:"OBJECT",properties:{event_id:{type:"STRING"}},required:["event_id"]}      }, {
        name: "prepare_calendar_event_update",
        description: "Prepara una proposta di modifica senza applicarla. Usa prima search_calendar_events, seleziona un solo evento e passa il suo ID esatto. Poi chiedi conferma esplicita.",
        parameters:{type:"OBJECT",properties:{event_id:{type:"STRING"},title:{type:"STRING"},date:{type:"STRING"},start_time:{type:"STRING"},end_time:{type:"STRING"},all_day:{type:"BOOLEAN"},location:{type:"STRING"},description:{type:"STRING"}},required:["event_id"]},
      }, {
        name: "create_calendar_event",
        description: "Crea un nuovo appuntamento nel calendario personale dell'utente o nel calendario indicato. Usala solo quando l'utente ha chiesto chiaramente di aggiungere un impegno e sono noti titolo, data e ora di inizio. Non usare per modificare o cancellare eventi esistenti.",
        parameters: {
          type: "OBJECT",
          properties: {
            title: { type: "STRING", description: "Titolo dell'appuntamento, massimo 200 caratteri." },
            date: { type: "STRING", description: "Data dell'appuntamento nel formato YYYY-MM-DD, interpretata in Europe/Rome." },
            start_time: { type: "STRING", description: "Ora di inizio HH:MM. Obbligatoria per appuntamenti non a giornata intera." },
            end_time: { type: "STRING", description: "Ora di fine HH:MM, facoltativa; se omessa dura un'ora." },
            all_day: { type: "BOOLEAN", description: "True per un appuntamento che dura tutto il giorno." },
            calendar_name: { type: "STRING", description: "Nome esatto del calendario da usare, facoltativo." },
            location: { type: "STRING", description: "Luogo dell'appuntamento, facoltativo." },
            description: { type: "STRING", description: "Note o dettagli aggiuntivi, facoltativi." },
          },
          required: ["title", "date"],
        },
      }],
    }];

    const callGemini = async (contents: any[], allowTools: boolean) => {
      const body: Record<string, unknown> = {
        system_instruction: { parts: [{ text: systemText }] },
        contents,
        generationConfig: { maxOutputTokens: 900 },
      };
      if (allowTools) body.tools = tools;
      else body.toolConfig = { functionCallingConfig: { mode: "NONE" } };
      const upstream = await fetch(MODEL_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKeyGemini },
        body: JSON.stringify(body),
      });
      const result = await upstream.json().catch(() => ({}));
      if (!upstream.ok) {
        console.error("Gemini API error", upstream.status, result);
        if (upstream.status === 429) throw new Error("Hai raggiunto temporaneamente il limite gratuito di Gemini. Riprova più tardi.");
        if (upstream.status === 400) throw new Error("Gemini non ha accettato il messaggio. Prova a riscriverlo più brevemente.");
        throw new Error("Il servizio Gemini non è momentaneamente disponibile.");
      }
      return result;
    };

    let result = await callGemini(messages, true);
    let conversationContents: any[] = [...messages];
    let action: Record<string, unknown> | null = null;
    let pendingUpdateDetails: any = null;
    let completed = false;

    // Gemini può aver bisogno di più passaggi: prima cerca l'evento,
    // poi usa l'ID restituito per preparare la modifica.
    for (let round = 0; round < 20; round++) {
      const candidate = result?.candidates?.[0];
      const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
      const functionCalls = parts.filter((part: any) =>
        ["search_calendar_events","create_calendar_event","prepare_calendar_event_update","search_birthdays","create_birthday","prepare_birthday_update","prepare_birthday_delete","prepare_calendar_event_delete"].includes(part?.functionCall?.name)
      );

      if (!functionCalls.length) {
        completed = true;
        break;
      }

      const responseParts = [];
      for (const part of functionCalls.slice(0, 2)) {
        const name = part.functionCall.name;
        const args = part.functionCall.args && typeof part.functionCall.args === "object" ? part.functionCall.args : {};
        let toolResult;
        try {
          if (name === "search_calendar_events") {
            toolResult = await readCalendarEvents(args, authHeader, supabaseApiKey);
          } else if (name === "prepare_calendar_event_update") {
            toolResult = await prepareCalendarEventUpdate(args, authHeader, supabaseApiKey, authUser.id, apiKeyGemini);
            if (toolResult.prepared === true) {
              pendingUpdateDetails = toolResult;
              action = { type: "pending_update", token: toolResult.token, event_id: toolResult.event_id };
            }
          } else if (name === "search_birthdays") {
            toolResult = await readBirthdays(args, authHeader, supabaseApiKey);
          } else if (name === "create_birthday") {
            toolResult = await createBirthday(args, authHeader, supabaseApiKey, authUser.id);
            if (toolResult.created === true) action = { type: "birthday_created" };
          } else if (name === "prepare_birthday_update" || name === "prepare_birthday_delete") {
            toolResult = await prepareBirthdayChange(args, authHeader, supabaseApiKey, authUser.id, apiKeyGemini, name === "prepare_birthday_delete");
            if (toolResult.prepared === true) {
              pendingUpdateDetails = toolResult;
              action = { type: "pending_update", token: toolResult.token, kind: toolResult.kind };
            }
          } else if (name === "prepare_calendar_event_delete") {
            toolResult = await prepareCalendarEventDelete(args, authHeader, supabaseApiKey, authUser.id, apiKeyGemini);
            if (toolResult.prepared === true) {
              pendingUpdateDetails = toolResult;
              action = { type: "pending_update", token: toolResult.token, kind: toolResult.kind };
            }
          } else {
            toolResult = await createCalendarEvent(args, authHeader, supabaseApiKey, authUser.id);
            if (toolResult.created === true) action = { type: "created", event_id: toolResult.event_id };
          }
        } catch (error) {
          console.error("Genia tool failed", name, error instanceof Error ? error.message : String(error));
          toolResult = { error: error instanceof Error ? error.message : "Errore durante l'operazione sul calendario." };
        }

        const safeToolResult = ["prepare_calendar_event_update","prepare_birthday_update","prepare_birthday_delete","prepare_calendar_event_delete"].includes(name) && toolResult && typeof toolResult === "object"
          ? (({ token, ...rest }: any) => rest)(toolResult)
          : toolResult;
        responseParts.push({
          functionResponse: {
            name,
            response: { result: safeToolResult },
          },
        });
      }

      if (pendingUpdateDetails?.prepared === true) {
        const before = pendingUpdateDetails.before || {};
        const after = pendingUpdateDetails.after || {};
        if (pendingUpdateDetails.kind === "birthday_delete" || pendingUpdateDetails.kind === "birthday_update") {
          const person = [before.first_name,before.last_name].filter(Boolean).join(" ");
          const fmt = (v:any) => typeof v === "string" ? v.split("-").reverse().join("/") : "";
          const reply = pendingUpdateDetails.kind === "birthday_delete"
            ? "Vuoi eliminare il compleanno di " + person + " (" + fmt(before.birth_date) + ")? Rispondi \"Confermo\" per eliminarlo."
            : "Vuoi modificare il compleanno di " + person + "?\n\nAttuale: " + fmt(before.birth_date) + ".\nNuovo dato: " + fmt(after.birth_date || before.birth_date) + (after.phone !== before.phone ? " · telefono aggiornato" : "") + (after.first_name !== before.first_name || after.last_name !== before.last_name ? " · nome aggiornato" : "") + ".\n\nRispondi \"Confermo\" per applicare la modifica.";
          return json({reply,action});
        }
        if (pendingUpdateDetails.kind === "calendar_event_delete") {
          const date = typeof before.date === "string" ? before.date.split("-").reverse().join("/") : "";
          const slot = before.start ? " dalle " + before.start + (before.end ? " alle " + before.end : "") : " per tutta la giornata";
          return json({reply:"Vuoi eliminare l'appuntamento \"" + String(before.title || "") + "\" del " + date + slot + "? Rispondi \"Confermo\" per eliminarlo.",action});
        }
        const fmtDate = (v: any) => typeof v === "string" ? v.split("-").reverse().join("/") : "";
        const oldTitle = String(before.title || "appuntamento");
        const newTitle = String(after.title || oldTitle);
        const oldSlot = before.start ? ("dalle " + before.start + (before.end ? " alle " + before.end : "")) : "per tutta la giornata";
        const newSlot = after.start ? ("dalle " + after.start + (after.end ? " alle " + after.end : "")) : "per tutta la giornata";
        const reply = "Ho individuato l'appuntamento \"" + oldTitle + "\".\n\nAttualmente: " + fmtDate(before.date) + " " + oldSlot + ".\nNuova proposta: \"" + newTitle + "\" il " + fmtDate(after.date) + " " + newSlot + ".\n\nVuoi confermare la modifica? Rispondi \"Confermo\" per applicarla.";
        return json({ reply, action });
      }

      conversationContents = [
        ...conversationContents,
        candidate.content,
        { role: "user", parts: responseParts },
      ];
      // Mantiene gli strumenti attivi: la risposta successiva può dover
      // chiamare prepare_calendar_event_update dopo aver letto i risultati.
      result = await callGemini(conversationContents, true);
    }

    if (!completed) {
      const lastParts = result?.candidates?.[0]?.content?.parts || [];
      const stillCallingTools = lastParts.some((part: any) =>
        ["search_calendar_events","create_calendar_event","prepare_calendar_event_update","search_birthdays","create_birthday","prepare_birthday_update","prepare_birthday_delete","prepare_calendar_event_delete"].includes(part?.functionCall?.name)
      );
      if (stillCallingTools) {
        return json({ error: "Non sono riuscita a completare l'operazione sul calendario. Riprova con una richiesta più semplice." }, 502);
      }
    }

    const reply = result?.candidates?.[0]?.content?.parts
      ?.map((part: any) => typeof part.text === "string" ? part.text : "")
      .join("")
      .trim();
    if (!reply) return json({ error: "Genia non ha prodotto una risposta. Riprova." }, 502);
    return json({ reply, ...(action ? { action } : {}) });
  } catch (error) {
    console.error("genia-ai error", error);
    return json({ error: error instanceof Error ? error.message : "Errore interno." }, 500);
  }
});
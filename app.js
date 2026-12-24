/* Giemia AI — codice applicativo principale.
 * Estratto senza modifiche funzionali da index.html per consentire
 * controlli automatici e una futura suddivisione in moduli indipendenti.
 */


const colors=['#5276c7','#2f8b68','#a16bc1','#d28a43','#d36d82','#4d9ca5'];
const today=new Date(); let view=new Date(today.getFullYear(),today.getMonth(),1); let selected=iso(today);
function readLocal(key,fallback){
 try{const raw=localStorage.getItem(key);return raw===null?fallback:JSON.parse(raw)}
 catch(err){console.warn('Giemia: archivio locale non leggibile',key,err);return fallback}
}
let calendars=readLocal('genia_calendars',null)||[{id:'personal',name:'Google Calendar',color:colors[0]},{id:'work',name:'Lavoro',color:colors[1]},{id:'family',name:'Famiglia',color:colors[2]}];
let events=readLocal('genia_events',[]);
let birthdays=readLocal('genia_birthdays',[]);
if(!Array.isArray(birthdays))birthdays=[];
if(!Array.isArray(calendars)||!calendars.length)calendars=[{id:'personal',name:'Google Calendar',color:colors[0]},{id:'work',name:'Lavoro',color:colors[1]},{id:'family',name:'Famiglia',color:colors[2]}];
// Rinomina il calendario personale già esistente senza modificarne ID, eventi o collegamenti Google.
const personalCalendar=calendars.find(c=>c.id==='personal');
if(personalCalendar&&personalCalendar.name==='Personale'){personalCalendar.name='Google Calendar';try{localStorage.setItem('genia_calendars',JSON.stringify(calendars))}catch(err){console.warn('Giemia: impossibile salvare il nome del calendario',err)}}
if(!Array.isArray(events))events=[];
// Calendario dedicato alle festività nazionali, generate per anno e non inviate a Google.
if(!calendars.some(c=>c.id==='holidays'))calendars.push({id:'holidays',name:'Festività',color:'#c58b45'});
if(!calendars.some(c=>c.id==='birthdays'))calendars.push({id:'birthdays',name:'Compleanni',color:'#d36d82',builtIn:true});
let visible=new Set(calendars.map(c=>c.id));
const $=id=>document.getElementById(id);
// Vista corrente (home, calendar, birthdays, ...): serve al tasto Indietro
// Android e all'apertura delle sezioni dalle notifiche. La funzione vera
// per cambiare vista viene registrata più sotto dalla navigazione.
let geniaCurrentView='home';
let geniaShowView=null;
// Impostazioni notifiche per calendario: esistono sempre, anche offline e
// senza account. Prima nascevano solo dopo l'accesso al cloud, quindi
// offline la lista calendari e i promemoria si rompevano.
let calendarNotificationSettings=readLocal('genia_calendar_notification_settings',{});
if(!calendarNotificationSettings||typeof calendarNotificationSettings!=='object'||Array.isArray(calendarNotificationSettings))calendarNotificationSettings={};
// Il pulsante offline viene collegato subito, prima di inizializzare i servizi online.
const SUPABASE_URL='https://imhuiwzyrucesxtdfpdj.supabase.co';
const SUPABASE_KEY='sb_publishable_KWs1lgQsVTlfqXEEYu9xuA_evK10WO7';
let supabaseClient=null;
try{if(window.supabase&&typeof window.supabase.createClient==='function'){const nativeOAuthReturn=new URLSearchParams(window.location.search).get('nativeAuth')==='1';supabaseClient=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY,{auth:{flowType:'pkce',persistSession:true,autoRefreshToken:true,detectSessionInUrl:!nativeOAuthReturn}})}}
catch(err){console.warn('Giemia: accesso cloud non disponibile',err)}
const supabaseAvailable=!!supabaseClient;
window.geniaHandleNativeAuthCallback=async function(code){
 if(!supabaseClient)throw new Error('Servizio di accesso non disponibile.');
 const {data,error}=await supabaseClient.auth.exchangeCodeForSession(code);
 if(error)throw error;
 if(!data.session)throw new Error('Google ha risposto, ma Giemia non ha ricevuto una sessione valida. Riprova l’accesso.');
 showApp(data.session.user);
};
if(window.__geniaPendingAuthCode){
 const code=window.__geniaPendingAuthCode;delete window.__geniaPendingAuthCode;
 window.geniaHandleNativeAuthCallback(code).catch(err=>{console.error('Giemia accesso Google:',err);authMessage(friendlyErrorMessage(err,'Accesso con Google non completato. Riprova tra poco.'));});
}
let currentUser=null;
// Preferenze notifiche: prima si leggono quelle salvate su questo
// dispositivo (funzionano anche offline), poi il cloud può aggiornarle.
const savedNotificationPreferences=readLocal('genia_notification_preferences',null);
let notificationPreferences={event_notifications_enabled:true,birthday_notifications_enabled:true,daily_summary_enabled:false,daily_summary_time:"08:00:00",daily_summary_days:[1,2,3,4,5,6,7],
 ...(savedNotificationPreferences&&typeof savedNotificationPreferences==='object'&&!Array.isArray(savedNotificationPreferences)?savedNotificationPreferences:{})};
 // Evita che le sincronizzazioni iniziali cancellino gli allarmi prima del caricamento delle preferenze cloud.
 let notificationSettingsLoaded=false;
 let notificationSettingsUserId=null;
function authMessage(message){$('authError').textContent=message||''}
// Traduce gli errori tecnici (spesso in inglese) in italiano semplice.
// Il dettaglio tecnico va solo nella console, mai sullo schermo.
function friendlyErrorMessage(err,fallback){
 const raw=String(err?.message||err||'');
 const text=raw.toLocaleLowerCase('en-US');
 if(/invalid login credentials|invalid_credentials|invalid grant/.test(text))return 'Email o password non corretti. Controllali e riprova.';
 if(/email not confirmed|not confirmed|confirm your email/.test(text))return 'Devi prima confermare la tua email: cerca il messaggio con mittente “Supabase Auth” (controlla anche Spam) e apri il link.';
 if(/user already registered|already registered|already exists|email.*already/.test(text))return 'Esiste già un account con questa email. Prova ad accedere invece di crearne uno nuovo.';
 if(/password should be|weak password|password.*at least|password is too/.test(text))return 'La password è troppo corta o troppo semplice: usa almeno 6 caratteri, meglio se con lettere e numeri.';
 if(/invalid email|unable to validate email|email address.*invalid/.test(text))return 'L’indirizzo email non sembra valido. Controllalo e riprova.';
 if(/rate limit|too many requests|over_email_send_rate_limit/.test(text))return 'Hai fatto troppi tentativi in poco tempo. Aspetta qualche minuto e riprova.';
 if(/failed to fetch|networkerror|network request failed|load failed|err_internet|offline/.test(text))return 'Sembra mancare la connessione a internet. Controllala e riprova.';
 if(/token.*expired|otp.*expired|link.*expired|expired.*link/.test(text))return 'Questo link è scaduto. Richiedine uno nuovo e riprova.';
 if(/signups not allowed|signup.*disabled/.test(text))return 'La creazione di nuovi account non è attiva in questo momento. Riprova più tardi.';
 if(/provider.*not enabled|oauth|unsupported provider/.test(text))return 'L’accesso con Google non è riuscito. Riprova tra poco oppure accedi con email e password.';
 // Messaggi già scritti da Giemia in italiano semplice: restano come sono.
 if(/^(Sessione|Permesso|Le notifiche|Il servizio|Il server|Impossibile|La sottoscrizione|Accedi|Per attivare|Non è stato possibile avviare|Google ha risposto|Servizio di accesso|Non ci sono ancora|Il file|Questo backup|Elenco|Rubrica|Preferenze|Preferenza|Il backup)/.test(raw))return raw;
 return fallback||'Qualcosa non ha funzionato. Riprova tra poco.';
}
function saveNotificationSettingsLocally(){
 try{
  localStorage.setItem('genia_notification_preferences',JSON.stringify(notificationPreferences));
  localStorage.setItem('genia_calendar_notification_settings',JSON.stringify(calendarNotificationSettings));
 }catch(err){console.warn('Giemia: impossibile salvare le impostazioni notifiche sul dispositivo',err)}
}
function applyNotificationPreferencesToForm(){
 const setChecked=(id,value)=>{const el=$(id);if(el)el.checked=!!value};
 setChecked('eventNotificationsEnabled',notificationPreferences.event_notifications_enabled!==false);
 setChecked('birthdayNotificationsEnabled',notificationPreferences.birthday_notifications_enabled!==false);
 setChecked('dailySummaryEnabled',!!notificationPreferences.daily_summary_enabled);
 const time=$('dailySummaryTime');if(time)time.value=String(notificationPreferences.daily_summary_time||'08:00').slice(0,5);
 const days=(Array.isArray(notificationPreferences.daily_summary_days)?notificationPreferences.daily_summary_days:[1,2,3,4,5,6,7]).map(Number);
 document.querySelectorAll('[data-summary-day]').forEach(x=>x.checked=days.includes(Number(x.dataset.summaryDay)));
}
let cloudSyncBusy=false, cloudSyncPending=false, cloudSyncPendingEventIds=new Set(), cloudUserId=null;
function localDateTime(date,time){
 const parts=String(date||'').split('-').map(Number);
 const hm=String(time||'00:00').split(':').map(Number);
 return new Date(parts[0],(parts[1]||1)-1,parts[2]||1,hm[0]||0,hm[1]||0).toISOString();
}
function cloudLocalDate(isoValue){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(isoValue));
 const v=Object.fromEntries(parts.map(p=>[p.type,p.value]));
 return {date:v.year+'-'+v.month+'-'+v.day,time:v.hour+':'+v.minute};
}
async function fetchAllCloudEvents(columns='*',orderBy='starts_at'){
 const rows=[];const pageSize=1000;
 for(let from=0;;from+=pageSize){
  let query=supabaseClient.from('events').select(columns);
  if(orderBy)query=query.order(orderBy);
  const {data,error}=await query.range(from,from+pageSize-1);
  if(error)throw error;
  rows.push(...(data||[]));
  if(!data||data.length<pageSize)break;
 }
 return rows;
}
function dedupeLocalEvents(list,preferredCloudIds=new Set()){
 const unique=new Map();
 for(const ev of list){
  // Le copie dello stesso impegno possono avere ID cloud diversi o metadati
  // locali non identici: la chiave visibile usa calendario, titolo, giorno e ora.
  const key=JSON.stringify([
   String(ev.calendarId||''),String(ev.title||'').trim().toLocaleLowerCase('it-IT'),
   String(ev.date||''),ev.allDay?'all-day':String(ev.time||''),
   !!ev.allDay
  ]);
  const old=unique.get(key);
  if(!old){unique.set(key,ev);continue;}
  const oldPreferred=old.cloudId&&preferredCloudIds.has(old.cloudId);
  const newPreferred=ev.cloudId&&preferredCloudIds.has(ev.cloudId);
  // Conserva una sola copia e privilegia quella collegata a un record cloud.
  if(newPreferred&&!oldPreferred){unique.set(key,ev);continue;}
  if(!old.cloudId&&ev.cloudId)old.cloudId=ev.cloudId;
  if((!old.notes||old.notes==='')&&ev.notes)old.notes=ev.notes;
  if((!old.durationMinutes||old.durationMinutes===60)&&ev.durationMinutes)old.durationMinutes=ev.durationMinutes;
  if(!old.endDate&&ev.endDate)old.endDate=ev.endDate;
 }
 return Array.from(unique.values());
}
// Pulisce subito l'archivio locale prima del primo render e prima della sincronizzazione.
events=dedupeLocalEvents(events);
try{localStorage.setItem('genia_events',JSON.stringify(events));}catch(err){console.warn('Giemia: impossibile salvare la pulizia locale',err)}
async function pullCloudEvents(){
 const allEvents=await fetchAllCloudEvents('*','starts_at');
 const allowedIds=new Set(calendars.map(c=>c.cloudId).filter(Boolean));
 const remoteEvents=(allEvents||[]).filter(x=>allowedIds.has(x.calendar_id));
 const remoteIds=new Set(remoteEvents.map(x=>x.id));
 events=events.filter(e=>!e.cloudId||!allowedIds.has(calendars.find(c=>c.id===e.calendarId)?.cloudId)||remoteIds.has(e.cloudId));
 for(const ev of remoteEvents){
  const c=calendars.find(x=>x.cloudId===ev.calendar_id);
  if(!c)continue;
  const dt=cloudLocalDate(ev.starts_at);
  const existing=events.find(x=>x.cloudId===ev.id);
  const duration=ev.ends_at?Math.max(5,Math.round((new Date(ev.ends_at)-new Date(ev.starts_at))/60000)):60;
  const item={id:ev.id,cloudId:ev.id,title:ev.title,date:dt.date,time:ev.all_day?'':dt.time,durationMinutes:duration,allDay:!!ev.all_day,endDate:ev.ends_at?cloudLocalDate(ev.ends_at).date:null,calendarId:c.id,notes:ev.description||'',reminderOffsets:Array.isArray(ev.reminder_offsets)?ev.reminder_offsets:[]};
  if(existing)Object.assign(existing,item);else events.push(item);
 }
 events=dedupeLocalEvents(events,remoteIds);
 localStorage.setItem('genia_events',JSON.stringify(events));
 syncNativeReminders();
 render();
}
let googleSyncBusy=false;
const googleSyncLockOwner=(crypto.randomUUID?crypto.randomUUID():String(Date.now())+'-'+Math.random());
async function syncGoogleCalendar(showResult=false){
 if(!currentUser||!supabaseClient||googleSyncBusy)return;
 googleSyncBusy=true;
 const btn=$('googleSyncBtn');
 if(btn){btn.disabled=true;btn.textContent='Sincronizzazione…';}
 const runSync=async()=>{
  try{
   $('googleCalendarNotice').textContent='Sincronizzazione Google in corso…';
   const {data:{session},error:sessionError}=await supabaseClient.auth.getSession();
   if(sessionError||!session?.access_token)throw new Error('Sessione Giemia non valida. Accedi nuovamente.');
   // La sincronizzazione non deve mai cancellare eventi Google in automatico.
   const response=await fetch(SUPABASE_URL+'/functions/v1/google-calendar-sync',{
    method:'POST',
    headers:{'Content-Type':'application/json','Authorization':'Bearer '+session.access_token,'apikey':SUPABASE_KEY},
    body:JSON.stringify({})
   });
   const result=await response.json().catch(()=>({}));
   if(response.status===409){
    const busy=String(result.error||'').toLocaleLowerCase('it-IT').includes('già in corso');
    $('googleCalendarNotice').textContent=busy?'Sincronizzazione Google già in corso. Attendi qualche minuto.':'Google non è collegato. Premi “Collega Google Calendar”.';
    if(showResult&&busy)alert('La sincronizzazione è già in corso. Non avvio un secondo invio.');
    return;
   }
   if(!response.ok||!result.ok)throw new Error(result.error||'Sincronizzazione Google non riuscita.');
   await pullCloudEvents();
   let removedShiftCopies=0;
   try{
    removedShiftCopies=await cleanupGoogleDuplicatesAutomatically(session.access_token);
   }catch(cleanupError){
    console.warn('Giemia: pulizia duplicati turni Google',cleanupError);
    $('googleCalendarNotice').textContent='Sincronizzazione completata. La pulizia dei duplicati dei turni verrà riprovata alla prossima apertura.';
   }
   const stamp=new Date().toLocaleTimeString('it-IT',{hour:'2-digit',minute:'2-digit'});
   if(removedShiftCopies>0)$('googleCalendarNotice').textContent='Sincronizzato alle '+stamp+'. Eliminate '+removedShiftCopies+' copie duplicate dei turni di lavoro.';
   else if(!String($('googleCalendarNotice').textContent||'').includes('Pulizia duplicati turni da completare'))$('googleCalendarNotice').textContent='Sincronizzato alle '+stamp+'. Importati: '+result.imported+' · Inviati a Google: '+result.uploaded+' · Aggiornati: '+(Number(result.updated_from_google||0)+Number(result.updated_in_google||0))+'.';
   $('accountStatus').textContent=currentUser.email+' · Google sincronizzato';
   if(showResult)alert('Sincronizzazione completata. Nuovi da Google: '+result.imported+'. Inviati a Google: '+result.uploaded+'. Modifiche aggiornate: '+(Number(result.updated_from_google||0)+Number(result.updated_in_google||0))+'.');
  }catch(err){
   console.error('Giemia Google sync:',err);
   $('googleCalendarNotice').textContent='Sincronizzazione Google non riuscita. Controlla la connessione e riprova tra poco.';
   if(showResult)alert(friendlyErrorMessage(err,'Sincronizzazione Google non riuscita. Riprova tra poco.'));
  }
 };
 const lockName='genia-google-sync-'+currentUser.id;
 try{
  if(navigator.locks&&navigator.locks.request){
   await navigator.locks.request(lockName,{mode:'exclusive',ifAvailable:true},async lock=>{
    if(!lock){
     $('googleCalendarNotice').textContent='Sincronizzazione già avviata da un’altra finestra di Giemia.';
     if(showResult)alert('Giemia sta già sincronizzando da un’altra finestra o dall’app installata. Attendi il completamento.');
     return;
    }
    await runSync();
   });
  }else{
   const storageKey='genia-google-sync-lock-'+currentUser.id;
   const now=Date.now();
   let existing=null;
   try{existing=JSON.parse(localStorage.getItem(storageKey)||'null')}catch(_){}
   if(existing&&existing.expires>now&&existing.owner!==googleSyncLockOwner){
    $('googleCalendarNotice').textContent='Sincronizzazione già avviata da un’altra finestra di Giemia.';
    if(showResult)alert('Giemia sta già sincronizzando da un’altra finestra o dall’app installata. Attendi il completamento.');
    return;
   }
   const writeLease=()=>localStorage.setItem(storageKey,JSON.stringify({owner:googleSyncLockOwner,expires:Date.now()+9*60*1000}));
   writeLease();
   const confirmed=JSON.parse(localStorage.getItem(storageKey)||'null');
   if(confirmed?.owner!==googleSyncLockOwner){
    $('googleCalendarNotice').textContent='Sincronizzazione già avviata da un’altra finestra di Giemia.';
    return;
   }
   const heartbeat=setInterval(()=>{
    try{
     const lease=JSON.parse(localStorage.getItem(storageKey)||'null');
     if(lease?.owner===googleSyncLockOwner)writeLease();
    }catch(_){}
   },60000);
   try{await runSync();}
   finally{
    clearInterval(heartbeat);
    try{
     const lease=JSON.parse(localStorage.getItem(storageKey)||'null');
     if(lease?.owner===googleSyncLockOwner)localStorage.removeItem(storageKey);
    }catch(_){}
   }
  }
 }catch(err){
  console.error('Giemia lock sincronizzazione:',err);
  $('googleCalendarNotice').textContent='Sincronizzazione Google non riuscita. Riprova tra poco.';
 }finally{
  googleSyncBusy=false;
  if(btn){btn.disabled=false;btn.textContent='Sincronizza ora';}
 }
}
// Aggiorna anche gli eventi creati su Google mentre Giemia è aperta.
let googleAutoSyncTimer=null;
function startGoogleAutoSync(){
 if(googleAutoSyncTimer!==null)return;
 googleAutoSyncTimer=setInterval(()=>{if(currentUser&&!document.hidden)syncGoogleCalendar(false)},15*60*1000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&currentUser)syncGoogleCalendar(false)});
}
startGoogleAutoSync();
async function cleanupGoogleDuplicatesAutomatically(accessToken){
 const cleanupKey='genia-google-cleanup-v5-'+currentUser.id;
 try{if(localStorage.getItem(cleanupKey)==='done')return 0;}catch(_){}
 let remaining=1,totalDeleted=0,lockRetries=0;
 while(remaining>0){
  const response=await fetch(SUPABASE_URL+'/functions/v1/google-calendar-cleanup',{
   method:'POST',
   headers:{'Content-Type':'application/json','Authorization':'Bearer '+accessToken,'apikey':SUPABASE_KEY},
   body:JSON.stringify({batch_size:1200})
  });
  const result=await response.json().catch(()=>({}));
  if(response.status===409){
   lockRetries++;
   if(lockRetries>24)throw new Error('Un’altra sincronizzazione sta usando Google Calendar. Riprova tra qualche minuto.');
   $('googleCalendarNotice').textContent='Sto completando in automatico il controllo dei duplicati Google…';
   await new Promise(resolve=>setTimeout(resolve,5000));
   continue;
  }
  if(!response.ok||!result.ok)throw new Error(result.error||'Controllo automatico dei duplicati non riuscito.');
  lockRetries=0;
  totalDeleted+=Number(result.deleted||0);
  remaining=Number(result.remaining||0);
  if(totalDeleted||remaining){
   $('googleCalendarNotice').textContent='Pulizia automatica Google: eliminate '+totalDeleted+' copie duplicate. Controllo residui: '+remaining+'.';
  }
  if(Number(result.failed||0)>0)throw new Error('Google non ha consentito di eliminare '+result.failed+' copie duplicate.');
  if(remaining>0&&Number(result.deleted||0)===0)throw new Error('La pulizia automatica non sta avanzando. Riproverò alla prossima sincronizzazione.');
 }
 try{localStorage.setItem(cleanupKey,'done');}catch(_){}
 return totalDeleted;
}
async function syncLocalToCloud(eventIds=null){
 if(!currentUser)return;
 const targeted=Array.isArray(eventIds);
 const targetIds=targeted?new Set(eventIds.map(String)):null;
 if(cloudSyncBusy){if(targeted){for(const id of targetIds)cloudSyncPendingEventIds.add(id);}else cloudSyncPending=true;return;}
 cloudSyncBusy=true;
 let rerun=false;
 try{
  const {data:remoteCals,error:calErr}=await supabaseClient.from('calendars').select('*');
  if(calErr)throw calErr;
  for(const remote of (remoteCals||[])){
   if(!calendars.some(c=>c.cloudId===remote.id||c.name.toLocaleLowerCase('it-IT')===remote.name.toLocaleLowerCase('it-IT'))){
    calendars.push({id:remote.id,cloudId:remote.id,name:remote.name,color:remote.color||colors[calendars.length%colors.length]});
   }
  }
  const remoteByName=new Map((remoteCals||[]).map(c=>[c.name.toLocaleLowerCase('it-IT'),c]));
  for(const c of calendars){
   if(c.id==='birthdays')continue;
   let remote=c.cloudId?(remoteCals||[]).find(x=>x.id===c.cloudId):null;
   if(!remote)remote=remoteByName.get(c.name.toLocaleLowerCase('it-IT'));
   if(!remote){
    const {data,error}=await supabaseClient.from('calendars').insert({name:c.name,owner_id:currentUser.id,color:c.color,is_personal:c.id==='personal',description:null}).select().single();
    if(error)throw error; remote=data; remoteByName.set(c.name.toLocaleLowerCase('it-IT'),remote);
   }else if(remote.name!==c.name||remote.color!==c.color){
    const {data,error}=await supabaseClient.from('calendars').update({name:c.name,color:c.color}).eq('id',remote.id).select().single();
    if(error)throw error; remote=data;
   }
   c.cloudId=remote.id;
  }
  // Anche gli invii mirati leggono tutti gli eventi cloud: se l'ID locale
  // non è ancora collegato (o è andato perso), il confronto per impronta
  // recupera l'evento esistente invece di inserirne una seconda copia.
  const cloudRows=await fetchAllCloudEvents('id,calendar_id,title,starts_at,ends_at,reminder_offsets');
  const remoteById=new Map((cloudRows||[]).map(x=>[x.id,x]));
  const fingerprint=(calendarId,title,start,end)=>[calendarId,title||'',start||'',end||''].join('|');
  const remoteByFingerprint=new Map();
  for(const x of (cloudRows||[])){
   const key=fingerprint(x.calendar_id,x.title,x.starts_at,x.ends_at);
   if(!remoteByFingerprint.has(key))remoteByFingerprint.set(key,x);
  }
  const eventsToSync=targeted?events.filter(e=>targetIds.has(String(e.id))):events;
  for(const e of eventsToSync){
   const c=calendars.find(x=>x.id===e.calendarId);
   if(!c?.cloudId)continue;
   const start=localDateTime(e.date,e.allDay?'00:00':e.time);
   const duration=Math.max(5,Math.min(1440,Number(e.durationMinutes)||60));
   let end;
   if(e.allDay){
    const next=new Date((e.endDate||e.date)+'T12:00:00');
    if(!e.endDate)next.setDate(next.getDate()+1);
    const endDate=[next.getFullYear(),String(next.getMonth()+1).padStart(2,'0'),String(next.getDate()).padStart(2,'0')].join('-');
    end=localDateTime(endDate,'00:00');
   }else end=new Date(new Date(start).getTime()+duration*60000).toISOString();
   const reminderOffsets=Array.isArray(e.reminderOffsets)?[...new Set(e.reminderOffsets.map(Number).filter(x=>Number.isInteger(x)&&x>=0&&x<=40320))]:[];
   const row={calendar_id:c.cloudId,created_by:currentUser.id,title:e.title,description:e.notes||null,starts_at:start,ends_at:end,timezone:'Europe/Rome',all_day:!!e.allDay,reminder_offsets:reminderOffsets};
   let existing=e.cloudId?remoteById.get(e.cloudId):null;
   if(e.cloudId&&!existing)e.cloudId=null;
   if(!e.cloudId){
    existing=remoteByFingerprint.get(fingerprint(c.cloudId,e.title,start,end));
    if(existing)e.cloudId=existing.id;
   }
   const oldReminderSignature=existing?JSON.stringify([existing.starts_at,existing.reminder_offsets||[]]):'';
   let result;
   if(e.cloudId&&existing){
    result=await supabaseClient.from('events').update(row).eq('id',e.cloudId).select().single();
   }else if(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(e.id||''))){
    // The local UUID is also the cloud primary key: retries or two open tabs
    // cannot insert a second cloud row for the same Giemia event.
    row.id=String(e.id);
    result=await supabaseClient.from('events').upsert(row,{onConflict:'id'}).select().single();
   }else{
    result=await supabaseClient.from('events').insert(row).select().single();
   }
   if(result.error)throw result.error;
   e.cloudId=result.data.id;
   const newReminderSignature=JSON.stringify([start,reminderOffsets]);
   if(oldReminderSignature!==newReminderSignature){
    const {error:deleteReminderError}=await supabaseClient.from('reminders').delete().eq('event_id',e.cloudId).is('delivered_at',null);
    if(deleteReminderError)throw deleteReminderError;
    const reminderRows=reminderOffsets.map(offset=>({event_id:e.cloudId,user_id:currentUser.id,remind_at:new Date(new Date(start).getTime()-offset*60000).toISOString()}));
    if(reminderRows.length){
     const {error:insertReminderError}=await supabaseClient.from('reminders').upsert(reminderRows,{onConflict:'event_id,user_id,remind_at',ignoreDuplicates:true});
     if(insertReminderError)throw insertReminderError;
    }
   }
   remoteById.set(result.data.id,result.data);
   remoteByFingerprint.set(fingerprint(c.cloudId,e.title,start,end),result.data);
   // Salva subito il collegamento cloud: se la fase promemoria fallisce, il retry aggiorna
   // lo stesso impegno invece di crearne un duplicato.
   localStorage.setItem('genia_events',JSON.stringify(events));
  }
  localStorage.setItem('genia_calendars',JSON.stringify(calendars));
  localStorage.setItem('genia_events',JSON.stringify(events));
  if(!targeted)await pullCloudEvents();
  $('accountStatus').textContent=currentUser.email+' · sincronizzato';
 }catch(err){
  try{localStorage.setItem('genia_events',JSON.stringify(events));}catch(storageError){console.warn('Giemia: impossibile salvare i collegamenti cloud',storageError);}
  $('accountStatus').textContent=currentUser.email+' · errore sincronizzazione';
  console.error('Giemia cloud sync:',err);
 }finally{
  cloudSyncBusy=false;
  if(cloudSyncPending && currentUser){cloudSyncPending=false;rerun=true;}
 }
 const queuedEventIds=Array.from(cloudSyncPendingEventIds);cloudSyncPendingEventIds.clear();
 if(queuedEventIds.length&&currentUser){await syncLocalToCloud(queuedEventIds);return;}
 if(rerun&&currentUser){await syncLocalToCloud();return;}
 // Dopo aver salvato anche un singolo evento nel cloud, avvia subito Google.
 if(currentUser)await syncGoogleCalendar(false);
}
async function bootstrapCloud(user){
 if(!user || cloudUserId===user.id)return;
 const {error}=await supabaseClient.from('profiles').upsert({id:user.id,display_name:user.email},{onConflict:'id'});
 if(error){$('accountStatus').textContent=user.email+' · errore profilo';console.error('Giemia profile:',error);return;}
 cloudUserId=user.id;
 await syncLocalToCloud();
 openNotificationEventFromUrl();
 await loadCloudBirthdays();
  await loadNotificationSettings();
}
function showApp(user){
 const nextUserId=user?.id||null;
 if(notificationSettingsUserId!==nextUserId){notificationSettingsLoaded=!nextUserId;notificationSettingsUserId=nextUserId;}
 currentUser=user||null;
 loadGeniaAIHistory();
 birthdays=readLocal(currentUser?'genia_birthdays_'+currentUser.id:'genia_birthdays',[]);
 if(!Array.isArray(birthdays))birthdays=[];
 if(currentUser)bootstrapCloud(currentUser);
 $('authScreen').hidden=true;
 $('appMain').hidden=false;
 $('accountStatus').textContent=user?user.email:'Modalità offline';
 $('logoutBtn').hidden=!user;
 try{applyNotificationPreferencesToForm();render();syncNativeReminders();$('eventDate').value=selected;if(typeof refreshPushStatus==='function')refreshPushStatus();if(!currentUser)openNotificationEventFromUrl()}catch(err){console.error('Giemia: apertura calendario',err)}
}
async function handleAuth(mode){
 authMessage('');
 if(!supabaseClient){authMessage('Il servizio di accesso non è disponibile in questo momento. Puoi comunque usare Giemia con “Continua in modalità offline”.');return;}
 const email=$('authEmail').value.trim(), password=$('authPassword').value;
 if(!email||!password){authMessage('Inserisci email e password.');return}
 if(password.length<6){authMessage('La password deve contenere almeno 6 caratteri.');return}
 $('loginBtn').disabled=$('signupBtn').disabled=true;
 try{
  const result=mode==='signup'
   ? await supabaseClient.auth.signUp({email,password,options:{emailRedirectTo:'https://gabrielgiane.github.io/genia-calendar/'}})
   : await supabaseClient.auth.signInWithPassword({email,password});
  if(result.error)throw result.error;
  if(mode==='signup'&&!result.data.session){
   authMessage('Account creato. Cerca nella posta un messaggio con mittente “Supabase Auth”, aprilo e conferma l’indirizzo per attivare Giemia. Controlla anche Spam o Posta indesiderata.');
   return;
  }
  if(result.data.user){
   await supabaseClient.from('profiles').upsert({id:result.data.user.id,display_name:result.data.user.email},{onConflict:'id'});
   showApp(result.data.user);
  }
 }catch(err){console.error('Giemia accesso:',err);authMessage(friendlyErrorMessage(err,'Non è stato possibile completare l’accesso. Riprova tra poco.'))}
 finally{$('loginBtn').disabled=$('signupBtn').disabled=false}
}
$('togglePassword').addEventListener('click',()=>{
   const field=$('authPassword'),show=field.type==='password';
   field.type=show?'text':'password';
   $('togglePassword').textContent=show?'Nascondi':'Mostra';
   $('togglePassword').setAttribute('aria-label',show?'Nascondi password':'Mostra password');
   $('togglePassword').setAttribute('aria-pressed',String(show));
   field.focus();
 });
 $('loginBtn').addEventListener('click',()=>handleAuth('login'));
$('googleLoginBtn').addEventListener('click',async()=>{
 if(!supabaseClient){authMessage('Il servizio di accesso non è disponibile. Riprova più tardi.');return;}
 const btn=$('googleLoginBtn');
 btn.disabled=true;btn.textContent='Apertura Google…';authMessage('');
 try{
  const nativeApp=!!window.GeniaNative;
  const {data,error}=await supabaseClient.auth.signInWithOAuth({
   provider:'google',
   options:{
    redirectTo:nativeApp?'https://gabrielgiane.github.io/genia-calendar/?nativeAuth=1':'https://gabrielgiane.github.io/genia-calendar/',
    ...(nativeApp?{skipBrowserRedirect:true}:{})
   }
  });
  if(error)throw error;
  if(nativeApp){
   if(!data?.url)throw new Error('Non è stato possibile avviare l’accesso Google.');
   window.GeniaNative.openAuthUrl(data.url);
  }
 }catch(err){
  console.error('Giemia accesso Google:',err);
  authMessage(friendlyErrorMessage(err,'Accesso con Google non riuscito. Riprova tra poco.'));
  btn.disabled=false;btn.textContent='Accedi con Google';
 }
});
$('signupBtn').addEventListener('click',()=>handleAuth('signup'));
$('offlineBtn').addEventListener('click',()=>showApp(null));
$('googleConnectBtn').addEventListener('click',async()=>{
 if(!currentUser || !supabaseClient){alert('Accedi prima a Giemia con il tuo account.');return;}
 const btn=$('googleConnectBtn');
 btn.disabled=true;btn.textContent='Connessione in corso…';
 try{
  const {data:{session},error:sessionError}=await supabaseClient.auth.getSession();
  if(sessionError||!session?.access_token)throw new Error('Sessione Giemia non valida. Esci e accedi di nuovo.');
  const response=await fetch(SUPABASE_URL+'/functions/v1/google-calendar-oauth',{
   method:'POST',
   headers:{'Content-Type':'application/json','Authorization':'Bearer '+session.access_token,'apikey':SUPABASE_KEY},
   body:JSON.stringify({})
  });
  const result=await response.json();
  if(!response.ok||!result.url)throw new Error(result.error||'Non è stato possibile avviare il collegamento Google.');
  if(window.GeniaNative)window.GeniaNative.openExternal(result.url);else window.location.href=result.url;
 }catch(err){
  console.error('Giemia collegamento Google:',err);
  alert(friendlyErrorMessage(err,'Collegamento a Google Calendar non riuscito. Riprova tra poco.'));
  btn.disabled=false;btn.textContent='Collega Google Calendar';
 }
});
function showWorkShiftForm(){
 const form=$('workShiftForm');if(!form)return;
 form.hidden=false;
 const todayIso=iso(new Date());
 if(!$('workShiftStartDate').value)$('workShiftStartDate').value=todayIso;
 if(!$('workShiftEndDate').value)$('workShiftEndDate').value=todayIso;
 const calendarSelect=$('workShiftCalendar'),previousCalendar=calendarSelect.value;
 calendarSelect.innerHTML=calendars.filter(c=>!['holidays','birthdays'].includes(c.id)).map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');
 if(previousCalendar&&[...calendarSelect.options].some(o=>o.value===previousCalendar))calendarSelect.value=previousCalendar;
}
$('openWorkShiftForm').addEventListener('click',()=>{
 const form=$('workShiftForm');
 if(form.hidden)showWorkShiftForm();else form.hidden=true;
});
// Pulsante grande nella schermata Turni: apre il menu sul modulo turni.
// Chiudendo il menu (×, sfondo o tasto Indietro) si torna ai Turni.
$('addWorkShiftsBtn')?.addEventListener('click',()=>{
 $('sideDrawer').classList.add('open');
 $('drawerBackdrop').classList.add('open');
 $('menuBtn').setAttribute('aria-expanded','true');
 showWorkShiftForm();
 requestAnimationFrame(()=>$('workShiftForm').scrollIntoView({behavior:'smooth',block:'start'}));
});
$('cancelWorkShiftForm').addEventListener('click',()=>{$('workShiftForm').hidden=true;$('workShiftStatus').textContent='';});
$('workShiftRest').addEventListener('change',()=>{$('workShiftHours').hidden=$('workShiftRest').checked;});
$('workShiftForm').addEventListener('submit',e=>{
 e.preventDefault();
 const title=$('workShiftTitle').value.trim(),from=$('workShiftStartDate').value,to=$('workShiftEndDate').value;
 const days=[...document.querySelectorAll('[data-work-day]:checked')].map(x=>Number(x.dataset.workDay));
 const rest=$('workShiftRest').checked,calendarId=$('workShiftCalendar').value;
 if(!title||!from||!to||to<from||!days.length||!calendarId){$('workShiftStatus').textContent='Controlla nome, periodo, calendario e giorni selezionati.';return;}
 const startTime=$('workShiftFrom').value,endTime=$('workShiftTo').value;
 if(!rest&&(!startTime||!endTime||startTime===endTime)){$('workShiftStatus').textContent='Inserisci un orario di entrata e uno di uscita diversi.';return;}
 const start=new Date(from+'T12:00:00'),end=new Date(to+'T12:00:00');
 const count=Math.round((end-start)/86400000)+1;
 if(count>366){$('workShiftStatus').textContent='Puoi aggiungere al massimo un anno alla volta.';return;}
 const added=[],existing=new Set(events.map(x=>[x.date,x.title,x.time||'',x.calendarId].join('|')));
 for(let i=0;i<count;i++){
  const d=new Date(start);d.setDate(d.getDate()+i);if(!days.includes(d.getDay()))continue;
  const date=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  const eventTitle=rest?'Riposo':title,time=rest?'':startTime;
  const key=[date,eventTitle,time,calendarId].join('|');if(existing.has(key))continue;
  const duration=rest?1440:(()=>{const a=Number(startTime.slice(0,2))*60+Number(startTime.slice(3,5)),b=Number(endTime.slice(0,2))*60+Number(endTime.slice(3,5));return (b-a+1440)%1440;})();
  const item={id:(crypto.randomUUID&&crypto.randomUUID())||String(Date.now()+i),cloudId:null,title:eventTitle,date,time,durationMinutes:duration,allDay:rest,endDate:null,calendarId,notes:'Turno aggiunto tramite selezione turni',reminderOffsets:rest?[]:[60]};
  events.push(item);added.push(item);existing.add(key);
 }
 if(!added.length){$('workShiftStatus').textContent='Non ho trovato nuovi giorni da aggiungere: potrebbero essere già presenti.';return;}
 const ids=added.map(x=>x.id);save(ids);selected=added[0].date;view=new Date(selected+'T12:00:00');view.setDate(1);render();
 $('workShiftStatus').textContent=added.length+' elementi aggiunti al calendario. '+(currentUser?'Sincronizzazione cloud avviata.':'Accedi per sincronizzarli nel cloud.');
 alert(added.length+' turni/riposi aggiunti al calendario.');
 $('workShiftForm').hidden=true;
 // Torna alla schermata Turni, così si vede subito il risultato.
 if(typeof closeDrawer==='function')closeDrawer();
 if(geniaShowView)geniaShowView('workshifts');
});
$('googleSyncBtn').addEventListener('click',()=>syncGoogleCalendar(true));
$('logoutBtn').addEventListener('click',async()=>{
 if(supabaseClient) await supabaseClient.auth.signOut();
 currentUser=null;cloudUserId=null;cloudSyncPending=false;birthdays=readLocal('genia_birthdays',[]);$('appMain').hidden=true;$('authScreen').hidden=false;
 $('accountStatus').textContent='Accesso non effettuato';$('logoutBtn').hidden=true;
});
const googleOAuthParams=new URLSearchParams(window.location.search);
if(googleOAuthParams.get('google_calendar')==='connected'){
 $('googleCalendarNotice').textContent='Account Google autorizzato. Avvio della prima sincronizzazione…';
 history.replaceState({},document.title,window.location.pathname);
}else if(googleOAuthParams.get('google_calendar')==='error'){
 console.error('Giemia collegamento Google:',googleOAuthParams.get('message')||'');
 alert('Collegamento Google non completato. Riprova tra poco.');
 history.replaceState({},document.title,window.location.pathname);
}
if(supabaseClient){
 const forceLogin=new URLSearchParams(window.location.search).get('force_login')==='1';
 if(forceLogin){
  // Accesso esplicito: chiude la sessione salvata senza toccare calendari o appuntamenti.
  supabaseClient.auth.signOut().finally(()=>{
   $('appMain').hidden=true;
   $('authScreen').hidden=false;
   history.replaceState({},document.title,window.location.pathname);
  });
 }else{
  supabaseClient.auth.getSession().then(({data})=>{
   if(data.session)showApp(data.session.user);
   else {$('appMain').hidden=true;$('authScreen').hidden=false}
  }).catch(err=>{console.error('Giemia sessione:',err);$('appMain').hidden=true;$('authScreen').hidden=false});
 }
 supabaseClient.auth.onAuthStateChange((_event,session)=>{
  if(session)showApp(session.user);
 });
}else{
 $('appMain').hidden=true;
 $('authScreen').hidden=false;
}


function iso(d){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}
function normalizeWhatsAppPhone(value){
 let digits=String(value||'').replace(/[^0-9]/g,'');
 if(digits.startsWith('00'))digits=digits.slice(2);
 // Numero italiano salvato senza prefisso internazionale (es. 333 1234567):
 // wa.me richiede il prefisso del Paese, quindi aggiungi 39.
 if(/^3\d{8,9}$/.test(digits))digits='39'+digits;
 return digits.length>=8&&digits.length<=15?digits:'';
}
function birthdayWhatsAppMessage(b){
 return String(b?.whatsapp_message||('Tanti auguri '+(b?.first_name||'')+'! Ti auguro una splendida giornata 🎂')).trim();
}
function birthdayWhatsAppUrl(b){
 const phone=normalizeWhatsAppPhone(b?.phone);
 return phone?'https://wa.me/'+phone+'?text='+encodeURIComponent(birthdayWhatsAppMessage(b)):'';
}
function syncNativeReminders(){
 if(currentUser&&!notificationSettingsLoaded)return;
 if(!window.GeniaNative||typeof window.GeniaNative.syncLocalReminders!=='function')return;
 const eventAlertsEnabled=notificationPreferences.event_notifications_enabled!==false;
 const nativeEvents=events.map(e=>{
  const calendar=calendars.find(c=>c.id===e.calendarId);
  const key=calendar?.cloudId||calendar?.id||e.calendarId;
  const calendarAlerts=calendarNotificationSettings[key]!==undefined?calendarNotificationSettings[key]:calendarNotificationSettings[e.calendarId];
  if(calendarAlerts===false)return null;
  // Per gli eventi "Tutto il giorno" il riferimento è le 09:00 del giorno
  // dell'evento: "1 giorno prima" avvisa alle 09:00 del giorno precedente,
  // "1 ora prima" alle 08:00 dello stesso giorno. Il lato nativo calcola
  // l'avviso come startsAt meno l'anticipo scelto.
  const startsAt=new Date(e.date+'T'+(e.allDay?'09:00':(e.time||'00:00'))+':00').getTime();
  if(!Number.isFinite(startsAt))return null;
  const offsets=eventAlertsEnabled&&Array.isArray(e.reminderOffsets)?e.reminderOffsets.map(Number).filter(n=>Number.isInteger(n)&&n>=0&&n<=40320):[];
  return {id:String(e.cloudId||e.id),title:String(e.title||'Appuntamento'),startsAt,allDay:!!e.allDay,offsets};
 }).filter(Boolean);
 const birthdaysEnabled=notificationPreferences.birthday_notifications_enabled!==false&&calendarNotificationSettings.birthdays!==false;
 const nativeBirthdays=birthdaysEnabled?birthdays.filter(b=>b.birth_date).map(b=>({
  id:String(b.cloudId||b.id),name:[b.first_name,b.last_name].filter(Boolean).join(' '),birthDate:String(b.birth_date).slice(0,10),
  phone:normalizeWhatsAppPhone(b.phone),message:birthdayWhatsAppMessage(b)
 })): [];
 const summary={enabled:!!notificationPreferences.daily_summary_enabled,time:String(notificationPreferences.daily_summary_time||'08:00').slice(0,5),days:Array.isArray(notificationPreferences.daily_summary_days)?notificationPreferences.daily_summary_days.map(Number):[1,2,3,4,5,6,7]};
 let nativeDeadlines=[];
 try{
  const stored=JSON.parse(localStorage.getItem('giemia_deadlines_v1')||'[]');
  if(Array.isArray(stored))nativeDeadlines=stored.filter(d=>d&&!d.completed&&d.id&&d.title&&/^\d{4}-\d{2}-\d{2}$/.test(d.dueDate||'')).map(d=>({
   id:String(d.id),title:String(d.title),
   dueAt:new Date(d.dueDate+'T'+(d.dueTime||'09:00')+':00').getTime(),
   reminderDays:({'1d':1,'3d':3,'7d':7,'14d':14})[d.reminder]||0
  })).filter(d=>Number.isFinite(d.dueAt));
 }catch(err){nativeDeadlines=[];}
 let nativeMessages=[];
 try{
  const storedMessages=JSON.parse(localStorage.getItem('giemia_scheduled_messages_v1')||'[]');
  if(Array.isArray(storedMessages))nativeMessages=storedMessages.filter(m=>m&&m.active!==false&&m.id&&m.name&&m.message&&/^\d{4}-\d{2}-\d{2}$/.test(m.date||'')&&/^\d{2}:\d{2}$/.test(m.time||'')).map(m=>({
   id:String(m.id),name:String(m.name),phone:normalizeWhatsAppPhone(m.phone),
   message:scheduledMessageResolvedText(m),date:String(m.date),time:String(m.time),
   repeat:['daily','weekly','monthly','yearly'].includes(m.repeat)?m.repeat:'none'
  }));
 }catch(err){nativeMessages=[];}
 try{window.GeniaNative.syncLocalReminders(JSON.stringify({events:nativeEvents,birthdays:nativeBirthdays,deadlines:nativeDeadlines,messages:nativeMessages,summary}));}
 catch(err){console.warn('Giemia: sincronizzazione promemoria Android',err);}
}
function save(eventIds=null){
 events=dedupeLocalEvents(events);
 try{
  localStorage.setItem('genia_calendars',JSON.stringify(calendars));
  localStorage.setItem('genia_events',JSON.stringify(events));
  syncNativeReminders();
 }catch(err){console.error('Giemia: salvataggio locale non disponibile',err);alert('Il browser non permette di salvare i dati su questo dispositivo. Prova ad aprire Giemia Calendario con Chrome.')}
 if(currentUser&&(!Array.isArray(eventIds)||eventIds.length))syncLocalToCloud(eventIds);
}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function showEventSavedToast(ev,isEdit=false){const old=document.getElementById('eventSavedToast');if(old)old.remove();const cal=calendars.find(c=>c.id===ev.calendarId);const date=new Date(ev.date+'T12:00:00').toLocaleDateString('it-IT',{weekday:'long',day:'numeric',month:'long',year:'numeric'});const time=ev.allDay?'Tutto il giorno':(ev.time+' – '+eventEndTime(ev));const reminders=(ev.reminderOffsets||[]).map(n=>n===1440?'1 giorno prima':n===60?'1 ora prima':n+' minuti prima').join(', ')||'Nessun promemoria';const backdrop=document.createElement('div');backdrop.className='event-summary-backdrop';backdrop.id='eventSavedToast';backdrop.innerHTML='<section class="event-summary-card" role="dialog" aria-modal="true" aria-labelledby="eventSummaryHeading"><div class="event-summary-head"><h3 id="eventSummaryHeading">✓ '+(isEdit==='reminder'?'Promemoria appuntamento':isEdit?'Appuntamento aggiornato':'Appuntamento aggiunto')+'</h3><button type="button" class="event-summary-close" aria-label="Chiudi">×</button></div><div class="event-summary-title">'+esc(ev.title)+'</div><div class="event-summary-line">📅 '+esc(date)+'</div><div class="event-summary-line">🕒 '+esc(time)+'</div><div class="event-summary-line">🗓️ '+esc(cal?.name||'Calendario')+'</div><div class="event-summary-line">🔔 Promemoria: '+esc(reminders)+'</div>'+(ev.notes?'<div class="event-summary-notes">'+esc(ev.notes)+'</div>':'')+'<div class="form-actions"><button type="button" class="secondary" data-summary-close>Va bene</button></div></section>';document.body.appendChild(backdrop);const close=()=>backdrop.remove();backdrop.querySelector('.event-summary-close').addEventListener('click',close);backdrop.querySelector('[data-summary-close]').addEventListener('click',close);backdrop.addEventListener('click',e=>{if(e.target===backdrop)close()});const onKey=e=>{if(e.key==='Escape'){close();document.removeEventListener('keydown',onKey)}};document.addEventListener('keydown',onKey);backdrop.querySelector('[data-summary-close]').focus();}
function isProtectedCalendar(c){return !!c&&(c.id==='holidays'||c.id==='birthdays'||['google calendar','festività','compleanni'].includes(String(c.name||'').trim().toLocaleLowerCase('it-IT')))}
function renderCalendars(){
 $('calendarList').innerHTML=calendars.map((c,i)=>`<div class="cal calendar-item"><label class="cal-main"><input type="checkbox" data-cal="${c.id}" ${visible.has(c.id)?'checked':''}><span class="dot" style="background:${c.color}"></span><span>${esc(c.name)}</span></label><div class="cal-actions"><button type="button" class="ghost" data-cal-notify="${c.id}" title="${calendarNotificationSettings[c.cloudId||c.id]===false?'Attiva':'Disattiva'} notifiche">${calendarNotificationSettings[c.cloudId||c.id]===false?'🔕':'🔔'}</button><button type="button" class="ghost" data-cal-up="${c.id}" title="Sposta in alto" ${i===0?'disabled':''}>↑</button><button type="button" class="ghost" data-cal-down="${c.id}" title="Sposta in basso" ${i===calendars.length-1?'disabled':''}>↓</button><button type="button" class="ghost" data-cal-edit="${c.id}" title="Modifica nome e colore" ${isProtectedCalendar(c)?'disabled':''}>✎</button><button type="button" class="ghost" data-cal-delete="${c.id}" title="Elimina calendario ${esc(c.name)}" aria-label="Elimina calendario ${esc(c.name)}" ${isProtectedCalendar(c)?'disabled':''}>×</button></div></div>`).join('');
 $('eventCalendar').innerHTML=calendars.filter(c=>!['holidays','birthdays'].includes(c.id)).map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join('');
 document.querySelectorAll('[data-cal]').forEach(el=>el.addEventListener('change',()=>{el.checked?visible.add(el.dataset.cal):visible.delete(el.dataset.cal);render()}));
}
// Gestione delegata dei comandi: un solo listener stabile anche dopo i render.
$('calendarList').addEventListener('click',e=>{
 const button=e.target.closest('button[data-cal-notify],button[data-cal-up],button[data-cal-down],button[data-cal-edit],button[data-cal-delete]');
 if(!button||button.disabled)return;
 e.preventDefault();e.stopPropagation();
 const id=button.dataset.calNotify||button.dataset.calUp||button.dataset.calDown||button.dataset.calEdit||button.dataset.calDelete;
 if(!id)return;
 if(button.hasAttribute('data-cal-notify'))toggleCalendarNotifications(id);
  else if(button.hasAttribute('data-cal-up'))moveCalendar(id,-1);
 else if(button.hasAttribute('data-cal-down'))moveCalendar(id,1);
 else if(button.hasAttribute('data-cal-edit'))editCalendar(id);
 else if(button.hasAttribute('data-cal-delete'))deleteCalendar(id);
});
function easterSunday(year){
 const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),month=Math.floor((h+l-7*m+114)/31),day=(h+l-7*m+114)%31+1;
 return new Date(year,month-1,day);
}
function italianHolidays(year){
 const fixed=[
  ['Capodanno',1,1],['Epifania',1,6],['Festa della Liberazione',4,25],
  ['Festa dei Lavoratori',5,1],['Festa della Repubblica',6,2],['Ferragosto',8,15],
  ['Tutti i Santi',11,1],['Immacolata Concezione',12,8],['Natale',12,25],['Santo Stefano',12,26]
 ].map(([title,month,day])=>({title,date:iso(new Date(year,month-1,day))}));
 const easter=easterSunday(year),monday=new Date(easter);monday.setDate(monday.getDate()+1);
 fixed.push({title:'Pasqua',date:iso(easter)},{title:"Lunedì dell'Angelo (Pasquetta)",date:iso(monday)});
 return fixed.map(h=>({id:'holiday-'+h.date,title:h.title,date:h.date,time:'',allDay:true,durationMinutes:1440,calendarId:'holidays',notes:'Festività nazionale italiana',isHoliday:true}));
}
function holidaysForView(){return [view.getFullYear()-1,view.getFullYear(),view.getFullYear()+1].flatMap(italianHolidays);}
function render(){
 // Disegna prima il calendario principale: un errore nei pannelli secondari
 // (calendari o compleanni) non deve mai lasciare vuota la griglia dei giorni.
 $('monthTitle').textContent=view.toLocaleDateString('it-IT',{month:'long',year:'numeric'});
 const first=new Date(view.getFullYear(),view.getMonth(),1), start=(first.getDay()+6)%7;
 let html='';
 let birthdayEvents=[];
 try{birthdayEvents=birthdaysForView()}catch(err){console.warn('Giemia: compleanni non disponibili nella griglia',err)}
 const holidayEvents=holidaysForView();
 for(let i=0;i<42;i++){
  let d=new Date(view.getFullYear(),view.getMonth(),i-start+1), key=iso(d);
  let dayEvents=events.filter(e=>e.date===key&&visible.has(e.calendarId))
   .concat(holidayEvents.filter(e=>e.date===key&&visible.has('holidays')))
   .concat(birthdayEvents.filter(e=>e.date===key&&visible.has('birthdays')));
  html+=`<button class="day ${d.getMonth()!==view.getMonth()?'out':''} ${key===iso(today)?'today':''} ${key===selected?'selected':''}" data-date="${key}"><span class="num">${d.getDate()}</span>${dayEvents.slice(0,2).map(e=>{let c=calendars.find(x=>x.id===e.calendarId);return `<span class="event-pill" style="background:${c?.color||'#5276c7'}20;color:${c?.color||'#5276c7'}">${e.allDay?'Tutto il giorno':esc(e.time||'')} ${esc(e.title)}</span>`}).join('')}${dayEvents.length>2?`<span class="muted">+${dayEvents.length-2}</span>`:''}</button>`;
 }
 $('days').innerHTML=html;
 document.querySelectorAll('#days [data-date]').forEach(el=>el.addEventListener('click',()=>{selected=el.dataset.date;render();$('eventDate').value=selected}));
 // I pannelli accessori sono isolati: non bloccano più il calendario se qualcosa va storto.
 try{renderBirthdays()}catch(err){console.error('Giemia: errore nel pannello compleanni',err)}
 try{renderCalendars()}catch(err){console.error('Giemia: errore nel pannello calendari',err)}
 try{renderEventList()}catch(err){console.error('Giemia: errore nella lista impegni',err)}
 // La scheda "Oggi" in Home resta sempre aggiornata con gli stessi dati.
 try{if(typeof renderTodaySummary==='function')renderTodaySummary()}catch(err){console.error('Giemia: errore nella scheda Oggi',err)}
}
function eventDuration(e){const n=Number(e.durationMinutes);return Number.isFinite(n)&&n>0?Math.min(1440,n):60}
function openNotificationEventFromUrl(){
 const params=new URLSearchParams(window.location.search);
 const cleanUrl=()=>{
  const url=new URL(window.location.href);
  ['openSection','openEvent','birthdayId','messageId','deadlineId','sectionId','eventDate'].forEach(key=>url.searchParams.delete(key));
  history.replaceState({},'',url.pathname+url.search+url.hash);
 };
 // Arrivo da una notifica: Scadenze apre Scadenze, il riepilogo mattutino
 // apre la Home con la scheda "Oggi", compleanni e messaggi aprono la
 // loro sezione evidenziando l'elemento giusto.
 const section=params.get('openSection');
 if(section){
  const id=params.get('birthdayId')||params.get('messageId')||params.get('deadlineId')||params.get('sectionId')||'';
  window.geniaOpenNativeSection?.(section,id);
  cleanUrl();
  return true;
 }
 const eventId=params.get('openEvent');
 if(!eventId)return false;
 const opened=window.geniaOpenNativeEvent?.(eventId,params.get('eventDate')||'');
 cleanUrl();
 return !!opened;
}
function renderDailyLoad(){
 const list=events.filter(e=>e.date===selected);
 const total=list.reduce((sum,e)=>sum+eventDuration(e),0);
 const awakeMinutes=16*60, sleepMinutes=8*60;
 const score=Math.round(total/awakeMinutes*100);
 const remainingFree=Math.max(0,awakeMinutes-total);
 const sleepUsed=Math.max(0,total-awakeMinutes);
 const sleepLeft=Math.max(0,sleepMinutes-sleepUsed);
 const level=score<50?'Leggero':score<75?'Moderato':score<=100?'Alto':'Oltre il tempo di veglia';
 const color=score<50?'#55b995':score<=100?'#ed9b52':'#e46b75';
 const mins=t=>{const p=String(t||'00:00').split(':').map(Number);return (p[0]||0)*60+(p[1]||0)};
 const sorted=list.filter(e=>!e.allDay).slice().sort((a,b)=>mins(a.time)-mins(b.time));let overlap=false;
 for(let i=1;i<sorted.length;i++){if(mins(sorted[i].time)<mins(sorted[i-1].time)+eventDuration(sorted[i-1])){overlap=true;break}}
 const width=Math.min(200,score)/2;
 const overText=score>100?`<div style="margin-top:10px;padding:10px;border-radius:10px;background:#542b38;color:#ffdce2"><strong>Attenzione: stai intaccando il sonno.</strong><br>Gli impegni superano le 16 ore di veglia di ${Math.floor(sleepUsed/60)} ore e ${sleepUsed%60} minuti. Ti resterebbero circa ${Math.floor(sleepLeft/60)} ore di sonno sulle 8 previste. Valuta di ridurre o spostare qualche impegno.</div>`:'';
 $('dailyLoadContent').innerHTML=list.length?`<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><div><strong style="font-size:23px">${score}%</strong><div style="font-weight:700;color:${color}">${level}</div></div><div style="text-align:right"><strong>${(total/60).toLocaleString('it-IT',{maximumFractionDigits:1})} ore</strong><div class="muted">${list.length} impegni · ${total} minuti</div></div></div><div style="position:relative;height:10px;background:#263650;border-radius:99px;overflow:hidden;margin:12px 0"><div style="height:100%;width:${width}%;background:${color};border-radius:99px"></div><div title="Soglia delle 16 ore" style="position:absolute;left:50%;top:-2px;height:14px;border-left:2px dashed #fff;opacity:.9"></div></div><div class="muted" style="display:flex;justify-content:space-between"><span>0 ore</span><span>16 ore · soglia</span><span>32 ore</span></div><div class="muted">Scala di riferimento: 16 ore di veglia (le 8 ore di sonno sono escluse). Tempo libero stimato: ${Math.floor(remainingFree/60)} ore e ${remainingFree%60} minuti.${overlap?'<br><strong style="color:#ed9b52">Attenzione: ci sono possibili sovrapposizioni.</strong>':''}</div>${overText}`:'<div class="empty">Nessun impegno: carico leggero (0%). Hai 16 ore di veglia disponibili e 8 ore di sonno previste.</div>';
}
function renderEventList(){
 const d=new Date(selected+'T12:00:00');$('selectedTitle').textContent='Impegni · '+d.toLocaleDateString('it-IT',{day:'numeric',month:'long'});
 const list=events.filter(e=>e.date===selected&&visible.has(e.calendarId)).concat(holidaysForView().filter(e=>e.date===selected&&visible.has('holidays'))).concat(birthdaysForView().filter(e=>e.date===selected&&visible.has('birthdays'))).sort((a,b)=>(a.time||'').localeCompare(b.time||''));
 $('eventList').innerHTML=list.length?list.map(e=>{let c=calendars.find(x=>x.id===e.calendarId);return e.isHoliday?'<div class="eventrow"><div><b>Festività · '+esc(e.title)+'</b><span class="muted">Festività nazionale italiana · Tutto il giorno</span></div></div>':e.isBirthday?`<div class="eventrow"><div><b>🎂 ${esc(e.title)}</b><span class="muted">Compleanno · ${e.age} anni · ${esc(e.birthDateLabel)}</span>${e.whatsappUrl?`<a class="birthday-whatsapp" href="${e.whatsappUrl}">Apri WhatsApp con gli auguri</a>`:''}</div><button type="button" class="ghost" data-birthday-edit="${esc(e.id.slice(9))}" title="Modifica compleanno" aria-label="Modifica compleanno">✎</button><button type="button" class="ghost" data-birthday-delete="${esc(e.id.slice(9))}" title="Elimina compleanno" aria-label="Elimina compleanno">×</button></div>`:`<div class="eventrow"><div><b>${e.allDay?'Tutto il giorno':esc(e.time||'')} ${esc(e.title)}</b><span class="muted">${eventDuration(e)} min · ${esc(c?.name||'')} ${e.notes?'· '+esc(e.notes):''}</span></div><button class="ghost" data-edit="${e.id}" title="Modifica">✎</button><button class="ghost" data-delete="${e.id}" title="Elimina">✕</button></div>`}).join(''):'<div class="empty">Nessun impegno per questo giorno.</div>';
 renderDailyLoad();
 document.querySelectorAll('[data-edit]').forEach(b=>b.addEventListener('click',()=>editEvent(b.dataset.edit)));
 document.querySelectorAll('[data-delete]').forEach(b=>b.addEventListener('click',async()=>{if(confirm('Eliminare questo appuntamento?')){const removed=events.find(e=>e.id===b.dataset.delete);if(currentUser&&removed?.cloudId){const {error}=await supabaseClient.from('events').delete().eq('id',removed.cloudId);if(error){console.error('Giemia: eliminazione impegno',error);alert('Non è stato possibile eliminare l’impegno. Controlla la connessione e riprova.');return;}}events=events.filter(e=>e.id!==b.dataset.delete);save([]);render()}}));
}
function birthdayStorageKey(){return currentUser?'genia_birthdays_'+currentUser.id:'genia_birthdays'}
function birthdaysForView(){
 const year=view.getFullYear();
 return birthdays.map(b=>{
  if(!b.birth_date)return null;
  const born=new Date(b.birth_date+'T12:00:00');
  let month=born.getMonth(),day=born.getDate();
  if(month===1&&day===29&&!((year%4===0&&year%100!==0)||year%400===0))day=28;
  const date=iso(new Date(year,month,day));
  const fullName=[b.first_name,b.last_name].filter(Boolean).join(' ');
  const age=year-born.getFullYear();
  const whatsappUrl=birthdayWhatsAppUrl(b);
  return {id:'birthday-'+b.id,title:fullName,date,time:'',allDay:true,durationMinutes:0,calendarId:'birthdays',isBirthday:true,age,birthDateLabel:born.toLocaleDateString('it-IT',{day:'numeric',month:'long'}),whatsappUrl};
 }).filter(Boolean);
}
async function loadCloudBirthdays(){
 if(!currentUser||!supabaseClient)return;
 try{
  const {data,error}=await supabaseClient.from('birthdays').select('*').eq('user_id',currentUser.id).order('birth_date');
  if(error)throw error;
  birthdays=(data||[]).map(b=>({...b,cloudId:b.id}));
  localStorage.setItem(birthdayStorageKey(),JSON.stringify(birthdays));
  syncNativeReminders();
  render();
 }catch(err){console.error('Giemia: caricamento compleanni',err);$('birthdayList').innerHTML='<div class="empty">Non è stato possibile caricare i compleanni dal cloud.</div>';}
}

async function loadNotificationSettings(){
 // Senza account valgono le impostazioni salvate su questo dispositivo.
 applyNotificationPreferencesToForm();
 if(!currentUser||!supabaseClient){notificationSettingsLoaded=true;syncNativeReminders();return;}
 try{
  const {data:pref,error}=await supabaseClient.from('user_notification_preferences').select('*').eq('user_id',currentUser.id).maybeSingle();
  if(error)throw error;
  if(pref)notificationPreferences={...notificationPreferences,...pref};
  applyNotificationPreferencesToForm();
  const {data:calSettings,error:calSettingsError}=await supabaseClient.from('calendar_notification_settings').select('calendar_key,enabled').eq('user_id',currentUser.id);
  if(calSettingsError)throw calSettingsError;
  // Il cloud aggiorna le scelte locali, senza cancellare quelle fatte
  // offline che il cloud non conosce ancora.
  (calSettings||[]).forEach(x=>calendarNotificationSettings[x.calendar_key]=x.enabled);
  saveNotificationSettingsLocally();
  notificationSettingsLoaded=true;
  notificationSettingsUserId=currentUser.id;
  renderCalendars();
  syncNativeReminders();
  await refreshPushStatus();
 }catch(err){
  console.error('Giemia: impostazioni notifiche',err);
  // Anche se il cloud non risponde, le impostazioni locali restano valide.
  notificationSettingsLoaded=true;
  syncNativeReminders();
  $('notificationStatus').textContent='Non riesco a leggere le impostazioni dal cloud: uso quelle salvate su questo dispositivo.';
 }
}
async function saveNotificationPreferences(){
 const days=Array.from(document.querySelectorAll('[data-summary-day]:checked')).map(x=>Number(x.dataset.summaryDay));
 notificationPreferences={...notificationPreferences,event_notifications_enabled:$('eventNotificationsEnabled').checked,birthday_notifications_enabled:$('birthdayNotificationsEnabled').checked,daily_summary_enabled:$('dailySummaryEnabled').checked,daily_summary_time:$('dailySummaryTime').value||'08:00',daily_summary_days:days};
 // Sempre sul dispositivo (anche offline e senza account)...
 saveNotificationSettingsLocally();
 syncNativeReminders();
 // ...e nel cloud solo se c'è un account.
 if(!currentUser||!supabaseClient)return;
 const {error}=await supabaseClient.from('user_notification_preferences').upsert({user_id:currentUser.id,event_notifications_enabled:notificationPreferences.event_notifications_enabled,birthday_notifications_enabled:notificationPreferences.birthday_notifications_enabled,daily_summary_enabled:notificationPreferences.daily_summary_enabled,daily_summary_time:notificationPreferences.daily_summary_time,daily_summary_days:notificationPreferences.daily_summary_days},{onConflict:'user_id'});
 if(error){console.error('Giemia: salvataggio preferenze',error);$('notificationStatus').textContent='Preferenze salvate su questo dispositivo. Il salvataggio nel cloud verrà riprovato più tardi.';}
}
async function toggleCalendarNotifications(id){
 const calendar=calendars.find(x=>x.id===id);if(!calendar)return;
 const key=calendar.cloudId||calendar.id,next=calendarNotificationSettings[key]===false;
 // Stessa scelta con id locale e id cloud: icona e promemoria restano d'accordo
 // anche se la scelta è stata fatta offline, prima del collegamento al cloud.
 calendarNotificationSettings[key]=next;
 calendarNotificationSettings[calendar.id]=next;
 renderCalendars();
 // Sempre sul dispositivo, con o senza account.
 saveNotificationSettingsLocally();
 syncNativeReminders();
 if(currentUser&&supabaseClient){
  const {error}=await supabaseClient.from('calendar_notification_settings').upsert({user_id:currentUser.id,calendar_key:key,enabled:next},{onConflict:'user_id,calendar_key'});
  if(error){console.error('Giemia: notifiche calendario',error);$('notificationStatus').textContent='Scelta salvata su questo dispositivo. Il salvataggio nel cloud verrà riprovato più tardi.';}
 }
}
function urlBase64ToUint8Array(value){
 const padding='='.repeat((4-value.length%4)%4),base64=(value+padding).replace(/-/g,'+').replace(/_/g,'/');
 return Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
}
function updateNotificationIntroText(){
 const intro=$('notificationIntroText');if(!intro)return;
 intro.textContent=window.GeniaNative
  ?'Attiva le notifiche su questo telefono. Serve il permesso notifiche Android: gli avvisi restano sul telefono e funzionano anche senza account.'
  :'Attiva le notifiche su questo dispositivo. Servono un account Giemia e il permesso di Chrome.';
}
function nativeNotificationStatus(){
 if(!window.GeniaNative||typeof window.GeniaNative.getNotificationStatus!=='function')return null;
 try{
  const raw=window.GeniaNative.getNotificationStatus();
  const parsed=typeof raw==='string'?JSON.parse(raw):raw;
  if(!parsed||typeof parsed!=='object')return null;
  return {permission:!!parsed.permission,channelEnabled:parsed.channelEnabled!==false,exactAlarms:!!parsed.exactAlarms};
 }catch(err){console.warn('Giemia: stato notifiche Android non leggibile',err);return null}
}
async function refreshPushStatus(){
 const btn=$('enableNotifications'),testBtn=$('testNotificationButton'),settingsBtn=$('openNotificationSettingsButton');if(!btn)return;
 updateNotificationIntroText();
 if(window.GeniaNative){
  // Nell'app Android lo stato deve essere quello vero del telefono.
  const status=nativeNotificationStatus();
  if(settingsBtn)settingsBtn.hidden=typeof window.GeniaNative.openNotificationSettings!=='function';
  if(!status){
   // Versione dell'app senza controllo stato: comportamento precedente.
   btn.disabled=false;btn.textContent='Attiva notifiche Android';
   if(testBtn)testBtn.disabled=false;
   $('notificationStatus').textContent='Giemia usa le notifiche Android: gli avvisi programmati non dipendono dal browser.';
   syncNativeReminders();return;
  }
  const fullyActive=status.permission&&status.channelEnabled;
  btn.disabled=fullyActive;
  btn.textContent=fullyActive?'Notifiche Android già attive':'Attiva notifiche Android';
  if(testBtn){
   testBtn.disabled=!status.permission;
   testBtn.title=status.permission?'':'Prima attiva il permesso notifiche Android.';
  }
  const parts=[];
  parts.push(status.permission?'Permesso notifiche Android: concesso.':'Permesso notifiche Android: non concesso. Senza permesso non può arrivare nessun avviso, nemmeno la notifica di prova.');
  if(status.permission&&!status.channelEnabled)parts.push('Gli avvisi di Giemia sono spenti nelle impostazioni Android: riattivali con “Apri impostazioni notifiche”.');
  parts.push(status.exactAlarms?'Sveglie esatte: attive, gli avvisi arrivano all’ora giusta.':'Sveglie esatte: non attive, qualche avviso potrebbe arrivare con un po’ di ritardo. Puoi attivarle nelle impostazioni Android.');
  $('notificationStatus').textContent=parts.join(' ');
  syncNativeReminders();return;
 }
 if(settingsBtn)settingsBtn.hidden=true;
 if(!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window)){btn.disabled=true;if(testBtn)testBtn.disabled=true;$('notificationStatus').textContent='Questo browser non supporta le notifiche push.';return;}
 if(!currentUser){btn.disabled=true;if(testBtn)testBtn.disabled=true;$('notificationStatus').textContent='Accedi a Giemia per attivare le notifiche.';return;}
 try{
  const registration=await navigator.serviceWorker.ready,subscription=await registration.pushManager.getSubscription();
  let cloudRegistered=false;
  if(subscription){
   const {data,error}=await supabaseClient.from('push_subscriptions').select('id').eq('user_id',currentUser.id).eq('endpoint',subscription.endpoint).maybeSingle();
   if(error)throw error;cloudRegistered=!!data;
  }
  btn.disabled=false;
  btn.textContent=!subscription?'Attiva notifiche su questo dispositivo':cloudRegistered?'Verifica / ripristina notifiche':'Ripristina collegamento notifiche';
  if(testBtn)testBtn.disabled=!(subscription&&cloudRegistered);
  $('notificationStatus').textContent=cloudRegistered?'Questo dispositivo è registrato sul server per ricevere le notifiche.':subscription?'Il telefono ha una sottoscrizione locale, ma manca sul server. Premi “Ripristina collegamento notifiche”.':'Nessun dispositivo risulta registrato. Premi “Attiva notifiche” per collegarlo.';
 }catch(err){
  console.error('Giemia: controllo notifiche',err);
  btn.disabled=false;if(testBtn)testBtn.disabled=true;
  $('notificationStatus').textContent='Controllo notifiche non riuscito. Controlla la connessione e riprova.';
 }
}
async function getGeniaNotificationSession(){
 const {data:{session},error}=await supabaseClient.auth.getSession();
 if(error||!session?.access_token)throw new Error('Sessione Giemia non valida. Accedi nuovamente.');
 return session;
}
async function enablePushNotifications(){
 if(window.GeniaNative){
  const status=nativeNotificationStatus();
  if(status&&status.permission&&!status.channelEnabled&&typeof window.GeniaNative.openNotificationSettings==='function'){
   // Il permesso c'è, ma gli avvisi sono spenti nelle impostazioni:
   // la richiesta di permesso non basterebbe.
   $('notificationStatus').textContent='Apro le impostazioni Android: riattiva gli avvisi di Giemia Calendario.';
   window.GeniaNative.openNotificationSettings();return;
  }
  if(typeof window.GeniaNative.requestNotificationPermission==='function')window.GeniaNative.requestNotificationPermission();
  $('notificationStatus').textContent='Richiesta del permesso notifiche Android…';return;
 }
 if(!currentUser||!supabaseClient){alert('Per attivare le notifiche devi accedere con il tuo account Giemia.');return;}
 if(!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window)){alert('Le notifiche push non sono supportate da questo browser.');return;}
 const btn=$('enableNotifications');btn.disabled=true;btn.textContent='Attendere…';
 try{
  const registration=await navigator.serviceWorker.ready;
  let subscription=await registration.pushManager.getSubscription();
  if(Notification.permission!=='granted'){
   const permission=await Notification.requestPermission();
   if(permission!=='granted')throw new Error('Permesso notifiche non concesso. Controlla le impostazioni di Chrome.');
  }
  if(!subscription){
   const session=await getGeniaNotificationSession();
   const response=await fetch(SUPABASE_URL+'/functions/v1/genia-notifications',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+session.access_token,'apikey':SUPABASE_KEY},body:JSON.stringify({action:'public-key'})});
   const result=await response.json().catch(()=>({}));if(!response.ok||!result.publicKey)throw new Error(result.error||'Impossibile configurare le notifiche.');
   subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:urlBase64ToUint8Array(result.publicKey)});
  }
  const json=subscription.toJSON();
  if(!json.keys?.p256dh||!json.keys?.auth)throw new Error('La sottoscrizione del telefono non è valida. Riprova ad attivare le notifiche.');
  const {error}=await supabaseClient.from('push_subscriptions').upsert({user_id:currentUser.id,endpoint:subscription.endpoint,p256dh:json.keys.p256dh,auth:json.keys.auth,updated_at:new Date().toISOString()},{onConflict:'endpoint'});
  if(error)throw error;
  $('notificationStatus').textContent='Collegamento al server ripristinato. Ora puoi inviare una notifica di prova.';
 }catch(err){console.error('Giemia: attivazione notifiche',err);alert(friendlyErrorMessage(err,'Attivazione delle notifiche non riuscita. Riprova tra poco.'));}
 finally{await refreshPushStatus();}
}
async function sendGeniaTestNotification(){
 const btn=$('testNotificationButton');
 if(window.GeniaNative){
  const status=nativeNotificationStatus();
  if(status&&!status.permission){$('notificationStatus').textContent='La notifica di prova non può partire: prima attiva il permesso notifiche Android.';await refreshPushStatus();return;}
  if(typeof window.GeniaNative.showTestNotification==='function')window.GeniaNative.showTestNotification();
  $('notificationStatus').textContent='Notifica di prova inviata al sistema Android.';return;
 }
 if(!currentUser||!supabaseClient)return;
 btn.disabled=true;btn.textContent='Invio…';
 try{
  const session=await getGeniaNotificationSession();
  const response=await fetch(SUPABASE_URL+'/functions/v1/genia-notifications',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+session.access_token,'apikey':SUPABASE_KEY},body:JSON.stringify({action:'test'})});
  const result=await response.json().catch(()=>({}));
  if(!response.ok||!result.ok)throw new Error(result.error||'Il server non è riuscito a inviare la notifica. Verifica nuovamente il collegamento del dispositivo.');
  $('notificationStatus').textContent='Notifica di prova inviata dal server. Controlla il telefono.';
 }catch(err){console.error('Giemia: notifica di prova',err);alert(friendlyErrorMessage(err,'Invio della notifica di prova non riuscito. Riprova tra poco.'));}
 finally{btn.textContent='Invia notifica di prova';await refreshPushStatus();}
}
$('enableNotifications').addEventListener('click',enablePushNotifications);
$('testNotificationButton').addEventListener('click',sendGeniaTestNotification);
$('openNotificationSettingsButton')?.addEventListener('click',()=>{
 if(window.GeniaNative&&typeof window.GeniaNative.openNotificationSettings==='function'){
  $('notificationStatus').textContent='Apro le impostazioni Android. Quando torni in Giemia controllo di nuovo lo stato.';
  window.GeniaNative.openNotificationSettings();
 }
});
// Quando si torna nell'app (ad esempio dopo le impostazioni Android),
// lo stato dei permessi va riletto: potrebbe essere cambiato.
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&window.GeniaNative)refreshPushStatus()});
window.addEventListener('focus',()=>{if(window.GeniaNative)refreshPushStatus()});
updateNotificationIntroText();
refreshPushStatus();
['eventNotificationsEnabled','birthdayNotificationsEnabled','dailySummaryEnabled','dailySummaryTime'].forEach(id=>$(id).addEventListener('change',saveNotificationPreferences));
document.querySelectorAll('[data-summary-day]').forEach(x=>x.addEventListener('change',saveNotificationPreferences));

let editingBirthdayId=null;
function renderBirthdays(){
 const list=$('birthdayList');if(!list)return;
 if(!birthdays.length){list.innerHTML='<div class="empty">Nessun compleanno inserito.</div>';return;}
 list.innerHTML=birthdays.slice().sort((a,b)=>(a.birth_date||'').slice(5).localeCompare((b.birth_date||'').slice(5))).map(b=>{
  const date=b.birth_date?new Date(b.birth_date+'T12:00:00').toLocaleDateString('it-IT',{day:'numeric',month:'long',year:'numeric'}):'Data non impostata';
  const whatsappUrl=birthdayWhatsAppUrl(b);
  return '<div class="birthday-row"><div><strong>'+esc([b.first_name,b.last_name].filter(Boolean).join(' '))+'</strong><small>'+date+(b.phone?' · '+esc(b.phone):' · Numero WhatsApp mancante')+'</small>'+(whatsappUrl?'<a class="birthday-whatsapp" href="'+whatsappUrl+'">Apri WhatsApp con gli auguri</a>':'')+'</div><div class="birthday-actions"><button type="button" class="ghost" data-birthday-edit="'+esc(b.id)+'" aria-label="Modifica compleanno" title="Modifica compleanno">✎ Modifica</button><button type="button" class="ghost" data-birthday-delete="'+esc(b.id)+'" aria-label="Elimina compleanno" title="Elimina compleanno">× Elimina</button></div></div>';
 }).join('');
}
 // Gestione delegata: funziona sia nell'elenco compleanni sia nella vista del singolo giorno,
 // anche quando Giemia ricrea dinamicamente i pulsanti durante il rendering.
 document.addEventListener('click',async e=>{
  const editButton=e.target.closest?.('button[data-birthday-edit]');
  if(editButton){
   e.preventDefault();
   const birthday=birthdays.find(x=>String(x.id)===String(editButton.dataset.birthdayEdit));
   if(birthday)openBirthdayForm(birthday);
   return;
  }
  const deleteButton=e.target.closest?.('button[data-birthday-delete]');
  if(!deleteButton)return;
  e.preventDefault();
  const birthday=birthdays.find(x=>String(x.id)===String(deleteButton.dataset.birthdayDelete));
  if(!birthday)return;
  if(!confirm('Eliminare il compleanno di '+birthday.first_name+'?'))return;
  deleteButton.disabled=true;
  try{
   if(currentUser&&supabaseClient){
    const {error}=await supabaseClient.from('birthdays').delete().eq('id',birthday.cloudId||birthday.id).eq('user_id',currentUser.id);
    if(error)throw error;
   }
   birthdays=birthdays.filter(x=>String(x.id)!==String(birthday.id));
   localStorage.setItem(birthdayStorageKey(),JSON.stringify(birthdays));
   renderBirthdays();render();
  }catch(err){
   console.error('Giemia: eliminazione compleanno',err);
   alert('Non è stato possibile eliminare il compleanno. Controlla la connessione e riprova.');
   deleteButton.disabled=false;
  }
 });
function openBirthdayForm(b=null){
 editingBirthdayId=b?.id||null;
 $('birthdayFirstName').value=b?.first_name||'';
 $('birthdayLastName').value=b?.last_name||'';
 $('birthdayDate').value=b?.birth_date||'';
 $('birthdayPhone').value=b?.phone||'';
 $('birthdayMessage').value=b?.whatsapp_message||'';
 $('saveBirthdayBtn').textContent=b?'Salva modifiche':'Salva';
 $('birthdayForm').hidden=false;
 // Il modulo compleanni vive nella sezione Compleanni (spostato lì dalla
 // navigazione): mostrala. Solo se è ancora nel menu laterale aprilo.
 if(geniaShowView&&$('birthdayForm').closest('#birthdaysWorkspace')){
  geniaShowView('birthdays');
  closeDrawer();
 }else{
  $('sideDrawer').classList.add('open');
  $('drawerBackdrop').classList.add('open');
  $('menuBtn').setAttribute('aria-expanded','true');
 }
 // Non mettere il focus su un input: su Android farebbe comparire subito la tastiera.
 requestAnimationFrame(()=> $('birthdayForm').scrollIntoView({behavior:'smooth',block:'nearest'}));
}
function closeBirthdayForm(){$('birthdayForm').reset();$('birthdayForm').hidden=true;editingBirthdayId=null;}
$('menuBtn').addEventListener('click',()=>{const open=!$('sideDrawer').classList.contains('open');$('sideDrawer').classList.toggle('open',open);$('drawerBackdrop').classList.toggle('open',open);$('menuBtn').setAttribute('aria-expanded',String(open));});
function closeDrawer(){$('sideDrawer').classList.remove('open');$('drawerBackdrop').classList.remove('open');$('menuBtn').setAttribute('aria-expanded','false');}
$('drawerClose').addEventListener('click',closeDrawer);$('drawerBackdrop').addEventListener('click',closeDrawer);
$('createBirthdayBtn').addEventListener('click',()=>openBirthdayForm());
$('cancelBirthdayBtn').addEventListener('click',closeBirthdayForm);
$('birthdayForm').addEventListener('submit',async e=>{
 e.preventDefault();
 const first=$('birthdayFirstName').value.trim(),last=$('birthdayLastName').value.trim(),date=$('birthdayDate').value;
 const phone=$('birthdayPhone').value.trim();
 if(!first){alert('Manca il nome della persona: scrivilo qui sopra.');$('birthdayFirstName').focus();return;}
 if(!date){alert('Manca la data di nascita: sceglila qui sopra.');$('birthdayDate').focus();return;}
 // Il numero WhatsApp è facoltativo, ma se c'è deve essere valido:
 // stessa regola dei Messaggi programmati, niente salvataggi in silenzio.
 if(phone&&!normalizeWhatsAppPhone(phone)){
  alert('Il numero WhatsApp non sembra valido: controllalo, ad esempio 333 1234567 oppure +39 333 1234567. Puoi anche lasciarlo vuoto e aggiungerlo dopo.');
  $('birthdayPhone').focus();return;
 }
 // Controllo duplicati: stesso nome e stessa data di nascita.
 const normalizeName=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('it-IT').replace(/\s+/g,' ').trim();
 const fullName=normalizeName(first+' '+last);
 const duplicate=birthdays.find(x=>String(x.id)!==String(editingBirthdayId||'')&&x.birth_date===date&&normalizeName([x.first_name,x.last_name].filter(Boolean).join(' '))===fullName);
 if(duplicate&&!confirm('Esiste già un compleanno per '+[duplicate.first_name,duplicate.last_name].filter(Boolean).join(' ')+' con la stessa data di nascita.\n\nVuoi salvarlo comunque come secondo compleanno?')){
  $('birthdayFirstName').focus();return;
 }
 const existing=editingBirthdayId?birthdays.find(x=>x.id===editingBirthdayId):null;
 const item={id:existing?.id||((crypto.randomUUID&&crypto.randomUUID())||String(Date.now())),first_name:first,last_name:last,birth_date:date,phone,whatsapp_message:$('birthdayMessage').value.trim()||null};
 if(currentUser&&supabaseClient){
  const {error}=await supabaseClient.from('birthdays').upsert({...item,user_id:currentUser.id},{onConflict:'id'});
  if(error){console.error('Giemia: salvataggio compleanno',error);alert('Non è stato possibile salvare il compleanno. Controlla la connessione e riprova.');return;}
 }
 const idx=birthdays.findIndex(x=>x.id===item.id);
 if(idx>=0)birthdays[idx]={...item,cloudId:currentUser?item.id:null};else birthdays.push({...item,cloudId:currentUser?item.id:null});
 localStorage.setItem(birthdayStorageKey(),JSON.stringify(birthdays));
 closeBirthdayForm();renderBirthdays();render();
});

/* Rubrica del telefono: stesso selettore per Messaggi programmati e
   Compleanni. Nell'app Android apre la rubrica vera (ACTION_PICK sui
   numeri di telefono, quindi chi ha più numeri sceglie quello giusto);
   nel browser usa l'API contatti se c'è, altrimenti spiega come fare
   a mano. Annullare non cambia nome e numero già scritti. */
function formatPhoneForDisplay(value){
 const normalized=normalizeWhatsAppPhone(value);
 if(!normalized)return String(value||'').trim();
 if(normalized.startsWith('39')&&/^393\d{8,9}$/.test(normalized)){
  const local=normalized.slice(2);
  return '+39 '+local.slice(0,3)+' '+local.slice(3);
 }
 return '+'+normalized.replace(/(\d{3})(?=\d)/g,'$1 ');
}
function setContactPickerStatus(target,text,kind){
 if(target==='messages'){
  if(typeof setScheduledMessageStatus==='function')setScheduledMessageStatus(text,kind||'ok');
  return;
 }
 const status=$('birthdayContactStatus');
 if(!status)return;
 status.textContent=text||'';
 status.className='contact-picker-status'+(text?' show '+(kind||'ok'):'');
}
function applyPickedContact(name,phone,target){
 const cleanName=String(name||'').replace(/\s+/g,' ').trim();
 const cleanPhone=String(phone||'').trim();
 if(!cleanPhone){
  setContactPickerStatus(target,'Questo contatto non ha un numero di telefono: scegline un altro dalla rubrica oppure scrivi il numero a mano.','error');
  return false;
 }
 if(!normalizeWhatsAppPhone(cleanPhone)){
  setContactPickerStatus(target,'Il numero di questo contatto non sembra valido per WhatsApp: controllalo oppure scrivilo a mano, ad esempio 333 1234567.','error');
  return false;
 }
 const displayPhone=formatPhoneForDisplay(cleanPhone);
 if(target==='messages'){
  if(cleanName)document.getElementById('scheduledMessageName').value=cleanName;
  document.getElementById('scheduledMessagePhone').value=displayPhone;
  const select=document.getElementById('scheduledMessageContact');
  if(select)select.value='';
  setContactPickerStatus(target,'Contatto scelto dalla rubrica: '+(cleanName||'senza nome')+' · '+displayPhone+'. Controlla nome e numero, poi salva il messaggio.','ok');
  document.getElementById('scheduledMessageText')?.focus();
  return true;
 }
 if(cleanName){
  const parts=cleanName.split(' ');
  $('birthdayFirstName').value=parts[0];
  $('birthdayLastName').value=parts.slice(1).join(' ');
 }
 $('birthdayPhone').value=displayPhone;
 setContactPickerStatus(target,'Contatto scelto dalla rubrica: '+(cleanName||'senza nome')+' · '+displayPhone+'. Ora controlla la data di nascita e salva.','ok');
 if(!$('birthdayDate').value)$('birthdayDate').focus();
 return true;
}
window.geniaContactPicked=function(name,phone,target){
 applyPickedContact(name,phone,target==='messages'?'messages':'birthday');
};
window.geniaContactPickerCancelled=function(target){
 setContactPickerStatus(target==='messages'?'messages':'birthday','Scelta annullata: nome e numero non sono cambiati.','ok');
};
window.geniaContactPickerError=function(message,target){
 setContactPickerStatus(target==='messages'?'messages':'birthday',
  String(message||'Non è stato possibile aprire la rubrica. Scrivi nome e numero a mano.'),'error');
};
// Compatibilità con la pagina precedente dell'app Android.
window.geniaNativeBirthdayContact=function(name,phone){
 applyPickedContact(name,phone,'birthday');
};
async function openContactPicker(target){
 const safeTarget=target==='messages'?'messages':'birthday';
 if(window.GeniaNative&&typeof window.GeniaNative.openContactPicker==='function'){
  try{window.GeniaNative.openContactPicker(safeTarget);return;}
  catch(err){console.error('Giemia: apertura rubrica',err);}
 }
 if(window.GeniaNative){
  // App Android precedente: la rubrica esisteva solo per i compleanni.
  if(safeTarget==='birthday'&&typeof window.GeniaNative.pickBirthdayContact==='function'){
   window.GeniaNative.pickBirthdayContact();
   return;
  }
  setContactPickerStatus(safeTarget,'Per aprire la rubrica qui aggiorna Giemia Calendario all’ultima versione. Intanto scrivi nome e numero a mano'+(safeTarget==='messages'?', oppure scegli una persona già nei compleanni.':'.'),'error');
  return;
 }
 if(!navigator.contacts?.select){
  setContactPickerStatus(safeTarget,safeTarget==='messages'
   ?'Sul browser scrivi nome e numero a mano, oppure scegli dai compleanni.'
   :'Sul browser scrivi nome e numero a mano.','error');
  return;
 }
 try{
  const contacts=await navigator.contacts.select(['name','tel'],{multiple:false});
  if(!contacts?.length){window.geniaContactPickerCancelled(safeTarget);return;}
  const contact=contacts[0];
  const numbers=(Array.isArray(contact.tel)?contact.tel:[contact.tel]).filter(Boolean);
  if(!numbers.length){applyPickedContact(contact.name?.[0]||'','',safeTarget);return;}
  let phone=numbers[0];
  if(numbers.length>1){
   const choice=window.prompt('Questa persona ha più numeri. Scrivi il numero della riga giusta:\n'+numbers.map((n,i)=>(i+1)+'. '+formatPhoneForDisplay(n)).join('\n'),'1');
   if(choice===null){window.geniaContactPickerCancelled(safeTarget);return;}
   phone=numbers[Number(choice)-1];
   if(!phone){
    setContactPickerStatus(safeTarget,'Scelta non valida: tocca di nuovo “Scegli dalla rubrica” e scegli una delle righe numerate.','error');
    return;
   }
  }
  applyPickedContact(contact.name?.[0]||'',phone,safeTarget);
 }catch(err){
  if(err?.name==='AbortError')window.geniaContactPickerCancelled(safeTarget);
  else{
   console.error('Giemia: selezione contatto browser',err);
   setContactPickerStatus(safeTarget,'Non è stato possibile aprire la rubrica in questo browser. Scrivi nome e numero a mano.','error');
  }
 }
}
$('pickBirthdayContact').addEventListener('click',()=>openContactPicker('birthday'));
let editingEventId=null;
function eventEndTime(ev){const start=Number((ev.time||'09:00').slice(0,2))*60+Number((ev.time||'09:00').slice(3,5));const end=(start+eventDuration(ev))%1440;return String(Math.floor(end/60)).padStart(2,'0')+':'+String(end%60).padStart(2,'0');}
function openForm(focusTitle=true){editingEventId=null;$('formTitle').textContent='Aggiungi un impegno';$('eventName').value='';$('eventDate').value=selected;$('eventTime').value='09:00';$('eventEndTime').value='10:00';$('eventAllDay').checked=false;$('eventTime').disabled=false;$('eventEndTime').disabled=false;$('eventNotes').value='';document.querySelectorAll('[data-reminder-offset]').forEach(x=>x.checked=Number(x.dataset.reminderOffset)===30);if(focusTitle!==false)$('eventName').focus();}
function editEvent(id){const ev=events.find(x=>x.id===id);if(!ev)return;editingEventId=id;$('formTitle').textContent='Modifica impegno';$('eventName').value=ev.title;$('eventDate').value=ev.date;$('eventTime').value=ev.time||'09:00';$('eventEndTime').value=eventEndTime(ev);$('eventAllDay').checked=!!ev.allDay;$('eventTime').disabled=!!ev.allDay;$('eventEndTime').disabled=!!ev.allDay;$('eventCalendar').value=ev.calendarId;$('eventNotes').value=ev.notes||'';document.querySelectorAll('[data-reminder-offset]').forEach(x=>x.checked=(ev.reminderOffsets||[]).includes(Number(x.dataset.reminderOffset)));document.getElementById('eventForm').scrollIntoView({behavior:'smooth',block:'center'});}
$('newEvent').onclick=openForm;$('prev').onclick=()=>{view.setMonth(view.getMonth()-1);render()};$('next').onclick=()=>{view.setMonth(view.getMonth()+1);render()};
$('eventAllDay').addEventListener('change',()=>{const checked=$('eventAllDay').checked;$('eventTime').disabled=checked;$('eventEndTime').disabled=checked;if(checked){$('eventTime').value='';$('eventEndTime').value='';}else{if(!$('eventTime').value)$('eventTime').value='09:00';if(!$('eventEndTime').value)$('eventEndTime').value='10:00';}});
// Annulla torna davvero a "nuovo impegno": senza questo, il salvataggio
// successivo avrebbe sovrascritto l'impegno che si stava modificando.
$('cancelForm').onclick=()=>openForm(false);
$('form').onsubmit=e=>{e.preventDefault();const allDay=$('eventAllDay').checked;let duration=1440;if(!allDay){const toMinutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3,5));const start=toMinutes($('eventTime').value),end=toMinutes($('eventEndTime').value);if(!$('eventTime').value||!$('eventEndTime').value){alert('Inserisci sia l’ora di inizio sia l’ora di fine.');return;}duration=end-start;if(duration<=0)duration+=1440;if(duration>1440){alert('La durata non può superare 24 ore.');return;}}const previous=editingEventId?events.find(x=>x.id===editingEventId):null;const item={id:editingEventId||((crypto.randomUUID&&crypto.randomUUID())||String(Date.now())),cloudId:previous?.cloudId||null,title:$('eventName').value.trim(),date:$('eventDate').value,time:allDay?'':$('eventTime').value,durationMinutes:duration,allDay,endDate:allDay?(previous?.endDate||null):null,calendarId:$('eventCalendar').value,notes:$('eventNotes').value.trim(),reminderOffsets:[...new Set([...Array.from(document.querySelectorAll('[data-reminder-offset]:checked')).map(x=>Number(x.dataset.reminderOffset)),...(previous?.reminderOffsets||[]).map(Number).filter(x=>![15,30,60,1440].includes(x)&&Number.isInteger(x)&&x>=0&&x<=40320)])]};if(editingEventId){const i=events.findIndex(x=>x.id===editingEventId);if(i>=0)events[i]=item;}else events.push(item);editingEventId=null;selected=$('eventDate').value;view=new Date(selected+'T12:00:00');view.setDate(1);save([item.id]);showEventSavedToast(item,!!previous);$('form').reset();$('eventTime').value='09:00';$('eventEndTime').value='10:00';$('eventTime').disabled=false;$('eventEndTime').disabled=false;$('formTitle').textContent='Aggiungi un impegno';render()};
function moveCalendar(id,direction){
 const i=calendars.findIndex(c=>c.id===id),j=i+direction;if(i<0||j<0||j>=calendars.length)return;
 [calendars[i],calendars[j]]=[calendars[j],calendars[i]];save();render();
}
function geniaDialog({title,message='',fields=[],confirmText='Conferma',danger=false}){
 return new Promise(resolve=>{
  const backdrop=document.createElement('div');backdrop.className='genia-dialog-backdrop';
  const fieldHtml=fields.map((f,i)=>`<label for="geniaDialogField${i}">${esc(f.label)}</label><input id="geniaDialogField${i}" type="${f.type||'text'}" value="${esc(f.value||'')}" ${f.placeholder?'placeholder="'+esc(f.placeholder)+'"':''}>`).join('');
  backdrop.innerHTML=`<section class="genia-dialog" role="dialog" aria-modal="true"><h3>${esc(title)}</h3><p>${esc(message)}</p>${fieldHtml}<div class="genia-dialog-actions"><button type="button" class="secondary" data-dialog-cancel>Annulla</button><button type="button" class="${danger?'danger':''}" data-dialog-ok>${esc(confirmText)}</button></div></section>`;
  document.body.appendChild(backdrop);
  const finish=value=>{backdrop.remove();resolve(value)};
  backdrop.querySelector('[data-dialog-cancel]').addEventListener('click',()=>finish(null));
  backdrop.querySelector('[data-dialog-ok]').addEventListener('click',()=>finish(fields.map((f,i)=>backdrop.querySelector('#geniaDialogField'+i).value)));
  backdrop.addEventListener('click',e=>{if(e.target===backdrop)finish(null)});
  backdrop.querySelector('input')?.focus();
 });
}
async function editCalendar(id){
 const c=calendars.find(x=>x.id===id);if(!c||isProtectedCalendar(c))return;
 const values=await geniaDialog({title:'Modifica calendario',message:'Puoi cambiare il nome e il colore.',fields:[{label:'Nome del calendario',value:c.name},{label:'Colore esadecimale',value:c.color,placeholder:'#5276c7'}],confirmText:'Salva'});
 if(!values)return;
 const [name,color]=values;
 if(!name.trim()){await geniaDialog({title:'Nome non valido',message:'Il nome del calendario non può essere vuoto.',confirmText:'Ho capito'});return;}
 if(!/^#[0-9a-fA-F]{6}$/.test(color.trim())){await geniaDialog({title:'Colore non valido',message:'Inserisci un colore esadecimale valido, ad esempio #5276c7.',confirmText:'Ho capito'});return;}
 c.name=name.trim();c.color=color.trim();save();render();
}
async function deleteCalendar(id){
 const c=calendars.find(x=>x.id===id);if(!c||isProtectedCalendar(c))return;
 const count=events.filter(e=>e.calendarId===id).length;
 if(!confirm('ATTENZIONE\n\nVuoi eliminare il calendario “'+c.name+'”?'+(count?'\nVerranno eliminati anche '+count+' impegni presenti in questo calendario.':'')+'\n\nQuesta operazione non si può annullare.'))return;
 if(currentUser&&c.cloudId){
  const {error}=await supabaseClient.from('events').delete().eq('calendar_id',c.cloudId);
  if(error){console.error('Giemia: eliminazione impegni calendario',error);alert('Non è stato possibile eliminare gli impegni di questo calendario. Controlla la connessione e riprova.');return;}
  const {error:calError}=await supabaseClient.from('calendars').delete().eq('id',c.cloudId);
  if(calError){console.error('Giemia: eliminazione calendario',calError);alert('Non è stato possibile eliminare il calendario. Controlla la connessione e riprova.');return;}
 }
 events=events.filter(e=>e.calendarId!==id);calendars=calendars.filter(x=>x.id!==id);visible.delete(id);save();render();
}
$('addCalendar').onclick=async()=>{const values=await geniaDialog({title:'Nuovo calendario',fields:[{label:'Nome del calendario',value:''}],confirmText:'Crea'});if(!values||!values[0].trim())return;let id='cal-'+Date.now();calendars.push({id,name:values[0].trim(),color:colors[calendars.length%colors.length]});visible.add(id);save();render()};


/* Giemia AI: chat testuale con dettatura vocale del browser */
let geniaAIHistory=[];
let geniaAIPendingAction=null;
let geniaAIHistoryOwner='';
let geniaAIRecognition=null;
let geniaAIConversations=[];
let geniaAICurrentConversationId='';
function geniaAIStorageKey(){return 'genia_ai_chat_'+(currentUser?.id||'offline')}
function geniaAIConversationsKey(){return 'genia_ai_conversations_'+(currentUser?.id||'offline')}
function geniaAIActiveConversationKey(){return 'genia_ai_active_'+(currentUser?.id||'offline')}
function geniaAIPendingStorageKey(){return 'genia_ai_pending_'+(currentUser?.id||'offline')}
function geniaAINewConversationId(){return 'chat-'+Date.now()+'-'+Math.random().toString(36).slice(2,8)}
function geniaAICleanMessages(items){return Array.isArray(items)?items.filter(x=>x&&['user','model'].includes(x.role)&&typeof x.text==='string').slice(-24):[]}
function geniaAIConversationTitle(messages){
 const first=(messages||[]).find(x=>x.role==='user'&&x.text);
 return first?first.text.replace(/\\s+/g,' ').trim().slice(0,42)+(first.text.trim().length>42?'…':''):'Nuova conversazione';
}
function saveGeniaAIPendingAction(token){
 geniaAIPendingAction=token;
 try{localStorage.setItem(geniaAIPendingStorageKey(),JSON.stringify({token,expiresAt:Date.now()+5*60*1000}))}catch(err){console.warn('Giemia AI: conferma non salvata',err)}
}
function clearGeniaAIPendingAction(){
 geniaAIPendingAction=null;
 try{localStorage.removeItem(geniaAIPendingStorageKey())}catch{}
}
function loadGeniaAIPendingAction(){
 try{
  const saved=JSON.parse(localStorage.getItem(geniaAIPendingStorageKey())||'null');
  if(saved&&typeof saved.token==='string'&&Number(saved.expiresAt)>Date.now())geniaAIPendingAction=saved.token;
  else clearGeniaAIPendingAction();
 }catch{clearGeniaAIPendingAction()}
}
function loadGeniaAIHistory(){
 const owner=currentUser?.id||'offline';
 if(geniaAIHistoryOwner===owner)return;
 geniaAIHistoryOwner=owner;
 try{
  const saved=JSON.parse(localStorage.getItem(geniaAIConversationsKey())||'null');
  geniaAIConversations=Array.isArray(saved)?saved.filter(x=>x&&typeof x.id==='string').map(x=>({...x,messages:geniaAICleanMessages(x.messages)})):[];
  if(!geniaAIConversations.length){
   const legacy=JSON.parse(localStorage.getItem(geniaAIStorageKey())||'[]');
   const messages=geniaAICleanMessages(legacy);
   const id=geniaAINewConversationId();
   geniaAIConversations=[{id,title:geniaAIConversationTitle(messages),messages,updatedAt:Date.now()}];
  }
  const active=localStorage.getItem(geniaAIActiveConversationKey());
  geniaAICurrentConversationId=geniaAIConversations.some(x=>x.id===active)?active:geniaAIConversations.slice().sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0))[0].id;
  const current=geniaAIConversations.find(x=>x.id===geniaAICurrentConversationId);
  geniaAIHistory=current?current.messages.slice():[];
  saveGeniaAIHistory();
 }catch(err){
  console.warn('Giemia AI: archivio conversazioni non leggibile',err);
  geniaAIConversations=[];geniaAIHistory=[];geniaAICurrentConversationId=geniaAINewConversationId();
  saveGeniaAIHistory();
 }
 loadGeniaAIPendingAction();
 renderGeniaAIChat();
}
function saveGeniaAIHistory(){
 try{
  let current=geniaAIConversations.find(x=>x.id===geniaAICurrentConversationId);
  if(!current){current={id:geniaAICurrentConversationId||geniaAINewConversationId(),title:'Nuova conversazione',messages:[],updatedAt:Date.now()};geniaAICurrentConversationId=current.id;geniaAIConversations.unshift(current)}
  current.messages=geniaAIHistory.slice(-24);
  current.title=geniaAIConversationTitle(current.messages);
  current.updatedAt=Date.now();
  geniaAIConversations.sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0));
  localStorage.setItem(geniaAIConversationsKey(),JSON.stringify(geniaAIConversations.slice(0,100)));
  localStorage.setItem(geniaAIActiveConversationKey(),geniaAICurrentConversationId);
  localStorage.setItem(geniaAIStorageKey(),JSON.stringify(geniaAIHistory.slice(-24)));
  renderGeniaAIConversationList();
 }catch(err){console.warn('Giemia AI: cronologia non salvata',err)}
}
function renderGeniaAIConversationList(){
 const list=$('geniaAIConversationList');if(!list)return;
 list.replaceChildren();
 if(!geniaAIConversations.length){const empty=document.createElement('div');empty.className='genia-ai-conversations-empty';empty.textContent='Non ci sono ancora conversazioni salvate.';list.append(empty);return}
 geniaAIConversations.slice().sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0)).forEach(item=>{
  const button=document.createElement('button');button.type='button';button.className='genia-ai-conversation-item'+(item.id===geniaAICurrentConversationId?' active':'');
  const title=document.createElement('span');title.textContent=item.title||'Nuova conversazione';
  const date=document.createElement('small');date.textContent=item.updatedAt?new Date(item.updatedAt).toLocaleDateString('it-IT',{day:'2-digit',month:'2-digit'}):'';
  button.append(title,date);button.addEventListener('click',()=>openGeniaAIConversation(item.id));list.append(button);
 });
}
function openGeniaAIConversations(){const panel=$('geniaAIConversations');if(panel)panel.hidden=false;renderGeniaAIConversationList()}
function closeGeniaAIConversations(){const panel=$('geniaAIConversations');if(panel)panel.hidden=true}
function stopGeniaAIForConversationSwitch(){
 geniaAIVoiceConversation=false;geniaAIVoiceSessionHasExchange=false;stopGeniaAIListening();stopGeniaAIVoice();releaseGeniaAIWakeLock();clearGeniaAIPendingAction();
}
function openGeniaAIConversation(id){
 const selected=geniaAIConversations.find(x=>x.id===id);if(!selected)return;
 stopGeniaAIForConversationSwitch();geniaAICurrentConversationId=id;geniaAIHistory=selected.messages.slice();
 try{localStorage.setItem(geniaAIActiveConversationKey(),id)}catch{}
 renderGeniaAIChat();renderGeniaAIConversationList();closeGeniaAIConversations();
 $('geniaAIStatus').textContent='Conversazione riaperta. Puoi continuare da dove eri rimasto.';
}
function startNewGeniaAIConversation(){
 stopGeniaAIForConversationSwitch();geniaAICurrentConversationId=geniaAINewConversationId();geniaAIHistory=[];
 geniaAIConversations.unshift({id:geniaAICurrentConversationId,title:'Nuova conversazione',messages:[],updatedAt:Date.now()});
 saveGeniaAIHistory();renderGeniaAIChat();closeGeniaAIConversations();
 $('geniaAIInput').value='';$('geniaAIStatus').textContent='Nuova conversazione pronta. Di cosa vuoi parlare?';
}

/* Sintesi vocale gratuita tramite le voci già presenti nel browser/telefono */
let geniaAIVoiceWakeLock=null;
let geniaAIWakeLockRequest=null;
async function acquireGeniaAIWakeLock(){
 if(!('wakeLock' in navigator)||!geniaAIVoiceConversation||document.visibilityState!=='visible')return;
 if(geniaAIVoiceWakeLock&&!geniaAIVoiceWakeLock.released)return;
 if(geniaAIWakeLockRequest)return geniaAIWakeLockRequest;
 geniaAIWakeLockRequest=(async()=>{
  try{
   const lock=await navigator.wakeLock.request('screen');
   geniaAIVoiceWakeLock=lock;
   lock.addEventListener('release',()=>{
    if(geniaAIVoiceWakeLock===lock)geniaAIVoiceWakeLock=null;
    if(geniaAIVoiceConversation&&document.visibilityState==='visible')setTimeout(()=>acquireGeniaAIWakeLock(),250);
   },{once:true});
  }catch(err){console.warn('Giemia: impossibile mantenere acceso lo schermo',err)}
  finally{geniaAIWakeLockRequest=null}
 })();
 return geniaAIWakeLockRequest;
}
async function releaseGeniaAIWakeLock(){
 const lock=geniaAIVoiceWakeLock;geniaAIVoiceWakeLock=null;
 if(!lock)return;
 try{await lock.release()}catch(err){console.warn('Giemia: rilascio wake lock non riuscito',err)}
}
document.addEventListener('visibilitychange',()=>{
 if(document.visibilityState==='visible'&&geniaAIVoiceConversation)acquireGeniaAIWakeLock();
});
let geniaAIVoiceEnabled=localStorage.getItem('genia_ai_voice_enabled')==='true';
function updateGeniaAIVoiceButton(){
 const button=$('geniaAIVoiceToggle');if(!button)return;
 button.textContent=geniaAIVoiceEnabled?'🔊 Voce attivata':'🔇 Voce disattivata';
 button.classList.toggle('active',geniaAIVoiceEnabled);
 button.setAttribute('aria-pressed',String(geniaAIVoiceEnabled));
}
let geniaAIVoiceConversation=false;
let geniaAIVoiceSessionHasExchange=false;
let geniaAIRecognitionError='';
function stopGeniaAIListening(){
 if(window.GeniaNative){try{window.GeniaNative.stopSpeechInput()}catch{}}
 if(geniaAIRecognition){const active=geniaAIRecognition;geniaAIRecognition=null;try{active.onend=null;active.stop()}catch{}}
 const button=$('geniaAIMic');if(button){button.classList.remove('recording');button.textContent='〰'}
}
function stopGeniaAIVoice(){
 if(window.GeniaNative){try{window.GeniaNative.stopSpeechOutput()}catch{}}
 if('speechSynthesis' in window)window.speechSynthesis.cancel();
}
function normalizeGeniaVoiceText(text){
 return String(text||'')
  .replace(/\beugenia\b/gi,'Giemia')
  .replace(/\b(genio|genìo)\b/gi,'Giemia');
}
function startGeniaAIListening(){
 if(window.GeniaNative){
  if(!geniaAIVoiceConversation||!geniaAIVoiceEnabled)return;
  acquireGeniaAIWakeLock();
  const button=$('geniaAIMic');if(button){button.classList.add('recording');button.textContent='■'}
  $('geniaAIStatus').textContent='Giemia ti ascolta. Parla quando vuoi.';
  window.GeniaNative.startSpeechInput();
  return;
 }
 const SpeechRecognition=window.SpeechRecognition||window.webkitSpeechRecognition;
 const status=$('geniaAIStatus'),button=$('geniaAIMic'),input=$('geniaAIInput');
 if(!geniaAIVoiceConversation||!geniaAIVoiceEnabled||geniaAIRecognition)return;
 if(!SpeechRecognition){status.textContent='Il riconoscimento vocale non è disponibile in questo browser. Usa Chrome.';geniaAIVoiceConversation=false;releaseGeniaAIWakeLock();return}
 acquireGeniaAIWakeLock();
 geniaAIRecognitionError='';
 const recognition=new SpeechRecognition();geniaAIRecognition=recognition;
 recognition.lang='it-IT';recognition.interimResults=true;recognition.continuous=true;recognition.maxAlternatives=1;
 let finalText='',hadSpeech=false,silenceTimer=null,sent=false;
 const sendRecognizedText=()=>{
  if(sent)return;
  const recognizedText=normalizeGeniaVoiceText(finalText||input.value||'').trim();
  if(!hadSpeech||!recognizedText){
   if(hadSpeech){silenceTimer=setTimeout(sendRecognizedText,500);return;}
   return;
  }
  sent=true;
  if(silenceTimer)clearTimeout(silenceTimer);
  input.value=recognizedText;
  if(geniaAIRecognition===recognition)geniaAIRecognition=null;
  button.classList.remove('recording');button.textContent='〰';
  status.textContent='Invio del messaggio…';
  try{recognition.stop()}catch{}
  sendGeniaAIMessage();
 };
 const finishAfterSilence=()=>{
  if(silenceTimer)clearTimeout(silenceTimer);
  silenceTimer=setTimeout(sendRecognizedText,1700);
 };
 button.classList.add('recording');button.textContent='■';
 status.textContent='Giemia ti ascolta. Quando finisci di parlare, invierà il messaggio automaticamente.';
 recognition.onresult=event=>{
  let interim='';
  for(let i=event.resultIndex;i<event.results.length;i++){
   const transcript=event.results[i][0].transcript;
   if(transcript&&transcript.trim())hadSpeech=true;
   if(event.results[i].isFinal)finalText+=transcript+' ';else interim+=transcript;
  }
  input.value=normalizeGeniaVoiceText(finalText+interim).trim();
  finalText=normalizeGeniaVoiceText(finalText);
  if(hadSpeech)finishAfterSilence();
 };
 recognition.onerror=event=>{
  geniaAIRecognitionError=event.error||'';
  if(event.error==='not-allowed'||event.error==='service-not-allowed'){
   geniaAIVoiceConversation=false;status.textContent='Permetti a Chrome di usare il microfono per continuare.';
  }else if(event.error!=='no-speech'&&event.error!=='aborted'){
   status.textContent='Il microfono ha avuto un problema. Riprovo ad ascoltare…';
  }
 };
 recognition.onend=()=>{
   if(geniaAIRecognition===recognition)geniaAIRecognition=null;
   if(sent)return;
   button.classList.remove('recording');button.textContent='〰';
   if(hadSpeech&&String(input.value||finalText).trim()){
    if(!silenceTimer)finishAfterSilence();
    return;
   }
   if(silenceTimer){clearTimeout(silenceTimer);silenceTimer=null;}
   if(geniaAIVoiceConversation&&geniaAIVoiceEnabled){
    if(geniaAIRecognitionError==='not-allowed'||geniaAIRecognitionError==='service-not-allowed')return;
    status.textContent='Giemia ti ascolta…';
    setTimeout(()=>startGeniaAIListening(),geniaAIRecognitionError==='no-speech'?900:500);
   }else if(!hadSpeech&&status.textContent.indexOf('Riprovo')<0){
    status.textContent='Non ho riconosciuto parole. Premi il microfono e riprova.';
   }
  };;
 try{recognition.start()}catch(err){
  if(geniaAIRecognition===recognition)geniaAIRecognition=null;
  button.classList.remove('recording');button.textContent='〰';
  status.textContent='Non riesco ad avviare il microfono. Premi di nuovo il microfono.';
 }
}
function removeGeniaSpeechEmoji(text){
 return String(text||'')
  .replace(/https?:\/\/\S+/gi,' ')
  .replace(/!\[[^\]]*\]\([^)]*\)/g,' ')
  .replace(/\[([^\]]+)\]\([^)]*\)/g,'$1')
  .replace(/<[^>]*>/g,' ')
  .replace(/:[a-z0-9_+-]{2,}:/gi,' ')
  .replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u20E3\uFE0E\uFE0F\u200D]/gu,' ')
  .replace(/[\u2600-\u27BF]/g,' ')
  .replace(/[\\*_#>`~|]/g,' ')
  .replace(/\s{2,}/g,' ')
  .trim();
}
function isGeniaConversationFarewell(text){
 const value=normalizeGeniaVoiceText(String(text||''))
  .toLocaleLowerCase('it-IT')
  .replace(/[’']/g,"'")
  .replace(/[.,!?…;:]+/g,' ')
  .replace(/\s+/g,' ')
  .trim();
 if(!value)return false;
 // Congedi espliciti, riconosciuti anche se sono la prima frase pronunciata.
 const explicitFarewell=/^(?:(?:no|no grazie|no grazie mille|no niente|niente|non serve|non mi serve|non ho altro|non ho altre domande|lascia stare|ok|okay|va bene|perfetto|bene|a posto|grazie|molte grazie|ti ringrazio)\s+)*(?:ciao\s+(?:a presto|alla prossima|ci sentiamo|ci vediamo|buona giornata|buona serata|buonanotte)|ciao\s+e\s+grazie|arrivederci|a presto|a dopo|alla prossima|ci sentiamo|ci vediamo|ci aggiorniamo|ti saluto|un saluto|buon proseguimento|buona continuazione|buon lavoro|buona giornata|buona serata|buonanotte|basta così|basta|stop|fine|per oggi basta|per ora basta|per adesso è tutto|è tutto|abbiamo finito|chiudi conversazione)(?:\s+(?:giemia|e grazie|grazie|a presto))*$/;
 if(explicitFarewell.test(value))return true;
 // "Ciao", "grazie", "niente" da soli sono ambigui: all'avvio salutano;
 // dopo almeno uno scambio possono invece indicare che l'utente ha finito.
 const hasPreviousExchange=geniaAIVoiceConversation?geniaAIVoiceSessionHasExchange:geniaAIHistory.filter(item=>item&&['user','model'].includes(item.role)).length>1;
 if(!hasPreviousExchange)return false;
 return /^(?:(?:no|ok|okay|va bene|d'accordo|perfetto|bene|grazie|molte grazie|ti ringrazio|a posto|niente|no niente|non serve|non mi serve|per oggi basta|per ora basta|abbiamo finito)\s+)*(?:ciao|ciao giemia|arrivederci|a presto|a dopo|alla prossima|ci sentiamo|ci vediamo|buona giornata|buona serata|buonanotte|basta così|basta|stop|fine)(?:\s+(?:giemia|e grazie|grazie|a presto))*$/.test(value)
  || /^(?:ok|okay|va bene|d'accordo|perfetto|bene|grazie|molte grazie|ti ringrazio|a posto|niente|no niente|no grazie|niente grazie|non serve|non mi serve|non ho altro|non ho altre domande|per oggi basta|per ora basta|per adesso è tutto|è tutto|abbiamo finito|basta così|basta|stop|fine)$/.test(value);
}
window.geniaStartNativeVoiceSession=function(){
 geniaAIVoiceEnabled=true;geniaAIVoiceConversation=true;geniaAIVoiceSessionHasExchange=false;
 try{localStorage.setItem('genia_ai_voice_enabled','true')}catch{}
 updateGeniaAIVoiceButton();startGeniaAIListening();
};
window.geniaNativeNotificationPermission=function(granted){
 if(granted)syncNativeReminders();
 // Rilegge lo stato vero dal telefono e aggiorna pulsanti e testi.
 if(typeof refreshPushStatus==='function')refreshPushStatus();
 const status=$('notificationStatus');
 if(status&&!nativeNotificationStatus())status.textContent=granted?'Permesso notifiche Android attivo. Gli appuntamenti con promemoria verranno programmati sul telefono.':'Permesso notifiche negato. Attivalo nelle impostazioni Android di Giemia Calendario.';
};
// Nomi sezione usati dal lato nativo -> nomi vista interni.
const GENIA_SECTION_VIEWS={home:'home',calendar:'calendar',birthdays:'birthdays',deadlines:'deadlines',messages:'messages',shifts:'workshifts',workshifts:'workshifts',cycle:'cycle'};
function geniaShowSectionView(viewName){
 if(geniaShowView){geniaShowView(viewName);return;}
 const button=document.querySelector('[data-genia-section="'+viewName+'"]');
 if(button){button.click();return;}
 // Ripiego se la navigazione non è ancora pronta: mostra solo la sezione giusta.
 const ids={home:'homeDashboard',calendar:'calendarWorkspace',birthdays:'birthdaysWorkspace',workshifts:'workShiftsWorkspace',cycle:'cycleWorkspace',deadlines:'deadlinesWorkspace',messages:'messagesWorkspace'};
 Object.entries(ids).forEach(([name,id])=>{const el=document.getElementById(id);if(el)el.hidden=name!==viewName;});
 geniaCurrentView=viewName;
 if(viewName==='deadlines'&&typeof renderDeadlinesWorkspace==='function')renderDeadlinesWorkspace();
 if(viewName==='messages'&&typeof renderScheduledMessagesWorkspace==='function')renderScheduledMessagesWorkspace();
 if(viewName==='workshifts'&&typeof renderWorkShiftWorkspace==='function')renderWorkShiftWorkspace();
 if(viewName==='cycle'&&typeof renderCycleWorkspace==='function')renderCycleWorkspace();
}
function highlightNativeTarget(element){
 if(!element)return;
 element.scrollIntoView({behavior:'smooth',block:'center'});
 const previousOutline=element.style.outline,previousBackground=element.style.backgroundColor;
 element.style.outline='2px solid #7fabff';
 element.style.backgroundColor='#23406f';
 setTimeout(()=>{element.style.outline=previousOutline;element.style.backgroundColor=previousBackground;},3500);
}
window.geniaOpenNativeSection=function(section,id){
 const viewName=GENIA_SECTION_VIEWS[String(section||'')]||'home';
 geniaShowSectionView(viewName);
 if(typeof closeDrawer==='function')closeDrawer();
 if(id===undefined||id===null||id==='')return;
 const wanted=String(id);
 requestAnimationFrame(()=>{
  if(viewName==='birthdays'){
   const birthday=birthdays.find(b=>String(b.cloudId||b.id)===wanted||String(b.id)===wanted);
   if(!birthday)return;
   // Senza numero WhatsApp si apre subito il modulo per aggiungerlo.
   if(!normalizeWhatsAppPhone(birthday.phone)){openBirthdayForm(birthday);return;}
   const button=[...document.querySelectorAll('button[data-birthday-edit]')].find(b=>String(b.dataset.birthdayEdit)===String(birthday.id));
   highlightNativeTarget(button?.closest('.birthday-row'));
  }else if(viewName==='messages'){
   const button=[...document.querySelectorAll('button[data-message-action]')].find(b=>String(b.dataset.id)===wanted);
   highlightNativeTarget(button?.closest('.message-row'));
  }else if(viewName==='deadlines'){
   const button=[...document.querySelectorAll('button[data-deadline-action]')].find(b=>String(b.dataset.id)===wanted);
   highlightNativeTarget(button?.closest('.deadline-row'));
  }
 });
};
window.geniaOpenNativeEvent=function(eventId,dateStr){
 const ev=eventId?events.find(e=>String(e.cloudId||e.id)===String(eventId)||String(e.id)===String(eventId)):null;
 const validDate=/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr||''))&&!Number.isNaN(new Date(String(dateStr)+'T12:00:00').getTime())?String(dateStr):'';
 const date=validDate||ev?.date||'';
 if(!date)return false;
 // Apre il Calendario sul giorno dell'evento.
 selected=date;
 view=new Date(date+'T12:00:00');view.setDate(1);
 geniaShowSectionView('calendar');
 if(typeof closeDrawer==='function')closeDrawer();
 render();
 const dateField=$('eventDate');if(dateField)dateField.value=selected;
 if(ev)showEventSavedToast(ev,'reminder');
 return true;
};
// Tasto Indietro Android: true = gestito qui, false = Android può uscire.
window.geniaHandleBack=function(){
 // 1) Finestre aperte sopra tutto.
 const dialog=document.querySelector('.genia-dialog-backdrop');
 if(dialog){const cancel=dialog.querySelector('[data-dialog-cancel]');if(cancel)cancel.click();else dialog.remove();return true;}
 const summary=document.querySelector('.event-summary-backdrop');
 if(summary){summary.remove();return true;}
 const notificationEvent=document.getElementById('notificationEventBackdrop');
 if(notificationEvent){notificationEvent.remove();return true;}
 // 2) Menu laterale aperto.
 const drawer=$('sideDrawer');
 if(drawer&&drawer.classList.contains('open')){closeDrawer();return true;}
 // 3) Pannello conversazioni dell'assistente.
 const conversations=$('geniaAIConversations');
 if(conversations&&!conversations.hidden){closeGeniaAIConversations();return true;}
 // 4) Moduli aperti o in modifica: Annulla, senza perdere la sezione.
 const birthdayForm=$('birthdayForm');
 if(birthdayForm&&!birthdayForm.hidden){closeBirthdayForm();return true;}
 const deadlinesWorkspace=document.getElementById('deadlinesWorkspace');
 if(deadlinesWorkspace&&!deadlinesWorkspace.hidden&&editingDeadlineId){resetDeadlineForm();return true;}
 const messagesWorkspace=document.getElementById('messagesWorkspace');
 if(messagesWorkspace&&!messagesWorkspace.hidden&&editingScheduledMessageId){resetScheduledMessageForm();setScheduledMessageStatus('Modifica annullata.','ok');return true;}
 const calendarWorkspace=document.getElementById('calendarWorkspace');
 if(calendarWorkspace&&!calendarWorkspace.hidden&&editingEventId){openForm(false);return true;}
 // 5) Da una sezione si torna alla Home; in Home decide Android.
 const authScreen=$('authScreen');
 if(authScreen&&!authScreen.hidden)return false;
 const visibleView=geniaCurrentView&&geniaCurrentView!=='home'?geniaCurrentView:(()=>{
  const ids={calendar:'calendarWorkspace',birthdays:'birthdaysWorkspace',workshifts:'workShiftsWorkspace',cycle:'cycleWorkspace',deadlines:'deadlinesWorkspace',messages:'messagesWorkspace'};
  const found=Object.entries(ids).find(([,id])=>{const el=document.getElementById(id);return el&&!el.hidden;});
  return found?found[0]:'home';
 })();
 if(visibleView!=='home'){geniaShowSectionView('home');return true;}
 return false;
};
window.geniaNativeVoiceStatus=function(message){
 const status=$('geniaAIStatus');if(status)status.textContent=String(message||'');
};
window.geniaNativeVoicePermissionGranted=function(){
 if(geniaAIVoiceConversation&&geniaAIVoiceEnabled){
  const status=$('geniaAIStatus');if(status)status.textContent='Permesso microfono attivo. Ti ascolto…';
  setTimeout(()=>startGeniaAIListening(),250);
 }
};
window.geniaNativeVoicePermissionDenied=function(){
 geniaAIVoiceConversation=false;
 const button=$('geniaAIMic');if(button){button.classList.remove('recording');button.textContent='〰'}
 const status=$('geniaAIStatus');if(status)status.textContent='Per parlare con Giemia devi autorizzare il microfono nelle impostazioni Android.';
};
window.geniaNativeVoiceInput=function(text){
 if(!geniaAIVoiceConversation)return;
 const input=$('geniaAIInput'),button=$('geniaAIMic'),status=$('geniaAIStatus');
 if(!input)return;
 input.value=normalizeGeniaVoiceText(String(text||'')).trim();
 if(button){button.classList.remove('recording');button.textContent='〰'}
 if(!input.value){if(geniaAIVoiceConversation)startGeniaAIListening();return}
 if(status)status.textContent='Invio del messaggio…';
 sendGeniaAIMessage();
};
window.geniaNativeVoiceError=function(error){
 const status=$('geniaAIStatus'),button=$('geniaAIMic');
 if(button){button.classList.remove('recording');button.textContent='〰'}
 if(error===6||error===7||error==='empty'){
  if(status)status.textContent='Non ho rilevato parole. Riprovo: parla dopo il segnale di ascolto.';
  if(geniaAIVoiceConversation&&geniaAIVoiceEnabled)setTimeout(()=>startGeniaAIListening(),900);
 }else if(error===9||error==='not-allowed'||error==='service-not-allowed'){
  geniaAIVoiceConversation=false;stopGeniaAIListening();releaseGeniaAIWakeLock();
  if(status)status.textContent='Il microfono non è autorizzato. Consenti a Giemia l’accesso al microfono nelle impostazioni Android.';
 }else if(error==='unavailable'){
  geniaAIVoiceConversation=false;stopGeniaAIListening();releaseGeniaAIWakeLock();
  if(status)status.textContent='Il servizio di riconoscimento vocale non è disponibile sul telefono. Verifica che il servizio Google per la dettatura sia attivo.';
 }else{
  if(status)status.textContent='Il riconoscimento vocale ha avuto un problema. Riprovo ad ascoltare…';
  if(geniaAIVoiceConversation&&geniaAIVoiceEnabled)setTimeout(()=>startGeniaAIListening(),1200);
 }
};
function speakGeniaAIReply(text){
 if(!geniaAIVoiceEnabled){
  if(geniaAIVoiceConversation)startGeniaAIListening();
  return;
 }
 stopGeniaAIListening();stopGeniaAIVoice();
 const spoken=removeGeniaSpeechEmoji(String(text||'').replace(/\bGiemia\b/gi,'Giè-mia'));
 if(!spoken){if(geniaAIVoiceConversation)startGeniaAIListening();return}
 if(window.GeniaNative){
  acquireGeniaAIWakeLock();
  window.GeniaNative.speakText(spoken);
  return;
 }
 if(!('speechSynthesis' in window)||typeof SpeechSynthesisUtterance==='undefined'){
  const status=$('geniaAIStatus');if(status)status.textContent='Sintesi vocale non disponibile in questo browser.';
  if(geniaAIVoiceConversation)startGeniaAIListening();
  return;
 }
 const utterance=new SpeechSynthesisUtterance(spoken);
 utterance.lang='it-IT';utterance.rate=1.0;utterance.pitch=1;
 const voices=window.speechSynthesis.getVoices();
 const italian=voices.find(v=>/^it(-|_)/i.test(v.lang));
 if(italian)utterance.voice=italian;
 utterance.onstart=()=>acquireGeniaAIWakeLock();
 utterance.onend=()=>{if(geniaAIVoiceConversation&&geniaAIVoiceEnabled)startGeniaAIListening()};
 utterance.onerror=()=>{const status=$('geniaAIStatus');if(status)status.textContent='Non riesco a riprodurre la voce. Controlla il volume multimediale.';if(geniaAIVoiceConversation&&geniaAIVoiceEnabled)startGeniaAIListening()};
 window.speechSynthesis.speak(utterance);
}
window.geniaNativeSpeechFinished=function(success){
 if(!success){const status=$('geniaAIStatus');if(status)status.textContent='Sintesi vocale Android non disponibile. Controlla il motore vocale e il volume multimediale.'}
 if(geniaAIVoiceConversation&&geniaAIVoiceEnabled)startGeniaAIListening();
};
async function copyGeniaAIMessage(text,button){
 const original=button.textContent;
 try{
  if(navigator.clipboard&&window.isSecureContext){await navigator.clipboard.writeText(text)}
  else{
   const area=document.createElement('textarea');area.value=text;area.style.position='fixed';area.style.opacity='0';document.body.append(area);area.select();
   const copied=document.execCommand('copy');area.remove();if(!copied)throw new Error('Copia non disponibile');
  }
  button.textContent='Copiato ✓';const status=$('geniaAIStatus');if(status)status.textContent='Risposta copiata negli appunti.';
  setTimeout(()=>{if(button.isConnected)button.textContent=original},1600);
 }catch(err){
  const status=$('geniaAIStatus');if(status)status.textContent='Non sono riuscita a copiare il messaggio. Riprova.';
 }
}
let geniaAIPendingAttachment=null;
async function loadGeniaAIScript(src){
 return new Promise((resolve,reject)=>{
  const existing=[...document.scripts].find(x=>x.src===src);
  if(existing){if(existing.dataset.loaded==='true')return resolve();existing.addEventListener('load',resolve,{once:true});existing.addEventListener('error',reject,{once:true});return;}
  const script=document.createElement('script');script.src=src;script.async=true;
  script.onload=()=>{script.dataset.loaded='true';resolve()};script.onerror=reject;document.head.append(script);
 });
}
async function readGeniaAIFile(file){
 if(!file)throw new Error('Seleziona un file.');
 if(file.size>6*1024*1024)throw new Error('Il file supera 6 MB. Riduci le dimensioni e riprova.');
 const name=file.name||'documento',lower=name.toLocaleLowerCase('it-IT');
 if(/\.(jpe?g|png|pdf)$/i.test(lower)){
  const mime=/\.pdf$/i.test(lower)?'application/pdf':/\.png$/i.test(lower)?'image/png':'image/jpeg';
  const dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||''));reader.onerror=()=>reject(new Error('Non riesco a leggere il file.'));reader.readAsDataURL(file)});
  return {name,attachments:[{mimeType:mime,data:String(dataUrl).split(',')[1]||''}],attachmentText:''};
 }
 if(/\.txt$|\.csv$/i.test(lower))return {name,attachments:[],attachmentText:await file.text()};
 if(/\.xlsx$/i.test(lower)){
  await loadGeniaAIScript('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js');
  if(!window.XLSX)throw new Error('Non riesco ad aprire il file Excel.');
  const book=window.XLSX.read(await file.arrayBuffer(),{type:'array'});
  const text=book.SheetNames.map(sheet=>'FOGLIO: '+sheet+'\n'+window.XLSX.utils.sheet_to_csv(book.Sheets[sheet])).join('\n\n');
  return {name,attachments:[],attachmentText:text};
 }
 if(/\.docx$/i.test(lower)){
  await loadGeniaAIScript('https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js');
  if(!window.mammoth)throw new Error('Non riesco ad aprire il documento Word.');
  const result=await window.mammoth.extractRawText({arrayBuffer:await file.arrayBuffer()});
  return {name,attachments:[],attachmentText:result.value||''};
 }
 throw new Error('Formato non supportato. Usa JPG, PNG, PDF, TXT, CSV, XLSX o DOCX.');
}
async function handleGeniaAIAttachment(file){
 const status=$('geniaAIStatus'),info=$('geniaAIAttachmentInfo'),input=$('geniaAIInput');
 try{
  status.textContent='Sto preparando il file…';
  const parsed=await readGeniaAIFile(file);
  geniaAIPendingAttachment=parsed;
  info.hidden=false;info.textContent='📎 '+parsed.name+' · pronto per l’analisi';
  input.value='Analizza il file allegato. Estrai i compleanni oppure i turni di lavoro, prepara un riepilogo da controllare e NON inserire ancora nulla nel calendario: aspetta la mia conferma.';
  await sendGeniaAIMessage();
 }catch(err){status.textContent=err.message||'Non riesco a leggere questo file.'}
}
function renderGeniaAIChat(){
 const log=$('geniaAIChat');if(!log)return;
 log.replaceChildren();
 if(!geniaAIHistory.length){
  const welcome=document.createElement('div');welcome.className='genia-ai-msg model';welcome.textContent='Ciao! Sono Giemia. Puoi scrivermi oppure premere il microfono per dettare un messaggio.';log.append(welcome);
 }else{
  geniaAIHistory.slice(-24).forEach(item=>{
   const bubble=document.createElement('div');bubble.className='genia-ai-msg '+(item.role==='user'?'user':'model');bubble.textContent=item.text;
   if(item.role==='model'){
    const wrap=document.createElement('div');wrap.className='genia-ai-answer';wrap.append(bubble);
    const copy=document.createElement('button');copy.type='button';copy.className='genia-ai-copy';copy.textContent='Copia';copy.setAttribute('aria-label','Copia tutta la risposta di Giemia');
    copy.addEventListener('click',()=>copyGeniaAIMessage(item.text,copy));wrap.append(copy);log.append(wrap);
   }else log.append(bubble);
  });
 }
 log.scrollTop=log.scrollHeight;
 renderGeniaAIConversationList();
}
async function sendGeniaAIMessage(){
 const input=$('geniaAIInput'),status=$('geniaAIStatus'),send=$('geniaAISend'),mic=$('geniaAIMic');
 const message=input.value.trim();if(!message)return;
 if(!currentUser||!supabaseClient){status.textContent='Per parlare con Giemia accedi prima con il tuo account.';return}
 loadGeniaAIHistory();
 geniaAIHistory.push({role:'user',text:message});saveGeniaAIHistory();renderGeniaAIChat();
 input.value='';send.disabled=true;mic.disabled=true;status.textContent='Giemia sta pensando…';
 if(isGeniaConversationFarewell(message)){
  geniaAIVoiceConversation=false;stopGeniaAIListening();stopGeniaAIVoice();releaseGeniaAIWakeLock();
  const farewell='Va bene, a presto!';geniaAIHistory.push({role:'model',text:farewell});geniaAIHistory=geniaAIHistory.slice(-24);saveGeniaAIHistory();renderGeniaAIChat();
  status.textContent='Conversazione conclusa. Giemia torna in ascolto.';
  send.disabled=false;mic.disabled=false;speakGeniaAIReply(farewell);
  return;
 }
 try{
  const {data:{session},error:sessionError}=await supabaseClient.auth.getSession();
  if(sessionError||!session?.access_token)throw new Error('Sessione scaduta. Esci e accedi nuovamente.');
  const confirmText=/^(s[iì]|confermo|conferma|procedi|vai|ok|va bene|sì, procedi)[.! ]*$/i.test(message);
  const cancelText=/^(no|annulla|cancella|lascia stare)[.! ]*$/i.test(message);
  const confirmToken=geniaAIPendingAction&&confirmText?geniaAIPendingAction:null;
  if(cancelText){clearGeniaAIPendingAction();geniaAIPendingAttachment=null;const fileInfo=$('geniaAIAttachmentInfo');if(fileInfo){fileInfo.hidden=true;fileInfo.textContent=''}}
  const response=await fetch(SUPABASE_URL+'/functions/v1/genia-ai',{
   method:'POST',
   headers:{'Content-Type':'application/json','Authorization':'Bearer '+session.access_token,'apikey':SUPABASE_KEY},
   body:JSON.stringify({messages:geniaAIHistory.slice(-16),...(confirmToken?{confirm_action:confirmToken}:{}),...(geniaAIPendingAttachment?{attachments:geniaAIPendingAttachment.attachments,attachment_text:geniaAIPendingAttachment.attachmentText}: {})})
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(result.error||'Servizio AI momentaneamente non disponibile.');
  if(typeof result.reply!=='string'||!result.reply.trim())throw new Error('Giemia non ha restituito una risposta. Riprova.');
  if(result.action?.type==='pending_update'&&typeof result.action.token==='string')saveGeniaAIPendingAction(result.action.token);
  if(['updated','deleted','birthday_updated','birthday_deleted','birthday_created'].includes(result.action?.type))clearGeniaAIPendingAction();
  if(geniaAIVoiceConversation)geniaAIVoiceSessionHasExchange=true;
  geniaAIHistory.push({role:'model',text:result.reply.trim()});geniaAIHistory=geniaAIHistory.slice(-24);saveGeniaAIHistory();renderGeniaAIChat();
  speakGeniaAIReply(result.reply.trim());
  const actionType=result.action?.type||'';
  if(confirmText&&['created','birthday_created'].includes(actionType)){geniaAIPendingAttachment=null;const fileInfo=$('geniaAIAttachmentInfo');if(fileInfo){fileInfo.hidden=true;fileInfo.textContent=''}}
  if(['birthday_created','birthday_updated','birthday_deleted'].includes(actionType)){
    status.textContent='Rubrica compleanni aggiornata. Aggiorno il calendario…';
    try{await loadCloudBirthdays();status.textContent='Rubrica compleanni aggiornata correttamente.'}
    catch(refreshErr){console.warn('Giemia AI: aggiornamento rubrica compleanni',refreshErr);status.textContent='Modifica salvata. Riapri la rubrica per aggiornare la vista.'}
  }else if(['created','updated','deleted'].includes(actionType)){
    status.textContent=actionType==='deleted'?'Appuntamento eliminato. Sincronizzo Google…':actionType==='updated'?'Appuntamento aggiornato. Sincronizzo Google…':'Appuntamento salvato in Giemia. Aggiorno il calendario e provo la sincronizzazione Google…';
    try{await syncGoogleCalendar(false);await pullCloudEvents();status.textContent=actionType==='deleted'?'Appuntamento eliminato. Giemia Calendario è aggiornato.':actionType==='updated'?'Appuntamento aggiornato. Giemia Calendario è aggiornato.':'Appuntamento salvato. Giemia Calendario è aggiornato.'}
    catch(syncErr){console.warn('Giemia AI: aggiornamento calendario dopo l’operazione',syncErr);status.textContent='Modifica salvata in Giemia. La sincronizzazione può essere riprovata dal pulsante Google.'}
  }else status.textContent='Giemia è pronta. Puoi continuare la conversazione.';
 }catch(err){
  console.error('Giemia AI:',err);
  geniaAIHistory.push({role:'model',text:friendlyErrorMessage(err,'Non sono riuscita a rispondere. Controlla la connessione e riprova.')});saveGeniaAIHistory();renderGeniaAIChat();
  status.textContent='Controlla la connessione e la configurazione AI.';
 }finally{send.disabled=false;mic.disabled=false;input.focus()}
}
updateGeniaAIVoiceButton();
$('geniaAIAttach').addEventListener('click',()=>$('geniaAIFile').click());
$('geniaAIFile').addEventListener('change',event=>{const file=event.target.files?.[0];event.target.value='';if(file)handleGeniaAIAttachment(file)});
$('geniaAIHistoryToggle').addEventListener('click',openGeniaAIConversations);
$('geniaAIHistoryClose').addEventListener('click',closeGeniaAIConversations);
$('geniaAINewChat').addEventListener('click',startNewGeniaAIConversation);
$('geniaAIVoiceToggle').addEventListener('click',()=>{
 geniaAIVoiceEnabled=!geniaAIVoiceEnabled;
 try{localStorage.setItem('genia_ai_voice_enabled',String(geniaAIVoiceEnabled))}catch{}
 if(!geniaAIVoiceEnabled){geniaAIVoiceConversation=false;stopGeniaAIListening();stopGeniaAIVoice();releaseGeniaAIWakeLock()}
 updateGeniaAIVoiceButton();
 $('geniaAIStatus').textContent=geniaAIVoiceEnabled?'Voce attivata. Premi una volta il microfono per iniziare la conversazione vocale.':'Voce disattivata. Giemia continuerà a rispondere per iscritto.';
});
$('geniaAIVoiceStop').addEventListener('click',()=>{
 geniaAIVoiceConversation=false;stopGeniaAIListening();stopGeniaAIVoice();releaseGeniaAIWakeLock();
 $('geniaAIStatus').textContent='Conversazione vocale fermata.';
});
$('geniaAISend').addEventListener('click',sendGeniaAIMessage);
$('geniaAIInput').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();sendGeniaAIMessage()}});
$('geniaAIMic').addEventListener('click',()=>{
 const status=$('geniaAIStatus'),button=$('geniaAIMic');
 if(window.GeniaNative){
  if(geniaAIVoiceConversation){geniaAIVoiceConversation=false;stopGeniaAIListening();stopGeniaAIVoice();releaseGeniaAIWakeLock();status.textContent='Conversazione vocale fermata.';return;}
  geniaAIVoiceEnabled=true;geniaAIVoiceSessionHasExchange=false;geniaAIVoiceConversation=true;updateGeniaAIVoiceButton();startGeniaAIListening();return;
 }
 const SpeechRecognition=window.SpeechRecognition||window.webkitSpeechRecognition;
 if(geniaAIRecognition){
  geniaAIVoiceConversation=false;stopGeniaAIListening();stopGeniaAIVoice();releaseGeniaAIWakeLock();
  status.textContent='Conversazione vocale fermata.';return;
 }
 if(!SpeechRecognition){status.textContent='Il riconoscimento vocale non è supportato. Prova con Chrome aggiornato.';return}
 if(!geniaAIVoiceEnabled){
  geniaAIVoiceEnabled=true;
  try{localStorage.setItem('genia_ai_voice_enabled','true')}catch{}
  updateGeniaAIVoiceButton();
 }
 stopGeniaAIVoice();geniaAIVoiceSessionHasExchange=false;geniaAIVoiceConversation=true;acquireGeniaAIWakeLock();startGeniaAIListening();return;
 if(!SpeechRecognition){status.textContent='La dettatura vocale non è supportata da questo browser. Prova con Chrome aggiornato.';return}
 const recognition=new SpeechRecognition();geniaAIRecognition=recognition;
 recognition.lang='it-IT';recognition.interimResults=true;recognition.continuous=false;
 let finalText='';
 button.classList.add('recording');button.textContent='■';status.textContent='Ti ascolto… parla adesso.';
 recognition.onresult=event=>{
  let interim='';
  for(let i=event.resultIndex;i<event.results.length;i++){
   const transcript=event.results[i][0].transcript;
   if(event.results[i].isFinal)finalText+=transcript+' ';else interim+=transcript;
  }
  $('geniaAIInput').value=(finalText+interim).trim();
 };
 recognition.onerror=event=>{status.textContent=event.error==='not-allowed'?'Consenti a Chrome l’accesso al microfono.':'Non ho riconosciuto la voce. Avvicinati al microfono e riprova.'};
 recognition.onend=()=>{
  if(geniaAIRecognition===recognition)geniaAIRecognition=null;
  button.classList.remove('recording');button.textContent='🎙';
  if(finalText.trim()){status.textContent='Messaggio dettato. Premi invia per parlare con Giemia.';$('geniaAIInput').focus()}
  else if(status.textContent==='Ti ascolto… parla adesso.')status.textContent='Non ho rilevato parole. Riprova.';
 };
 try{recognition.start()}catch(err){geniaAIRecognition=null;button.classList.remove('recording');button.textContent='🎙';status.textContent='Impossibile avviare il microfono.'}
});


render();$('eventDate').value=selected;

// Apertura diretta della sezione Giemia AI dai pulsanti del widget Android.
// Il widget non conserva credenziali: la chat usa la normale sessione Giemia del browser.
const geniaWidgetMode=new URLSearchParams(window.location.search).get('geniaWidget');
if(geniaWidgetMode==='chat'||geniaWidgetMode==='voice'){
 window.addEventListener('load',()=>{
  setTimeout(()=>{
   const panel=document.querySelector('.genia-ai');
   if(panel)panel.scrollIntoView({behavior:'smooth',block:'center'});
   if(geniaWidgetMode==='voice'){
    setTimeout(()=>{const mic=$('geniaAIMic');if(mic)mic.click()},450);
   }else{
    const input=$('geniaAIInput');
    if(input)input.focus({preventScroll:true});
   }
  },900);
 });
}

// Registro turni: usa gli eventi già presenti, senza creare un archivio parallelo.
let workWeekOffset=0;
function isWorkShiftEvent(ev){
 const title=String(ev.title||'').toLocaleLowerCase('it-IT').trim();
 const notes=String(ev.notes||'').toLocaleLowerCase('it-IT');
 // Conta soltanto turni riconoscibili: evita di sommare appuntamenti generici
 // come colloqui di lavoro, riunioni o servizi prenotati.
 return !ev.isHoliday && ev.calendarId!=='birthdays' && (
  notes.includes('turno aggiunto tramite selezione turni') ||
  notes.includes('turno di lavoro importato da genia') ||
  /^(turno|riposo)(?:\b|\s)/.test(title) ||
  ev.calendarId==='work'
 );
}
function workShiftMinutes(ev){
 if(ev.allDay||/^riposo$/i.test(String(ev.title||'').trim()))return 0;
 return eventDuration(ev);
}
function formatWorkHours(minutes){
 const h=Math.floor(minutes/60),m=minutes%60;
 return h+' h'+(m?' '+m+' min':'');
}
function renderWorkShiftWorkspace(){
 const all=events.filter(isWorkShiftEvent).sort((a,b)=>a.date.localeCompare(b.date)||(a.time||'').localeCompare(b.time||''));
 const mondayOf=d=>{const x=new Date(d.getFullYear(),d.getMonth(),d.getDate());x.setDate(x.getDate()-((x.getDay()+6)%7));return x};
 const weekStart=mondayOf(new Date());weekStart.setDate(weekStart.getDate()+workWeekOffset*7);
 const weekEnd=new Date(weekStart);weekEnd.setDate(weekEnd.getDate()+6);
 const startKey=iso(weekStart),endKey=iso(weekEnd);
 const weekly=all.filter(e=>e.date>=startKey&&e.date<=endKey);
 $('workWeekLabel').textContent=weekStart.toLocaleDateString('it-IT',{day:'2-digit',month:'short'})+' – '+weekEnd.toLocaleDateString('it-IT',{day:'2-digit',month:'long',year:'numeric'});
 $('workWeekHours').textContent=formatWorkHours(weekly.reduce((n,e)=>n+workShiftMinutes(e),0));
 $('workWeekList').innerHTML=weekly.length?weekly.map(e=>'<div class="eventrow"><div><b>'+esc(new Date(e.date+'T12:00:00').toLocaleDateString('it-IT',{weekday:'long',day:'numeric',month:'long'}))+' · '+esc(e.title)+'</b><span class="muted">'+(e.allDay?'Riposo / tutto il giorno':esc((e.time||'')+' – '+eventEndTime(e)))+'</span></div><strong>'+ (workShiftMinutes(e)?formatWorkHours(workShiftMinutes(e)):'—')+'</strong></div>').join(''):'<div class="empty">Nessun turno registrato in questa settimana.</div>';
 const monthInput=$('workMonthSelect');
 if(monthInput&&!monthInput.value){const d=new Date();monthInput.value=iso(new Date(d.getFullYear(),d.getMonth(),1)).slice(0,7);}
 const month=monthInput?.value||iso(new Date()).slice(0,7);
 const monthly=all.filter(e=>e.date.startsWith(month));
 $('workMonthHours').textContent=formatWorkHours(monthly.reduce((n,e)=>n+workShiftMinutes(e),0));
 $('workMonthList').innerHTML=monthly.length?monthly.map(e=>'<div class="eventrow"><div><b>'+esc(new Date(e.date+'T12:00:00').toLocaleDateString('it-IT',{weekday:'short',day:'numeric',month:'short'}))+' · '+esc(e.title)+'</b><span class="muted">'+(e.allDay?'Riposo':esc((e.time||'')+' – '+eventEndTime(e)))+'</span></div><strong>'+(workShiftMinutes(e)?formatWorkHours(workShiftMinutes(e)):'—')+'</strong></div>').join(''):'<div class="empty">Nessun turno registrato nel mese selezionato.</div>';
}
document.getElementById('workWeekPrev')?.addEventListener('click',()=>{workWeekOffset--;renderWorkShiftWorkspace()});
document.getElementById('workWeekNext')?.addEventListener('click',()=>{workWeekOffset++;renderWorkShiftWorkspace()});
document.getElementById('workMonthSelect')?.addEventListener('change',renderWorkShiftWorkspace);

// Scorciatoie della schermata iniziale: riutilizzano i moduli già presenti.
(function(){
 const openDrawer=()=>{
  const drawer=document.getElementById('sideDrawer'),backdrop=document.getElementById('drawerBackdrop'),menu=document.getElementById('menuBtn');
  drawer?.classList.add('open');backdrop?.classList.add('open');menu?.setAttribute('aria-expanded','true');
 };
 document.getElementById('homeNewEvent')?.addEventListener('click',()=>{
  document.querySelector('[data-genia-section="calendar"]')?.click();
  setTimeout(()=>document.getElementById('newEvent')?.click(),100);
 });
 document.getElementById('homeImportFile')?.addEventListener('click',()=>document.getElementById('geniaAIAttach')?.click());
 document.getElementById('homeOpenSettings')?.addEventListener('click',()=>{
  openDrawer();setTimeout(()=>document.querySelector('.notification-tools')?.scrollIntoView({behavior:'smooth',block:'start'}),100);
 });
})();

// Registro locale dei cicli: profili separati, senza invio al cloud o a Google Calendar.
const cycleStorageKey='giemia_cycle_profiles_v1';
let cycleProfiles=[];
try{const stored=JSON.parse(localStorage.getItem(cycleStorageKey)||'[]');if(Array.isArray(stored))cycleProfiles=stored.filter(p=>p&&typeof p.id==='string'&&typeof p.name==='string'&&Array.isArray(p.periods));}catch(err){console.warn('Giemia: archivio ciclo non leggibile',err)}
let activeCycleProfileId='';
function saveCycleProfiles(){try{localStorage.setItem(cycleStorageKey,JSON.stringify(cycleProfiles))}catch(err){console.warn('Giemia: impossibile salvare i profili ciclo',err)}}
function cycleDate(value){return new Date(String(value)+'T12:00:00')}
function cycleDateText(value){return cycleDate(value).toLocaleDateString('it-IT',{day:'numeric',month:'long',year:'numeric'})}
function cycleShiftDate(value,days){const d=cycleDate(value);d.setDate(d.getDate()+days);return iso(d)}
function cycleAverage(values,fallback){return values.length?Math.round(values.reduce((a,b)=>a+b,0)/values.length):fallback}
function renderCycleWorkspace(){
 const select=document.getElementById('cycleProfileSelect'),prediction=document.getElementById('cyclePrediction'),history=document.getElementById('cycleHistory'),saveButton=document.getElementById('cycleSavePeriod');
 if(!select||!prediction||!history)return;
 select.innerHTML=cycleProfiles.length?cycleProfiles.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join(''):'<option value="">Crea prima un profilo</option>';
 if(!cycleProfiles.some(p=>p.id===activeCycleProfileId))activeCycleProfileId=cycleProfiles[0]?.id||'';
 select.value=activeCycleProfileId;
 const profile=cycleProfiles.find(p=>p.id===activeCycleProfileId);
 const dateInput=document.getElementById('cycleStartDate');
 if(dateInput&&!dateInput.value)dateInput.value=iso(new Date());
 if(saveButton)saveButton.disabled=!profile;
 if(!profile){
  prediction.textContent='Crea un profilo per iniziare. Puoi gestire più persone, mantenendo separati i rispettivi cicli.';
  history.innerHTML='<div class="empty">Nessun profilo creato.</div>';
  return;
 }
 const periods=profile.periods.slice().sort((a,b)=>a.startDate.localeCompare(b.startDate));
 const gaps=[];
 for(let i=1;i<periods.length;i++){
  const days=Math.round((cycleDate(periods[i].startDate)-cycleDate(periods[i-1].startDate))/86400000);
  if(days>=15&&days<=60)gaps.push(days);
 }
 const cycleLength=cycleAverage(gaps.slice(-6),28);
 const periodLength=cycleAverage(periods.slice(-6).map(p=>Number(p.durationDays)||5),5);
 const last=periods[periods.length-1];
 if(last){
  const next=cycleShiftDate(last.startDate,cycleLength);
  const ovulation=cycleShiftDate(next,-14);
  const fertileStart=cycleShiftDate(ovulation,-5),fertileEnd=cycleShiftDate(ovulation,1);
  prediction.innerHTML='<div class="eventrow"><span><b>Ultimo inizio ciclo</b><span class="muted">'+cycleDateText(last.startDate)+'</span></span></div>'+
   '<div class="eventrow"><span><b>Prossimo ciclo stimato</b><span class="muted">'+cycleDateText(next)+'</span></span></div>'+
   '<div class="eventrow"><span><b>Ovulazione stimata</b><span class="muted">'+cycleDateText(ovulation)+'</span></span></div>'+
   '<div class="eventrow"><span><b>Finestra fertile stimata</b><span class="muted">'+cycleDateText(fertileStart)+' – '+cycleDateText(fertileEnd)+'</span></span></div>'+
   '<div class="notice">Media ciclo utilizzata: '+cycleLength+' giorni · Durata media mestruazioni: '+periodLength+' giorni. Con un solo ciclo registrato viene usata una stima standard di 28 giorni.</div>';
 }else prediction.textContent='Registra il primo giorno delle mestruazioni per visualizzare le stime.';
 history.innerHTML=periods.length?periods.slice().reverse().map(p=>'<div class="eventrow"><span><b>'+cycleDateText(p.startDate)+'</b><span class="muted">Durata registrata: '+(Number(p.durationDays)||5)+' giorni</span></span></div>').join(''):'<div class="empty">Nessun ciclo registrato.</div>';
 const profileTools=document.getElementById('cycleProfileTools');
 if(profileTools)profileTools.innerHTML='<button type="button" class="secondary" id="cycleDeleteProfile">Elimina profilo '+esc(profile.name)+'</button>';
 document.getElementById('cycleDeleteProfile')?.addEventListener('click',()=>{
  if(!confirm('Eliminare il profilo '+profile.name+' e tutto il suo storico?'))return;
  cycleProfiles=cycleProfiles.filter(p=>p.id!==profile.id);activeCycleProfileId=cycleProfiles[0]?.id||'';saveCycleProfiles();renderCycleWorkspace();
 });
}
(function(){
 const profileForm=document.getElementById('cycleProfileForm'),periodForm=document.getElementById('cyclePeriodForm'),select=document.getElementById('cycleProfileSelect');
 profileForm?.addEventListener('submit',event=>{
  event.preventDefault();
  const field=document.getElementById('cycleProfileName'),name=String(field?.value||'').trim();
  if(!name)return;
  const profile={id:'cycle-'+Date.now()+'-'+Math.random().toString(36).slice(2,7),name,periods:[]};
  cycleProfiles.push(profile);activeCycleProfileId=profile.id;saveCycleProfiles();profileForm.reset();renderCycleWorkspace();
 });
 select?.addEventListener('change',()=>{activeCycleProfileId=select.value;renderCycleWorkspace()});
 periodForm?.addEventListener('submit',event=>{
  event.preventDefault();
  const profile=cycleProfiles.find(p=>p.id===activeCycleProfileId);if(!profile)return;
  const startDate=document.getElementById('cycleStartDate')?.value;
  const durationDays=Number(document.getElementById('cycleDuration')?.value||5);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(startDate||'')||!Number.isInteger(durationDays)||durationDays<1||durationDays>10)return;
  if(profile.periods.some(p=>p.startDate===startDate)){alert('Questo inizio ciclo è già stato registrato per il profilo selezionato.');return}
  profile.periods.push({startDate,durationDays});profile.periods.sort((a,b)=>a.startDate.localeCompare(b.startDate));saveCycleProfiles();renderCycleWorkspace();
 });
 renderCycleWorkspace();
})();

// Navigazione della nuova schermata iniziale. I moduli esistenti vengono riutilizzati,
// senza duplicare o azzerare i dati già salvati.
(function(){
 const home=document.getElementById('homeDashboard');
 const calendar=document.getElementById('calendarWorkspace');
 const birthdays=document.getElementById('birthdaysWorkspace');
 const workShifts=document.getElementById('workShiftsWorkspace');
 const cycle=document.getElementById('cycleWorkspace');
 const deadlines=document.getElementById('deadlinesWorkspace');
 const messages=document.getElementById('messagesWorkspace');
 const birthdayTools=document.querySelector('.birthday-tools');
 const birthdayHost=document.getElementById('birthdayWorkspaceContent');
 if(birthdayTools&&birthdayHost)birthdayHost.appendChild(birthdayTools);
 function show(view){
  geniaCurrentView=view;
  home.hidden=view!=='home';
  calendar.hidden=view!=='calendar';
  birthdays.hidden=view!=='birthdays';
  workShifts.hidden=view!=='workshifts';
  if(cycle)cycle.hidden=view!=='cycle';
  if(deadlines)deadlines.hidden=view!=='deadlines';
  if(messages)messages.hidden=view!=='messages';
  if(view==='deadlines')renderDeadlinesWorkspace();
  if(view==='messages'&&typeof renderScheduledMessagesWorkspace==='function')renderScheduledMessagesWorkspace();
  if(view==='workshifts')renderWorkShiftWorkspace();
  if(view==='cycle')renderCycleWorkspace();
  window.scrollTo({top:0,behavior:'smooth'});
 }
 document.querySelectorAll('[data-genia-section]').forEach(button=>{
  button.addEventListener('click',()=>{
   const section=button.getAttribute('data-genia-section');
   show(['home','calendar','workshifts','birthdays','cycle','deadlines','messages'].includes(section)?section:'birthdays');
   if(typeof closeDrawer==='function')closeDrawer();
  });
 });
 document.getElementById('backHomeCalendar')?.addEventListener('click',()=>show('home'));
 document.getElementById('backHomeBirthdays')?.addEventListener('click',()=>show('home'));
 document.getElementById('backHomeWorkShifts')?.addEventListener('click',()=>show('home'));
 document.getElementById('backHomeCycle')?.addEventListener('click',()=>show('home'));
 document.getElementById('backHomeDeadlines')?.addEventListener('click',()=>show('home'));
 document.getElementById('backHomeMessages')?.addEventListener('click',()=>show('home'));
 // Espone la navigazione al tasto Indietro e alle notifiche Android.
 geniaShowView=show;
 geniaCurrentView='home';
})();

(function(){
 const status=document.getElementById('geniaBackupStatus');
 const exportButton=document.getElementById('geniaExportBackup');
 const importInput=document.getElementById('geniaImportBackup');
 const setStatus=(message)=>{if(status)status.textContent=message};
 const accountId=()=>currentUser?.id||'offline';
 const allowedKeys=()=>{
  const suffix=accountId();
  return ['genia_calendars','genia_events','genia_calendar_notification_settings','genia_notification_preferences','genia_ai_voice_enabled','giemia_deadlines_v1','giemia_scheduled_messages_v1','giemia_cycle_profiles_v1',
   birthdayStorageKey(),'genia_ai_chat_'+suffix,'genia_ai_conversations_'+suffix,'genia_ai_active_'+suffix];
 };
 if(exportButton)exportButton.addEventListener('click',()=>{
  try{
   const keys=allowedKeys(),data={};
   keys.forEach(key=>{const raw=localStorage.getItem(key);if(raw!==null)data[key]=JSON.parse(raw)});
   if(!Object.keys(data).length)throw new Error('Non ci sono ancora dati locali da salvare.');
   const backup={format:'genia-calendar-backup',schemaVersion:2,createdAt:new Date().toISOString(),accountId:accountId(),data};
   const blob=new Blob([JSON.stringify(backup,null,2)],{type:'application/json'});
   const url=URL.createObjectURL(blob),link=document.createElement('a');
   link.href=url;link.download='giemia-calendario-backup-'+new Date().toISOString().slice(0,10)+'.json';
   document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
   setStatus('Copia di sicurezza creata: include calendari, appuntamenti, compleanni, scadenze, messaggi programmati, ciclo, preferenze e conversazioni Giemia presenti su questo dispositivo.');
  }catch(error){console.error('Giemia backup export:',error);setStatus(friendlyErrorMessage(error,'Non è stato possibile creare il backup. Riprova tra poco.'))}
 });
 if(importInput)importInput.addEventListener('change',async()=>{
  const file=importInput.files&&importInput.files[0];if(!file)return;
  try{
   if(file.size>15*1024*1024)throw new Error('Il file supera il limite di 15 MB.');
   const backup=JSON.parse(await file.text());
   if(!backup||backup.format!=='genia-calendar-backup'||![1,2].includes(backup.schemaVersion)||!backup.data||typeof backup.data!=='object'||Array.isArray(backup.data))throw new Error('Il file non è un backup Giemia valido o appartiene a una versione non supportata.');
   if(backup.schemaVersion===2&&backup.accountId!==accountId())throw new Error('Questo backup appartiene a un altro account. Accedi con lo stesso account Giemia usato per crearlo.');
   const data={...backup.data},keys=allowedKeys(),birthdayKey=birthdayStorageKey();
   // Versione 1 usava una chiave compleanni generica: migra solo quel dato nel profilo corrente.
   if(backup.schemaVersion===1&&Object.prototype.hasOwnProperty.call(data,'genia_birthdays')){
    if(data[birthdayKey]===undefined)data[birthdayKey]=data.genia_birthdays;
    delete data.genia_birthdays;
   }
   for(const key of Object.keys(data))if(!keys.includes(key))throw new Error('Il backup contiene dati di un altro account o voci non riconosciute: nessun dato è stato modificato.');
   if(data.genia_calendars!==undefined&&(!Array.isArray(data.genia_calendars)||data.genia_calendars.some(c=>!c||typeof c.id!=='string'||typeof c.name!=='string')))throw new Error('Elenco calendari non valido: nessun dato è stato modificato.');
   if(data.genia_events!==undefined&&(!Array.isArray(data.genia_events)||data.genia_events.some(e=>!e||typeof e.id!=='string'||typeof e.date!=='string')))throw new Error('Elenco appuntamenti non valido: nessun dato è stato modificato.');
   if(data[birthdayKey]!==undefined&&(!Array.isArray(data[birthdayKey])||data[birthdayKey].some(person=>!person||typeof person!=='object')))throw new Error('Rubrica compleanni non valida: nessun dato è stato modificato.');
   if(data.genia_calendar_notification_settings!==undefined&&(!data.genia_calendar_notification_settings||typeof data.genia_calendar_notification_settings!=='object'||Array.isArray(data.genia_calendar_notification_settings)))throw new Error('Preferenze notifiche non valide: nessun dato è stato modificato.');
   if(data.genia_notification_preferences!==undefined&&(!data.genia_notification_preferences||typeof data.genia_notification_preferences!=='object'||Array.isArray(data.genia_notification_preferences)))throw new Error('Preferenze notifiche non valide: nessun dato è stato modificato.');
   if(data.genia_ai_voice_enabled!==undefined&&typeof data.genia_ai_voice_enabled!=='boolean')throw new Error('Preferenza vocale non valida: nessun dato è stato modificato.');
   if(data.giemia_deadlines_v1!==undefined&&(!Array.isArray(data.giemia_deadlines_v1)||data.giemia_deadlines_v1.some(item=>!item||typeof item.id!=='string'||typeof item.title!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(item.dueDate||''))))throw new Error('Elenco scadenze non valido: nessun dato è stato modificato.');
   if(data.giemia_scheduled_messages_v1!==undefined&&(!Array.isArray(data.giemia_scheduled_messages_v1)||data.giemia_scheduled_messages_v1.some(item=>!item||typeof item.id!=='string'||typeof item.name!=='string'||typeof item.message!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(item.date||''))))throw new Error('Elenco messaggi programmati non valido: nessun dato è stato modificato.');
   // Profili ciclo: formato reale {id, name, periods:[{startDate, durationDays}]}.
   // Qui i dati malformati si scartano uno a uno, senza bloccare il resto
   // del ripristino: meglio perdere un profilo rotto che tutto il backup.
   if(data.giemia_cycle_profiles_v1!==undefined){
    if(!Array.isArray(data.giemia_cycle_profiles_v1))delete data.giemia_cycle_profiles_v1;
    else{
     const seenProfileIds=new Set();
     data.giemia_cycle_profiles_v1=data.giemia_cycle_profiles_v1.filter(profile=>{
      if(!profile||typeof profile.id!=='string'||!profile.id||typeof profile.name!=='string'||!profile.name.trim()||seenProfileIds.has(profile.id))return false;
      seenProfileIds.add(profile.id);return true;
     }).map(profile=>{
      const seenPeriodDates=new Set();
      const periods=(Array.isArray(profile.periods)?profile.periods:[]).filter(period=>{
       if(!period||!/^\d{4}-\d{2}-\d{2}$/.test(period.startDate||''))return false;
       const parsed=new Date(period.startDate+'T12:00:00');
       if(Number.isNaN(parsed.getTime())||parsed.toISOString().slice(0,10)!==period.startDate)return false;
       const duration=Number(period.durationDays);
       if(!Number.isInteger(duration)||duration<1||duration>10||seenPeriodDates.has(period.startDate))return false;
       seenPeriodDates.add(period.startDate);return true;
      }).map(period=>({startDate:period.startDate,durationDays:Number(period.durationDays)}))
       .sort((a,b)=>a.startDate.localeCompare(b.startDate));
      return {id:profile.id,name:profile.name.trim().slice(0,80),periods};
     });
    }
   }
   if(!Object.keys(data).length)throw new Error('Il backup è vuoto.');
   if(!confirm('Vuoi ripristinare questa copia? I dati locali presenti nel file verranno sostituiti. Se necessario, esporta prima una copia dello stato attuale.')){setStatus('Ripristino annullato. I dati non sono stati modificati.');return}
   keys.forEach(key=>{if(Object.prototype.hasOwnProperty.call(data,key))localStorage.setItem(key,JSON.stringify(data[key]))});
   setStatus('Ripristino completato. Giemia si riavvierà per caricare i dati.');
   setTimeout(()=>window.location.reload(),700);
  }catch(error){console.error('Giemia backup import:',error);setStatus(friendlyErrorMessage(error,'File non valido. I dati non sono stati modificati.'))}
  finally{importInput.value=''}
 });
})();



/* Gestione locale delle scadenze: nessuna scrittura su Google Calendar. */
const DEADLINES_STORAGE_KEY='giemia_deadlines_v1';
let deadlines=readLocal(DEADLINES_STORAGE_KEY,[]);
if(!Array.isArray(deadlines))deadlines=[];
let editingDeadlineId=null;
function saveDeadlines(){localStorage.setItem(DEADLINES_STORAGE_KEY,JSON.stringify(deadlines));if(typeof syncNativeReminders==='function')syncNativeReminders();if(typeof renderTodaySummary==='function')renderTodaySummary()}
function deadlineDate(value){return new Date(String(value)+'T12:00:00')}
function deadlineDateLabel(value){return deadlineDate(value).toLocaleDateString('it-IT',{weekday:'short',day:'numeric',month:'long',year:'numeric'})}
function deadlineToday(){return iso(new Date())}
function deadlineNextDate(value,repeat){
 const source=deadlineDate(value),day=source.getDate();
 if(repeat==='monthly'){
  const target=new Date(source.getFullYear(),source.getMonth()+1,1);
  target.setDate(Math.min(day,new Date(target.getFullYear(),target.getMonth()+1,0).getDate()));
  return iso(target);
 }
 if(repeat==='yearly'){
  const target=new Date(source.getFullYear()+1,source.getMonth(),1);
  target.setDate(Math.min(day,new Date(target.getFullYear(),target.getMonth()+1,0).getDate()));
  return iso(target);
 }
 return value;
}
function deadlineReminderLabel(value){return ({none:'Nessun promemoria','1d':'1 giorno prima','3d':'3 giorni prima','7d':'1 settimana prima','14d':'2 settimane prima'})[value]||'Nessun promemoria'}
function renderDeadlinesWorkspace(){
 const groups={pending:document.getElementById('deadlinesPending'),overdue:document.getElementById('deadlinesOverdue'),completed:document.getElementById('deadlinesCompleted')};
 if(!groups.pending||!groups.overdue||!groups.completed)return;
 const today=deadlineToday();
 const sorted=deadlines.slice().sort((a,b)=>(a.dueDate+(a.dueTime||'')).localeCompare(b.dueDate+(b.dueTime||'')));
 const buckets={pending:[],overdue:[],completed:[]};
 sorted.forEach(item=>{if(item.completed)buckets.completed.push(item);else if(item.dueDate<today)buckets.overdue.push(item);else buckets.pending.push(item)});
 const render=(items,empty,kind)=>items.length?items.map(item=>{
  const late=kind==='overdue';
  const dateText=deadlineDateLabel(item.dueDate)+(item.dueTime?' · '+item.dueTime:'');
  const repeat=item.recurrence==='monthly'?' · Ogni mese':item.recurrence==='yearly'?' · Ogni anno':'';
  return '<div class="deadline-row"><div class="deadline-main"><strong class="'+(kind==='completed'?'deadline-done':'')+(late?' deadline-overdue':'')+'">'+esc(item.title)+'</strong><div class="deadline-meta">'+esc(dateText)+repeat+' · Promemoria: '+esc(deadlineReminderLabel(item.reminder))+(item.description?'\n'+esc(item.description):'')+'</div></div><div class="deadline-actions">'+(kind!=='completed'?'<button type="button" class="secondary" data-deadline-action="complete" data-id="'+esc(item.id)+'">Completata</button>':'<button type="button" class="secondary" data-deadline-action="restore" data-id="'+esc(item.id)+'">Ripristina</button>')+'<button type="button" class="secondary" data-deadline-action="edit" data-id="'+esc(item.id)+'">Modifica</button><button type="button" class="secondary" data-deadline-action="delete" data-id="'+esc(item.id)+'">Elimina</button></div></div>';
 }).join(''):'<div class="empty">'+empty+'</div>';
 groups.pending.innerHTML=render(buckets.pending,'Nessuna scadenza da fare.','pending');
 groups.overdue.innerHTML=render(buckets.overdue,'Nessuna scadenza scaduta.','overdue');
 groups.completed.innerHTML=render(buckets.completed,'Nessuna scadenza completata.','completed');
}
function resetDeadlineForm(){
 const form=document.getElementById('deadlineForm');if(!form)return;
 form.reset();editingDeadlineId=null;
 document.getElementById('deadlineFormTitle').textContent='Aggiungi una scadenza';
 document.getElementById('deadlineSave').textContent='Salva scadenza';
 document.getElementById('deadlineCancel').hidden=true;
 const date=document.getElementById('deadlineDate');if(date)date.value=deadlineToday();
}
(function(){
 const form=document.getElementById('deadlineForm');if(!form)return;
 resetDeadlineForm();
 form.addEventListener('submit',event=>{
  event.preventDefault();
  const title=String(document.getElementById('deadlineTitle').value||'').trim();
  const dueDate=document.getElementById('deadlineDate').value;
  if(!title||!/^\d{4}-\d{2}-\d{2}$/.test(dueDate))return;
  const data={title,description:String(document.getElementById('deadlineDescription').value||'').trim(),dueDate,dueTime:document.getElementById('deadlineTime').value||'',reminder:document.getElementById('deadlineReminder').value,recurrence:document.getElementById('deadlineRecurrence').value};
  if(editingDeadlineId){
   const item=deadlines.find(x=>x.id===editingDeadlineId);if(item)Object.assign(item,data);
  }else deadlines.push({id:'deadline-'+Date.now()+'-'+Math.random().toString(36).slice(2,8),...data,completed:false,createdAt:new Date().toISOString()});
  saveDeadlines();resetDeadlineForm();renderDeadlinesWorkspace();
 });
 document.getElementById('deadlineCancel').addEventListener('click',resetDeadlineForm);
 document.getElementById('deadlinesWorkspace').addEventListener('click',event=>{
  const button=event.target.closest('[data-deadline-action]');if(!button)return;
  const item=deadlines.find(x=>x.id===button.dataset.id);if(!item)return;
  const action=button.dataset.deadlineAction;
  if(action==='edit'){
   editingDeadlineId=item.id;
   document.getElementById('deadlineTitle').value=item.title;
   document.getElementById('deadlineDescription').value=item.description||'';
   document.getElementById('deadlineDate').value=item.dueDate;
   document.getElementById('deadlineTime').value=item.dueTime||'';
   document.getElementById('deadlineReminder').value=item.reminder||'none';
   document.getElementById('deadlineRecurrence').value=item.recurrence||'none';
   document.getElementById('deadlineFormTitle').textContent='Modifica scadenza';
   document.getElementById('deadlineSave').textContent='Salva modifiche';
   document.getElementById('deadlineCancel').hidden=false;
   document.getElementById('deadlineTitle').focus();
  }else if(action==='delete'){
   if(!confirm('Eliminare la scadenza “'+item.title+'”?'))return;
   deadlines=deadlines.filter(x=>x.id!==item.id);saveDeadlines();renderDeadlinesWorkspace();
  }else if(action==='complete'){
   item.completed=true;item.completedAt=new Date().toISOString();
   if(item.recurrence&&item.recurrence!=='none'){
    const nextDate=deadlineNextDate(item.dueDate,item.recurrence);
    deadlines.push({id:'deadline-'+Date.now()+'-'+Math.random().toString(36).slice(2,8),title:item.title,description:item.description||'',dueDate:nextDate,dueTime:item.dueTime||'',reminder:item.reminder||'none',recurrence:item.recurrence,completed:false,createdAt:new Date().toISOString()});
   }
   saveDeadlines();renderDeadlinesWorkspace();
  }else if(action==='restore'){item.completed=false;delete item.completedAt;saveDeadlines();renderDeadlinesWorkspace()}
 });
 renderDeadlinesWorkspace();
})();


/* Riepilogo "Oggi" in Home + suggerimenti rapidi assistente AI */
function renderTodaySummary(){
 const host=document.getElementById('todaySummary');if(!host)return;
 const now=new Date(),today=iso(now);
 const dateLabel=now.toLocaleDateString('it-IT',{weekday:'long',day:'numeric',month:'long'});
 const todays=(Array.isArray(events)?events:[]).filter(e=>e&&e.date===today)
  .sort((a,b)=>String(a.time||'').localeCompare(String(b.time||'')));
 const shift=todays.find(e=>/turno|riposo/i.test(String(e.title||'')));
 const others=todays.filter(e=>e!==shift);
 let dl=[];try{dl=JSON.parse(localStorage.getItem('giemia_deadlines_v1')||'[]')}catch(err){dl=[]}
 // Scadenze: scadute da poco (al massimo 7 giorni, in evidenza) e prossime
 // entro 7 giorni, in ordine di data. Quelle vecchie non nascondono le altre.
 const dueSoon=(Array.isArray(dl)?dl:[]).filter(d=>d&&!d.completed&&/^\d{4}-\d{2}-\d{2}$/.test(d.dueDate||''))
  .map(d=>({...d,diffDays:Math.round((new Date(d.dueDate+'T12:00:00')-new Date(today+'T12:00:00'))/86400000)}))
  .filter(d=>d.diffDays>=-7&&d.diffDays<=7)
  .sort((a,b)=>a.dueDate.localeCompare(b.dueDate)||String(a.dueTime||'').localeCompare(String(b.dueTime||'')));
 // Compleanni di oggi: il 29 febbraio negli anni non bisestili si festeggia
 // il 28, come nella griglia del calendario.
 const leapYear=(now.getFullYear()%4===0&&now.getFullYear()%100!==0)||now.getFullYear()%400===0;
 const bdays=(Array.isArray(birthdays)?birthdays:[]).filter(b=>{
  if(!b||!b.birth_date)return false;
  const monthDay=String(b.birth_date).slice(5,10);
  return monthDay===today.slice(5,10)||(monthDay==='02-29'&&today.slice(5,10)==='02-28'&&!leapYear);
 });
 const rows=[];
 const row=(icon,title,small,section,id,late=false)=>'<button type="button" class="today-row'+(late?' today-late':'')+'" data-today-section="'+esc(section)+'"'+(id?' data-today-id="'+esc(id)+'"':'')+'><span class="today-ico">'+icon+'</span><div><strong>'+esc(title)+'</strong><small>'+esc(small)+'</small></div></button>';
 // Turno: fine calcolata dalla durata, non da un campo inesistente.
 rows.push(shift
  ?row('◷',shift.title,shift.allDay||!shift.time?'Tutto il giorno':shift.time+' – '+eventEndTime(shift),'calendar',today)
  :row('◷','Nessun turno oggi','Giornata libera dai turni · Tocca per aprire i Turni','shifts',''));
 // Fino a tre impegni di oggi, non solo il primo.
 others.slice(0,3).forEach(ev=>{
  const cal=calendars.find(c=>c.id===ev.calendarId);
  rows.push(row('▦',ev.title,(ev.allDay?'Tutto il giorno':(ev.time||'')+' – '+eventEndTime(ev))+(cal?' · '+cal.name:''),'calendar',today));
 });
 if(others.length>3)rows.push(row('▦','+'+(others.length-3)+' altri impegni oggi','Tocca per vedere tutto il giorno nel Calendario','calendar',today));
 dueSoon.slice(0,3).forEach(d=>{
  const when=d.diffDays<0?'Scaduta '+(d.diffDays===-1?'ieri':'da '+(-d.diffDays)+' giorni')+' · '+d.dueDate.split('-').reverse().join('/')
   :d.diffDays===0?'Scade oggi':d.diffDays===1?'Scade domani':'Scade tra '+d.diffDays+' giorni · '+d.dueDate.split('-').reverse().join('/');
  rows.push(row('⏳',d.title,when,'deadlines',d.id,d.diffDays<0));
 });
 if(dueSoon.length>3)rows.push(row('⏳','+'+(dueSoon.length-3)+' altre scadenze in settimana','Tocca per aprire le Scadenze','deadlines',''));
 if(bdays.length)rows.push(row('🎂',bdays.map(b=>[b.first_name,b.last_name].filter(Boolean).join(' ')).join(', '),'Compleanno oggi · Tocca per aprire i Compleanni','birthdays',bdays.length===1?bdays[0].id:''));
 if(!shift&&!others.length&&!dueSoon.length&&!bdays.length)rows.push('<div class="today-row"><span class="today-ico">✦</span><div><strong>Niente in programma</strong><small>Chiedi a Giemia di aggiungere un impegno o una scadenza.</small></div></div>');
 host.innerHTML='<div class="today-head"><h3>Oggi</h3><span>'+esc(dateLabel)+'</span></div>'+rows.join('');
 // Ogni riga porta alla sezione giusta.
 host.querySelectorAll('button[data-today-section]').forEach(button=>button.addEventListener('click',()=>{
  const section=button.dataset.todaySection,id=button.dataset.todayId||'';
  if(section==='calendar'){window.geniaOpenNativeEvent?.('',id||today);return;}
  window.geniaOpenNativeSection?.(section,id);
 }));
}
document.addEventListener('DOMContentLoaded',()=>{renderTodaySummary();setInterval(renderTodaySummary,60000);
 document.querySelectorAll('[data-ai-prompt]').forEach(chip=>chip.addEventListener('click',()=>{
  const input=document.getElementById('geniaAIInput');if(!input)return;
  input.value=chip.dataset.aiPrompt;input.focus();
  if(typeof sendGeniaAIMessage==='function')sendGeniaAIMessage();
 }));
 // "Nuova scadenza" apre subito Scadenze con il modulo pronto: l'assistente
 // non ha uno strumento per le scadenze, quindi non deve fingere di crearle.
 document.querySelector('[data-open-deadline-form]')?.addEventListener('click',()=>{
  window.geniaOpenNativeSection?.('deadlines','');
  if(typeof resetDeadlineForm==='function')resetDeadlineForm();
  const title=document.getElementById('deadlineTitle');
  if(title){title.focus();title.scrollIntoView({behavior:'smooth',block:'center'});}
 });
});

/* Messaggi programmati WhatsApp: stesso principio dei compleanni, ma liberi.
   Salvati su questo dispositivo (come le scadenze) e inclusi nel backup.
   Alla data/ora scelte Android mostra una notifica con pulsante
   "Invia messaggio": si apre WhatsApp con il testo già pronto, poi
   l'invio lo preme la persona (WhatsApp non permette l'invio automatico). */
const SCHEDULED_MESSAGES_STORAGE_KEY='giemia_scheduled_messages_v1';
const SCHEDULED_MESSAGE_TEMPLATES={
 buongiorno:'Buongiorno {nome}! ☀️ Ti auguro una splendida giornata.',
 buonanotte:'Buonanotte {nome}! 🌙 Sogni d’oro.',
 auguri:'Tanti auguri {nome}! 🎉',
 grazie:'Grazie mille, {nome}! 🙏',
 promemoria:'Ciao {nome}, ti ricordo una cosa importante. ⏰',
 personalizzato:''
};
const SCHEDULED_MESSAGE_TEMPLATE_LABELS={buongiorno:'☀️ Buongiorno',buonanotte:'🌙 Buonanotte',auguri:'🎉 Auguri',grazie:'🙏 Grazie',promemoria:'⏰ Promemoria',personalizzato:'✏️ Personalizzato'};
const SCHEDULED_MESSAGE_REPEAT_LABELS={none:'Una volta',daily:'Ogni giorno',weekly:'Ogni settimana',monthly:'Ogni mese',yearly:'Ogni anno'};
let scheduledMessages=readLocal(SCHEDULED_MESSAGES_STORAGE_KEY,[]);
if(!Array.isArray(scheduledMessages))scheduledMessages=[];
let editingScheduledMessageId=null;
let scheduledMessageTemplate='buongiorno';
function scheduledMessageResolvedText(item){
 const name=String(item?.name||'').trim();
 return String(item?.message||'').split('{nome}').join(name).trim();
}
function scheduledMessageWhatsAppUrl(item){
 const phone=normalizeWhatsAppPhone(item?.phone);
 return phone?'https://wa.me/'+phone+'?text='+encodeURIComponent(scheduledMessageResolvedText(item)):'';
}
function scheduledMessageNextOccurrence(item,from=new Date()){
 if(!item||!/^\d{4}-\d{2}-\d{2}$/.test(item.date||'')||!/^\d{2}:\d{2}$/.test(item.time||''))return null;
 const [year,month,day]=item.date.split('-').map(Number);
 const [hour,minute]=item.time.split(':').map(Number);
 let target=new Date(year,month-1,day,hour,minute,0,0);
 if(item.repeat==='none'||!SCHEDULED_MESSAGE_REPEAT_LABELS[item.repeat])return target;
 let guard=0;
 while(target<=from&&guard<5000){
  guard++;
  if(item.repeat==='daily')target.setDate(target.getDate()+1);
  else if(item.repeat==='weekly')target.setDate(target.getDate()+7);
  else if(item.repeat==='monthly'){
   const next=new Date(target.getFullYear(),target.getMonth()+1,1,hour,minute,0,0);
   next.setDate(Math.min(day,new Date(next.getFullYear(),next.getMonth()+1,0).getDate()));
   target=next;
  }else if(item.repeat==='yearly'){
   const next=new Date(target.getFullYear()+1,month-1,1,hour,minute,0,0);
   next.setDate(Math.min(day,new Date(next.getFullYear(),next.getMonth()+1,0).getDate()));
   target=next;
  }else break;
 }
 return target;
}
function scheduledMessageNextLabel(item){
 const next=scheduledMessageNextOccurrence(item);
 if(!next)return 'Data da controllare';
 if(item.active===false)return 'In pausa · era previsto '+next.toLocaleDateString('it-IT',{weekday:'short',day:'numeric',month:'long'})+' alle '+item.time;
 if(next<=new Date())return 'Già passato · modifica il giorno per programmarlo di nuovo';
 return 'Prossima notifica: '+next.toLocaleDateString('it-IT',{weekday:'long',day:'numeric',month:'long',year:'numeric'})+' alle '+item.time;
}
function saveScheduledMessages(){
 localStorage.setItem(SCHEDULED_MESSAGES_STORAGE_KEY,JSON.stringify(scheduledMessages));
 if(typeof syncNativeReminders==='function')syncNativeReminders();
}
function setScheduledMessageStatus(text,kind){
 const status=document.getElementById('scheduledMessageStatus');
 if(!status)return;
 status.textContent=text||'';
 status.className='message-status'+(text?' show '+(kind||'ok'):'');
}
function markScheduledMessageTemplate(){
 document.querySelectorAll('[data-message-template]').forEach(button=>{
  button.classList.toggle('active',button.dataset.messageTemplate===scheduledMessageTemplate);
 });
}
function fillScheduledMessageContacts(){
 const select=document.getElementById('scheduledMessageContact');
 if(!select)return;
 const current=select.value;
 const contacts=(Array.isArray(birthdays)?birthdays:[])
  .map(b=>({name:[b.first_name,b.last_name].filter(Boolean).join(' ').trim(),phone:String(b.phone||'').trim()}))
  .filter(c=>c.name&&normalizeWhatsAppPhone(c.phone));
 select.innerHTML='<option value="">Scrivi nome e numero qui sotto</option>'+contacts.map((c,i)=>'<option value="'+i+'">'+esc(c.name)+' · '+esc(c.phone)+'</option>').join('');
 select.value=[...select.options].some(o=>o.value===current)?current:'';
 select.onchange=()=>{
  const contact=contacts[Number(select.value)];
  if(!contact)return;
  document.getElementById('scheduledMessageName').value=contact.name;
  document.getElementById('scheduledMessagePhone').value=contact.phone;
 };
}
function resetScheduledMessageForm(){
 const form=document.getElementById('scheduledMessageForm');
 if(!form)return;
 form.reset();
 editingScheduledMessageId=null;
 scheduledMessageTemplate='buongiorno';
 markScheduledMessageTemplate();
 document.getElementById('scheduledMessageText').value=SCHEDULED_MESSAGE_TEMPLATES.buongiorno;
 const tomorrow=new Date();tomorrow.setDate(tomorrow.getDate()+1);
 document.getElementById('scheduledMessageDate').value=iso(tomorrow);
 document.getElementById('scheduledMessageTime').value='08:00';
 document.getElementById('scheduledMessageRepeat').value='none';
 document.getElementById('scheduledMessageActive').checked=true;
 document.getElementById('scheduledMessageFormTitle').textContent='Nuovo messaggio programmato';
 document.getElementById('scheduledMessageSave').textContent='Salva messaggio';
 document.getElementById('scheduledMessageCancel').hidden=true;
 fillScheduledMessageContacts();
}
function renderScheduledMessagesWorkspace(){
 const list=document.getElementById('scheduledMessagesList');
 if(!list)return;
 fillScheduledMessageContacts();
 if(!scheduledMessages.length){
  list.className='empty';
  list.innerHTML='Nessun messaggio programmato. Crea il primo qui sopra, ad esempio un buongiorno per domani alle 8:00.';
  return;
 }
 const now=new Date();
 const sorted=scheduledMessages.slice().sort((a,b)=>{
  const rank=item=>{
   const next=scheduledMessageNextOccurrence(item,now);
   if(item.active===false)return 2;
   if(!next||next<=now)return 1;
   return 0;
  };
  const byRank=rank(a)-rank(b);
  if(byRank)return byRank;
  const nextA=scheduledMessageNextOccurrence(a,now),nextB=scheduledMessageNextOccurrence(b,now);
  return (nextA?nextA.getTime():Infinity)-(nextB?nextB.getTime():Infinity);
 });
 list.className='';
 list.innerHTML=sorted.map(item=>{
  const url=scheduledMessageWhatsAppUrl(item);
  const paused=item.active===false;
  return '<div class="message-row'+(paused?' message-paused':'')+'"><div class="message-main">'
   +'<strong>'+esc(SCHEDULED_MESSAGE_TEMPLATE_LABELS[item.template]||'💬 Messaggio')+' per '+esc(item.name)+'</strong>'
   +'<div class="message-meta">'+esc(scheduledMessageNextLabel(item))+' · '+esc(SCHEDULED_MESSAGE_REPEAT_LABELS[item.repeat]||'Una volta')+(paused?' · ⏸ In pausa':' · ✅ Attivo')+'</div>'
   +'<div class="message-text">'+esc(scheduledMessageResolvedText(item))+'</div></div>'
   +'<div class="message-actions">'
   +(url?'<a href="'+url+'" aria-label="Apri WhatsApp per '+esc(item.name)+'">Apri WhatsApp</a>':'')
   +'<button type="button" class="secondary" data-message-action="toggle" data-id="'+esc(item.id)+'">'+(paused?'Riattiva':'Pausa')+'</button>'
   +'<button type="button" class="secondary" data-message-action="edit" data-id="'+esc(item.id)+'">Modifica</button>'
   +'<button type="button" class="secondary" data-message-action="delete" data-id="'+esc(item.id)+'">Elimina</button>'
   +'</div></div>';
 }).join('');
}
(function(){
 const form=document.getElementById('scheduledMessageForm');
 if(!form)return;
 resetScheduledMessageForm();
 renderScheduledMessagesWorkspace();
 document.querySelectorAll('[data-message-template]').forEach(button=>{
  button.addEventListener('click',()=>{
   scheduledMessageTemplate=button.dataset.messageTemplate;
   markScheduledMessageTemplate();
   const text=document.getElementById('scheduledMessageText');
   if(scheduledMessageTemplate!=='personalizzato')text.value=SCHEDULED_MESSAGE_TEMPLATES[scheduledMessageTemplate]||'';
   text.focus();
  });
 });
 document.getElementById('pickScheduledMessageContact')?.addEventListener('click',()=>openContactPicker('messages'));
 form.addEventListener('submit',event=>{
  event.preventDefault();
  const name=document.getElementById('scheduledMessageName').value.trim();
  const phone=document.getElementById('scheduledMessagePhone').value.trim();
  const message=document.getElementById('scheduledMessageText').value.trim();
  const date=document.getElementById('scheduledMessageDate').value;
  const time=document.getElementById('scheduledMessageTime').value;
  const repeat=document.getElementById('scheduledMessageRepeat').value;
  const active=document.getElementById('scheduledMessageActive').checked;
  const fail=(text,fieldId)=>{setScheduledMessageStatus(text,'error');document.getElementById(fieldId)?.focus();};
  if(!name)return fail('Manca il nome della persona: scrivilo qui sopra.','scheduledMessageName');
  if(!phone)return fail('Manca il numero WhatsApp di '+name+': senza numero la notifica non può aprire WhatsApp.','scheduledMessagePhone');
  if(!normalizeWhatsAppPhone(phone))return fail('Il numero WhatsApp non sembra valido: controllalo, ad esempio 333 1234567 oppure +39 333 1234567.','scheduledMessagePhone');
  if(!message)return fail('Manca il testo del messaggio: scrivi cosa vuoi mandare a '+name+'.','scheduledMessageText');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return fail('Scegli il giorno in cui deve arrivare la notifica.','scheduledMessageDate');
  if(!/^\d{2}:\d{2}$/.test(time))return fail('Scegli l’ora in cui deve arrivare la notifica.','scheduledMessageTime');
  const data={template:scheduledMessageTemplate,name,phone,message,date,time,repeat,active};
  const next=scheduledMessageNextOccurrence(data);
  if(active&&repeat==='none'&&next&&next<=new Date()){
   return fail('Questo giorno e questa ora sono già passati: scegli un momento futuro, ad esempio domani alle 8:00.','scheduledMessageDate');
  }
  let saved;
  if(editingScheduledMessageId){
   saved=scheduledMessages.find(x=>x.id===editingScheduledMessageId);
   if(saved)Object.assign(saved,data);
  }
  if(!saved){
   saved={id:'message-'+Date.now()+'-'+Math.random().toString(36).slice(2,8),...data,createdAt:new Date().toISOString()};
   scheduledMessages.push(saved);
  }
  saveScheduledMessages();
  resetScheduledMessageForm();
  renderScheduledMessagesWorkspace();
  setScheduledMessageStatus(active
   ?'Fatto! '+scheduledMessageNextLabel(saved)+'. Tocca Invia messaggio nella notifica: si apre WhatsApp con il testo già pronto, poi premi invio tu.'
   :'Messaggio salvato in pausa: non arriverà nessuna notifica finché non lo riattivi.','ok');
 });
 document.getElementById('scheduledMessageCancel').addEventListener('click',()=>{
  resetScheduledMessageForm();
  setScheduledMessageStatus('Modifica annullata.','ok');
 });
 document.getElementById('messagesWorkspace').addEventListener('click',event=>{
  const button=event.target.closest('[data-message-action]');
  if(!button)return;
  const item=scheduledMessages.find(x=>x.id===button.dataset.id);
  if(!item)return;
  const action=button.dataset.messageAction;
  if(action==='toggle'){
   item.active=item.active===false;
   saveScheduledMessages();
   renderScheduledMessagesWorkspace();
   setScheduledMessageStatus(item.active?'Messaggio riattivato. '+scheduledMessageNextLabel(item)+'.':'Messaggio messo in pausa: la notifica programmata è stata annullata.','ok');
  }else if(action==='edit'){
   editingScheduledMessageId=item.id;
   scheduledMessageTemplate=SCHEDULED_MESSAGE_TEMPLATES[item.template]!==undefined?item.template:'personalizzato';
   markScheduledMessageTemplate();
   document.getElementById('scheduledMessageName').value=item.name||'';
   document.getElementById('scheduledMessagePhone').value=item.phone||'';
   document.getElementById('scheduledMessageText').value=item.message||'';
   document.getElementById('scheduledMessageDate').value=item.date||'';
   document.getElementById('scheduledMessageTime').value=item.time||'08:00';
   document.getElementById('scheduledMessageRepeat').value=item.repeat||'none';
   document.getElementById('scheduledMessageActive').checked=item.active!==false;
   document.getElementById('scheduledMessageFormTitle').textContent='Modifica messaggio programmato';
   document.getElementById('scheduledMessageSave').textContent='Salva modifiche';
   document.getElementById('scheduledMessageCancel').hidden=false;
   setScheduledMessageStatus('Stai modificando il messaggio per '+item.name+': cambia quello che vuoi e salva.','ok');
   document.getElementById('scheduledMessageName').focus();
   form.scrollIntoView({behavior:'smooth',block:'start'});
  }else if(action==='delete'){
   if(!confirm('Eliminare il messaggio programmato per '+item.name+'?'))return;
   scheduledMessages=scheduledMessages.filter(x=>x.id!==item.id);
   if(editingScheduledMessageId===item.id)resetScheduledMessageForm();
   saveScheduledMessages();
   renderScheduledMessagesWorkspace();
   setScheduledMessageStatus('Messaggio eliminato e notifica annullata.','ok');
  }
 });
})();

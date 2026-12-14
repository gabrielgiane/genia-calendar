/* Genia — registro ciclo multi-profilo. Dati locali, separati per account e inclusi nel backup. */
(function(){
 'use strict';
 const $=id=>document.getElementById(id);
 const accountSuffix=()=>typeof window.geniaCurrentUserId==='function'?window.geniaCurrentUserId():'offline';
 const recordsKey=()=> 'genia_cycle_records_'+accountSuffix();
 const profilesKey=()=> 'genia_cycle_profiles_'+accountSuffix();
 const activeKey=()=> 'genia_cycle_active_profile_'+accountSuffix();
 const parseStored=key=>{try{return JSON.parse(localStorage.getItem(key)||'[]')}catch(_){return []}};
 const readProfiles=()=>{let p=parseStored(profilesKey());if(!Array.isArray(p))p=[];if(!p.length)p=[{id:'profile-1',name:'Donna 1',createdAt:new Date().toISOString()}];return p};
 const writeProfiles=p=>localStorage.setItem(profilesKey(),JSON.stringify(p));
 const readRecords=()=>{const r=parseStored(recordsKey());return Array.isArray(r)?r:[]};
 const writeRecords=r=>localStorage.setItem(recordsKey(),JSON.stringify(r));
 let selectedProfile='';
 function migrate(){
  const p=readProfiles();writeProfiles(p);
  const records=readRecords();let changed=false;
  records.forEach(r=>{if(!r.profileId){r.profileId=p[0].id;changed=true}});
  if(changed)writeRecords(records);
  const active=localStorage.getItem(activeKey());
  selectedProfile=p.some(x=>x.id===active)?active:p[0].id;
  localStorage.setItem(activeKey(),selectedProfile);
 }
 const rowsForProfile=()=>readRecords().filter(x=>x.profileId===selectedProfile);
 const parseDate=s=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(s||''))return null;const d=new Date(s+'T12:00:00');if(Number.isNaN(d.getTime())||iso(d)!==s)return null;return d};
 const iso=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
 const fmt=s=>{const d=parseDate(s);return d?d.toLocaleDateString('it-IT',{day:'numeric',month:'long',year:'numeric'}):'—'};
 const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function averageLength(rows){const dates=rows.map(x=>parseDate(x.start)).filter(Boolean).sort((a,b)=>a-b);if(dates.length<2)return 28;const gaps=[];for(let i=1;i<dates.length;i++){const n=Math.round((dates[i]-dates[i-1])/86400000);if(n>=15&&n<=60)gaps.push(n)}if(!gaps.length)return 28;const recent=gaps.slice(-6);return Math.round(recent.reduce((a,b)=>a+b,0)/recent.length)}
 function addDays(date,days){const d=new Date(date);d.setDate(d.getDate()+days);return d}
 function renderProfiles(){
  const select=$('cycleProfileSelect'),remove=$('cycleDeleteProfile');if(!select)return;
  const profiles=readProfiles();
  if(!profiles.some(p=>p.id===selectedProfile))selectedProfile=profiles[0].id;
  select.innerHTML=profiles.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join('');
  select.value=selectedProfile;
  const hasRows=readRecords().some(r=>r.profileId===selectedProfile);
  if(remove)remove.hidden=profiles.length<=1||hasRows;
 }
 function render(){
  renderProfiles();
  const rows=rowsForProfile().sort((a,b)=>b.start.localeCompare(a.start)),summary=$('cycleSummary'),history=$('cycleHistory');if(!summary||!history)return;
  if(!rows.length){summary.innerHTML='<strong>Il ciclo</strong><span>Inserisci la prima data di inizio per iniziare.</span>';history.textContent='Nessun ciclo registrato per questa persona.';return}
  const latest=parseDate(rows[0].start),length=averageLength(rows),today=new Date();today.setHours(12,0,0,0);
  const elapsed=Math.max(0,Math.floor((today-latest)/86400000));
  const cyclesSince=Math.max(0,Math.floor(elapsed/length));
  const next=addDays(latest,(cyclesSince+1)*length);
  const daysUntil=Math.round((next-today)/86400000),day=elapsed%length+1;
  const ovulation=addDays(next,-14),fertileStart=addDays(ovulation,-5),fertileEnd=addDays(ovulation,1);
  const confidence=rows.length>=3?'Stima basata sulle registrazioni recenti.':'Stima indicativa: registra almeno 3 inizi ciclo per renderla più personalizzata.';
  const lowerBefore=addDays(fertileStart,-1),lowerAfter=addDays(fertileEnd,1);
  summary.innerHTML='<strong>Ultimo inizio: '+esc(fmt(rows[0].start))+'</strong>'+
   '<span>Giorno del ciclo attuale: '+day+'</span>'+
   '<span>Prossimo ciclo stimato: '+esc(fmt(iso(next)))+' · tra '+daysUntil+' giorni</span>'+
   '<span>Durata media stimata: '+length+' giorni</span>'+
   '<span><strong>Ovulazione stimata:</strong> '+esc(fmt(iso(ovulation)))+'</span>'+
   '<span><strong>Periodo fertile stimato:</strong> dal '+esc(fmt(iso(fertileStart)))+' al '+esc(fmt(iso(fertileEnd)))+'</span>'+
   '<span><strong>Giorni a fertilità stimata più bassa:</strong> prima del '+esc(fmt(iso(lowerBefore)))+' e dal '+esc(fmt(iso(lowerAfter)))+' fino al ciclo successivo.</span>'+
   '<small>'+esc(confidence)+' Le stime possono variare, soprattutto con cicli irregolari.</small>';
  history.innerHTML=rows.map(row=>'<div class="cycle-entry"><div><strong>'+esc(fmt(row.start))+'</strong><small>'+(row.end?'Fine flusso: '+esc(fmt(row.end)):'Fine flusso non registrata')+'</small></div><button class="secondary" type="button" data-cycle-delete="'+esc(row.id)+'" aria-label="Elimina registrazione">Elimina</button></div>').join('');
 }
 $('cycleProfileSelect')?.addEventListener('change',e=>{selectedProfile=e.target.value;localStorage.setItem(activeKey(),selectedProfile);render()});
 $('cycleProfileForm')?.addEventListener('submit',e=>{
  e.preventDefault();const input=$('cycleProfileName'),name=input.value.trim(),status=$('cycleStatus');if(!name){return}
  const profiles=readProfiles();if(profiles.some(p=>p.name.toLocaleLowerCase()===name.toLocaleLowerCase())){if(status)status.textContent='Esiste già una persona con questo nome.';return}
  const id='profile-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7);
  profiles.push({id,name,createdAt:new Date().toISOString()});writeProfiles(profiles);selectedProfile=id;localStorage.setItem(activeKey(),id);input.value='';if(status)status.textContent='Persona aggiunta. Ora puoi registrare il suo ciclo.';render();
 });
 $('cycleDeleteProfile')?.addEventListener('click',()=>{
  const profiles=readProfiles();if(profiles.length<=1||readRecords().some(r=>r.profileId===selectedProfile))return;
  if(!window.confirm('Eliminare questo profilo vuoto?'))return;
  const next=profiles.filter(p=>p.id!==selectedProfile);writeProfiles(next);selectedProfile=next[0].id;localStorage.setItem(activeKey(),selectedProfile);render();
 });
 $('cycleForm')?.addEventListener('submit',e=>{
  e.preventDefault();const start=$('cycleStart').value,end=$('cycleEnd').value,status=$('cycleStatus'),startDate=parseDate(start),endDate=end?parseDate(end):null;
  if(!startDate){status.textContent='Inserisci una data valida.';return}
  const today=new Date();today.setHours(23,59,59,999);if(startDate>today){status.textContent='La data di inizio non può essere nel futuro.';return}
  if(endDate&&(!startDate||endDate<startDate||Math.round((endDate-startDate)/86400000)>14)){status.textContent='Controlla la data di fine: deve essere successiva e non oltre 14 giorni.';return}
  const records=readRecords();if(records.some(x=>x.profileId===selectedProfile&&x.start===start)){status.textContent='Questa data di inizio è già registrata per questa persona.';return}
  records.push({id:'cycle-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7),profileId:selectedProfile,start,end:end||null,createdAt:new Date().toISOString()});writeRecords(records);e.target.reset();status.textContent='Ciclo registrato per '+(readProfiles().find(p=>p.id===selectedProfile)?.name||'la persona selezionata')+'.';render();
 });
 $('cycleHistory')?.addEventListener('click',e=>{const btn=e.target.closest('[data-cycle-delete]');if(!btn)return;if(!window.confirm('Eliminare questa registrazione?'))return;writeRecords(readRecords().filter(x=>!(x.profileId===selectedProfile&&x.id===btn.getAttribute('data-cycle-delete'))));render()});
 document.querySelectorAll('[data-genia-section="cycle"]').forEach(btn=>btn.addEventListener('click',render));
 migrate();render();
})();

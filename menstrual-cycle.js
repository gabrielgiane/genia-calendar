/* Genia — registro ciclo mestruale. Dati locali, separati per account e inclusi nel backup. */
(function(){
 'use strict';
 const $=id=>document.getElementById(id);
 const accountSuffix=()=>typeof window.geniaCurrentUserId==='function'?window.geniaCurrentUserId():'offline';
 const storageKey=()=> 'genia_cycle_records_'+accountSuffix();
 const read=()=>{try{const v=JSON.parse(localStorage.getItem(storageKey())||'[]');return Array.isArray(v)?v:[]}catch(_){return []}};
 const write=rows=>localStorage.setItem(storageKey(),JSON.stringify(rows));
 const parseDate=s=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(s||''))return null;const d=new Date(s+'T12:00:00');return Number.isNaN(d.getTime())?null:d};
 const iso=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
 const fmt=s=>{const d=parseDate(s);return d?d.toLocaleDateString('it-IT',{day:'numeric',month:'long',year:'numeric'}):'—'};
 const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function averageLength(rows){const dates=rows.map(x=>parseDate(x.start)).filter(Boolean).sort((a,b)=>a-b);if(dates.length<2)return 28;const gaps=[];for(let i=1;i<dates.length;i++){const n=Math.round((dates[i]-dates[i-1])/86400000);if(n>=15&&n<=60)gaps.push(n)}if(!gaps.length)return 28;const recent=gaps.slice(-6);return Math.round(recent.reduce((a,b)=>a+b,0)/recent.length)}
 function addDays(date,days){const d=new Date(date);d.setDate(d.getDate()+days);return d}
 function render(){
  const rows=read().sort((a,b)=>b.start.localeCompare(a.start)),summary=$('cycleSummary'),history=$('cycleHistory');if(!summary||!history)return;
  if(!rows.length){summary.innerHTML='<strong>Il tuo ciclo</strong><span>Inserisci la prima data di inizio per iniziare.</span>';history.textContent='Nessun ciclo registrato.';return}
  const latest=parseDate(rows[0].start),length=averageLength(rows),today=new Date();today.setHours(12,0,0,0);
  const elapsed=Math.max(0,Math.floor((today-latest)/86400000));
  const cyclesSince=Math.max(0,Math.floor(elapsed/length));
  const next=addDays(latest,(cyclesSince+1)*length);
  const daysUntil=Math.round((next-today)/86400000);
  const day=elapsed%length+1;
  // Ovulazione stimata circa 14 giorni prima del prossimo inizio.
  const ovulation=addDays(next,-14),fertileStart=addDays(ovulation,-5),fertileEnd=addDays(ovulation,1);
  const enoughData=rows.length>=3;
  const confidence=enoughData?'Stima basata sulle registrazioni recenti.':'Stima indicativa: registra almeno 3 inizi ciclo per renderla più personalizzata.';
  const lowerBefore=addDays(fertileStart,-1),lowerAfter=addDays(fertileEnd,1);
  summary.innerHTML=
   '<strong>Ultimo inizio: '+esc(fmt(rows[0].start))+'</strong>'+
   '<span>Giorno del ciclo attuale: '+day+'</span>'+
   '<span>Prossimo ciclo stimato: '+esc(fmt(iso(next)))+' · tra '+daysUntil+' giorni</span>'+
   '<span>Durata media stimata: '+length+' giorni</span>'+
   '<span><strong>Ovulazione stimata:</strong> '+esc(fmt(iso(ovulation)))+'</span>'+
   '<span><strong>Periodo fertile stimato:</strong> dal '+esc(fmt(iso(fertileStart)))+' al '+esc(fmt(iso(fertileEnd)))+'</span>'+
   '<span><strong>Giorni a fertilità stimata più bassa:</strong> prima del '+esc(fmt(iso(lowerBefore)))+' e dal '+esc(fmt(iso(lowerAfter)))+' fino al ciclo successivo.</span>'+
   '<small>'+esc(confidence)+' Le stime possono variare, soprattutto con cicli irregolari.</small>';
  history.innerHTML=rows.map(row=>'<div class="cycle-entry"><div><strong>'+esc(fmt(row.start))+'</strong><small>'+(row.end?'Fine flusso: '+esc(fmt(row.end)):'Fine flusso non registrata')+'</small></div><button class="secondary" type="button" data-cycle-delete="'+esc(row.id)+'" aria-label="Elimina registrazione">Elimina</button></div>').join('');
 }
 const form=$('cycleForm');
 if(form)form.addEventListener('submit',e=>{
  e.preventDefault();const start=$('cycleStart').value,end=$('cycleEnd').value,status=$('cycleStatus'),startDate=parseDate(start),endDate=end?parseDate(end):null;
  if(!startDate){status.textContent='Inserisci una data valida.';return}
  const today=new Date();today.setHours(23,59,59,999);if(startDate>today){status.textContent='La data di inizio non può essere nel futuro.';return}
  if(endDate&&(!startDate||endDate<startDate||Math.round((endDate-startDate)/86400000)>14)){status.textContent='Controlla la data di fine: deve essere successiva e non oltre 14 giorni.';return}
  const rows=read();if(rows.some(x=>x.start===start)){status.textContent='Questa data di inizio è già registrata.';return}
  rows.push({id:'cycle-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7),start,end:end||null,createdAt:new Date().toISOString()});write(rows);form.reset();status.textContent='Ciclo registrato.';render();
 });
 $('cycleHistory')?.addEventListener('click',e=>{const btn=e.target.closest('[data-cycle-delete]');if(!btn)return;if(!window.confirm('Eliminare questa registrazione?'))return;write(read().filter(x=>x.id!==btn.getAttribute('data-cycle-delete')));render()});
 document.querySelectorAll('[data-genia-section="cycle"]').forEach(btn=>btn.addEventListener('click',render));render();
})();

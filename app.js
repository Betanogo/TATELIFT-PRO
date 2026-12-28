// ═══════════════════════════════════════════════
// TATELIFT — Workout Tracker v2
// ═══════════════════════════════════════════════

const SUPA_URL='https://qgweaaesbqzpsxvawxet.supabase.co';
const SUPA_KEY='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFnd2VhYWVzYnF6cHN4dmF3eGV0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIzNDkxOTMsImV4cCI6MjA5NzkyNTE5M30.F3w8uP92Bm1CTIaBCJR5ebbERX1QDz2N8XtZIwrHuWE';

async function supaLoad(){
  try{
    const res=await fetch(SUPA_URL+'/rest/v1/tatelift_data?id=eq.main&select=*',{
      headers:{'apikey':SUPA_KEY,'Authorization':'Bearer '+SUPA_KEY}
    });
    if(!res.ok)return null;
    const data=await res.json();
    if(data&&data[0])return data[0];
  }catch(e){console.warn('Supabase load failed:',e);}
  return null;
}

// ── Sync between devices ──
// The cloud row's updated_at is its version. tl_cloud_ver = the version this device last loaded or saved;
// tl_dirty = local edits not in the cloud yet. Another device changed the cloud when the version differs:
// take it unless this device has unsaved edits (then those are pushed — the latest edit wins).
let _syncBusy=false;
function syncBlocked(){
  if(document.getElementById('ex-detail-overlay')?.classList.contains('open')) return true;
  if([...document.querySelectorAll('.modal-overlay')].some(m=>!m.classList.contains('hidden'))) return true;
  const a=document.activeElement; if(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return true;
  return false;
}
function applyCloud(c){
  try{ if(!localStorage.getItem('tl_pre_sync_backup')) localStorage.setItem('tl_pre_sync_backup',JSON.stringify({blocks,lifts,at:new Date().toISOString()})); }catch(e){}
  if(c.blocks&&c.blocks.length)blocks=c.blocks;
  if(c.lifts&&Object.keys(c.lifts||{}).length)lifts=c.lifts;
  if(c.settings&&Object.keys(c.settings||{}).length)settings=Object.assign({},settings,c.settings);
  migBlocks(); applySettings();
  try{
    localStorage.setItem(SAVE_KEY,JSON.stringify({blocks,title:document.getElementById('prog-title')?.value||''}));
    localStorage.setItem(LIFT_KEY,JSON.stringify({lifts,displayUnit}));
    localStorage.setItem(SETTINGS_KEY,JSON.stringify(settings));
    localStorage.setItem('tl_last_saved',c.updated_at||new Date().toISOString());
    localStorage.setItem('tl_cloud_ver',c.updated_at||''); localStorage.removeItem('tl_dirty');
  }catch(e){}
  undoStack.length=0;
  renderProgram(); renderStats();
  try{ document.getElementById('btn-undo').style.opacity='.3'; }catch(e){}
}
async function syncFromCloud(boot){
  if(_syncBusy) return; if(!boot&&syncBlocked()) return;
  _syncBusy=true;
  try{
    const c=await supaLoad(); if(!c) return;
    const known=localStorage.getItem('tl_cloud_ver');
    if(c.updated_at&&c.updated_at===known) return;                       // nothing new
    if(!known&&c.updated_at&&c.updated_at===localStorage.getItem('tl_cloud_saved')){ localStorage.setItem('tl_cloud_ver',c.updated_at); return; }  // first run: the cloud already holds this device's data
    if(localStorage.getItem('tl_dirty')&&known){ clearTimeout(_autoSaveTimer); await supaSave(); return; }
    if(!boot&&syncBlocked()) return;
    applyCloud(c);
    showToast('다른 기기 변경 내용 동기화 ☁️');
  }finally{ _syncBusy=false; }
}

async function supaSave(){
  try{
    const now=new Date().toISOString();
    const res=await fetch(SUPA_URL+'/rest/v1/tatelift_data?id=eq.main',{
      method:'PATCH',
      headers:{'apikey':SUPA_KEY,'Authorization':'Bearer '+SUPA_KEY,'Content-Type':'application/json','Prefer':'return=minimal'},
      body:JSON.stringify({blocks,lifts,settings,updated_at:now}),
      keepalive:true
    });
    if(res.ok){
      localStorage.setItem('tl_cloud_saved',now);
      localStorage.setItem('tl_cloud_ver',now); localStorage.removeItem('tl_dirty');
      console.log('Cloud saved OK');
      return true;
    }
  }catch(e){console.warn('Cloud save failed:',e);}
  return false;
}



const AUTO_BACKUP_KEY='tl_last_auto_backup';
async function autoBackup(){
  const last=localStorage.getItem(AUTO_BACKUP_KEY);
  if(last&&new Date(last).toDateString()===new Date().toDateString())return;
  if(!blocks.length)return;
  try{
    const res=await fetch(SUPA_URL+'/rest/v1/tatelift_backups',{
      method:'POST',
      headers:{'apikey':SUPA_KEY,'Authorization':'Bearer '+SUPA_KEY,'Content-Type':'application/json','Prefer':'return=minimal'},
      body:JSON.stringify({blocks,lifts,backed_up_at:new Date().toISOString()})
    });
    if(res.ok)localStorage.setItem(AUTO_BACKUP_KEY,new Date().toISOString());
  }catch(e){}
}

// ── Constants ─────────────────────────────────
const KG2LB=2.2046;
const RPE_SCALE={
  10:[1,.955,.922,.892,.863,.837,.811,.786,.762,.739],
  9.5:[.978,.938,.907,.878,.85,.824,.798,.774,.751,.732],
  9:[.955,.922,.892,.863,.837,.811,.786,.762,.739,.724],
  8.5:[.938,.907,.878,.85,.824,.798,.774,.751,.732,.716],
  8:[.922,.892,.863,.837,.811,.786,.762,.739,.724,.707],
  7.5:[.907,.878,.85,.824,.798,.774,.751,.732,.716,.699],
  7:[.892,.863,.837,.811,.786,.762,.739,.724,.707,.691],
  6.5:[.878,.85,.824,.798,.774,.751,.732,.716,.699,.683],
  6:[.863,.837,.811,.786,.762,.739,.724,.707,.691,.676],
  5.5:[.85,.824,.798,.774,.751,.732,.716,.699,.683,.669],
  5:[.837,.811,.786,.762,.739,.724,.707,.691,.676,.663],
};
const RPE_ROWS=[10,9.5,9,8.5,8,7.5,7,6.5,6,5.5,5];
const DEF_TEMPO={SQ:'311',BP:'111',DL:'101',OHP:'101'};
const BLOCK_COLS=['bc0','bc1','bc2','bc3','bc4','bc5'];
const DAY_NAMES=['Day 1  Mon','Day 2  Tue','Day 3  Wed','Day 4  Fri'];
const SAVE_KEY='tl_prog_v4',LOG_KEY='tl_log_v4',LIFT_KEY='tl_lifts_v4',SETTINGS_KEY='tl_settings_v4';

// ── State ─────────────────────────────────────
let displayUnit='kg';
let lifts={current:{SQ:270,BP:165,DL:265,OHP:70},target:{SQ:320,BP:185,DL:320,OHP:null},bw:102,dots:411.35};
let blocks=[];
let settings={accentColor:'#e06c00',timerDuration:180,timerAuto:true,timerSound:false,defaultUnit:'kg'};
let pendingConfirm=null,activeNote=null;
let timerInterval=null,timerRemaining=0,timerTotal=0;
let undoStack=[];
let currentDetailEx=null; // exercise detail view state
let exNames=new Set(['Squat','Bench Press','Deadlift','OHP','Belt Squat','Larson Bench Press','Romanian Deadlift','Single Leg RDL','Copenhagen Plank','Ab Wheel','Cable Crunch','Cable Tricep Extension','Side Lateral Raise','Rear Delt Fly','Machine Press','Back Extension','BSS','Pause Squat','Close Grip Bench','Incline Bench','Leg Press','Hip Thrust','Good Morning','Face Pull','Tricep Pushdown','Bicep Curl','Pause Deadlift','Deficit Deadlift','Box Squat','Front Squat','SQ','BP','DL']);

let _id=Date.now();
const uid=()=>'i'+(++_id);
const toDisplay=kg=>displayUnit==='kg'?kg:kg*KG2LB;
const toKg=v=>displayUnit==='kg'?v:v/KG2LB;
const fmt=kg=>kg==null||isNaN(kg)?'—':Math.round(toDisplay(kg))+' '+displayUnit;
// Each exercise can keep its own unit (ex.unit); otherwise the app default is used.
const exUnit=ex=>(ex&&ex.unit)||(typeof settings!=='undefined'&&settings.defaultUnit)||'kg';
const parseAsKg=v=>{const n=parseFloat(v);return isNaN(n)?null:toKg(n);};

function rpeFactor(rpe,reps){
  const r=RPE_SCALE[parseFloat(rpe)];
  if(!r)return null;
  return r[Math.min(parseInt(reps)-1,9)];
}
function tempoFactor(tempo, workout){
  // Rules from Gemini PDF:
  // Default tempos: SQ/DL = 101 (no penalty), BP = 111 (pause=1 is default, no penalty for BP)
  // Eccentric penalty: (ecc - 1) * 5% per extra second beyond 1s
  // Pause penalty: pause * 10% per second
  //   EXCEPT: BP with pause=1 → no penalty (111 is BP default)
  // Total penalty capped at 40% reduction
  if(!tempo||tempo.length<1)return 1;
  const ecc=parseInt(tempo[0])||1;
  const pause=parseInt(tempo[1])||0;
  const con=parseInt(tempo[2])||1;

  // Eccentric penalty: each second beyond 1s = 5%
  const eccPenalty=Math.max(0,ecc-1)*0.05;

  // Pause penalty: each second = 10%
  // BP exception: if workout contains 'BP' or 'bench', pause=1 is default = no penalty
  const isBP=workout&&(/bp|bench/i.test(workout)||/larson/i.test(workout));
  const effectivePause=isBP?Math.max(0,pause-1):pause; // bench: 1 s pause (111) is the comp default
  const pausePenalty=effectivePause*0.10;

  const total=eccPenalty+pausePenalty;
  return Math.max(0.60,1-total);
}

function calcWeight(ormKg,rpe,reps,tempo,workout){
  // Weight = 1RM × RPE% × tempoFactor
  // Rounded to nearest 2.5kg
  if(!ormKg||!rpe||!reps)return null;
  const f=rpeFactor(rpe,reps);
  if(!f)return null;
  const tf=(tempo&&tempo.length>0)?tempoFactor(tempo,workout):1;
  return Math.round(ormKg*f*tf/2.5)*2.5;
}
// Exercise-level weight: typed weight, else RPE-calculated — unless the user cleared it on purpose (ex.wClr).
// SQ / BP / DL / OHP with RPE + reps (+ tempo) → automatic weight. A typed weight overrides it;
// an empty box goes back to automatic.
function autoKg(ex){ return calcWeight(getOrm(ex.workout),ex.rpe,ex.reps,ex.tempo,ex.workout); }
function exDefKg(ex){ return ex.weightKg!=null?ex.weightKg:autoKg(ex); }
// typed value → stored override (null when it just equals the automatic weight)
function weightFromInput(ex,raw){
  raw=String(raw==null?'':raw).trim(); const a=autoKg(ex);
  if(raw===''){ ex.weightKg=null; ex.wClr=!a; return; }
  const v=parseFloat(raw); if(isNaN(v)) return;
  const kg=toKg(v); ex.wClr=false; ex.weightKg=(a&&Math.abs(kg-a)<0.3)?null:kg;
}
// RPE / reps / tempo changed → weights go back to automatic (sets not yet done too)
function resetToAuto(ex){
  if(!autoKg(ex)) return false;
  ex.weightKg=null; ex.wClr=false;
  (ex.setReps||[]).forEach(sd=>{ if(!sd.done){ sd.weightKg=null; sd.wClr=false; } });
  return true;
}
function weightHint(ex){
  const el=document.getElementById('det-weight-calc'); if(!el) return;
  const a=autoKg(ex), alt=kg=>displayUnit==='kg'?Math.round(kg*KG2LB)+' lb':Math.round(kg/KG2LB)+' kg';
  if(!a){ el.textContent=ex.weightKg!=null?'직접 입력: '+fmt(ex.weightKg)+' ('+alt(ex.weightKg)+')':''; return; }
  const why='RPE '+ex.rpe+' · '+ex.reps+'회'+(ex.tempo?' · 템포 '+ex.tempo:'');
  if(ex.weightKg==null){ el.innerHTML='<span class="wh-auto">자동</span> '+why+' → <b>'+fmt(a)+'</b> ('+alt(a)+')'; return; }
  el.innerHTML='<span class="wh-man">직접 입력</span> '+fmt(ex.weightKg)+' · 자동이면 '+fmt(a)+' <button class="wh-reset">↺ 자동으로</button>';
  el.querySelector('.wh-reset').onclick=()=>{
    resetToAuto(ex); const ov=document.getElementById('ex-detail-overlay');
    const w=document.getElementById('det-weight'); if(w) w.value=toDisplay(a).toFixed(1).replace(/\.0$/,'');
    renderSetRepsTracker(ex,ov); weightHint(ex); autoSave(); renderProgram();
  };
}
// Last time this exercise was done (same name, earlier in the program) → per-set weight/reps, shown grey.
function prevPerf(ex){
  const key=(ex.workout||'').trim().toLowerCase(); if(!key) return null;
  let best=null, fallback=null;
  for(const b of blocks) for(const w of b.weeks) for(const d of w.days) for(const e of d.exercises){
    if(e===ex) return best||fallback;
    if((e.workout||'').trim().toLowerCase()!==key) continue;
    const n=parseInt(e.sets)||0, sr=(e.setReps||[]).slice(0,n||undefined);
    const sets=sr.map(x=>({kg:x.weightKg!=null?x.weightKg:(x.wClr?null:e.weightKg), reps:x.reps||(x.rClr?'':e.reps)||'', done:!!x.done}));
    if(!sets.length&&(e.weightKg!=null||e.reps)) sets.push({kg:e.weightKg,reps:e.reps||'',done:!!e.done});
    if(!sets.some(x=>x.kg!=null||x.reps)) continue;
    const did=sets.filter(x=>x.done); const r={sets:did.length?did:sets,date:d.date||'',day:d.name||''};
    if(did.length||e.done) best=r; else fallback=r;
  }
  return best||fallback;
}
function getOrm(workout){
  const k=(workout||'').toUpperCase().replace('LARSON ','').replace(' PRESS','').trim();
  return lifts.current[k]||lifts.current['SQ'];
}

function showToast(msg,dur=2200){
  const t=document.getElementById('toast');if(!t)return;
  t.textContent=msg;t.classList.add('show');
  clearTimeout(window._toastT);
  window._toastT=setTimeout(()=>t.classList.remove('show'),dur);
}

function confirmAction(title,sub,onOk){
  document.getElementById('confirm-title').textContent=title;
  document.getElementById('confirm-sub').textContent=sub;
  pendingConfirm=onOk;
  document.getElementById('modal-confirm').classList.remove('hidden');
}

// ── Undo ──────────────────────────────────────
function pushUndo(){
  undoStack.push(JSON.stringify(blocks));
  if(undoStack.length>20)undoStack.shift();
  const btn=document.getElementById('btn-undo');
  if(btn)btn.style.opacity='1';
}
function undo(){
  if(!undoStack.length){showToast('Nothing to undo');return;}
  blocks=JSON.parse(undoStack.pop());
  if(!undoStack.length){const btn=document.getElementById('btn-undo');if(btn)btn.style.opacity='.3';}
  renderProgram();showToast('Undo ✓');
}

// ── Settings ──────────────────────────────────
function applySettings(){
  document.documentElement.style.setProperty('--acc',settings.accentColor);
  const hex=settings.accentColor.replace('#','');
  const r=parseInt(hex.slice(0,2),16),g=parseInt(hex.slice(2,4),16),b=parseInt(hex.slice(4,6),16);
  document.documentElement.style.setProperty('--acc-dim','rgba('+r+','+g+','+b+',0.18)');
  document.documentElement.style.setProperty('--acc-solid','rgba('+r+','+g+','+b+',1)');
  const lum=0.299*r+0.587*g+0.114*b;
  document.documentElement.style.setProperty('--acc-text',lum>128?'#000':'#fff');
  const sw=document.getElementById('acc-swatch');if(sw)sw.style.background=settings.accentColor;
  const ci=document.getElementById('acc-color-input');if(ci)ci.value=settings.accentColor;
  const td=document.getElementById('timer-duration');if(td)td.value=settings.timerDuration;
  const ta=document.getElementById('timer-auto');if(ta)ta.checked=settings.timerAuto;
  const tsn=document.getElementById('timer-sound');if(tsn)tsn.checked=!!settings.timerSound;
  displayUnit=settings.defaultUnit||'kg';
  document.querySelectorAll('.seg-btn[data-unit]').forEach(b=>b.classList.toggle('active',b.dataset.unit===displayUnit));
  document.querySelectorAll('[data-sunit]').forEach(b=>b.classList.toggle('active',b.dataset.sunit===displayUnit));
  const bwul=document.getElementById('bw-ul');if(bwul)bwul.textContent=displayUnit;
  if(currentDetailEx) displayUnit=exUnit(currentDetailEx.ex);
}

// ── Persistence ───────────────────────────────
function saveAll(){
  localStorage.setItem(SAVE_KEY,JSON.stringify({blocks,title:document.getElementById('prog-title')?.value||''}));
  localStorage.setItem(LIFT_KEY,JSON.stringify({lifts,displayUnit}));
  localStorage.setItem(SETTINGS_KEY,JSON.stringify(settings));
  localStorage.setItem('tl_last_saved',new Date().toISOString());
  localStorage.setItem('tl_dirty','1');
  supaSave();
}

// Auto-save: localStorage IMMEDIATELY, cloud debounced
let _autoSaveTimer=null;
function autoSave(){
  // a real local edit: save here now, push to the cloud in 2 s
  const now=new Date().toISOString();
  localStorage.setItem('tl_dirty','1');
  try{
    localStorage.setItem(SAVE_KEY,JSON.stringify({
      blocks,
      title:document.getElementById('prog-title')?.value||''
    }));
    localStorage.setItem(LIFT_KEY,JSON.stringify({lifts,displayUnit}));
    localStorage.setItem(SETTINGS_KEY,JSON.stringify(settings));
    localStorage.setItem('tl_last_saved',now);
  }catch(e){console.error('localStorage error:',e);}
  clearTimeout(_autoSaveTimer);
  _autoSaveTimer=setTimeout(()=>supaSave(),2000);
}

function migBlocks(){
  blocks.forEach(b=>{
    if(!b.id)b.id=uid();
    (b.weeks||[]).forEach((w,wi)=>{
      if(!w.id)w.id=uid();if(!w.weekNum)w.weekNum=wi+1;if(w.collapsed===undefined)w.collapsed=undefined;
      (w.days||[]).forEach(d=>{
        if(!d.id)d.id=uid();
        if(d.archived===undefined)d.archived=false;
        (d.exercises||[]).forEach(e=>{
          if(!e.id)e.id=uid();
          if(e.note===undefined)e.note='';
          if(e.setsCompleted===undefined)e.setsCompleted=0;
          if(e.setReps===undefined)e.setReps=[];
          if(e.weightKg===undefined)e.weightKg=null;
        });
      });
    });
  });
}

function loadAll(){
  try{const s=JSON.parse(localStorage.getItem(SETTINGS_KEY));if(s)settings=Object.assign({},settings,s);}catch{}
  try{const p=JSON.parse(localStorage.getItem(SAVE_KEY));if(p){blocks=p.blocks||[];const pt=document.getElementById('prog-title');if(pt)pt.value=p.title||'';}}catch{}
  try{const l=JSON.parse(localStorage.getItem(LIFT_KEY));if(l)lifts=l.lifts||lifts;}catch{}
  migBlocks();
}

// ── Default structures ────────────────────────
const makeEx=()=>({id:uid(),workout:'',rpe:'',tempo:'',sets:'',reps:'',done:false,note:'',setsCompleted:0,setReps:[],weightKg:null});
const makeDay=name=>({id:uid(),name:name||'Day 1',date:'',done:false,archived:false,exercises:[0,1,2,3,4].map(makeEx)});
const makeWeek=n=>({id:uid(),label:'Week '+n,weekNum:n,date:'',done:false,days:DAY_NAMES.map(makeDay)});
const makeBlock=(name,ci)=>({id:uid(),name:name||'New Block',color:BLOCK_COLS[ci%BLOCK_COLS.length],archived:false,weeks:[makeWeek(1)]});

// ── Complete propagation ──────────────────────
function markDayExercises(day,done){day.exercises.forEach(e=>e.done=done);}
function markWeekDays(week,done){week.days.forEach(d=>{d.done=done;markDayExercises(d,done);});}
function getDayState(day){
  if(!day.exercises.length)return'none';
  if(day.exercises.every(e=>e.done))return'done';
  if(day.exercises.some(e=>e.done))return'partial';
  return'none';
}
function getWeekDoneState(week){
  const active=week.days.filter(d=>!d.archived);
  if(!active.length)return'none';
  if(active.every(d=>d.done))return'done';
  if(active.some(d=>d.done||d.exercises.some(e=>e.done)))return'partial';
  return'none';
}

function findCurrentDayId(){
  let allDays=[];
  blocks.filter(b=>!b.archived).forEach(b=>b.weeks.forEach(w=>w.days.filter(d=>!d.archived).forEach(d=>allDays.push(d))));
  let lastDoneIdx=-1;
  allDays.forEach((d,i)=>{if(d.done)lastDoneIdx=i;});
  if(lastDoneIdx>=0&&lastDoneIdx+1<allDays.length)return allDays[lastDoneIdx+1].id;
  if(allDays.length)return allDays[0].id;
  return null;
}

// ── Timer sound ───────────────────────────────
function playTimerSound(){
  try{
    const ctx=new(window.AudioContext||window.webkitAudioContext)();
    [0,150,300].forEach(delay=>{
      const osc=ctx.createOscillator(),gain=ctx.createGain();
      osc.connect(gain);gain.connect(ctx.destination);
      osc.frequency.value=880;osc.type='sine';
      gain.gain.setValueAtTime(0.4,ctx.currentTime+delay/1000);
      gain.gain.exponentialRampToValueAtTime(0.001,ctx.currentTime+delay/1000+0.3);
      osc.start(ctx.currentTime+delay/1000);
      osc.stop(ctx.currentTime+delay/1000+0.3);
    });
  }catch(e){}
}

// ── Timer ─────────────────────────────────────
// Counts against a fixed end time, so leaving the app doesn't stop it.
// While it runs, a silent audio loop keeps the page awake in the background;
// at the end it beeps (audio element, works in the background), vibrates, and
// the service worker shows a notification if the app isn't on screen.
const circumference=2*Math.PI*90;
let timerEnd=0,timerName='',_keepAudio=null,_beepAudio=null;
function wavURL(seconds,freqs,vol){
  const sr=22050,n=Math.round(sr*seconds),buf=new ArrayBuffer(44+n*2),v=new DataView(buf);
  const w=(o,s)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i));};
  w(0,'RIFF');v.setUint32(4,36+n*2,true);w(8,'WAVE');w(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);
  v.setUint32(24,sr,true);v.setUint32(28,sr*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);w(36,'data');v.setUint32(40,n*2,true);
  for(let i=0;i<n;i++){
    const t=i/sr;let x=0;
    freqs.forEach(([f,t0,t1])=>{if(t>=t0&&t<t1){const e=Math.min(1,(t-t0)*60,(t1-t)*30);x+=Math.sin(2*Math.PI*f*t)*e;}});
    v.setInt16(44+i*2,Math.max(-1,Math.min(1,x*vol))*32767,true);
  }
  return URL.createObjectURL(new Blob([buf],{type:'audio/wav'}));
}
function timerAudio(){
  if(_keepAudio)return;
  _keepAudio=new Audio(wavURL(1,[[440,0,1]],0.0005));_keepAudio.loop=true;   // practically silent
  _beepAudio=new Audio(wavURL(1.3,[[880,0,.28],[880,.4,.68],[1175,.8,1.25]],0.8));
}
function playTimerSound(){
  if(settings.timerSound) try{ timerAudio(); _beepAudio.currentTime=0; const p=_beepAudio.play(); if(p&&p.catch)p.catch(()=>{}); }catch(e){}
  try{ navigator.vibrate&&navigator.vibrate([300,150,300,150,500]); }catch(e){}
}
function swTimer(msg){ try{ navigator.serviceWorker&&navigator.serviceWorker.controller&&navigator.serviceWorker.controller.postMessage(msg); }catch(e){} }
function startTimer(exerciseName){
  clearInterval(timerInterval);
  timerTotal=settings.timerDuration;timerRemaining=timerTotal;timerName=exerciseName||'';
  timerEnd=Date.now()+timerTotal*1000;
  const tl=document.getElementById('timer-label');if(tl)tl.textContent='Rest — '+timerName;
  const to=document.getElementById('timer-overlay');if(to)to.classList.remove('hidden');
  // playing any audio (even silence) makes the phone lower or pause your music, so only with 휴식 끝 소리 on
  if(settings.timerSound) try{ timerAudio(); _keepAudio.currentTime=0; const p=_keepAudio.play(); if(p&&p.catch)p.catch(()=>{}); _beepAudio.load(); }catch(e){}
  try{ if('Notification' in window&&Notification.permission==='default') Notification.requestPermission().catch(()=>{}); }catch(e){}
  swTimer({type:'timer-start',at:timerEnd,name:timerName});
  if(settings.timerSound) try{ if('mediaSession' in navigator){ navigator.mediaSession.metadata=new MediaMetadata({title:'휴식 타이머',artist:timerName||'TATELIFT PRO'}); } }catch(e){}
  updateTimerDisplay();
  timerInterval=setInterval(timerTick,250);
}
function timerTick(){
  const left=Math.max(0,Math.ceil((timerEnd-Date.now())/1000));
  if(left!==timerRemaining){timerRemaining=left;updateTimerDisplay();}
  if(timerEnd&&Date.now()>=timerEnd) finishTimer(true);
}
function finishTimer(rang){
  clearInterval(timerInterval);timerEnd=0;
  const to2=document.getElementById('timer-overlay');if(to2)to2.classList.add('hidden');
  try{ _keepAudio&&_keepAudio.pause(); }catch(e){}
  if(rang){
    playTimerSound();
    showToast('Rest done! 💪');
    if(document.visibilityState==='visible') swTimer({type:'timer-cancel'});
  } else swTimer({type:'timer-cancel'});
}
function stopTimer(){ finishTimer(false); }
document.addEventListener('visibilitychange',()=>{ if(timerEnd) timerTick(); });
function updateTimerDisplay(){
  const m=Math.floor(timerRemaining/60),s=timerRemaining%60;
  const tn=document.getElementById('timer-num');if(tn)tn.textContent=m+':'+(s<10?'0':'')+s;
  const tc=document.getElementById('timer-circle');
  if(tc)tc.style.strokeDashoffset=circumference*(1-timerRemaining/timerTotal);
}

// ── Note ──────────────────────────────────────
function openNote(ex,title){
  activeNote=ex;
  const nt=document.getElementById('note-title');if(nt)nt.textContent=title||'Note';
  const ta=document.getElementById('note-textarea');if(ta)ta.value=ex.note||'';
  const nm=document.getElementById('note-modal');if(nm)nm.classList.remove('hidden');
  setTimeout(()=>document.getElementById('note-textarea')?.focus(),100);
}

// ── Exercise Detail View ──────────────────────
function openExContextMenu(ex,day,rowEl){
  document.querySelectorAll('.ex-ctx-menu').forEach(m=>m.remove());
  const menu=document.createElement('div');menu.className='day-ctx-menu ex-ctx-menu';

  // Build move to day options
  const moveTargets=[];
  blocks.filter(b=>!b.archived).forEach(blk=>{
    blk.weeks.forEach(wk=>{
      wk.days.forEach(d=>{
        if(d.id!==day.id)moveTargets.push({label:blk.name+' › '+wk.label+' › '+d.name,day:d,srcDay:day});
      });
    });
  });

  const items=[
    {label:'✎ Edit details',action:()=>openExDetail(ex,day)},
    {label:'↑ Move up',action:()=>{
      const idx=day.exercises.indexOf(ex);
      if(idx>0){pushUndo();day.exercises.splice(idx,1);day.exercises.splice(idx-1,0,ex);renderProgram();autoSave();}
    }},
    {label:'↓ Move down',action:()=>{
      const idx=day.exercises.indexOf(ex);
      if(idx<day.exercises.length-1){pushUndo();day.exercises.splice(idx,1);day.exercises.splice(idx+1,0,ex);renderProgram();autoSave();}
    }},
    {label:'→ Move to…',action:()=>{
      // Show submenu
      openExMoveMenu(ex,day,rowEl,moveTargets);
      return;
    }},
    {label:'🗑 Delete',action:()=>{
      confirmAction('Delete "'+( ex.workout||'exercise')+'"?','Cannot be undone.',()=>{
        pushUndo();day.exercises=day.exercises.filter(x=>x.id!==ex.id);renderProgram();autoSave();
      });
    },red:true},
  ];
  items.forEach(item=>{
    const el=document.createElement('div');el.className='ctx-item'+(item.red?' red':'');
    el.textContent=item.label;
    el.addEventListener('click',()=>{menu.remove();item.action();});
    menu.appendChild(el);
  });
  document.body.appendChild(menu);
  const rect=rowEl.getBoundingClientRect();
  const top=Math.min(rect.bottom+4,window.innerHeight-180);
  menu.style.top=top+'px';
  menu.style.left=Math.max(8,rect.left)+'px';
  menu.style.right='auto';
  setTimeout(()=>document.addEventListener('click',()=>menu.remove(),{once:true}),0);
}

function openExDetail(ex,day){
  currentDetailEx={ex,day};
  displayUnit=exUnit(ex);
  const overlay=document.getElementById('ex-detail-overlay');
  if(!overlay)return;

  // Fill in values
  overlay.querySelector('#det-name').value=ex.workout||'';
  overlay.querySelector('#det-rpe').value=ex.rpe||'';
  overlay.querySelector('#det-tempo').value=ex.tempo||'';
  overlay.querySelector('#det-sets').value=ex.sets||'';
  overlay.querySelector('#det-reps').value=ex.reps||'';

  // Weight - show actual weight or calculated
  const wIn=overlay.querySelector('#det-weight');
  const shownKg=exDefKg(ex);
  wIn.value=shownKg?toDisplay(shownKg).toFixed(1).replace(/\.0$/,''):''; wIn.placeholder='—';
  overlay.querySelector('#det-weight-unit').textContent=displayUnit;
  weightHint(ex);

  // Note
  overlay.querySelector('#det-note').value=ex.note||'';

  // Render set reps tracker
  renderSetRepsTracker(ex,overlay);

  // Check box
  const cb=overlay.querySelector('#det-check');
  cb.className='det-check-box'+(ex.done?' done':'');
  cb.textContent=ex.done?'✓':'';

  overlay.classList.add('open');
  // Push history state for back button
  history.pushState({exDetail:true},'');
}

function closeExDetail(){
  const overlay=document.getElementById('ex-detail-overlay');
  if(!overlay)return;
  overlay.classList.remove('open');

  // Save any changes back to exercise
  if(currentDetailEx){
    const {ex,day}=currentDetailEx;
    ex.workout=overlay.querySelector('#det-name').value;
    ex.rpe=overlay.querySelector('#det-rpe').value;
    ex.tempo=overlay.querySelector('#det-tempo').value;
    ex.sets=overlay.querySelector('#det-sets').value;
    ex.reps=overlay.querySelector('#det-reps').value;
    ex.note=overlay.querySelector('#det-note').value;
    // Weight
    weightFromInput(ex,overlay.querySelector('#det-weight').value);
    currentDetailEx=null;
  }
  displayUnit=settings.defaultUnit||'kg';
  renderProgram();
}

// Push current exercise-level weight/reps down into set rows that have no override
function syncSetRows(ex,overlay){
  if(!overlay)return;
  const container=overlay.querySelector('#det-set-tracker');
  if(!container)return;
  const defKg=exDefKg(ex);
  const planned=ex.reps||'';
  container.querySelectorAll('.set-row').forEach((row,i)=>{
    const sd=(ex.setReps||[])[i];if(!sd)return;
    const wIn=row.querySelector('.set-weight-in');
    if(wIn&&document.activeElement!==wIn){
      if(sd.weightKg==null&&!(sd.wClr&&!autoKg(ex))&&!wIn.dataset.prev){
        wIn.value=defKg?toDisplay(defKg).toFixed(1).replace(/\.0$/,''):'';
      }
    }
    const rIn=row.querySelector('.set-reps-in');
    if(rIn&&document.activeElement!==rIn){
      if(!sd.reps&&!sd.rClr&&!rIn.dataset.prev)rIn.value=planned;
    }
    const uLbl=row.querySelector('.set-row-weight .set-reps-lbl');
    if(uLbl)uLbl.textContent=displayUnit;
  });
}

function updateExDone(ex,overlay){
  const n=parseInt(ex.sets)||0; if(n<1||!ex.setReps) return;
  const sets=ex.setReps.slice(0,n); ex.setsCompleted=sets.filter(s=>s.done).length;
  const all=sets.length===n&&sets.every(s=>s.done);
  if(all===!!ex.done) return;
  ex.done=all;
  const cb=overlay&&overlay.querySelector('#det-check');
  if(cb){cb.className='det-check-box'+(all?' done':'');cb.textContent=all?'✓':'';}
  if(all&&currentDetailEx&&currentDetailEx.day&&!currentDetailEx.day.date) currentDetailEx.day.date=new Date().toISOString().slice(0,10);
  if(all&&window.TLPRO&&TLPRO.checkPR&&currentDetailEx) setTimeout(()=>TLPRO.checkPR(currentDetailEx.ex,currentDetailEx.day),0);
}
function renderSetRepsTracker(ex,overlay){
  const container=overlay.querySelector('#det-set-tracker');
  if(!container)return;
  const numSets=parseInt(ex.sets)||0;
  if(numSets<1){container.innerHTML='<div style="color:var(--text3);font-size:12px;text-align:center;padding:8px">Set sets count to enable tracker</div>';return;}

  // Ensure setReps array is right length
  if(!ex.setReps)ex.setReps=[];
  while(ex.setReps.length<numSets)ex.setReps.push({reps:'',done:false,weightKg:null});

  container.innerHTML='';
  const planned=ex.reps||'';
  // grey "last time" numbers only for exercises without a calculated weight (accessories)
  const prev=(ex.weightKg==null&&!calcWeight(getOrm(ex.workout),ex.rpe,ex.reps,ex.tempo,ex.workout))?prevPerf(ex):null;
  if(prev){
    const hd=document.createElement('div'); hd.className='prev-perf';
    const u=displayUnit, txt=prev.sets.map(x=>(x.kg!=null?Math.round(toDisplay(x.kg)*10)/10:'—')+'×'+(x.reps||'—')).join(' · ');
    hd.innerHTML='<span class="pp-txt">지난번'+(prev.date?' ('+prev.date.slice(5)+')':'')+' <b>'+txt+'</b> '+u+'</span><button class="pp-same">지난번과 똑같이</button>';
    hd.querySelector('.pp-same').addEventListener('click',()=>{
      ex.setReps.slice(0,numSets).forEach((sd,j)=>{ const pv=prev.sets[j]||prev.sets[prev.sets.length-1];
        if(pv.kg!=null){sd.weightKg=pv.kg;sd.wClr=false;} if(pv.reps){sd.reps=String(pv.reps);sd.rClr=false;} });
      renderSetRepsTracker(ex,overlay); autoSave(); showToast('지난번 무게·횟수로 채웠어요');
    });
    container.appendChild(hd);
  }
  ex.setReps.slice(0,numSets).forEach((setData,i)=>{
    const row=document.createElement('div');
    row.className='set-row'+(setData.done?' set-row-done':'');
    // Calculate default weight for this set
    const defKg=exDefKg(ex);
    const setWt=setData.weightKg!=null?setData.weightKg:((setData.wClr&&!autoKg(ex))?null:defKg);
    const setWtDisplay=setWt?toDisplay(setWt).toFixed(1).replace(/\.0$/,''):'';
    const pv=prev?(prev.sets[i]||prev.sets[prev.sets.length-1]):null;
    const pvKg=pv&&pv.kg!=null?String(Math.round(toDisplay(pv.kg)*10)/10):'', pvReps=pv&&pv.reps?String(pv.reps):'';
    const repVal=setData.reps||(setData.rClr||prev?'':planned);

    row.innerHTML=
      '<span class="set-row-num">Set '+(i+1)+'</span>'
      +'<div class="set-row-reps">'
        +'<input class="set-reps-in" type="number" inputmode="numeric" value="'+repVal+'" placeholder="'+(pvReps||'—')+'" data-prev="'+pvReps+'"/>'
        +'<span class="set-reps-lbl">reps</span>'
      +'</div>'
      +'<div class="set-row-weight">'
        +'<input class="set-weight-in" type="number" inputmode="decimal" step="2.5" value="'+setWtDisplay+'" placeholder="'+(pvKg||'—')+'" data-prev="'+pvKg+'"/>'
        +'<span class="set-reps-lbl">'+displayUnit+'</span>'
      +'</div>'
      +'<div class="set-row-check'+(setData.done?' done':'')+'" data-si="'+i+'">'+( setData.done?'✓':'')+'</div>';

    row.querySelector('.set-reps-in').addEventListener('input',e=>{
      ex.setReps[i].reps=e.target.value; ex.setReps[i].rClr=e.target.value.trim()==='';
    });
    row.querySelector('.set-weight-in').addEventListener('input',e=>{
      const v=parseFloat(e.target.value);
      const dk=exDefKg(ex);
      ex.setReps[i].weightKg=isNaN(v)?null:((autoKg(ex)&&dk&&Math.abs(toKg(v)-dk)<0.3)?null:toKg(v)); ex.setReps[i].wClr=e.target.value.trim()==='';
    });
    row.querySelector('.set-weight-in').addEventListener('change',e=>{
      const dk=exDefKg(ex); if(e.target.value.trim()===''&&autoKg(ex)&&dk) e.target.value=toDisplay(dk).toFixed(1).replace(/\.0$/,'');
    });
    row.querySelector('.set-row-check').addEventListener('click',function(){
      ex.setReps[i].done=!ex.setReps[i].done;
      // checking a set with empty boxes takes the grey "last time" numbers
      if(ex.setReps[i].done){
        const wI=row.querySelector('.set-weight-in'), rI=row.querySelector('.set-reps-in');
        if(wI.value===''&&wI.dataset.prev){ wI.value=wI.dataset.prev; wI.dispatchEvent(new Event('input')); }
        if(rI.value===''&&rI.dataset.prev){ rI.value=rI.dataset.prev; rI.dispatchEvent(new Event('input')); }
      }
      this.classList.toggle('done',ex.setReps[i].done);
      this.textContent=ex.setReps[i].done?'✓':'';
      row.classList.toggle('set-row-done',ex.setReps[i].done);
      // Update setsCompleted
      ex.setsCompleted=ex.setReps.filter(s=>s.done).length;
      // Timer
      const prevDone=ex.setReps[i].done;
      if(prevDone&&ex.setsCompleted<numSets&&settings.timerAuto){
        startTimer(ex.workout);
      }
      // exercise done ⇔ every set done
      updateExDone(ex,overlay);
      autoSave();
    });
    // Long press to delete set
    let setLpTimer=null;
    row.addEventListener('mousedown',()=>{setLpTimer=setTimeout(()=>{
      if(numSets>1){
        ex.sets=String(numSets-1);
        ex.setReps.splice(i,1);
        const setsIn=overlay.querySelector('#det-sets');
        if(setsIn)setsIn.value=ex.sets;
        renderSetRepsTracker(ex,overlay);
        updateExDone(ex,overlay);
        autoSave();
        showToast('Set removed');
      }
    },700);});
    row.addEventListener('mouseup',()=>clearTimeout(setLpTimer));
    row.addEventListener('mouseleave',()=>clearTimeout(setLpTimer));
    row.addEventListener('touchstart',()=>{setLpTimer=setTimeout(()=>{
      if(numSets>1){
        ex.sets=String(numSets-1);
        ex.setReps.splice(i,1);
        const setsIn=overlay.querySelector('#det-sets');
        if(setsIn)setsIn.value=ex.sets;
        renderSetRepsTracker(ex,overlay);
        updateExDone(ex,overlay);
        autoSave();
        showToast('Set removed');
      }
    },700);},{passive:true});
    row.addEventListener('touchend',()=>clearTimeout(setLpTimer));
    row.addEventListener('touchmove',()=>clearTimeout(setLpTimer),{passive:true});

    container.appendChild(row);
  });

  // Add set button
  const addSetBtn=document.createElement('button');
  addSetBtn.className='add-set-btn';
  addSetBtn.textContent='+ Add Set';
  addSetBtn.addEventListener('click',()=>{
    ex.sets=String(numSets+1);
    ex.setReps.push({reps:ex.reps||'',done:false,weightKg:null});
    const setsIn=overlay.querySelector('#det-sets');
    if(setsIn)setsIn.value=ex.sets;
    renderSetRepsTracker(ex,overlay);
    autoSave();
  });
  container.appendChild(addSetBtn);
}

// ── Render Program ────────────────────────────
function renderProgram(){
  const c=document.getElementById('blocks-container');if(!c)return;
  c.innerHTML='';
  const curId=findCurrentDayId();
  blocks.filter(b=>!b.archived).forEach((block,bi)=>c.appendChild(renderBlock(block,bi,curId)));
}

function renderBlock(block,bi,curId){
  const wrap=document.createElement('div');wrap.className='blk-card';wrap.dataset.bid=block.id;

  // Header
  const hdr=document.createElement('div');hdr.className='blk-header';
  const nameRow=document.createElement('div');nameRow.className='blk-name-row';
  nameRow.innerHTML='<input class="blk-name-in" value="'+(block.name||'')+'" placeholder="Block name"/>'
    +'<span class="blk-meta">'+block.weeks.length+' weeks</span>';
  const btnRow=document.createElement('div');btnRow.className='blk-btn-row';
  btnRow.innerHTML='<button class="pb acc" data-a="add-week">+Week</button>'
    +'<button class="pb" data-a="rem-week">−Week</button>'
    +'<button class="pb" data-a="copy">Copy</button>'
    +'<button class="pb" data-a="archive">Archive</button>'
    +'<button class="pb red" data-a="delete">Delete</button>';
  nameRow.querySelector('.blk-name-in').addEventListener('input',e=>{block.name=e.target.value;autoSave();});
  btnRow.querySelectorAll('[data-a]').forEach(btn=>btn.addEventListener('click',()=>blockAction(btn.dataset.a,block.id)));
  hdr.appendChild(nameRow);hdr.appendChild(btnRow);
  wrap.appendChild(hdr);

  // Weeks
  block.weeks.forEach((w,wi)=>wrap.appendChild(renderWeek(w,block,wi,curId)));
  return wrap;
}

// Re-assign sequential week numbers after reorder / add / remove
function renumberWeeks(block){
  if(!block||!block.weeks)return;
  block.weeks.forEach((w,i)=>{
    w.weekNum=i+1;
    w.label='Week '+(i+1);
  });
}

function renderWeek(week,block,wi,curId){
  const wrap=document.createElement('div');wrap.className='wk-card';wrap.dataset.wid=week.id;
  const state=getWeekDoneState(week);

  // Does this week contain the current day?
  const hasCurrent=week.days.some(d=>d.id===curId);
  // Collapsed state: explicit user choice wins, else collapse unless it's the current week
  if(week.collapsed===undefined)week.collapsed=!hasCurrent;
  const collapsed=week.collapsed;
  if(collapsed)wrap.classList.add('wk-collapsed');
  if(hasCurrent)wrap.classList.add('wk-current');

  const hdr=document.createElement('div');hdr.className='wk-header';
  const displayWkNum=week.weekNum||(wi+1);
  hdr.innerHTML='<span class="wk-drag" title="Hold to reorder">⠿</span>'
    +'<span class="wk-chevron">'+(collapsed?'›':'⌄')+'</span>'
    +'<span class="wk-lbl">Week '+displayWkNum+'</span>'
    +'<div class="wk-btns">'
      +'<button class="pb sm" data-a="add-day">+Day</button>'
      +'<button class="pb sm" data-a="rem-day">−Day</button>'
      +'<button class="pb sm" data-a="archive-week">Archive</button>'
      +'<button class="pb sm red" data-a="del-week">✕</button>'
      +'<div class="check-box'+(state==='done'?' done':state==='partial'?' partial':'')+'" data-a="toggle-week">'+(state==='done'?'✓':state==='partial'?'–':'')+'</div>'
    +'</div>';

  hdr.querySelectorAll('[data-a]').forEach(el=>el.addEventListener('click',e=>{
    e.stopPropagation();
    weekAction(el.dataset.a,block,week,el);
  }));

  // Click header (not buttons) to toggle collapse
  hdr.addEventListener('click',e=>{
    if(e.target.closest('[data-a]'))return;
    if(e.target.closest('.wk-drag'))return;
    if(wrap.classList.contains('wk-dragmode'))return;
    week.collapsed=!week.collapsed;
    renderProgram();autoSave();
  });

  // ── Long press on week header → enter drag mode ──
  let wkLpTimer=null;
  const enterDragMode=()=>{
    document.querySelectorAll('.wk-dragmode').forEach(el=>el.classList.remove('wk-dragmode'));
    wrap.classList.add('wk-dragmode');
    showToast('Drag the handle to reorder');
    setTimeout(()=>{
      document.addEventListener('click',function off(ev){
        if(!wrap.contains(ev.target)){wrap.classList.remove('wk-dragmode');document.removeEventListener('click',off);}
      });
    },0);
  };
  const lpStart=()=>{wkLpTimer=setTimeout(enterDragMode,600);};
  const lpCancel=()=>clearTimeout(wkLpTimer);
  hdr.addEventListener('mousedown',lpStart);
  hdr.addEventListener('touchstart',lpStart,{passive:true});
  ['mouseup','mouseleave','touchend','touchmove'].forEach(ev=>hdr.addEventListener(ev,lpCancel,{passive:true}));

  // ── Drag handle ──
  const handle=hdr.querySelector('.wk-drag');
  handle.addEventListener('click',e=>{e.stopPropagation();});
  handle.addEventListener('mousedown',e=>{e.stopPropagation();wrap.draggable=true;});
  handle.addEventListener('touchstart',e=>{e.stopPropagation();wrap.draggable=true;enterDragMode();},{passive:true});

  wrap.addEventListener('dragstart',e=>{
    e.stopPropagation();
    e.dataTransfer.effectAllowed='move';
    e.dataTransfer.setData('text/week',week.id);
    window._draggingWeek={weekId:week.id,blockId:block.id};
    setTimeout(()=>wrap.classList.add('wk-dragging'),0);
  });
  wrap.addEventListener('dragend',()=>{
    wrap.draggable=false;
    wrap.classList.remove('wk-dragging');
    document.querySelectorAll('.wk-dropzone').forEach(el=>el.classList.remove('wk-dropzone'));
    window._draggingWeek=null;
  });
  wrap.addEventListener('dragover',e=>{
    const d=window._draggingWeek;
    if(!d||d.weekId===week.id)return;
    e.preventDefault();e.stopPropagation();
    wrap.classList.add('wk-dropzone');
  });
  wrap.addEventListener('dragleave',e=>{
    if(!wrap.contains(e.relatedTarget))wrap.classList.remove('wk-dropzone');
  });
  wrap.addEventListener('drop',e=>{
    e.preventDefault();e.stopPropagation();
    wrap.classList.remove('wk-dropzone');
    const d=window._draggingWeek;if(!d||d.weekId===week.id)return;
    const srcBlock=blocks.find(b=>b.id===d.blockId);if(!srcBlock)return;
    const si=srcBlock.weeks.findIndex(w=>w.id===d.weekId);if(si<0)return;
    const ti=block.weeks.findIndex(w=>w.id===week.id);if(ti<0)return;
    pushUndo();
    const [moved]=srcBlock.weeks.splice(si,1);
    block.weeks.splice(ti,0,moved);
    renumberWeeks(srcBlock);
    if(block!==srcBlock)renumberWeeks(block);
    renderProgram();autoSave();showToast('Week reordered');
  });
  wrap.draggable=false;

  wrap.appendChild(hdr);

  // Days (hidden when collapsed)
  if(!collapsed){
    const daysWrap=document.createElement('div');daysWrap.className='wk-days';
    week.days.forEach((d,di)=>daysWrap.appendChild(renderDay(d,block,week,di,curId)));
    wrap.appendChild(daysWrap);
  }
  return wrap;
}

function renderDay(day,block,week,di,curId){
  const isCurrent=day.id===curId;
  const state=getDayState(day);
  const isDone=state==='done';
  const isArchived=state==='archived';

  const card=document.createElement('div');
  card.className='day-card'
    +(isCurrent?' day-current':'')
    +(isDone?' day-done':'')
    +(isArchived?' day-archived':'');
  card.dataset.did=day.id;

  // Day header
  const hdr=document.createElement('div');hdr.className='day-header';
  hdr.innerHTML='<span class="day-name">'+day.name+'</span>'
    +'<div class="day-hdr-right">'
      +(isArchived?'<span class="day-arc-badge">Archived</span>':'')
      +'<input type="date" class="day-date-in" value="'+(day.date||'')+'" onclick="event.stopPropagation()"/>'
      +'<div class="day-actions">'
        +'<div class="check-box sm'+(isDone?' done':state==='partial'?' partial':'')+'" data-a="toggle" onclick="event.stopPropagation()">'+(isDone?'✓':state==='partial'?'–':'')+'</div>'
        +'<button class="day-menu-btn" onclick="event.stopPropagation()" data-did="'+day.id+'">⋮</button>'
      +'</div>'
    +'</div>';

  hdr.querySelector('.day-date-in').addEventListener('change',e=>{day.date=e.target.value;event.stopPropagation();});
  hdr.querySelector('[data-a="toggle"]').addEventListener('click',e=>{
    e.stopPropagation();
    pushUndo();
    day.done=!day.done;
    markDayExercises(day,day.done);
    // Auto-set today's date if no date set and marking as done
    if(day.done&&!day.date){
      day.date=new Date().toISOString().slice(0,10);
    }
    renderProgram();
    autoSave();
  });
  hdr.querySelector('.day-menu-btn').addEventListener('click',e=>{
    e.stopPropagation();
    openDayMenu(day,block,week,e.target);
  });
  card.appendChild(hdr);

  // Exercise summary rows (collapsed view)
  if(!isArchived){
    const exWrap=document.createElement('div');exWrap.className='day-ex-list';
    const exToShow=day.exercises.filter(e=>e.workout);
    if(!exToShow.length){
      const empty=document.createElement('div');empty.className='day-empty';empty.textContent='No exercises — tap + to add';
      exWrap.appendChild(empty);
    }
    exToShow.forEach(ex=>{
      const row=document.createElement('div');
      row.className='ex-summary-row'+(ex.done?' ex-summary-done':'');row.dataset.exid=ex.id;
      const kg=exDefKg(ex);
      const _du=displayUnit; displayUnit=exUnit(ex);
      const wStr=kg?fmt(kg):'—';
      const setsStr=ex.sets?(ex.setsCompleted||0)+'/'+ex.sets+' sets':'';
      row.innerHTML='<div class="ex-sum-left">'
          +'<div class="ex-sum-name">'+(ex.done?'<span class="ex-done-check">✓</span> ':'')+ex.workout+'</div>'
          +'<div class="ex-sum-meta">'+(ex.test1rm?'<span class="pr-tag">1RM 테스트</span>'+(lifts.current[ex.test1rm]?' · 현재 '+fmt(lifts.current[ex.test1rm]):'')+(ex.prResult?' · '+ex.prResult:''):(ex.reps?ex.reps+' reps':'')+(setsStr?' · '+setsStr:''))+'</div>'
        +'</div>'
        +'<div class="ex-sum-right">'
          +'<div class="ex-sum-weight-wrap">'
            +'<div class="ex-sum-weight">'+wStr+'</div>'
            +(kg?'<div class="ex-sum-weight-alt">'+(displayUnit==='kg'?Math.round(kg*KG2LB)+' lb':Math.round(kg/KG2LB)+' kg')+'</div>':'')
          +'</div>'
          +'<span class="ex-sum-arrow">›</span>'
        +'</div>';
      displayUnit=_du;
      // Long press → context menu, short click → open detail
      let exLpTimer=null;
      let exLpFired=false;

      const exLpStart=e=>{
        exLpFired=false;
        exLpTimer=setTimeout(()=>{
          exLpFired=true;
          openExContextMenu(ex,day,row);
        },600);
      };
      const exLpCancel=()=>clearTimeout(exLpTimer);

      row.addEventListener('mousedown',exLpStart);
      row.addEventListener('touchstart',exLpStart,{passive:true});
      row.addEventListener('mouseup',exLpCancel);
      row.addEventListener('mouseleave',exLpCancel);
      row.addEventListener('touchend',exLpCancel);
      row.addEventListener('touchmove',exLpCancel,{passive:true});

      // Only open detail if long press did NOT fire
      row.addEventListener('click',e=>{
        if(exLpFired){exLpFired=false;return;}
        if(e.target.closest('.day-ctx-menu'))return;
        openExDetail(ex,day);
      });

      exWrap.appendChild(row);
    });

    // Add exercise button
    const addBtn=document.createElement('button');addBtn.className='day-add-ex-btn';addBtn.textContent='+ Add exercise';
    addBtn.addEventListener('click',()=>{
      pushUndo();
      const ex=makeEx();day.exercises.push(ex);
      renderProgram();
      // Auto open detail
      setTimeout(()=>openExDetail(ex,day),50);
    });
    // 1RM test (squat / bench / deadlift only) — see pro.js
    const prBtn=document.createElement('button');prBtn.className='day-add-ex-btn day-add-1rm-btn';prBtn.textContent='🏆 1RM 테스트';
    prBtn.addEventListener('click',()=>{ if(window.TLPRO_add1rm) window.TLPRO_add1rm(day); });
    const addRow=document.createElement('div');addRow.className='day-add-row';addRow.appendChild(addBtn);addRow.appendChild(prBtn);
    exWrap.appendChild(addRow);
    card.appendChild(exWrap);
  }

  return card;
}

// ── Day Menu ──────────────────────────────────
function openExMoveMenu(ex,srcDay,rowEl,targets){
  document.querySelectorAll('.ex-ctx-menu').forEach(m=>m.remove());
  const menu=document.createElement('div');menu.className='day-ctx-menu ex-ctx-menu';
  menu.style.maxHeight='240px';menu.style.overflowY='auto';
  if(!targets.length){
    const el=document.createElement('div');el.className='ctx-item';el.textContent='No other days available';el.style.color='var(--text3)';
    menu.appendChild(el);
  }
  targets.forEach(({label,day:tgtDay})=>{
    const el=document.createElement('div');el.className='ctx-item';
    el.textContent=label;
    el.style.fontSize='11px';
    el.addEventListener('click',()=>{
      menu.remove();
      pushUndo();
      srcDay.exercises=srcDay.exercises.filter(x=>x.id!==ex.id);
      tgtDay.exercises.push(ex);
      renderProgram();autoSave();
      showToast('Moved to '+tgtDay.name);
    });
    menu.appendChild(el);
  });
  document.body.appendChild(menu);
  const rect=rowEl.getBoundingClientRect();
  const top=Math.min(rect.bottom+4,window.innerHeight-260);
  menu.style.top=top+'px';
  menu.style.left=Math.max(8,rect.left)+'px';
  menu.style.right='auto';
  setTimeout(()=>document.addEventListener('click',()=>menu.remove(),{once:true}),0);
}

function openDayMenu(day,block,week,btn){
  // Remove existing menu
  document.querySelectorAll('.day-ctx-menu').forEach(m=>m.remove());
  const menu=document.createElement('div');menu.className='day-ctx-menu';
  // Build week targets for moving
  const weekTargets=[];
  blocks.filter(b=>!b.archived).forEach(blk=>{
    blk.weeks.forEach((wk,wi)=>{
      if(wk.id!==week.id){
        weekTargets.push({label:blk.name+' › Week '+(wk.weekNum||wi+1),week:wk,block:blk});
      }
    });
  });

  const items=[
    {label:'Archive Day',action:()=>{
      pushUndo();
      archiveDayToLog(day,block,week);
      week.days=week.days.filter(d=>d.id!==day.id);
      renderProgram();renderLog();
      showToast('Day archived to Log');autoSave();
    }},
    {label:'⧉ Duplicate day',action:()=>{
      pushUndo();
      const cp=JSON.parse(JSON.stringify(day));
      cp.id=uid(); cp.done=false; cp.archived=false; cp.date=''; delete cp.proE1rm;
      cp.exercises.forEach(e=>{ e.id=uid(); e.done=false; e.setsCompleted=0; e.setReps=(e.setReps||[]).map(s=>({reps:'',done:false,weightKg:s.weightKg??null})); delete e.clips; delete e.prChecked; delete e.prResult; });
      week.days.splice(week.days.indexOf(day)+1,0,cp);
      renderProgram();autoSave();
      showToast('Day duplicated — 길게 눌러 끌어서 옮기세요');
    }},
    {label:'Move to Week →',action:()=>{
      openDayMoveMenu(day,week,block,btn,weekTargets);
    }},
    {label:'Delete day',action:()=>{
      confirmAction('Delete "'+day.name+'"?','Cannot be undone.',()=>{
        pushUndo();week.days=week.days.filter(d=>d.id!==day.id);renderProgram();autoSave();
      });
    },red:true},
  ];
  items.forEach(item=>{
    const el=document.createElement('div');el.className='ctx-item'+(item.red?' red':'');
    el.textContent=item.label;
    el.addEventListener('click',()=>{menu.remove();item.action();});
    menu.appendChild(el);
  });
  document.body.appendChild(menu);
  const rect=btn.getBoundingClientRect();
  menu.style.top=(rect.bottom+6)+'px';
  menu.style.right=(window.innerWidth-rect.right)+'px';
  setTimeout(()=>document.addEventListener('click',()=>menu.remove(),{once:true}),0);
}

// ── Block/Week actions ────────────────────────
function blockAction(action,bid){
  const block=blocks.find(b=>b.id===bid);if(!block)return;
  if(action==='add-week'){pushUndo();
    block.weeks.push(makeWeek(block.weeks.length+1));
    renumberWeeks(block);renderProgram();autoSave();}
  else if(action==='rem-week'){if(block.weeks.length>1){pushUndo();block.weeks.pop();renumberWeeks(block);renderProgram();autoSave();}}
  else if(action==='copy'){
    const c=JSON.parse(JSON.stringify(block));c.id=uid();c.name=block.name+' (copy)';
    c.color=BLOCK_COLS[(BLOCK_COLS.indexOf(block.color)+1)%BLOCK_COLS.length];
    c.weeks.forEach(w=>{w.id=uid();w.days.forEach(d=>{d.id=uid();d.exercises.forEach(e=>e.id=uid());});});
    blocks.splice(blocks.indexOf(block)+1,0,c);renderProgram();autoSave();showToast('Copied');
  }
  else if(action==='archive'){confirmAction('Archive "'+block.name+'"?','Moves to Log.',()=>{pushUndo();block.archived=true;archiveToLog(block);renderProgram();renderLog();autoSave();showToast('Archived');});}
  else if(action==='delete'){confirmAction('Delete "'+block.name+'"?','Cannot be undone.',()=>{pushUndo();blocks=blocks.filter(b=>b.id!==bid);renderProgram();autoSave();showToast('Deleted');});}
}

function weekAction(action,block,week,el){
  if(action==='add-day'){pushUndo();week.days.push(makeDay('Day '+(week.days.length+1)));renderProgram();autoSave();}
  else if(action==='rem-day'){if(week.days.length>1){pushUndo();week.days.pop();renderProgram();autoSave();}}
  else if(action==='del-week'){confirmAction('Delete week?','All exercises will be removed.',()=>{pushUndo();block.weeks=block.weeks.filter(w=>w.id!==week.id);renumberWeeks(block);renderProgram();autoSave();showToast('Deleted');});}
  else if(action==='toggle-week'){pushUndo();week.done=!week.done;markWeekDays(week,week.done);renderProgram();autoSave();}
  else if(action==='archive-week'){
    confirmAction('Archive "'+week.label+'"?','All days will move to Log.',()=>{
      pushUndo();
      // Archive all days to log grouped by this week
      week.days.forEach(day=>archiveDayToLog(day,block,week));
      // Remove week from block
      block.weeks=block.weeks.filter(w=>w.id!==week.id);
      renumberWeeks(block);
      renderProgram();renderLog();autoSave();showToast('Week archived');
    });
  }
}

// ── Log ───────────────────────────────────────
function openDayMoveMenu(day,srcWeek,srcBlock,triggerBtn,targets){
  document.querySelectorAll('.day-ctx-menu').forEach(m=>m.remove());
  const menu=document.createElement('div');menu.className='day-ctx-menu';
  menu.style.maxHeight='260px';menu.style.overflowY='auto';
  if(!targets.length){
    const el=document.createElement('div');el.className='ctx-item';
    el.textContent='No other weeks available';el.style.color='var(--text3)';
    menu.appendChild(el);
  }
  targets.forEach(({label,week:tgtWeek})=>{
    const el=document.createElement('div');el.className='ctx-item';
    el.textContent=label;el.style.fontSize='12px';
    el.addEventListener('click',()=>{
      menu.remove();
      pushUndo();
      srcWeek.days=srcWeek.days.filter(d=>d.id!==day.id);
      tgtWeek.days.push(day);
      renderProgram();autoSave();
      showToast('Day moved!');
    });
    menu.appendChild(el);
  });
  document.body.appendChild(menu);
  const rect=triggerBtn.getBoundingClientRect();
  menu.style.top=Math.min(rect.bottom+4,window.innerHeight-280)+'px';
  menu.style.right=(window.innerWidth-rect.right)+'px';
  setTimeout(()=>document.addEventListener('click',()=>menu.remove(),{once:true}),0);
}

function archiveDayToLog(day,block,week){
  let log=[];try{log=JSON.parse(localStorage.getItem(LOG_KEY))||[];}catch{}
  // Group by block+week — find existing entry
  const groupKey=block.id+'_'+week.id;
  const existing=log.find(e=>e.type==='day-group'&&e.groupKey===groupKey);
  const dayEntry={
    id:day.id,
    dayName:day.name,
    date:day.date||'',
    exercises:day.exercises,
    archivedAt:new Date().toLocaleString('ko-KR'),
  };
  if(existing){
    existing.days=existing.days||[];
    existing.days.push(dayEntry);
    existing.archivedAt=new Date().toLocaleString('ko-KR');
  } else {
    log.unshift({
      type:'day-group',
      groupKey,
      blockName:block.name,
      weekLabel:week.label,
      id:uid(),
      archivedAt:new Date().toLocaleString('ko-KR'),
      days:[dayEntry],
    });
  }
  localStorage.setItem(LOG_KEY,JSON.stringify(log.slice(0,200)));
}

function archiveToLog(block){
  let log=[];try{log=JSON.parse(localStorage.getItem(LOG_KEY))||[];}catch{}
  log.unshift({id:block.id,name:block.name,archivedAt:new Date().toLocaleString('ko-KR'),
    summary:block.weeks.flatMap(w=>w.days.flatMap(d=>d.exercises.filter(e=>e.workout).map(e=>e.workout+' '+(e.sets||'?')+'x'+(e.reps||'?')+'@'+(e.rpe||'?')))).slice(0,12),
    blockData:JSON.parse(JSON.stringify(block))});
  localStorage.setItem(LOG_KEY,JSON.stringify(log.slice(0,100)));
}

// ── Performance History ──────────────────────
function buildPerformanceData(){
  // Collect all completed exercises across blocks + archived log
  const exMap={}; // key = workout name, value = [{date, plannedWt, actualWt, plannedReps, actualReps, sets}]

  const processDay=(day,blockName,weekLabel)=>{
    if(!day.date)return;
    day.exercises.filter(e=>e.workout&&e.done).forEach(ex=>{
      if(!exMap[ex.workout])exMap[ex.workout]=[];
      const plannedWt=calcWeight(getOrm(ex.workout),ex.rpe,ex.reps,ex.tempo,ex.workout);
      // Actual weight from set reps if available
      const setWts=(ex.setReps||[]).filter(s=>s.done&&s.weightKg).map(s=>s.weightKg);
      const actualWt=setWts.length?setWts.reduce((a,b)=>a+b,0)/setWts.length:ex.weightKg||plannedWt;
      const actualReps=(ex.setReps||[]).filter(s=>s.done).map(s=>parseInt(s.reps)||parseInt(ex.reps)||0);
      exMap[ex.workout].push({
        date:day.date,
        blockName,weekLabel,
        plannedWt:plannedWt?Math.round(plannedWt):null,
        actualWt:actualWt?Math.round(actualWt):null,
        plannedReps:parseInt(ex.reps)||null,
        plannedSets:parseInt(ex.sets)||null,
        actualReps:actualReps.length?Math.round(actualReps.reduce((a,b)=>a+b,0)/actualReps.length):parseInt(ex.reps)||null,
        rpe:ex.rpe,
        done:ex.done,
      });
    });
  };

  blocks.forEach(block=>{
    block.weeks.forEach(week=>{
      week.days.forEach(day=>processDay(day,block.name,week.label));
    });
  });

  // From log
  let log=[];try{log=JSON.parse(localStorage.getItem(LOG_KEY))||[];}catch{}
  log.filter(e=>e.type==='day-group').forEach(entry=>{
    (entry.days||[]).forEach(day=>processDay(day,entry.blockName,entry.weekLabel));
  });

  // Sort each exercise by date
  Object.keys(exMap).forEach(k=>exMap[k].sort((a,b)=>a.date.localeCompare(b.date)));
  return exMap;
}

function renderPerformanceTab(){
  const container=document.getElementById('perf-tab-content');
  if(!container)return;
  const data=buildPerformanceData();
  const exercises=Object.keys(data).filter(k=>data[k].length>0);

  if(!exercises.length){
    container.innerHTML='<div style="text-align:center;color:var(--text3);padding:40px 0;font-size:12px">Complete and archive workouts to see performance history</div>';
    return;
  }

  container.innerHTML='';

  exercises.forEach(exName=>{
    const records=data[exName];
    const section=document.createElement('div');
    section.className='perf-section';

    // Header
    const hdr=document.createElement('div');
    hdr.className='perf-ex-header';
    hdr.textContent=exName;
    section.appendChild(hdr);

    // Latest vs planned comparison
    const latest=records[records.length-1];
    const compRow=document.createElement('div');
    compRow.className='perf-comp-row';
    const plannedStr=latest.plannedWt?(latest.plannedWt+' '+displayUnit+(latest.plannedReps?' × '+latest.plannedReps:'')):'—';
    const actualStr=latest.actualWt?(latest.actualWt+' '+displayUnit+(latest.actualReps?' × '+latest.actualReps:'')):'—';
    const diff=latest.actualWt&&latest.plannedWt?latest.actualWt-latest.plannedWt:null;
    const diffStr=diff!=null?(diff>=0?'+':'')+diff+' '+displayUnit:'';
    compRow.innerHTML='<div class="perf-comp-item"><div class="perf-comp-label">Planned</div><div class="perf-comp-val planned">'+plannedStr+'</div></div>'
      +'<div class="perf-comp-arrow">→</div>'
      +'<div class="perf-comp-item"><div class="perf-comp-label">Actual</div><div class="perf-comp-val actual">'+actualStr+'</div>'
        +(diffStr?'<div class="perf-diff '+(diff>=0?'pos':'neg')+'">'+diffStr+'</div>':'')
      +'</div>';
    section.appendChild(compRow);

    // Monthly history
    if(records.length>1){
      const histTitle=document.createElement('div');
      histTitle.className='perf-hist-title';histTitle.textContent='History';
      section.appendChild(histTitle);

      const table=document.createElement('div');table.className='perf-table';
      records.slice().reverse().slice(0,12).forEach(r=>{
        const row=document.createElement('div');row.className='perf-table-row';
        const d=new Date(r.date+'T12:00:00');
        const dateStr=d.toLocaleDateString('en-CA',{month:'short',day:'numeric'});
        row.innerHTML='<span class="perf-date">'+dateStr+'</span>'
          +'<span class="perf-wt">'+(r.actualWt||r.plannedWt||'—')+' '+displayUnit+'</span>'
          +'<span class="perf-reps">'+(r.actualReps||r.plannedReps||'—')+' reps</span>'
          +'<span class="perf-rpe">'+(r.rpe?'@'+r.rpe:'')+'</span>';
        table.appendChild(row);
      });
      section.appendChild(table);
    }

    container.appendChild(section);
  });
}

function renderLog(){
  const list=document.getElementById('log-list');if(!list)return;
  let log=[];try{log=JSON.parse(localStorage.getItem(LOG_KEY))||[];}catch{}
  if(!log.length){list.innerHTML='<div style="text-align:center;color:var(--text3);padding:50px 0;font-size:12px">No archived items yet</div>';return;}
  list.innerHTML='';
  log.forEach((entry,i)=>{
    const card=document.createElement('div');card.className='log-card';
    if(entry.type==='day-group'){
      // Day group card
      const days=entry.days||[];
      card.innerHTML='<div class="log-card-hdr">'
        +'<div><div class="log-title">'+entry.blockName+' — '+entry.weekLabel+'</div>'
        +'<div style="font-size:10px;color:var(--acc);margin-top:2px">'+days.length+' day'+(days.length!==1?'s':'')+'</div></div>'
        +'<div class="log-date">'+(entry.archivedAt||'')+'</div>'
        +'</div>'
        +'<div style="margin-bottom:8px">'
          +days.map(d=>'<div style="padding:6px 0;border-bottom:1px solid var(--border)">'
            +'<div style="font-size:12px;font-weight:600;color:var(--text);margin-bottom:3px">'+d.dayName+(d.date?' <span style="font-size:10px;color:var(--text3);font-family:var(--fm)">'+d.date+'</span>':'')+'</div>'
            +'<div style="display:flex;flex-wrap:wrap;gap:3px">'
              +d.exercises.filter(e=>e.workout).map(e=>'<span class="log-chip">'+(e.done?'✓ ':'')+e.workout+(e.sets&&e.reps?' '+e.sets+'×'+e.reps:'')+'</span>').join('')
            +'</div>'
          +'</div>').join('')
        +'</div>'
        +'<div class="log-actions">'
        +'<button class="pb acc" data-i="'+i+'" data-a="restore-days">Restore</button>'
        +'<button class="pb red" data-i="'+i+'" data-a="delete">Delete</button>'
        +'</div>';
    } else {
      // Block card
      card.innerHTML='<div class="log-card-hdr"><div class="log-title">'+(entry.name||'Block')+'</div><div class="log-date">'+(entry.archivedAt||'')+'</div></div>'
        +'<div class="log-chips">'+(entry.summary||[]).map(t=>'<span class="log-chip">'+t+'</span>').join('')+'</div>'
        +'<div class="log-actions">'
        +'<button class="pb acc" data-i="'+i+'" data-a="unarchive">Restore</button>'
        +'<button class="pb red" data-i="'+i+'" data-a="delete">Delete</button>'
        +'</div>';
    }
    card.querySelectorAll('[data-a]').forEach(btn=>btn.addEventListener('click',()=>logAction(btn.dataset.a,parseInt(btn.dataset.i))));
    list.appendChild(card);
  });
}

function logAction(action,i){
  let log=[];try{log=JSON.parse(localStorage.getItem(LOG_KEY))||[];}catch{}
  const entry=log[i];if(!entry)return;
  if(action==='unarchive'){
    const block=entry.blockData?JSON.parse(JSON.stringify(entry.blockData)):makeBlock(entry.name,blocks.length);
    block.archived=false;blocks.push(block);log.splice(i,1);
    localStorage.setItem(LOG_KEY,JSON.stringify(log));renderProgram();renderLog();showToast('Restored');
  }else if(action==='restore-days'){
    // Restore days back to their block+week
    const days=entry.days||[];
    const groupKey=entry.groupKey||'';
    const [blockId,weekId]=groupKey.split('_');
    let targetBlock=blocks.find(b=>b.id===blockId);
    let targetWeek=targetBlock?.weeks.find(w=>w.id===weekId);
    if(!targetBlock){
      // Block gone — create new block
      targetBlock=makeBlock(entry.blockName||'Restored',blocks.length);
      targetBlock.weeks=[];
      blocks.push(targetBlock);
    }
    if(!targetWeek){
      targetWeek={id:weekId||uid(),label:entry.weekLabel||'Week 1',date:'',done:false,days:[]};
      targetBlock.weeks.push(targetWeek);
    }
    days.forEach(d=>{
      const day={id:d.id||uid(),name:d.dayName,date:d.date||'',done:false,archived:false,exercises:d.exercises||[]};
      migBlocks();
      targetWeek.days.push(day);
    });
    log.splice(i,1);
    localStorage.setItem(LOG_KEY,JSON.stringify(log));
    renderProgram();renderLog();showToast('Days restored!');
  }else if(action==='delete'){
    confirmAction('Delete from Log?','Cannot be undone.',()=>{log.splice(i,1);localStorage.setItem(LOG_KEY,JSON.stringify(log));renderLog();showToast('Deleted');});
  }
}

// ── Stats ─────────────────────────────────────
function renderStats(){
  document.querySelectorAll('.seg-btn[data-unit]').forEach(b=>b.classList.toggle('active',b.dataset.unit===displayUnit));
  const bwul=document.getElementById('bw-ul');if(bwul)bwul.textContent=displayUnit;
  const bwI=document.getElementById('bw-input');if(bwI)bwI.value=lifts.bw?toDisplay(lifts.bw).toFixed(1):'';
  const dotsI=document.getElementById('dots-input');if(dotsI)dotsI.value=lifts.dots?lifts.dots.toFixed(2):'';
  renderLiftGrid('lift-grid-cur','current');renderLiftGrid('lift-grid-tgt','target');updateTotals();
}
function renderLiftGrid(id,type){
  const g=document.getElementById(id);if(!g)return;g.innerHTML='';
  ['SQ','BP','DL','OHP'].forEach(lift=>{
    const kg=lifts[type][lift];
    const pct=type==='target'&&lifts.current[lift]&&lifts.target[lift]?Math.min(100,(lifts.current[lift]/lifts.target[lift])*100):null;
    const div=document.createElement('div');div.className='lift-card';
    div.innerHTML='<div class="lift-card-name">'+lift+'</div>'
      +'<div class="lift-val-row"><input class="lift-in" type="number" step="0.5" value="'+(kg?toDisplay(kg).toFixed(1):'')+'" placeholder="—"/><span class="lift-ul">'+displayUnit+'</span></div>'
      +'<div class="lift-alt" id="la-'+type+'-'+lift+'">'+(kg?(displayUnit==='kg'?'≈ '+(kg*KG2LB).toFixed(1)+' lb':'≈ '+(kg/KG2LB).toFixed(1)+' kg'):'&nbsp;')+'</div>'
      +(pct!==null?'<div class="lift-bar"><div class="lift-bar-fill" style="width:'+pct+'%"></div></div><div class="lift-pct">'+pct.toFixed(0)+'% of target</div>':'');
    div.querySelector('.lift-in').addEventListener('input',e=>{
      const kg2=parseAsKg(e.target.value);lifts[type][lift]=kg2;
      const alt=document.getElementById('la-'+type+'-'+lift);
      if(alt)alt.textContent=kg2?(displayUnit==='kg'?'≈ '+(kg2*KG2LB).toFixed(1)+' lb':'≈ '+(kg2/KG2LB).toFixed(1)+' kg'):'';
      updateTotals();
    });
    g.appendChild(div);
  });
}
function updateTotals(){
  const cur=['SQ','BP','DL'].reduce((s,l)=>s+(lifts.current[l]||0),0);
  const tgt=['SQ','BP','DL'].reduce((s,l)=>s+(lifts.target[l]||0),0);
  const tc=document.getElementById('tot-cur');if(tc)tc.textContent=cur?fmt(cur):'—';
  const tt=document.getElementById('tot-tgt');if(tt)tt.textContent=tgt?fmt(tgt):'—';
  const td=document.getElementById('tot-dots');if(td)td.textContent=lifts.dots?lifts.dots.toFixed(2):'—';
}

// ── RPE ───────────────────────────────────────
function renderRPETable(){
  const t=document.getElementById('rpe-tbl');if(!t)return;
  let h='<thead><tr><th>RPE</th>';for(let r=1;r<=10;r++)h+='<th>'+r+'R</th>';h+='</tr></thead><tbody>';
  RPE_ROWS.forEach(rpe=>{h+='<tr><td>'+rpe+'</td>';RPE_SCALE[rpe].forEach(f=>h+='<td>'+(f*100).toFixed(1)+'</td>');h+='</tr>';});
  t.innerHTML=h+'</tbody>';
}
function updateCalc(){
  const orm=parseFloat(document.getElementById('c1rm').value);
  const cu=document.getElementById('cres-u');if(cu)cu.textContent=displayUnit;
  const cr=document.getElementById('cres');if(!cr)return;
  if(!orm){cr.textContent='—';return;}
  const f=rpeFactor(document.getElementById('crpe').value,document.getElementById('creps').value);
  cr.textContent=Math.round(toDisplay((displayUnit==='kg'?orm:orm/KG2LB)*f))+' '+displayUnit;
}

// ── Calendar ──────────────────────────────────
let calYear=new Date().getFullYear(),calMonth=new Date().getMonth(),calSelected=null;
function getWorkedOutDates(){
  const map={};
  // From active blocks
  blocks.forEach(block=>{block.weeks.forEach(week=>{week.days.forEach(day=>{
    if(day.date&&day.exercises.some(e=>e.done)){
      if(!map[day.date])map[day.date]=[];
      map[day.date].push({blockName:block.name,weekLabel:week.label,dayName:day.name,exercises:day.exercises});
    }
  });});});
  // From archived log (day-group entries)
  let log=[];try{log=JSON.parse(localStorage.getItem(LOG_KEY))||[];}catch{}
  log.filter(e=>e.type==='day-group').forEach(entry=>{
    (entry.days||[]).forEach(day=>{
      if(day.date&&(day.exercises||[]).some(e=>e.done)){
        if(!map[day.date])map[day.date]=[];
        map[day.date].push({blockName:entry.blockName,weekLabel:entry.weekLabel,dayName:day.dayName,exercises:day.exercises});
      }
    });
  });
  return map;
}
function renderCalendar(){
  const grid=document.getElementById('cal-grid'),label=document.getElementById('cal-month-label');if(!grid||!label)return;
  const months=['January','February','March','April','May','June','July','August','September','October','November','December'];
  label.textContent=months[calMonth]+' '+calYear;
  const workedDates=getWorkedOutDates();
  const todayStr=new Date().toISOString().slice(0,10);
  const firstDay=new Date(calYear,calMonth,1).getDay();
  const daysInMonth=new Date(calYear,calMonth+1,0).getDate();
  const daysInPrev=new Date(calYear,calMonth,0).getDate();
  let html='<div class="cal-weekdays">';
  ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].forEach(d=>html+='<div class="cal-weekday">'+d+'</div>');
  html+='</div><div class="cal-days">';
  for(let i=firstDay-1;i>=0;i--)html+='<div class="cal-day other-month"><span class="cal-day-num">'+(daysInPrev-i)+'</span></div>';
  for(let d=1;d<=daysInMonth;d++){
    const ds=calYear+'-'+String(calMonth+1).padStart(2,'0')+'-'+String(d).padStart(2,'0');
    let cls='cal-day';if(ds===todayStr)cls+=' today';if(workedDates[ds])cls+=' worked-out';if(ds===calSelected)cls+=' selected';
    html+='<div class="'+cls+'" data-date="'+ds+'"><span class="cal-day-num">'+d+'</span>'+(workedDates[ds]&&ds!==calSelected?'<div class="cal-day-dot"></div>':'')+'</div>';
  }
  const rem=(7-((firstDay+daysInMonth)%7))%7;
  for(let d=1;d<=rem;d++)html+='<div class="cal-day other-month"><span class="cal-day-num">'+d+'</span></div>';
  html+='</div>';
  grid.innerHTML=html;
  grid.querySelectorAll('.cal-day[data-date]').forEach(el=>{
    el.addEventListener('click',()=>{calSelected=el.dataset.date;renderCalendar();showCalDetail(el.dataset.date,workedDates[el.dataset.date]);});
  });
}
function showCalDetail(dateStr,entries){
  const detail=document.getElementById('cal-detail'),title=document.getElementById('cal-detail-title'),dc=document.getElementById('cal-detail-content');
  if(!detail||!title||!dc)return;
  const d=new Date(dateStr+'T12:00:00');
  title.textContent=d.toLocaleDateString('en-CA',{weekday:'long',month:'long',day:'numeric'});
  if(!entries||!entries.length){dc.innerHTML='<div style="color:var(--text3);font-size:12px;padding:8px">No workouts logged</div>';}
  else{
    dc.innerHTML=entries.map(e=>{
      const done=e.exercises.filter(ex=>ex.done&&ex.workout).length,total=e.exercises.filter(ex=>ex.workout).length;
      return '<div style="margin-bottom:10px"><div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">'
        +'<div style="font-size:12px;color:var(--acc);font-weight:700">'+e.dayName+'</div>'
        +'<div style="font-size:10px;color:var(--text3)">'+e.blockName+'</div>'
        +'<div style="margin-left:auto;font-family:var(--fm);font-size:10px;color:var(--text3)">'+done+'/'+total+'</div></div>'
        +e.exercises.filter(ex=>ex.workout).map(ex=>{
          const kg=exDefKg(ex);
          return '<div style="display:flex;align-items:center;gap:8px;padding:5px 0;border-bottom:1px solid var(--border)">'
            +'<div style="width:18px;height:18px;border-radius:4px;background:'+(ex.done?'var(--acc)':'var(--s3)')+';border:1px solid '+(ex.done?'var(--acc)':'var(--border)')+';display:flex;align-items:center;justify-content:center;font-size:9px;color:'+(ex.done?'var(--acc-text)':'transparent')+'">'+(ex.done?'✓':'')+'</div>'
            +'<div style="flex:1"><div style="font-size:12px;color:'+(ex.done?'var(--text)':'var(--text3)')+'">'+ex.workout+'</div>'
            +(ex.sets&&ex.reps?'<div style="font-size:10px;color:var(--text3);font-family:var(--fm)">'+ex.sets+'×'+ex.reps+(ex.rpe?' @'+ex.rpe:'')+'</div>':'')+'</div>'
            +(kg?'<div style="font-family:var(--fm);font-size:12px;font-weight:700;color:var(--acc)">'+fmt(kg)+'</div>':'')
          +'</div>';
        }).join('')+'</div>';
    }).join('');
  }
  detail.classList.remove('hidden');
}

// ── Excel Import ──────────────────────────────
function parseExcel(wb,filename){
  if(!wb||!wb.SheetNames||!wb.SheetNames.length)return[makeBlock('Imported',0)];
  const skip=['how to use','program rules','rpe scale'];
  const sheets=wb.SheetNames.filter(n=>typeof n==='string'&&!skip.some(s=>n.toLowerCase().includes(s)));
  const result=[];
  (sheets.length?sheets:wb.SheetNames.slice(0,1)).forEach(name=>{
    try{
      const ws=wb.Sheets[name];if(!ws)return;
      const rows=XLSX.utils.sheet_to_json(ws,{header:1,defval:null,raw:false,blankrows:true});if(!rows.length)return;
      console.log('Sheet '+name+' rows:',rows.length);
      const block=parseSheet(rows,name);if(block)result.push(block);
    }catch(e){console.error(e);}
  });
  return result.length?result:[makeBlock('Imported',0)];
}
function parseSheet(rows,name){
  try{
    // ── Find header row and map columns by NAME (handles column shifting) ──
    let H=null, headerIdx=-1;
    for(let i=0;i<Math.min(rows.length,20);i++){
      const r=rows[i]; if(!r)continue;
      const cells=r.map(v=>String(v==null?'':v).trim().toUpperCase());
      const wi=cells.findIndex(v=>v==='WEEK');
      const di=cells.findIndex(v=>v==='DAY');
      const xi=cells.findIndex(v=>v==='WORKOUT'||v==='EXERCISE');
      if(wi>=0&&di>=0&&xi>=0){
        H={
          week:wi, day:di, workout:xi,
          num:cells.findIndex(v=>v==='#'),
          rpe:cells.findIndex(v=>v==='RPE'),
          kg:cells.findIndex(v=>v.indexOf('KG')>=0),
          lb:cells.findIndex(v=>v.indexOf('LB')>=0),
          tempo:cells.findIndex(v=>v==='TEMPO'),
          sets:cells.findIndex(v=>v==='SETS'),
          reps:cells.findIndex(v=>v==='REPS'),
          done:cells.findIndex(v=>v==='✓'||v==='DONE'),
          date:cells.findIndex(v=>v==='DATE'),
          note:cells.findIndex(v=>v==='NOTE'||v==='NOTES')
        };
        headerIdx=i; break;
      }
    }
    // Fallback to fixed layout if no header found
    if(!H){H={week:1,day:2,num:3,workout:4,rpe:5,lb:6,kg:8,tempo:10,sets:11,reps:12,done:13,date:-1,note:14};headerIdx=-1;}
    console.log('Header row:',headerIdx,'map:',H);

    const get=(r,i)=>(i>=0&&r[i]!=null)?String(r[i]).trim():'';

    const block=makeBlock(name,blocks.length%BLOCK_COLS.length);block.weeks=[];
    let cw=null,cd=null;

    rows.forEach((row,ri)=>{
      if(!row||!row.some(v=>v!=null))return;
      if(ri<=headerIdx)return; // skip header and anything above it

      const wkCell=get(row,H.week);
      const dyCell=get(row,H.day).replace(/\n/g,' ');
      const workout=get(row,H.workout);
      const rpe=get(row,H.rpe);
      const tempo=get(row,H.tempo);
      const sets=get(row,H.sets);
      const reps=get(row,H.reps);
      const doneCell=get(row,H.done);
      const isDone=doneCell==='✓'||doneCell.toLowerCase()==='v';
      const note=get(row,H.note);
      // DATE: 2026-12-07, 12/7/2026 … → YYYY-MM-DD
      let date=get(row,H.date);
      if(date){ const m=date.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/); if(m) date=m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');
        else { const d=new Date(date); date=isNaN(d)?'':new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10); } }

      // Weight: prefer kg, else convert lb
      let wtKg=null;
      const kgVal=parseFloat(get(row,H.kg).replace(/[^0-9.\-]/g,''));
      const lbVal=parseFloat(get(row,H.lb).replace(/[^0-9.\-]/g,''));
      if(!isNaN(kgVal)&&kgVal>0)wtKg=kgVal;
      else if(!isNaN(lbVal)&&lbVal>0)wtKg=lbVal/KG2LB;

      // New week only when the label changes
      if(wkCell&&/week/i.test(wkCell)){
        if(!cw||cw.label!==wkCell){
          cw={id:uid(),label:wkCell,weekNum:block.weeks.length+1,date:'',done:false,days:[]};
          block.weeks.push(cw);cd=null;
        }
      }

      // New day (the same DAY written on every row stays one day)
      if(dyCell&&/day/i.test(dyCell)){
        if(!cw){cw={id:uid(),label:'Week 1',weekNum:1,date:'',done:false,days:[]};block.weeks.push(cw);}
        if(!cd||cd.name!==dyCell||!cw.days.includes(cd)){
          cd={id:uid(),name:dyCell,date:'',done:false,archived:false,exercises:[]};
          cw.days.push(cd);
        }
      }
      if(date&&cd&&!cd.date) cd.date=date;

      // Exercise row
      if(workout&&!/^(workout|exercise)$/i.test(workout)){
        if(!cw){cw={id:uid(),label:'Week 1',weekNum:1,date:'',done:false,days:[]};block.weeks.push(cw);}
        if(!cd){cd={id:uid(),name:'Day 1',date:'',done:false,archived:false,exercises:[]};cw.days.push(cd);}
        exNames.add(workout);
        const ex={
          id:uid(),workout,rpe,tempo,
          sets:sets,reps:reps,
          done:isDone,note:note,
          setsCompleted:isDone?(parseInt(sets)||0):0,
          setReps:[],weightKg:wtKg
        };
        // "Squat 1RM" / "Bench Press 1RM" / "Deadlift 1RM" → 1RM test (TATELIFT PRO)
        const t=/\b1\s*RM\b/i.test(workout)?(/squat|\bsq\b/i.test(workout)?'SQ':/bench|\bbp\b/i.test(workout)?'BP':/deadlift|\bdl\b/i.test(workout)?'DL':null):null;
        if(t){ ex.test1rm=t; if(!ex.sets)ex.sets='1'; if(!ex.reps)ex.reps='1'; if(!ex.rpe)ex.rpe='10'; if(ex.weightKg==null)ex.weightKg=lifts.current[t]||null; }
        cd.exercises.push(ex);
      }
    });

    console.log('Parsed: '+block.weeks.length+' weeks');
    block.weeks.forEach(w=>console.log('  '+w.label+': '+w.days.length+' days, ex:',w.days.map(d=>d.exercises.length)));
    block.weeks=block.weeks.filter(w=>(w.days||[]).some(d=>(d.exercises||[]).length>0));
    block.weeks.forEach(w=>w.days=w.days.filter(d=>(d.exercises||[]).length>0));
    console.log('After filter: '+block.weeks.length+' weeks');
    return block.weeks.length?block:null;
  }catch(e){console.error('parseSheet error:',e);return null;}
}

function backupToExcel(silent=false){
  const wb=XLSX.utils.book_new();
  blocks.filter(b=>!b.archived).forEach(block=>{
    const rows=[['WEEK','DAY','DATE','#','WORKOUT','SETS','REPS','RPE','TEMPO','WEIGHT (kg)','NOTE','DONE']];
    block.weeks.forEach(week=>{week.days.forEach(day=>{day.exercises.forEach((ex,ei)=>{
      const kg=exDefKg(ex);
      rows.push([ei===0?week.label:'',ei===0?day.name:'',ei===0?(day.date||''):'',ei+1,ex.workout,ex.sets,ex.reps,ex.rpe,ex.tempo,ex.weightKg!=null?+(+ex.weightKg).toFixed(1):'',ex.note||'',ex.done?'V':'']);
    });});});
    XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(rows),block.name.slice(0,31));
  });
  XLSX.writeFile(wb,'TATELIFT_backup_'+new Date().toISOString().slice(0,10)+'.xlsx');
  if(!silent)showToast('Backup downloaded ✓');
}

// ── Init ──────────────────────────────────────
window.addEventListener('DOMContentLoaded',()=>{
  // Timer circle
  const tc=document.getElementById('timer-circle');
  if(tc)tc.style.strokeDasharray=circumference;
  document.getElementById('timer-skip')?.addEventListener('click',()=>stopTimer());

  // Note modal
  document.getElementById('note-save')?.addEventListener('click',()=>{
    if(!activeNote)return;
    activeNote.note=document.getElementById('note-textarea').value.trim();
    document.getElementById('note-modal')?.classList.add('hidden');activeNote=null;showToast('Note saved');
  });
  document.getElementById('note-cancel')?.addEventListener('click',()=>{document.getElementById('note-modal')?.classList.add('hidden');activeNote=null;});

  // Exercise detail overlay
  const detOverlay=document.getElementById('ex-detail-overlay');
  if(detOverlay){
    document.getElementById('det-back')?.addEventListener('click',closeExDetail);
    document.getElementById('det-check')?.addEventListener('click',function(){
      if(!currentDetailEx)return;
      const {ex,day}=currentDetailEx;
      const wasDone=ex.done;
      ex.done=!ex.done;
      this.className='det-check-box'+(ex.done?' done':'');
      this.textContent=ex.done?'✓':'';
      if(ex.done&&!wasDone&&settings.timerAuto)startTimer(ex.workout);
      // Update set reps all to done/undone
      if(ex.setReps)ex.setReps.forEach(s=>s.done=ex.done);
      ex.setsCompleted=ex.done?(parseInt(ex.sets)||0):0;
      // Auto-set today's date on the day if not set
      if(ex.done&&currentDetailEx&&currentDetailEx.day&&!currentDetailEx.day.date){
        currentDetailEx.day.date=new Date().toISOString().slice(0,10);
      }
      renderSetRepsTracker(ex,detOverlay);
      autoSave();
    });
    document.getElementById('det-note-btn')?.addEventListener('click',()=>{
      if(!currentDetailEx)return;
      openNote(currentDetailEx.ex,currentDetailEx.ex.workout||'Note');
    });
    // Auto-save fields on input
    document.getElementById('det-weight')?.addEventListener('change',e=>{
      if(!currentDetailEx) return; const ex=currentDetailEx.ex;
      if(e.target.value.trim()===''&&autoKg(ex)) e.target.value=toDisplay(autoKg(ex)).toFixed(1).replace(/\.0$/,'');
    });
    ['det-name','det-rpe','det-tempo','det-sets','det-reps','det-weight','det-note'].forEach(id=>{
      document.getElementById(id)?.addEventListener('input',()=>{
        if(!currentDetailEx)return;
        const {ex}=currentDetailEx;
        if(id==='det-name')ex.workout=document.getElementById(id).value;
        if(id==='det-rpe')ex.rpe=document.getElementById(id).value;
        if(id==='det-tempo')ex.tempo=document.getElementById(id).value;
        if(id==='det-reps')ex.reps=document.getElementById(id).value;
        if((id==='det-rpe'||id==='det-tempo'||id==='det-reps'||id==='det-name')&&resetToAuto(ex)){
          const w=document.getElementById('det-weight'); if(w) w.value=toDisplay(autoKg(ex)).toFixed(1).replace(/\.0$/,'');
          renderSetRepsTracker(ex,detOverlay);
        }
        if(id==='det-note')ex.note=document.getElementById(id).value;
        if(id==='det-sets'){
          ex.sets=document.getElementById(id).value;
          renderSetRepsTracker(ex,detOverlay);
          updateExDone(ex,detOverlay);
        }
        if(id==='det-weight'){
          weightFromInput(ex,document.getElementById(id).value);
        }

        // Any of these change the target weight/reps → push into set rows
        if(id==='det-weight'||id==='det-rpe'||id==='det-reps'||id==='det-tempo'||id==='det-name'){
          syncSetRows(ex,detOverlay);
        }

        autoSave();

        weightHint(ex);
      });
    });
  }

  // Import
  // File input: handle selection directly (no nested input creation)
  const importInput=document.getElementById('btn-import');
  if(importInput){
    importInput.addEventListener('change',function(){
      console.log('File selected:', this.files.length);
      if(!this.files||!this.files.length)return;
      const file=this.files[0];
      const reader=new FileReader();
      reader.onerror=()=>showToast('Could not read file');
      reader.onload=e=>{
        try{
          console.log('Reading workbook...');
          const wb=XLSX.read(e.target.result,{type:'array',cellFormula:false,cellNF:false,raw:false});
          console.log('Sheets found:', wb.SheetNames);
          const parsed=parseExcel(wb,file.name);
          console.log('parseExcel returned', parsed.length, 'block(s)');
          window._pendingImport=parsed;
          const totalEx=parsed.reduce((s,b)=>s+b.weeks.reduce((s2,w)=>s2+w.days.reduce((s3,d)=>s3+d.exercises.length,0),0),0);
          const sub=document.getElementById('import-sub');
          if(sub)sub.textContent=parsed.length+' block(s), '+totalEx+' exercises from "'+file.name+'"';
          const prev=document.getElementById('import-preview');
          if(prev)prev.innerHTML=parsed.map(b=>'<span style="color:var(--acc)">'+b.name+'</span><br>'
            +b.weeks.map(w=>'&nbsp;&nbsp;'+w.label+': '+w.days.length+' days, '+w.days.reduce((s,d)=>s+d.exercises.length,0)+' ex').join('<br>')).join('<br><br>');
          document.getElementById('modal-import')?.classList.remove('hidden');
        }catch(err){
          console.error('Import error:',err);
          showToast('Import failed: '+err.message);
        }
      };
      reader.readAsArrayBuffer(file);
      this.value=''; // allow re-selecting the same file
    });
  }
  document.getElementById('import-as-prog')?.addEventListener('click',()=>{
    if(!window._pendingImport)return;
    window._pendingImport.forEach(b=>blocks.push(b));renderProgram();autoSave();
    document.getElementById('modal-import')?.classList.add('hidden');showToast('Added!');window._pendingImport=null;
  });
  document.getElementById('import-as-log')?.addEventListener('click',()=>{
    if(!window._pendingImport)return;
    window._pendingImport.forEach(b=>{b.archived=true;archiveToLog(b);});renderLog();autoSave();
    document.getElementById('modal-import')?.classList.add('hidden');showToast('Saved to Log');window._pendingImport=null;
  });
  document.getElementById('import-cancel')?.addEventListener('click',()=>{document.getElementById('modal-import')?.classList.add('hidden');window._pendingImport=null;});

  // Confirm modal
  document.getElementById('confirm-ok')?.addEventListener('click',()=>{document.getElementById('modal-confirm')?.classList.add('hidden');if(pendingConfirm){pendingConfirm();pendingConfirm=null;}});
  document.getElementById('confirm-cancel')?.addEventListener('click',()=>{document.getElementById('modal-confirm')?.classList.add('hidden');pendingConfirm=null;});

  // Settings
  document.getElementById('acc-swatch')?.addEventListener('click',()=>document.getElementById('acc-color-input')?.click());
  document.getElementById('acc-color-input')?.addEventListener('input',e=>{settings.accentColor=e.target.value;applySettings();});
  document.getElementById('timer-duration')?.addEventListener('input',e=>settings.timerDuration=parseInt(e.target.value)||180);
  document.getElementById('timer-auto')?.addEventListener('change',e=>settings.timerAuto=e.target.checked);
  document.getElementById('timer-sound')?.addEventListener('change',e=>{settings.timerSound=e.target.checked;try{autoSave();}catch(x){}});
  document.querySelectorAll('[data-sunit]').forEach(btn=>{btn.addEventListener('click',()=>{settings.defaultUnit=btn.dataset.sunit;displayUnit=settings.defaultUnit;applySettings();renderStats();renderProgram();});});
  document.getElementById('btn-backup')?.addEventListener('click',()=>backupToExcel(false));
  document.getElementById('btn-reset-all')?.addEventListener('click',()=>confirmAction('Reset ALL data?','Cannot be undone.',()=>{localStorage.clear();location.reload();}));

  // Nav
  document.querySelectorAll('.nav-tab[data-page]').forEach(tab=>{
    tab.addEventListener('click',()=>{
      document.querySelectorAll('.nav-tab').forEach(t=>t.classList.remove('active'));
      document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById('page-'+tab.dataset.page)?.classList.add('active');
      if(tab.dataset.page==='stats')renderStats();
      if(tab.dataset.page==='rpe'){renderRPETable();updateCalc();}
      if(tab.dataset.page==='log'){renderLog();renderPerformanceTab();}
      if(tab.dataset.page==='calendar')renderCalendar();
    });
  });
  document.getElementById('btn-settings')?.addEventListener('click',()=>{
    document.querySelectorAll('.nav-tab').forEach(t=>t.classList.remove('active'));
    document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
    document.getElementById('page-settings')?.classList.add('active');
  });
  document.querySelectorAll('.seg-btn[data-unit]').forEach(btn=>{btn.addEventListener('click',()=>{displayUnit=btn.dataset.unit;settings.defaultUnit=displayUnit;applySettings();renderStats();renderProgram();updateCalc();});});
  document.getElementById('bw-input')?.addEventListener('input',e=>{lifts.bw=parseAsKg(e.target.value);autoSave();});
  document.getElementById('dots-input')?.addEventListener('input',e=>{
    const v=parseFloat(e.target.value);
    lifts.dots=isNaN(v)?null:v;
    updateTotals();
    autoSave();
  });
  document.getElementById('btn-add-block')?.addEventListener('click',()=>{pushUndo();blocks.push(makeBlock('New Block',blocks.length));renderProgram();autoSave();showToast('Block added');});
  document.getElementById('btn-import-nav')?.addEventListener('click',()=>{console.log('Import button clicked');document.getElementById('btn-import')?.click();});
  document.getElementById('btn-log-menu')?.addEventListener('click',e=>{
    e.stopPropagation();
    document.querySelectorAll('.day-ctx-menu').forEach(m=>m.remove());
    const menu=document.createElement('div');menu.className='day-ctx-menu';
    const item=document.createElement('div');item.className='ctx-item red';
    item.textContent='Clear all archived';
    item.addEventListener('click',()=>{
      menu.remove();
      confirmAction('Clear all archived?','Cannot be undone.',()=>{localStorage.removeItem(LOG_KEY);renderLog();showToast('Cleared');});
    });
    menu.appendChild(item);
    document.body.appendChild(menu);
    const rect=e.target.getBoundingClientRect();
    menu.style.top=(rect.bottom+6)+'px';
    menu.style.right=(window.innerWidth-rect.right)+'px';
    setTimeout(()=>document.addEventListener('click',()=>menu.remove(),{once:true}),0);
  });
  ['c1rm','crpe','creps'].forEach(id=>document.getElementById(id)?.addEventListener('input',updateCalc));
  document.getElementById('btn-undo')?.addEventListener('click',undo);

  // Log carousel tabs
  document.querySelectorAll('.log-tab').forEach(tab=>{
    tab.addEventListener('click',()=>{
      document.querySelectorAll('.log-tab').forEach(t=>t.classList.remove('active'));
      document.querySelectorAll('.log-tab-content').forEach(c=>c.classList.remove('active'));
      tab.classList.add('active');
      const tabId='log-tab-'+tab.dataset.ltab;
      document.getElementById(tabId)?.classList.add('active');
      if(tab.dataset.ltab==='performance')renderPerformanceTab();
      if(tab.dataset.ltab==='archive')renderLog();
    });
  });
  // Auto-save enabled — no manual save button

  // Calendar
  document.getElementById('cal-prev')?.addEventListener('click',()=>{calMonth--;if(calMonth<0){calMonth=11;calYear--;}renderCalendar();});
  document.getElementById('cal-next')?.addEventListener('click',()=>{calMonth++;if(calMonth>11){calMonth=0;calYear++;}renderCalendar();});
  document.getElementById('cal-detail-close')?.addEventListener('click',()=>{calSelected=null;document.getElementById('cal-detail')?.classList.add('hidden');renderCalendar();});

  // Back button (browser/phone)
  window.addEventListener('popstate',e=>{
    if(document.getElementById('ex-detail-overlay')?.classList.contains('open')){
      closeExDetail();
    }
  });

  // SW
  if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});

  // Safety net: flush save when leaving page
  // Leaving the app: push only edits that haven't reached the cloud yet. Coming back: pull the other device's changes.
  const flush=()=>{ if(localStorage.getItem('tl_dirty')){ clearTimeout(_autoSaveTimer); supaSave(); } };
  window.addEventListener('pagehide',flush);
  document.addEventListener('visibilitychange',()=>{ if(document.hidden) flush(); else syncFromCloud(); });
  window.addEventListener('focus',()=>syncFromCloud());
  setInterval(()=>{ if(!document.hidden) syncFromCloud(); },30000);

  // Boot
  // 1. Load local data first (fast, synchronous)
  loadAll();
  applySettings();
  if(!blocks.length)blocks.push(makeBlock('My Program',0));
  renderProgram();
  renderStats();

  // 2. Cloud
  syncFromCloud(true).then(()=>{
    setTimeout(()=>autoBackup(),3000);
    // Loading video
    const ls=document.getElementById('loading-screen');
    const vidH=document.getElementById('load-vid-h');
    const vidV=document.getElementById('load-vid-v');
    if(ls&&vidH&&vidV){
      const isMobile=window.innerWidth<=768||/Mobi|Android/i.test(navigator.userAgent);
      const vid=isMobile?vidV:vidH;
      vid.classList.add('active');
      const dismiss=()=>{
        ls.classList.add('hide');
        setTimeout(()=>ls.style.display='none',600);
      };
      vid.defaultMuted=true; vid.muted=true; vid.volume=0;
      vid.addEventListener('ended',dismiss);
      vid.addEventListener('error',dismiss);
      vid.play().catch(dismiss);
      // Tap/click to skip — prevent click from going through to app behind
      ls.style.pointerEvents='all';
      ls.addEventListener('click',e=>{e.stopPropagation();dismiss();},{once:true});
      ls.addEventListener('touchstart',e=>{e.stopPropagation();dismiss();},{once:true,passive:false});
    } else if(ls){
      setTimeout(()=>{ls.classList.add('hide');setTimeout(()=>ls.style.display='none',600);},500);
    }
  });
});

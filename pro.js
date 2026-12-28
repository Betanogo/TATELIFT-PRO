// ══════════════════════════════════════════════════════════════
// TATELIFT PRO — RPE Detector inside the tracker
// swipe left → RPE Detector (rpe.html) as the page to the right → warm-up single
// → e1RM → today's SBD weights (top set + back-offs) → 적용하기
// Uses the tracker's own globals: blocks, lifts, calcWeight, getOrm,
// pushUndo, renderProgram, autoSave, showToast, findCurrentDayId, fmt.
// ══════════════════════════════════════════════════════════════
(function(){
const $=id=>document.getElementById(id);
const LIFT_NAME={SQ:'Squat',BP:'Bench Press',DL:'Deadlift'};
// which exercises count as squat / bench / deadlift (accessories and OHP never do)
const CAND={
  SQ:{inc:/squat|^sq\b/i, exc:/belt|split|bss|bulgarian|goblet|hack|jump|leg press|sissy|zercher|safety bar|ssb/i, main:/^(back\s*)?(comp\s*|pause(d)?\s*|tempo\s*|pin\s*)?(squat|sq)(\s*\(.*\))?$/i},
  BP:{inc:/bench|^bp\b|larson/i, exc:/dumbbell|\bdb\b|incline|decline|floor|spoto|board|pin|close/i, main:/^(comp\s*|pause(d)?\s*|tempo\s*|larson\s*|touch\s*and\s*go\s*)?(bench(\s*press)?|bp)(\s*\(.*\))?$/i},
  DL:{inc:/deadlift|^dl\b/i, exc:/romanian|\brdl\b|single\s*leg|stiff|trap|hex|deficit|block|rack|snatch/i, main:/^(comp\s*|pause(d)?\s*|tempo\s*|conventional\s*|sumo\s*)?(deadlift|dl)(\s*\(.*\))?$/i},
};
function liftOf(name){
  name=(name||'').trim(); if(!name) return null;
  for(const k of ['SQ','BP','DL']){ const c=CAND[k]; if(c.inc.test(name)&&!c.exc.test(name)) return {lift:k,main:c.main.test(name)}; }
  return null;
}

// 1RM lookup by name. Only the main squat / bench / deadlift (and their pause/tempo/Larson
// versions) and OHP have a 1RM — everything else (accessories, variations) gets no RPE weight,
// so it shows only what was typed in. (The old tracker fell back to the squat 1RM for everything.)
window.getOrm=function(workout){
  const m=liftOf(workout);
  if(m) return m.main&&lifts.current[m.lift]?lifts.current[m.lift]:null;
  if(/^\s*(ohp|overhead press|military press|strict press|press)\s*$/i.test(workout||'')) return lifts.current.OHP||null;
  return null;
};
// One-time fix (saved with the program, so it runs once across devices): weights that were
// frozen when an exercise was closed go back to automatic for SBD/OHP sessions not done yet.
function autoWeightFix(){
  if(lifts.autoW||!blocks.length) return; let n=0;
  blocks.forEach(b=>b.weeks.forEach(w=>w.days.forEach(d=>d.exercises.forEach(ex=>{
    if(ex.done||ex.test1rm||ex.wSrc||ex.weightKg==null||!autoKg(ex)) return;
    ex.weightKg=null; ex.wClr=false; (ex.setReps||[]).forEach(sd=>{ if(!sd.done){ sd.weightKg=null; sd.wClr=false; } }); n++;
  }))));
  lifts.autoW=1; autoSave(); renderProgram(); if(n) console.log('auto weight restored on',n,'exercises');
}
// after the program has loaded (DOMContentLoaded) and after the first cloud sync
addEventListener('load',()=>{ setTimeout(autoWeightFix,0); setTimeout(autoWeightFix,6000); });
renderProgram();

// ── days ──
function allDays(){
  const out=[];
  blocks.filter(b=>!b.archived).forEach(b=>b.weeks.forEach(w=>w.days.filter(d=>!d.archived).forEach(d=>out.push({b,w,d}))));
  return out;
}
function todayDay(){
  const today=new Date().toISOString().slice(0,10), days=allDays();
  const dated=days.find(x=>x.d.date===today); if(dated) return dated;
  const cur=findCurrentDayId(); return days.find(x=>x.d.id===cur)||days[0]||null;
}
const dayLabel=x=>x?`${x.w.label} · ${x.d.name.replace(/\s+/g,' ')}`:'';
const shownKg=ex=>exDefKg(ex);
const rx=ex=>`${ex.sets||'?'}×${ex.reps||'?'}${ex.rpe?' @'+ex.rpe:''}${ex.tempo?' · '+ex.tempo:''}`;
function sbdOf(day){
  const by={};
  day.exercises.forEach(ex=>{ if(ex.test1rm) return; const m=liftOf(ex.workout); if(!m) return; (by[m.lift]=by[m.lift]||[]).push({ex,main:m.main}); });
  return by;
}

// ── RPE Detector as the page to the right: swipe left on the tracker to go there, swipe right to come back ──
let frame=null, ready=false, ctxDay=null, open=false, camMode='home';
function ensureFrame(){
  if(frame) return;
  frame=document.createElement('iframe'); frame.id='pro-frame'; frame.src='rpe.html?pro=1';
  frame.allow='fullscreen; screen-wake-lock';
  $('pro-cam').appendChild(frame);
}
function sendCtx(){
  if(!frame||!ready) return;
  const x=ctxDay||todayDay(); const by=x?sbdOf(x.d):{}; const lf={};
  Object.entries(by).forEach(([k,arr])=>lf[k]=arr.map(o=>({label:rx(o.ex),name:o.ex.workout})));
  const exs=x?x.d.exercises.filter(ex=>(ex.workout||'').trim()).map(ex=>({id:ex.id,name:ex.workout,rx:rx(ex),kg:shownKg(ex),sets:Math.max(1,parseInt(ex.sets)||1),lift:(liftOf(ex.workout)||{}).lift||null,clips:(ex.clips||[]).map(c=>({t:c.t,set:c.set||null}))})):[];
  frame.contentWindow.postMessage({type:'tlpro-ctx',day:dayLabel(x),lifts:lf,exs,orm:{SQ:lifts.current.SQ||null,BP:lifts.current.BP||null,DL:lifts.current.DL||null},vbt:lifts.vbt||[],calib:lifts.calib||null},location.origin);
}
const paneW=()=>window.innerWidth;
// Both pages move together, side by side (like switching apps): the detector sits at x,
// the tracker (header + current page) sits one screen to its left.
const trkLayers=()=>[$('nav'),document.querySelector('.page.active')].filter(Boolean);
let clearT=null;
function setPane(x,anim){            // x = how far the detector is from the left edge (0 = fully shown)
  x=Math.max(0,Math.min(paneW(),x));
  const tr=anim?'transform .32s cubic-bezier(.2,.8,.2,1)':'none';
  const c=$('pro-cam'); c.style.transition=tr; c.style.transform=`translate3d(${x}px,0,0)`; c.style.visibility='visible';
  clearTimeout(clearT);
  trkLayers().forEach(el=>{ el.style.transition=tr; el.style.transform=`translate3d(${x-paneW()}px,0,0)`; });
  if(x>=paneW()){                    // fully back on the tracker: drop the transforms so fixed/sticky things behave normally
    clearT=setTimeout(()=>{ trkLayers().forEach(el=>{ el.style.transition=''; el.style.transform=''; }); if(!open) c.style.visibility='hidden'; },anim?340:0);
  }
}
function settle(){ updateDots(); }
function openCam(){
  ensureFrame(); ctxDay=todayDay(); sendCtx();
  setPane(0,true); document.body.classList.add('pro-cam-open');
  if(!open){ open=true; history.pushState({proCam:true},''); }
  settle();
}
function closeCam(fromPop){
  setPane(paneW(),true); document.body.classList.remove('pro-cam-open');
  if(open){ open=false; if(!fromPop&&history.state&&history.state.proCam){ swallowPop=true; history.back(); } }
  settle();
}
let swallowPop=false;   // our own history.back() when closing the detector/sheet: don't let the tracker treat it as 'back' (it would close the set detail)
addEventListener('popstate',e=>{
  if(swallowPop){ swallowPop=false; e.stopImmediatePropagation(); return; }
  if($('pro-sheet').classList.contains('open')){ closeSheet(true); return; }
  if(open) closeCam(true);   // back on the detector → straight to the tracker (the detector keeps its screen for next time)
});
addEventListener('resize',()=>setPane(open?0:paneW(),false));
addEventListener('message',e=>{
  if(e.origin!==location.origin||!e.data||!frame||e.source!==frame.contentWindow) return;
  const m=e.data;
  if(m.type==='tlpro-ready'){ ready=true; sendCtx(); }
  else if(m.type==='tlpro-close') closeCam();
  else if(m.type==='tlpro-mode'){ camMode=m.mode; updateDots(); }
  else if(m.type==='tlpro-drag'){ setPane(Math.max(0,m.dx),false); }
  else if(m.type==='tlpro-dragend'){ (m.dx>paneW()*0.28||(m.vx>0.45&&m.dx>40))?closeCam():openCam(); }
  else if(m.type==='tlpro-apply'){ closeCam(); setTimeout(()=>openSheet(m),open?0:60); }
  else if(m.type==='tlpro-attach') attachClip(m);
  // lifter history from the detector → the tracker's synced data (phone and computer learn together)
  else if(m.type==='tlpro-vbt'&&m.rec){ const L=lifts; L.vbt=(L.vbt||[]).filter(x=>x.t!==m.rec.t); L.vbt.push(m.rec); L.vbt.sort((a,b)=>a.t-b.t); L.vbt=L.vbt.slice(-400); autoSave(); }
  else if(m.type==='tlpro-vbt-del'){ const L=lifts; L.vbt=(L.vbt||[]).filter(x=>x.t!==m.t); autoSave(); }
  else if(m.type==='tlpro-calib'&&m.calib){ lifts.calib=m.calib; autoSave(); }
  else if(m.type==='tlpro-detach'){ detachClip(m.time); autoSave(); renderProgram(); sendCtx(); }
});
// tracker-side swipe (finger moving left reveals the detector)
function blocked(t){
  if(open||document.body.classList.contains('drawer-open')||$('pro-sheet').classList.contains('open')) return true;
  if($('ex-detail-overlay')?.classList.contains('open')) return true;
  if(!$('timer-overlay')?.classList.contains('hidden')) return true;
  if([...document.querySelectorAll('.modal-overlay,#note-modal')].some(m=>!m.classList.contains('hidden'))) return true;
  const ls=$('loading-screen'); if(ls&&ls.style.display!=='none'&&!ls.classList.contains('hide')) return true;
  for(let el=t;el&&el!==document.body;el=el.parentElement){
    if(/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)||el.isContentEditable) return true;
    if(el.scrollWidth>el.clientWidth+2){ const ox=getComputedStyle(el).overflowX; if(ox==='auto'||ox==='scroll') return true; }
  }
  return false;
}
{ let g=null;
  document.addEventListener('touchstart',e=>{ if(e.touches.length!==1||blocked(e.target)){ g=null; return; } const t=e.touches[0]; g={x:t.clientX,y:t.clientY,t:performance.now(),drag:false,dead:false}; ensureFrame(); },{passive:true});
  document.addEventListener('touchmove',e=>{
    if(!g||g.dead||window.__tlDrag) return; const t=e.touches[0], dx=t.clientX-g.x, dy=t.clientY-g.y;
    if(!g.drag){   // decide the direction on the first few pixels and hold the page still from then on
      const ax=Math.abs(dx), ay=Math.abs(dy); if(ax<4&&ay<4) return;
      if(ay>=ax||dx>0){ g.dead=true; return; }
      e.preventDefault(); if(ax<10) return;
      g.drag=true; document.documentElement.classList.add('pro-hlock');
    }
    e.preventDefault(); g.dx=dx; g.vx=dx/Math.max(1,performance.now()-g.t); setPane(paneW()+Math.min(0,dx),false);
  },{passive:false});
  const end=()=>{ document.documentElement.classList.remove('pro-hlock'); if(g&&g.drag){ const dx=-(g.dx||0); (dx>paneW()*0.28||(-g.vx>0.45&&dx>40))?openCam():closeCam(true); } g=null; };
  document.addEventListener('touchend',end); document.addEventListener('touchcancel',end);
}
// two dots at the bottom: where you are, tap to switch
function updateDots(){
  const d=$('pro-dots'); if(!d) return;
  d.children[0].classList.toggle('on',!open); d.children[1].classList.toggle('on',open);
  d.classList.toggle('hide',open&&camMode!=='home'&&camMode!=='result');
}
setTimeout(ensureFrame,1800);   // load the detector in the background so the first swipe is instant

// ── set clips from the detector → the matching set of today's program ──
// the detector asks "어느 세트에 넣을까요?" and sends the choice here
function findClip(t){ for(const x of allDays()) for(const ex of x.d.exercises) if((ex.clips||[]).some(c=>c.t===t)) return {x,ex}; return null; }
function detachClip(t){ for(const x of allDays()) x.d.exercises.forEach(ex=>{ if(ex.clips&&ex.clips.some(c=>c.t===t)) ex.clips=ex.clips.filter(c=>c.t!==t); }); }
function attachClip(m){
  const x=ctxDay||todayDay(); if(!x) return;
  const ex=x.d.exercises.find(e=>e.id===m.exId); if(!ex) return;
  detachClip(m.time);
  ex.clips=(ex.clips||[]).filter(c=>!(m.set&&c.set===m.set));   // one clip per set
  ex.clips.push({t:m.time,kg:m.wkg?+(+m.wkg).toFixed(1):null,reps:m.reps||null,set:m.set||null});
  ex.clips.sort((a,b)=>(a.set||99)-(b.set||99)||a.t-b.t); ex.clips=ex.clips.slice(-12);
  autoSave(); renderProgram(); sendCtx();
}
const clipDB={ p:null,
  open(){ return this.p||(this.p=new Promise((res,rej)=>{ const r=indexedDB.open('tatelift',1); r.onupgradeneeded=()=>{ if(!r.result.objectStoreNames.contains('clips')) r.result.createObjectStore('clips'); }; r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error); })); },
  async get(k){ const db=await this.open(); return new Promise(res=>{ try{ const q=db.transaction('clips','readonly').objectStore('clips').get(k); q.onsuccess=()=>res(q.result||null); q.onerror=()=>res(null); }catch(e){ res(null); } }); },
};
let detURL=null;
async function showDetClip(ex){
  const box=$('det-clip'), v=$('det-clip-v'), tabs=$('det-clip-tabs');
  if(detURL){ URL.revokeObjectURL(detURL); detURL=null; } v.removeAttribute('src'); v.controls=false;
  const list=(ex&&ex.clips)||[]; if(!list.length){ box.style.display='none'; tabs.innerHTML=''; return; }
  box.style.display='flex';
  const load=async i=>{
    tabs.innerHTML=list.length>1?list.map((c,j)=>`<button class="${j===i?'on':''}" data-j="${j}">${c.set?'S'+c.set:j+1}</button>`).join(''):'';
    tabs.querySelectorAll('button').forEach(b=>b.onclick=()=>load(+b.dataset.j));
    $('det-clip-del').onclick=()=>{
      confirmAction('영상 빼기','이 세트에서 영상을 뺄까요? 영상은 RPE Detector 기록에 남아 있어서 다시 넣을 수 있어요.',()=>{
        pushUndo(); ex.clips=list.filter((_,j)=>j!==i); autoSave(); renderProgram(); sendCtx(); showDetClip(ex);
      });
    };
    const c=list[i]; box.dataset.t=c.t; const blob=await clipDB.get('clip:'+c.t);
    if(currentDetailEx&&currentDetailEx.ex!==ex) return;
    if(detURL){ URL.revokeObjectURL(detURL); detURL=null; }
    const lbl=(c.set?`세트 ${c.set} · `:'')+(c.kg?fmtW(c.kg):'')+(c.reps?` × ${c.reps}`:'');
    if(!blob){ v.style.display='none'; $('det-clip-msg').textContent=lbl+' — 이 폰에 영상 없음'; return; }
    v.style.display='block'; $('det-clip-msg').textContent=lbl;
    v.defaultMuted=true; v.muted=true; v.volume=0; detURL=URL.createObjectURL(blob); v.src=detURL; v.muted=true; v.loop=true; v.playsInline=true; v.play().catch(()=>{});
  };
  load(list.length-1);
}
const _openDet=openExDetail, _closeDet=closeExDetail;
window.openExDetail=function(ex,day){ _openDet(ex,day); showDetClip(ex); };
window.closeExDetail=function(){ try{ $('det-clip-v').pause(); }catch(e){} _closeDet(); };

// ── open on today's workout ──
let userMoved=false;
['touchstart','wheel','keydown'].forEach(t=>addEventListener(t,()=>{ userMoved=true; },{passive:true,once:true}));
function scrollToToday(force){
  if(userMoved&&!force) return;
  if(!$('page-program')?.classList.contains('active')) return;
  const x=todayDay(); if(!x) return;
  if(x.w.collapsed){ x.w.collapsed=false; renderProgram(); }
  const el=document.querySelector(`.day-card[data-did="${x.d.id}"]`); if(!el) return;
  const top=el.getBoundingClientRect().top+scrollY-($('nav')?.offsetHeight||54)-12;
  scrollTo({top:Math.max(0,top),behavior:force?'smooth':'auto'});
}
[200,900,2200].forEach(t=>setTimeout(()=>scrollToToday(false),t));
{ const ls=$('loading-screen'); if(ls) new MutationObserver(()=>{ if(ls.classList.contains('hide')) setTimeout(()=>scrollToToday(false),50); }).observe(ls,{attributes:true,attributeFilter:['class']}); }

// ── apply sheet ──
let sheetData=null;
function openSheet(m){
  sheetData={m,dayIdx:Math.max(0,allDays().findIndex(x=>x.d.id===(ctxDay||todayDay()||{d:{}}).d.id))};
  renderSheet(); $('pro-sheet').classList.add('open'); history.pushState({proSheet:true},'');
}
function closeSheet(fromPop){
  $('pro-sheet').classList.remove('open');
  if(!fromPop&&history.state&&history.state.proSheet){ swallowPop=true; history.back(); }
}
function renderSheet(){
  const {m}=sheetData, days=allDays(), x=days[sheetData.dayIdx];
  const e1=Math.round(m.e1rm/2.5)*2.5, cur=lifts.current[m.lift];
  let h=`<div class="ps-h">오늘 ${LIFT_NAME[m.lift]} 무게</div>
    <div class="ps-from">워밍업 ${m.wkg.toFixed(1)}kg × ${m.reps}${m.v?` · 바 속도 ${m.v.toFixed(2)} m/s`:''} → 1RM의 ${(m.pct*100).toFixed(1)}%${m.rpeLbl?` (≈ RPE ${m.rpeLbl})`:''} <span>${m.how?'· '+m.how:'· '+(m.src||'')}</span></div>
    <div class="ps-e1"><b>${fmtW(e1)}</b><span>오늘 e1RM</span>${cur?`<em>${e1>=cur?'+':''}${Math.round(toDisplay(e1-cur))} vs 프로필 1RM ${fmtW(cur)}</em>`:''}</div>
    <label class="ps-day">운동일 <select id="ps-day">${days.map((d,i)=>`<option value="${i}"${i===sheetData.dayIdx?' selected':''}>${d.b.name} · ${dayLabel(d)}</option>`).join('')}</select></label>`;
  const rows=x?(sbdOf(x.d)[m.lift]||[]):[];
  if(!rows.length) h+=`<div class="ps-empty">이 날엔 ${LIFT_NAME[m.lift]} 세트가 없어요. 위에서 다른 날을 고르세요.</div>`;
  else{
    h+='<div class="ps-list">';
    rows.forEach((o,i)=>{
      const ex=o.ex, old=shownKg(ex), nw=calcWeight(m.e1rm,ex.rpe,ex.reps,ex.tempo,ex.workout);
      const ok=nw!=null;
      h+=`<label class="ps-row${ok?'':' off'}"><input type="checkbox" data-i="${i}" ${ok&&o.main?'checked':''} ${ok?'':'disabled'}/>
        <div class="ps-n"><b>${escapeHtml(ex.workout)}</b><span>${rx(ex)}</span></div>
        <div class="ps-w">${ok?`<s>${old!=null?fmtW(old):'—'}</s><b>${fmtW(nw)}</b>`:'<span>RPE·렙 없음</span>'}</div></label>`;
    });
    h+='</div><div class="ps-note">템포·포즈 공식 적용, 2.5kg 반올림 · 체크한 세트만 바뀌어요 (↩ 되돌리기 가능)</div>';
  }
  h+=`<div class="ps-btns"><button class="modal-btn sec" id="ps-cancel">취소</button><button class="modal-btn primary" id="ps-apply" ${rows.some(o=>o.ex.rpe&&o.ex.reps)?'':'disabled'}>적용하기</button></div>`;
  $('pro-sheet-box').innerHTML=h;
  $('ps-day').onchange=e=>{ sheetData.dayIdx=+e.target.value; renderSheet(); };
  $('ps-cancel').onclick=()=>closeSheet();
  $('ps-apply').onclick=()=>{
    const picks=[...$('pro-sheet-box').querySelectorAll('.ps-row input:checked')].map(c=>rows[+c.dataset.i].ex);
    if(!picks.length){ showToast('적용할 세트를 체크하세요'); return; }
    pushUndo();
    picks.forEach(ex=>{ ex.weightKg=calcWeight(m.e1rm,ex.rpe,ex.reps,ex.tempo,ex.workout); ex.wSrc='vbt'; });
    x.d.proE1rm=Object.assign(x.d.proE1rm||{},{[m.lift]:{e1rm:+m.e1rm.toFixed(1),from:`${m.wkg.toFixed(1)}x${m.reps}${m.v?' v'+m.v.toFixed(2):''}@${m.rpeLbl||m.rpe||''}`,at:Date.now()}});
    renderProgram(); autoSave(); closeSheet();
    showToast(`${LIFT_NAME[m.lift]} ${picks.length}세트 적용 ✓`,2800);
  };
}
const fmtW=kg=>{ if(kg==null||isNaN(kg)) return '—'; const v=toDisplay(kg); return (displayUnit==='kg'?(Math.round(v*2)/2).toString():Math.round(v).toString())+' '+displayUnit; };
const escapeHtml=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);

// ── install as an app (Android) ──
let installEvt=null;
addEventListener('beforeinstallprompt',e=>{ e.preventDefault(); installEvt=e; $('pro-install').style.display='flex'; });
addEventListener('appinstalled',()=>{ installEvt=null; $('pro-install').style.display='none'; showToast('TATELIFT PRO 설치 완료 ✓'); });

// ── markup ──
document.body.insertAdjacentHTML('beforeend',`
<div id="pro-cam"></div>
<div id="pro-dots"><button aria-label="Tracker"></button><button aria-label="RPE Detector"></button></div>
<div id="pro-sheet"><div id="pro-sheet-box"></div></div>
<button id="pro-install"><b>📲</b> 앱으로 설치</button>`);
$('pro-dots').children[0].onclick=()=>{ if(open) closeCam(); };
$('pro-dots').children[1].onclick=()=>{ if(!open) openCam(); };
updateDots();
$('pro-sheet').addEventListener('click',e=>{ if(e.target.id==='pro-sheet') closeSheet(); });
$('pro-install').onclick=async()=>{ if(!installEvt) return; installEvt.prompt(); try{ await installEvt.userChoice; }catch(e){} installEvt=null; $('pro-install').style.display='none'; };
// tap the video (or the link under it) → this set's full analysis in the RPE Detector; swipe back returns here
function showInDetector(){
  const t=+$('det-clip').dataset.t; if(!t) return;
  ensureFrame(); openCam();
  const go=()=>frame.contentWindow.postMessage({type:'tlpro-show',time:t},location.origin);
  if(ready) go(); else { const w=e=>{ if(e.data&&e.data.type==='tlpro-ready'){ removeEventListener('message',w); setTimeout(go,50); } }; addEventListener('message',w); }
}
$('det-clip-v').addEventListener('click',showInDetector);
$('det-clip-link').addEventListener('click',showInDetector);
// ☰ menu: a drawer that slides in from the left with every page + settings
{ const btn=$('btn-settings'), TITLE={program:'Program',stats:'PRs',rpe:'RPE Chart',log:'Log',calendar:'Calendar'};
  const isOpen=()=>document.body.classList.contains('drawer-open');
  const openDr=()=>{ if(isOpen()) return; document.body.classList.add('drawer-open'); $('drawer').setAttribute('aria-hidden','false'); history.pushState({drawer:true},''); };
  const closeDr=fromPop=>{ if(!isOpen()) return; document.body.classList.remove('drawer-open'); $('drawer').setAttribute('aria-hidden','true'); if(!fromPop&&history.state&&history.state.drawer) history.back(); };
  btn.addEventListener('click',e=>{ e.stopImmediatePropagation(); isOpen()?closeDr():openDr(); },true);
  $('drawer-bg').onclick=()=>closeDr();
  document.querySelectorAll('#subnav .nav-tab[data-page]').forEach(t=>t.addEventListener('click',()=>{ $('nav-title').textContent=TITLE[t.dataset.page]||''; closeDr(); }));
  $('dr-settings').onclick=()=>{
    document.querySelectorAll('.nav-tab').forEach(t=>t.classList.remove('active'));
    document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
    $('page-settings')?.classList.add('active'); $('dr-settings').classList.add('active'); $('nav-title').textContent='Settings'; closeDr();
  };
  $('dr-cam').onclick=()=>{
    if(history.state&&history.state.drawer){ addEventListener('popstate',()=>setTimeout(openCam,0),{once:true}); closeDr(); }
    else { closeDr(true); openCam(); }
  };
  addEventListener('popstate',()=>{ if(isOpen()) closeDr(true); });
  // swipe left on the drawer to close it
  let sx=null; $('drawer').addEventListener('touchstart',e=>{ sx=e.touches[0].clientX; },{passive:true});
  $('drawer').addEventListener('touchend',e=>{ if(sx!=null&&e.changedTouches[0].clientX-sx<-50) closeDr(); sx=null; });
}
// ── 1RM test: a PR attempt as its own exercise (squat / bench / deadlift) ──
const PR_NAME={SQ:'Squat 1RM',BP:'Bench Press 1RM',DL:'Deadlift 1RM'};
function prModal(html){
  let m=$('pr-modal'); if(!m){ document.body.insertAdjacentHTML('beforeend','<div id="pr-modal" class="modal-overlay hidden"><div class="modal" id="pr-modal-box"></div></div>'); m=$('pr-modal');
    m.addEventListener('click',e=>{ if(e.target===m) m.classList.add('hidden'); }); }
  $('pr-modal-box').innerHTML=html; m.classList.remove('hidden'); return m;
}
window.TLPRO_add1rm=function(day){
  const m=prModal(`<div class="modal-title">🏆 1RM 테스트</div><div class="modal-sub">어떤 종목의 1RM을 측정할까요?</div>
    <div class="pr-pick">${['SQ','BP','DL'].map(k=>`<button data-l="${k}">${k}<span>${lifts.current[k]?'현재 '+fmtW(lifts.current[k]):'기록 없음'}</span></button>`).join('')}</div>
    <div class="modal-btns"><button class="modal-btn sec" id="pr-cancel">취소</button></div>`);
  $('pr-cancel').onclick=()=>m.classList.add('hidden');
  m.querySelectorAll('.pr-pick button').forEach(b=>b.onclick=()=>{
    const k=b.dataset.l; m.classList.add('hidden'); pushUndo();
    const ex=makeEx(); Object.assign(ex,{workout:PR_NAME[k],test1rm:k,sets:'1',reps:'1',rpe:'10',weightKg:lifts.current[k]||null});
    day.exercises.push(ex); renderProgram(); autoSave(); setTimeout(()=>openExDetail(ex,day),50);
    showToast('무게를 실제로 든 무게로 바꾸고 ✓ 로 완료하세요',3200);
  });
};
function prWeight(ex){ const s=(ex.setReps||[]).find(r=>r&&r.weightKg); return s?s.weightKg:ex.weightKg; }
function checkPR(ex,day){
  if(!ex||!ex.test1rm||!ex.done||ex.prChecked) return;
  const k=ex.test1rm, w=prWeight(ex), cur=lifts.current[k]||0;
  if(!w){ showToast('1RM 테스트: 든 무게를 넣어주세요'); return; }
  ex.prChecked=true;
  const date=(day&&day.date)||new Date().toISOString().slice(0,10);
  if(w>cur){
    const m=prModal(`<div class="modal-title">🎉 새 PR!</div><div class="pr-big">${k} ${fmtW(w)}</div>
      <div class="modal-sub">${cur?'이전 1RM '+fmtW(cur)+' → +'+fmtW(w-cur):'첫 1RM 기록'} · ${date}</div>
      <div class="modal-sub">PRs 페이지의 1RM을 이 무게로 바꿀까요? 그 1RM으로 RPE 무게가 다시 계산돼요.</div>
      <div class="modal-btns"><button class="modal-btn sec" id="pr-no">기록만</button><button class="modal-btn primary" id="pr-yes">1RM 갱신</button></div>`);
    const log=upd=>{ lifts.prs=lifts.prs||[]; lifts.prs.push({lift:k,kg:+w.toFixed(1),prev:cur||null,date,applied:upd}); ex.prResult=`🎉 PR ${fmtW(w)}`; };
    $('pr-yes').onclick=()=>{ pushUndo(); log(true); lifts.current[k]=+w.toFixed(1); m.classList.add('hidden'); renderProgram(); renderStats(); autoSave(); showToast(`${k} 1RM ${fmtW(w)} 로 갱신 ✓`,2800); };
    $('pr-no').onclick=()=>{ log(false); m.classList.add('hidden'); renderProgram(); renderStats(); autoSave(); };
  } else {
    ex.prResult=`${fmtW(w)} 성공 (PR ${fmtW(cur)})`; renderProgram(); autoSave();
    showToast(`${k} ${fmtW(w)} 성공 — 현재 PR ${fmtW(cur)}`,2800);
  }
}
// the tracker marks an exercise done from the ✓ box or the last set's check; look right after
document.addEventListener('click',e=>{
  if(!e.target.closest('#det-check,.set-row-check')) return;
  setTimeout(()=>{ if(currentDetailEx) checkPR(currentDetailEx.ex,currentDetailEx.day); },0);
});
// PR history on the PRs page
function renderPRs(){
  const box=$('pr-history'); if(!box) return;
  const list=(lifts.prs||[]).slice().reverse();
  if(!list.length){ box.innerHTML='<div class="pr-empty">프로그램의 날짜 카드에서 🏆 1RM 테스트를 추가하면 여기에 쌓여요.</div>'; return; }
  box.innerHTML=list.map(p=>`<div class="pr-item"><span class="pr-l">${p.lift}</span><span class="pr-kg">${fmtW(p.kg)}</span>
    <span class="pr-d">${p.date}<br>${p.prev?`<span class="pr-up">+${fmtW(p.kg-p.prev)}</span>`:'첫 기록'}${p.applied===false?' · 1RM 미반영':''}</span></div>`).join('');
}
const _renderStats=renderStats; window.renderStats=function(){ _renderStats(); renderPRs(); };
// ── kg ⇄ lb: tap the unit next to a weight ──
// Inside an exercise: only that exercise switches (saved as ex.unit), so the week list can mix kg and lb.
function refreshDetailUnit(){
  const ov=$('ex-detail-overlay'); if(!currentDetailEx||!ov) return;
  const {ex}=currentDetailEx; displayUnit=exUnit(ex); renderSetRepsTracker(ex,ov);
  const w=$('det-weight'); if(w) w.value=ex.weightKg!=null?toDisplay(ex.weightKg).toFixed(1).replace(/\.0$/,''):'';
  const u=$('det-weight-unit'); if(u) u.textContent=displayUnit;
  weightHint(ex);
}
function toggleUnit(){
  if(currentDetailEx){
    const {ex}=currentDetailEx; const w=$('det-weight');
    if(w) weightFromInput(ex,w.value);
    ex.unit=exUnit(ex)==='kg'?'lb':'kg'; refreshDetailUnit();
    renderProgram(); displayUnit=exUnit(ex); autoSave(); showToast('이 운동만 '+ex.unit+' 로 표시');
    return;
  }
  settings.defaultUnit=displayUnit==='kg'?'lb':'kg'; applySettings();
  renderProgram(); renderStats(); autoSave(); showToast('기본 단위: '+displayUnit);
}
document.addEventListener('click',e=>{
  if(e.target.closest('.set-row-weight .set-reps-lbl, #det-weight-unit')){ e.preventDefault(); e.stopPropagation(); toggleUnit(); }
},true);

// ── Keypad: page 1 basic calculator, swipe → page 2 plate calculator ──
const PL_KG=[25,20,15,10,5,2.5,1.25,0.5,0.25], PL_LB=[100,55,45,35,25,10,5,2.5,1.25];
const PL_COL={25:'#d32f2f',20:'#1565c0',15:'#f9a825',10:'#2e7d32',5:'#eeeeee',2.5:'#212121',1.25:'#9e9e9e',0.5:'#bdbdbd',0.25:'#cfcfcf'};
const BARS=[ // [name, kg, lb]
  ['바벨',20,45],['여성 바',15,35],['헥스바',25,55],['세이프티 스쿼트바',30,65],['캠버드 바',30,65],['스위스 바',20,45],['EZ 바',10,25],['테크닉 바',7,15],['바 없음',0,0]];
document.body.insertAdjacentHTML('beforeend',`<div id="calc-pad" aria-hidden="true">
  <div class="cp-tabs"><button data-pg="0" class="on">계산기</button><button data-pg="1">플레이트</button></div>
  <div class="cp-top"><div class="cp-expr" id="cp-expr"></div><div class="cp-res" id="cp-res"></div><button id="cp-prev" class="cp-prev"></button><button data-k="unit" id="cp-unit">kg</button></div>
  <div class="cp-pages" id="cp-pages"><div class="cp-track" id="cp-track">
    <div class="cp-page"><div class="cp-keys">
      ${['1','2','3','÷','4','5','6','×','7','8','9','−','.','0','⌫','+'].map(k=>`<button data-k="${k}"${/[÷×−+]/.test(k)?' class="op"':k==='⌫'?' class="fn"':''}>${k}</button>`).join('')}
      <button data-k="C" class="fn cp-w2">C</button><button data-k="=" class="op cp-w2">=</button>
    </div></div>
    <div class="cp-page" id="cp-plate">
      <div class="pl-bars" id="pl-bars"></div>
      <div class="pl-row"><span class="pl-lbl">바 무게</span><button class="pl-sm" data-bw="-1">−</button><span class="pl-bw" id="pl-bw"></span><button class="pl-sm" data-bw="1">+</button>
        <label class="pl-col"><input type="checkbox" id="pl-collar"> 칼라 2.5kg×2</label></div>
      <div class="pl-lbl">KG 플레이트 <small>(누를 때마다 양쪽 한 장씩)</small></div>
      <div class="pl-plates">${PL_KG.map(w=>`<button class="pl-p" data-pu="kg" data-pw="${w}" style="--pc:${PL_COL[w]}">${w}</button>`).join('')}</div>
      <div class="pl-lbl">LB 플레이트</div>
      <div class="pl-plates">${PL_LB.map(w=>`<button class="pl-p lb" data-pu="lb" data-pw="${w}">${w}</button>`).join('')}</div>
      <div class="pl-bar"><div class="pl-viz" id="pl-viz"></div><button class="pl-sm" id="pl-undo">↶</button><button class="pl-sm" id="pl-clr">비우기</button></div>
    </div>
  </div></div>
  <button class="cp-done" id="cp-done">완료</button>
</div>`);
let cpIn=null, cpExpr='', cpPg=0;
const CP_SEL='.set-weight-in, #det-weight, .set-reps-in, #det-sets, #det-reps';
const cpIsW=()=>cpIn&&cpIn.matches('.set-weight-in, #det-weight');
const cpEval=x=>{ const t=x.replace(/×/g,'*').replace(/÷/g,'/').replace(/−/g,'-'); if(!t.trim()||!/^[\d.+\-*/() ]+$/.test(t)) return null;
  try{ const v=Function('"use strict";return ('+t+')')(); return isFinite(v)?Math.round(v*100)/100:null; }catch(e){ return null; } };
function cpShow(){ const pv=cpIn&&cpIn.dataset.prev||''; $('cp-expr').textContent=cpExpr||(pv||'—'); $('cp-expr').classList.toggle('grey',!cpExpr);
  const pb=$('cp-prev'); pb.style.display=pv&&cpExpr!==pv?'':'none'; pb.textContent='↺ 지난번 '+pv; const v=cpEval(cpExpr); $('cp-res').textContent=/[+\-−×÷*/]/.test(cpExpr.replace(/^-/,''))&&v!=null?'= '+v:''; $('cp-unit').textContent=displayUnit; }
function cpPage(n){ cpPg=cpIsW()?n:0; $('cp-track').style.transform=`translateX(${-cpPg*100}%)`;
  document.querySelectorAll('#calc-pad .cp-tabs button').forEach(b=>b.classList.toggle('on',+b.dataset.pg===cpPg));
  if(cpPg===1) plOpen(); else cpShow(); }
function cpOpen(inp){
  cpIn=inp; cpExpr=(inp.value||'').trim(); inp.blur(); $('calc-pad').classList.toggle('cp-int',!cpIsW()); cpPage(0); cpShow();
  document.querySelectorAll('.cp-target').forEach(x=>x.classList.remove('cp-target')); inp.classList.add('cp-target');
  $('calc-pad').classList.add('open'); document.body.classList.add('calc-open');
  setTimeout(()=>{ const r=inp.getBoundingClientRect(), padTop=innerHeight-$('calc-pad').offsetHeight; if(r.bottom>padTop-10) (inp.closest('#ex-detail-overlay')||document.scrollingElement).scrollBy({top:r.bottom-padTop+40,behavior:'smooth'}); },60);
}
function cpCommit(){
  if(!cpIn) return; const v=cpEval(cpExpr);
  const val=cpExpr===''?'':(v!=null?String(v):cpIn.value);
  if(cpIn.value!==val){ cpIn.value=val; cpIn.dispatchEvent(new Event('input',{bubbles:true})); cpIn.dispatchEvent(new Event('change',{bubbles:true})); autoSave(); }
}
function cpLive(){ if(cpIn&&cpExpr===''&&cpIn.value!==''){ cpIn.value=''; cpIn.dispatchEvent(new Event('input',{bubbles:true})); return; }
  if(cpIn&&!/[÷×−+(]$/.test(cpExpr)){ const v=cpEval(cpExpr); if(v!=null&&!/[÷×−+()]/.test(cpExpr.replace(/^-/,''))){ cpIn.value=String(v); cpIn.dispatchEvent(new Event('input',{bubbles:true})); } } }
function cpClose(save){ if(save){ cpCommit(); if(cpIn) cpIn.dispatchEvent(new Event('change',{bubbles:true})); } if(cpIn) cpIn.classList.remove('cp-target'); cpIn=null; $('calc-pad').classList.remove('open'); document.body.classList.remove('calc-open'); }
document.addEventListener('pointerdown',e=>{
  const inp=e.target.closest(CP_SEL);
  if(inp){ e.preventDefault(); if(cpIn&&cpIn!==inp) cpCommit(); cpOpen(inp); return; }
  if(cpIn&&!e.target.closest('#calc-pad')) cpClose(true);
},true);
document.addEventListener('focusin',e=>{ const inp=e.target.closest&&e.target.closest(CP_SEL); if(inp&&inp!==cpIn){ cpOpen(inp); } });

// plate calculator state — plates are pairs (one each side); bar weight is kept in its own unit
const PL_KEY='tlpro_plate';
let pl={bar:0, bu:'kg', bw:20, collar:false, plates:[]};
try{ const o=JSON.parse(localStorage.getItem(PL_KEY)||'{}'); if(o.barIdx!=null) pl.bar=o.barIdx; if(o.collar) pl.collar=true; }catch(e){}
const r2=x=>Math.round(x*100)/100, toU=(w,from,to)=>from===to?w:(to==='kg'?w/KG2LB:w*KG2LB);
function plTotal(u){ let t=toU(pl.bw,pl.bu,u)+(pl.collar?toU(5,'kg',u):0); pl.plates.forEach(p=>t+=2*toU(p.w,p.u,u)); return t; }
function plFmt(v,u){ return u==='kg'?String(r2(v)):String(Math.round(v*10)/10); }
function plSave(){ try{ localStorage.setItem(PL_KEY,JSON.stringify({barIdx:pl.bar,collar:pl.collar})); }catch(e){} }
function plSetBar(i){ pl.bar=i; pl.bu=displayUnit; pl.bw=BARS[i][displayUnit==='kg'?1:2]; plSave(); }
function plOpen(){
  // start from the field's unit; if the field already has a weight, show how to load it
  plSetBar(pl.bar); pl.plates=[]; $('pl-collar').checked=pl.collar;
  const cur=cpEval(cpExpr); let rest=cur!=null?(cur-plTotal(displayUnit))/2:0;
  const set=displayUnit==='kg'?PL_KG:PL_LB.slice(1); // greedy fill (skip 100 lb plates by default)
  if(rest>0) for(const w of set){ while(rest>=w-1e-6&&pl.plates.length<16){ pl.plates.push({w,u:displayUnit}); rest-=w; } }
  plRender(false);
}
function plRender(write=true){
  $('pl-bars').innerHTML=BARS.map((b,i)=>`<button class="pl-chip${i===pl.bar?' on':''}" data-bar="${i}">${b[0]} <b>${displayUnit==='kg'?b[1]+'kg':b[2]+'lb'}</b></button>`).join('');
  $('pl-bw').textContent=plFmt(pl.bw,pl.bu)+' '+pl.bu;
  $('pl-viz').innerHTML=pl.plates.length?pl.plates.map((p,i)=>`<span class="pl-v${p.u==='lb'?' lb':''}" data-i="${i}" style="--pc:${p.u==='kg'?PL_COL[p.w]:'#555'};--h:${Math.round(18+Math.min(26,(p.u==='kg'?p.w:p.w/KG2LB)))}px">${p.w}</span>`).join(''):'<span class="pl-empty">플레이트를 눌러서 끼우세요 (한 쪽 기준)</span>';
  const t=plTotal(displayUnit), alt=displayUnit==='kg'?'lb':'kg';
  $('cp-res').textContent='≈ '+plFmt(plTotal(alt),alt)+' '+alt;
  if(write){ cpExpr=plFmt(t,displayUnit); $('cp-expr').textContent=cpExpr; cpLive(); }
}
$('cp-plate').addEventListener('click',e=>{
  const b=e.target.closest('button,.pl-v,input'); if(!b) return; e.stopPropagation();
  if(b.id==='pl-collar'){ pl.collar=b.checked; plSave(); }
  else if(b.dataset.bar!=null){ plSetBar(+b.dataset.bar); }
  else if(b.dataset.bw){ const st=pl.bu==='kg'?2.5:5; pl.bw=Math.max(0,r2(pl.bw+st*(+b.dataset.bw))); }
  else if(b.dataset.pw){ if(pl.plates.length>=20) return; pl.plates.push({w:+b.dataset.pw,u:b.dataset.pu}); if(navigator.vibrate) navigator.vibrate(8); }
  else if(b.classList.contains('pl-v')){ pl.plates.splice(+b.dataset.i,1); }
  else if(b.id==='pl-undo'){ pl.plates.pop(); }
  else if(b.id==='pl-clr'){ pl.plates=[]; }
  else return;
  plRender();
});
// swipe between the two pages
(()=>{ let sx=null, sy=0; const el=$('cp-pages');
  el.addEventListener('touchstart',e=>{ if(!cpIsW()) return; sx=e.touches[0].clientX; sy=e.touches[0].clientY; },{passive:true});
  el.addEventListener('touchend',e=>{ if(sx==null) return; const dx=e.changedTouches[0].clientX-sx, dy=e.changedTouches[0].clientY-sy; sx=null;
    if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.3) cpPage(dx<0?1:0); },{passive:true});
})();
$('calc-pad').addEventListener('click',e=>{
  const b=e.target.closest('button'); if(!b||b.closest('#cp-plate')) return; e.stopPropagation();
  if(b.id==='cp-done'){ cpClose(true); return; }
  if(b.id==='cp-prev'){ cpExpr=cpIn.dataset.prev||''; cpLive(); cpShow(); return; }
  if(b.dataset.pg!=null){ cpPage(+b.dataset.pg); return; }
  const k=b.dataset.k;
  if(k==='unit'){ cpCommit(); const inp=cpIn, list=[...document.querySelectorAll('#det-set-tracker .set-weight-in')], idx=list.indexOf(inp);
    toggleUnit(); setTimeout(()=>{ let n=inp&&inp.isConnected?inp:null;
      if(!n&&idx>=0) n=document.querySelectorAll('#det-set-tracker .set-weight-in')[idx]; if(!n&&inp&&inp.id==='det-weight') n=$('det-weight');
      if(n){ cpIn=n; n.classList.add('cp-target'); cpExpr=n.value||''; cpShow(); if(cpPg===1) plOpen(); } else cpClose(false); },0); return; }
  else if(k==='C') cpExpr='';
  else if(k==='⌫') cpExpr=cpExpr.slice(0,-1);
  else if(k==='='){ const v=cpEval(cpExpr); if(v!=null) cpExpr=String(v); }
  else if(/[÷×−+]/.test(k)){ if(/[÷×−+]$/.test(cpExpr)) cpExpr=cpExpr.slice(0,-1); if(cpExpr||k==='−') cpExpr+=k; }
  else if(k==='.'){ const last=cpExpr.split(/[÷×−+()]/).pop(); if(!last.includes('.')) cpExpr+=(last===''?'0.':'.'); }
  else cpExpr+=k;
  cpLive(); cpShow();
});
addEventListener('popstate',()=>{ if(cpIn) cpClose(true); });

// ── Long press + drag to reorder: exercises, days, weeks, blocks ──
// Hold an item ~0.45 s (it lifts), then drag; drop between others — also into another day / week / block.
// Lifting and letting go without moving opens the item's old long-press menu.
const DRAG_KINDS=[
  {k:'ex', handle:'.ex-summary-row', item:'.ex-summary-row', box:'.day-ex-list', id:'exid'},
  {k:'day',handle:'.day-header',     item:'.day-card',       box:'.wk-days',     id:'did'},
  {k:'wk', handle:'.wk-header',      item:'.wk-card',        box:null,           id:'wid'},
  {k:'blk',handle:'.blk-header',     item:'.blk-card',       box:'#blocks-container', id:'bid'},
];
function findDay(id){ for(const b of blocks) for(const w of b.weeks) for(const d of w.days) if(d.id===id) return {b,w,d}; return null; }
function findWeek(id){ for(const b of blocks) for(const w of b.weeks) if(w.id===id) return {b,w}; return null; }
{
  let lp=null, drag=null;
  const NO=/^(INPUT|TEXTAREA|SELECT|BUTTON)$/;
  const pt=e=>e.touches?e.touches[0]:e;
  function boxesOf(kind){
    if(kind.k==='wk') return [...document.querySelectorAll('.blk-card')].map(b=>b.querySelector('.wk-card')?.parentElement||null).filter(Boolean);
    return [...document.querySelectorAll(kind.box)];
  }
  function start(e){
    if(window.__tlDrag||(e.touches&&e.touches.length>1)) return;
    if(document.body.classList.contains('pro-cam-open')||document.body.classList.contains('drawer-open')) return;
    if(!$('page-program')?.classList.contains('active')) return;
    const t=e.target; if(NO.test(t.tagName)||t.closest('button,input,select,.check-box,.wk-drag,.pb')) return;
    let kind=null, h=null;
    for(const k of DRAG_KINDS){ h=t.closest(k.handle); if(h){ kind=k; break; } }
    if(!kind) return;
    const item=h.closest(kind.item); if(!item||!item.dataset[kind.id]) return;
    const p=pt(e); lp={kind,item,h,x:p.clientX,y:p.clientY,mouse:!e.touches,timer:setTimeout(()=>lift(),450)};
  }
  function lift(){
    const {kind,item,h}=lp;
    // stop the app's own long-press timers on this element
    ['touchmove','mouseleave','mouseup'].forEach(ev=>{ try{ h.dispatchEvent(new Event(ev)); item.dispatchEvent(new Event(ev)); }catch(x){} });
    const r=item.getBoundingClientRect();
    const ghost=item.cloneNode(true); ghost.classList.add('drag-ghost');
    Object.assign(ghost.style,{position:'fixed',left:r.left+'px',top:r.top+'px',width:r.width+'px',height:Math.min(r.height,kind.k==='ex'?r.height:140)+'px',overflow:'hidden',zIndex:1500,pointerEvents:'none'});
    const ph=document.createElement('div'); ph.className='drag-ph'; ph.style.height=Math.min(r.height,kind.k==='ex'?r.height:90)+'px';
    item.parentElement.insertBefore(ph,item); item.style.display='none';
    document.body.appendChild(ghost); document.body.classList.add('dragging');
    try{ navigator.vibrate&&navigator.vibrate(18); }catch(x){}
    drag={...lp,ghost,ph,dy:lp.y-r.top,moved:false,lastY:lp.y}; lp=null; window.__tlDrag=true;
    scrollLoop();
  }
  function move(e){
    if(!e.isTrusted) return;
    if(lp){ const p=pt(e); if(Math.hypot(p.clientX-lp.x,p.clientY-lp.y)>9){ clearTimeout(lp.timer); lp=null; } return; }
    if(!drag) return;
    e.preventDefault();
    const p=pt(e); drag.lastY=p.clientY; drag.lastX=p.clientX;
    if(Math.hypot(p.clientX-drag.x,p.clientY-drag.y)>6) drag.moved=true;
    drag.ghost.style.top=(p.clientY-drag.dy)+'px';
    place(p.clientX,p.clientY);
  }
  function place(x,y){
    const {kind,ph,item}=drag;
    let best=null,bd=1e9;
    for(const box of boxesOf(kind)){
      const r=box.getBoundingClientRect(); if(r.height===0) continue;
      const d=y<r.top?r.top-y:y>r.bottom?y-r.bottom:0;
      if(d<bd){ bd=d; best=box; }
    }
    if(!best||bd>80) return;
    const kids=[...best.children].filter(c=>c.matches(kind.item)&&c!==item&&c.style.display!=='none');
    let before=null; for(const c of kids){ const r=c.getBoundingClientRect(); if(y<r.top+r.height/2){ before=c; break; } }
    if(!before&&kind.k==='ex'){ before=best.querySelector('.day-add-row'); }
    if(before){ if(ph.nextSibling!==before||ph.parentElement!==best) best.insertBefore(ph,before); }
    else if(ph.parentElement!==best||ph.nextSibling) best.appendChild(ph);
  }
  function scrollLoop(){
    if(!drag) return;
    const y=drag.lastY, H=innerHeight, top=($('nav')?.offsetHeight||54)+30;
    const v=y<top?-(top-y)/3:y>H-70?(y-(H-70))/3:0;
    if(v){ scrollBy(0,Math.max(-22,Math.min(22,v))); if(drag.lastX!=null) place(drag.lastX,y); }
    requestAnimationFrame(scrollLoop);
  }
  function end(e){
    if(e&&!e.isTrusted) return;
    if(lp){ clearTimeout(lp.timer); lp=null; return; }
    if(!drag) return;
    const d=drag; drag=null; window.__tlDrag=false;
    d.ghost.remove(); document.body.classList.remove('dragging');
    const swallow=ev=>{ ev.stopPropagation(); ev.preventDefault(); }; addEventListener('click',swallow,true); setTimeout(()=>removeEventListener('click',swallow,true),350);
    const box=d.ph.parentElement, next=[...box.children].slice([...box.children].indexOf(d.ph)+1).find(c=>c.matches(d.kind.item)&&c!==d.item);
    const nextId=next?next.dataset[d.kind.id]:null, id=d.item.dataset[d.kind.id];
    d.ph.remove(); d.item.style.display='';
    if(!d.moved){   // held but not moved: the old long-press menu
      if(d.kind.k==='ex'){ const f=findDay(d.item.closest('.day-card')?.dataset.did); const ex=f&&f.d.exercises.find(x=>x.id===id); if(ex) openExContextMenu(ex,f.d,d.item); }
      return;
    }
    pushUndo();
    const ins=(arr,obj)=>{ const i=nextId?arr.findIndex(o=>o.id===nextId):-1; i<0?arr.push(obj):arr.splice(i,0,obj); };
    if(d.kind.k==='ex'){
      const src=findDay(d.item.closest('.day-card')?.dataset.did), dst=findDay(box.closest('.day-card')?.dataset.did); if(!src||!dst) return renderProgram();
      const i=src.d.exercises.findIndex(x=>x.id===id); if(i<0) return renderProgram(); const [ex]=src.d.exercises.splice(i,1); ins(dst.d.exercises,ex);
    } else if(d.kind.k==='day'){
      const src=findDay(id), dst=findWeek(box.closest('.wk-card')?.dataset.wid); if(!src||!dst) return renderProgram();
      src.w.days.splice(src.w.days.indexOf(src.d),1); ins(dst.w.days,src.d);
    } else if(d.kind.k==='wk'){
      const src=findWeek(id), dstB=blocks.find(b=>b.id===box.closest('.blk-card')?.dataset.bid); if(!src||!dstB) return renderProgram();
      src.b.weeks.splice(src.b.weeks.indexOf(src.w),1); ins(dstB.weeks,src.w); renumberWeeks(src.b); if(dstB!==src.b) renumberWeeks(dstB);
    } else {
      const i=blocks.findIndex(b=>b.id===id); if(i<0) return renderProgram(); const [b]=blocks.splice(i,1); ins(blocks,b);
    }
    renderProgram(); autoSave(); showToast('순서 변경 ✓');
  }
  document.addEventListener('touchstart',start,{passive:true,capture:true});
  document.addEventListener('mousedown',e=>{ if(e.button===0) start(e); },true);
  document.addEventListener('touchmove',move,{passive:false,capture:true});
  document.addEventListener('mousemove',move,true);
  ['touchend','touchcancel','mouseup'].forEach(ev=>document.addEventListener(ev,end,true));
  document.addEventListener('contextmenu',e=>{ if(window.__tlDrag||lp) e.preventDefault(); },true);
}

window.TLPRO={checkPR,liftOf,openCam,closeCam,openSheet,todayDay,attachClip,findClip,scrollToToday,isOpen:()=>open};   // for testing
})();

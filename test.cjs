const vm=require('node:vm'), assert=require('node:assert/strict'), fs=require('node:fs');
const code=fs.readFileSync(require('node:path').join(__dirname,'migaku-immersion-tracker.user.js'),'utf8').replace('  function download(name, data, type){','  function download(name, data, type){globalThis.testDownload={name,data,type};return;').replace('  setInterval(tick,500);','  globalThis.testApi={titleFor,animeGroups,renderHistory,tick,toggleTracking,records,saveRecord,openDashboard,finishSession,releaseLease,clock,duration,portable,updateDashboard,goalHours,getField:$,getDownload:()=>globalThis.testDownload,get state(){return {previousKind,stateLabel,record,migakuStatus,manuallyPaused,armed,lastFinishedMs,playerScan,dashboardOpen}},diagnosticText,get counter(){return counter},get dashboardButton(){return dashboardButton},openEditor,get settings(){return settings}};');
function fixture(url='https://bettermelon.ru/watch/4',storage=new Map(),initialMigaku='active', initialTime='2026-12-29T09:00:00Z'){
 const windowListeners=new Map();
 let now=Date.parse(initialTime), ad=false, migakuMode=initialMigaku, playerMode='top';
 const loc=new URL(url);
 class DateMock extends Date {constructor(...args){super(...(args.length?args:[now]))}static now(){return now}}
 class El{
  constructor(tag='div'){this.tagName=tag.toUpperCase();this.children=[];this.style={setProperty(k,v){this[k]=v}};this.hidden=false;this.textContent='';this.className='';this.offsetWidth=110;this.offsetHeight=32;this.classList={toggle(){},contains:()=>true};this.attr={};this.isConnected=true}
  append(...x){this.children.push(...x);for(const el of x)el.parentNode=this;}
  appendChild(e){this.append(e);return e;}
  replaceChildren(...x){this.children=x;}
  addEventListener(){}
  querySelector(q){return this['q'+q] ||= new El();}
  setAttribute(k,v){this.attr[k]=v}
  getAttribute(k){return this.attr[k]??null}
  hasAttribute(k){return k in this.attr}
  getRootNode(){return {host:this.rootHost||null}}
  querySelectorAll(){return []}
  focus(){}
  getBoundingClientRect(){return{left:30,top:40,width:850,height:480}}
  contains(){return false}
  attachShadow(){const x=new El(); x.ids=new Map();x.getElementById=id=>{if(!x.ids.has(id))x.ids.set(id,new El());return x.ids.get(id)};return x;}
 }
 const media=new El('video');Object.assign(media,{paused:true,ended:false,currentTime:0,readyState:4,seeking:false,currentSrc:'blob:fixture',closest:()=>null});
 const document=new El('document');Object.assign(document,{title:loc.hostname.includes('youtube')?'Asakusa Walking Vlog - YouTube':'Frieren — Episode 4 - BetterMelon',visibilityState:'visible',documentElement:new El('html'),activeElement:new El(),fullscreenElement:null,createElement:t=>new El(t)});
 const webComponent=new El('media-player');webComponent.shadowRoot={host:webComponent,querySelectorAll:q=>q==='video'&&playerMode==='shadow'?[media]:[]};
 const inaccessible=new El('iframe');inaccessible.contentDocument=null;
 document.querySelectorAll=q=>q==='video'&&playerMode==='top'?[media]:q==='iframe'&&playerMode==='iframe'?[inaccessible]:q==='*'&&playerMode==='shadow'?[webComponent]:[];
 document.querySelector=q=>q.includes('ad-showing')?(ad?new El():null):null;
 const migakuHost=new El('div'),videoControl=new El('div'),optionsColumn=new El('div'),enabledPrompt=new El('button'),legacy=new El('span'),loader=new El('div');
 for(const el of [migakuHost,videoControl,optionsColumn,enabledPrompt,legacy,loader])el.ownerDocument=document;
 for(const el of [videoControl,optionsColumn,enabledPrompt])el.rootHost=migakuHost;
 videoControl.textContent='Generate subtitles';
 enabledPrompt.textContent='Enable Migaku';enabledPrompt.attr['aria-label']='Enable Migaku';
 migakuHost.shadowRoot={querySelectorAll:q=>q.startsWith('button')?(migakuMode==='disabled'?[enabledPrompt]:[]):q.startsWith('.ToolbarVideoOptions')?(migakuMode==='options'?[optionsColumn]:[]):q==='.Toolbar__control__item'?(['active','hidden','disabled'].includes(migakuMode)?[videoControl]:[]):[]};
 document.getElementById=id=>{
   migakuHost.hidden=migakuMode==='hidden';
   if(id==='MigakuShadowDom')return ['missing','legacy','legacy-off','legacy-loading'].includes(migakuMode)?null:migakuHost;
   if(id==='migaku-toolbar-lsp-selected'&&migakuMode.startsWith('legacy')){legacy.attr['data-lang']=migakuMode==='legacy-off'?'disabled':'ja';return legacy;}
   if(id==='migaku-toolbar-loading'&&migakuMode==='legacy-loading')return loader;
   return null;
 };

 const sandbox={document,location:loc,URL,URLSearchParams,Date:DateMock,console,innerWidth:1200,innerHeight:800,AbortController,Blob,
 GM_getValue:(k,d)=>storage.has(k)?structuredClone(storage.get(k)):d, GM_setValue:(k,v)=>storage.set(k,structuredClone(v)),GM_deleteValue:k=>storage.delete(k),GM_listValues:()=>[...storage.keys()],GM_registerMenuCommand(){},setInterval(){},setTimeout(){},addEventListener(type,fn,options){let a=windowListeners.get(type)||[];a.push({fn,options});windowListeners.set(type,a)},confirm:()=>true,crypto:require('crypto').webcrypto};
 sandbox.window=sandbox;Object.assign(sandbox,{getComputedStyle:()=>({display:'block',visibility:'visible'})});document.defaultView=sandbox;media.ownerDocument=document;
 vm.createContext(sandbox);vm.runInContext('document.defaultView=window',sandbox);vm.runInContext(code,sandbox);
 const api=sandbox.testApi;
 const dispatch=(type,inside=true,extra={})=>{
   const e={type,button:0,pointerId:1,isPrimary:true,clientX:50,clientY:60,detail:1,cancelable:true,defaultPrevented:false,stopped:false,
    composedPath:()=>inside==='dashboard'?[api.dashboardButton,document]:inside?[api.counter,document]:[media,document],preventDefault(){this.defaultPrevented=true},stopImmediatePropagation(){this.stopped=true},...extra};
   for(const l of windowListeners.get(type)||[]){if(e.stopped)break;l.fn(e)}
   return e;
 };
 return {api,document,media,storage,loc,dispatch,windowListeners,setAd:v=>ad=v,setMigaku:v=>migakuMode=v,setPlayer:v=>playerMode=v,advance:(ms)=>{for(let i=0;i<ms;i+=500){now+=500;if(!media.paused&&!media.ended&&!media.seeking&&media.readyState>=2)media.currentTime+=0.5;api.tick()}},now:()=>now};
}
const f=fixture();const {api,media,document,storage}=f;
assert.equal(api.state.record,null);
media.paused=false;api.tick();f.advance(1200000);
media.paused=true;api.tick();
// Simulate actual lookup interactions by manually resuming whenever the inactivity guard triggers.
for(let i=0;i<4;i++){f.advance(300000); if(i!==3){f.advance(500);api.toggleTracking();}}
api.saveRecord(true);
let records=api.records();
assert.equal(records.length,1);
assert.equal(records[0].playback_ms,1200000);
assert.ok(Math.abs(records[0].study_ms-1200000)<=2000,records[0].study_ms);
assert.ok(Math.abs(records[0].playback_ms+records[0].study_ms-2400000)<=2000);
console.log('PASS: 20-minute video + 20-minute study yields ~40 minutes total');
f.advance(1000);assert.match(api.state.stateLabel,/Idle/);
const idle=api.state.record.study_ms;f.advance(5000);assert.equal(api.state.record.study_ms,idle);
api.toggleTracking();f.advance(5000);assert.equal(api.state.record.study_ms,idle+5000);
api.toggleTracking();const paused=api.state.record.study_ms;f.advance(5000);assert.equal(api.state.record.study_ms,paused);
api.toggleTracking();f.advance(5000);assert.equal(api.state.record.study_ms,paused+5000);
console.log('PASS: inactivity guard and click-to-pause/resume');
media.paused=false;api.tick();f.advance(5000);
document.visibilityState='hidden';api.tick();const before=api.state.record.playback_ms;f.advance(5000);assert.equal(api.state.record.playback_ms,before);
document.visibilityState='visible';api.tick();f.advance(5000);assert.equal(api.state.record.playback_ms,before+5000);
console.log('PASS: hidden-tab exclusion and return to playback');
media.readyState=1;api.tick();const buffered=api.state.record.playback_ms;f.advance(5000);assert.equal(api.state.record.playback_ms,buffered);
media.readyState=4;f.advance(5000);assert.ok(api.state.record.playback_ms>buffered);
console.log('PASS: stalled/buffering video does not count');
media.ended=true;media.paused=true;api.tick();assert.equal(api.state.record,null);assert.ok(api.state.lastFinishedMs>0);
media.ended=false;media.paused=false;api.tick();f.advance(5000);assert.equal(api.records().length,2);
f.loc.pathname='/watch/5';document.title='Frieren — Episode 5 - BetterMelon';api.tick();f.advance(5000);assert.equal(api.records().length,3);
api.saveRecord(true);
let persistent=fixture('https://bettermelon.ru/watch/5',storage);assert.equal(persistent.api.records().length,3);
console.log('PASS: video end, replay, navigation and persisted records');
const y=fixture('https://www.youtube.com/watch?v=test',new Map(),'missing');y.media.paused=false;y.api.tick();y.advance(5000);assert.equal(y.api.state.record,null);
y.api.toggleTracking();y.advance(5000);assert.equal(y.api.state.record,null);
y.setMigaku('active');y.api.tick();y.advance(10000);assert.equal(y.api.state.record.playback_ms,10000);
y.setAd(true);y.api.tick();y.advance(5000);assert.equal(y.api.state.record.playback_ms,10000);
console.log('PASS: YouTube Migaku-only auto start, no click bypass, ad exclusion');
const o=fixture('https://bettermelon.ru/watch/4');o.storage.set('p1400.lease.v1',{tab:'another',until:o.now()+10000});o.media.paused=false;o.api.tick();o.advance(5000);assert.equal(o.api.state.record,null);assert.match(o.api.state.stateLabel,/another tab/);o.advance(10000);assert.ok(o.api.state.record.playback_ms>0);
console.log('PASS: best-effort cross-tab lease');
const e=api.portable(api.records()[0]);assert.equal(e.total_seconds,e.playback_seconds+e.study_seconds);
assert.equal(api.clock(2400000),'00:40:00');
assert.equal(api.duration(2400000),'40m 00s');
console.log('PASS: exported fields and timing format');

// Fail-closed detection and state transitions.
const g=fixture('https://bettermelon.ru/watch/7',new Map([['p1400.settings.v1',{youtubeAuto:true}]]),'missing');
g.media.paused=false;g.api.tick();g.advance(5000);
assert.equal(g.api.state.record,null);assert.match(g.api.state.stateLabel,/Migaku inactive/);
for(const mode of ['host-only','hidden','disabled','legacy-off','legacy-loading']){
 g.setMigaku(mode);g.api.tick();g.api.toggleTracking();g.advance(5000);
 assert.equal(g.api.state.record,null,mode);assert.equal(g.api.state.migakuStatus.active,false,mode);
}
console.log('PASS: missing, host-only, hidden, explicitly disabled and loading Migaku fail closed; old setting cannot bypass');
g.setMigaku('active');g.api.tick();g.advance(10000);
assert.equal(g.api.state.record.playback_ms,10000);
g.setMigaku('host-only');g.advance(5000);
assert.equal(g.api.state.record.playback_ms,10000);
g.api.toggleTracking();g.advance(5000);assert.equal(g.api.state.record.playback_ms,10000);
g.setMigaku('active');g.api.tick();g.advance(5000);assert.equal(g.api.state.record.playback_ms,15000);
g.media.paused=true;g.api.tick();g.advance(5000);assert.equal(g.api.state.record.study_ms,5000);
g.setMigaku('missing');g.advance(5000);assert.equal(g.api.state.record.study_ms,5000);
g.setMigaku('active');g.api.tick();g.advance(5000);assert.equal(g.api.state.record.study_ms,10000);
g.api.toggleTracking();g.setMigaku('missing');g.advance(1000);g.setMigaku('active');g.api.tick();g.advance(5000);assert.equal(g.api.state.record.study_ms,10000);
g.api.toggleTracking();g.advance(5000);assert.equal(g.api.state.record.study_ms,15000);
console.log('PASS: disable pauses both playback and study; re-enable resumes unless manually paused');
for(const mode of ['legacy','options']){
 const x=fixture('https://bettermelon.ru/watch/8',new Map(),mode);x.media.paused=false;x.api.tick();x.advance(5000);
 assert.equal(x.api.state.record.playback_ms,5000,mode);
}
console.log('PASS: known modern options and enabled legacy toolbar markers');

const bm=fixture('https://bettermelon.ru/watch/133965/1?t=878#mgk=.youtube.com/watch/');
bm.document.defaultView={getComputedStyle:()=>({display:'block',visibility:'visible',opacity:'1'}),frameElement:null};
bm.media.paused=false;bm.api.tick();bm.advance(7000);
assert.equal(bm.api.state.record.playback_ms,7000);
assert.equal(bm.api.counter.hidden,false);
assert.ok(bm.api.state.playerScan.videos>0);
console.log('PASS: exact BetterMelon URL and distinct WindowProxy wrapper');
const no=fixture('https://bettermelon.ru/watch/133965/1?t=878#mgk=.youtube.com/watch/');
no.setPlayer('none');no.api.tick();no.advance(5000);
assert.equal(no.api.state.record,null);assert.equal(no.api.counter.hidden,false);assert.match(no.api.counter.title,/Player: not found/);
assert.equal(no.api.counter.querySelector('.migaku-lock').textContent,'No video');
no.setPlayer('iframe');no.advance(2000);assert.equal(no.api.state.playerScan.inaccessibleFrames,1);assert.equal(no.api.state.record,null);
no.setPlayer('shadow');no.media.paused=false;no.advance(2000);no.advance(5000);
assert.ok(no.api.state.record.playback_ms>0);assert.equal(no.api.state.playerScan.shadowRoots,1);
assert.equal(no.api.counter.querySelector('.migaku-lock').hidden,true);
no.setMigaku('missing');const beforeMigakuOff=no.api.state.record.playback_ms;no.advance(5000);
assert.equal(no.api.state.record.playback_ms,beforeMigakuOff);
console.log('PASS: fallback shows no video, inaccessible frame reported, shadow-root playback detected; Migaku gate preserved');

// Simulate a player's capture handler after our window gate; the handler would
// receive (and act on) any input events that were not consumed.
const c=fixture('https://bettermelon.ru/watch/133965/1?t=878#mgk=.youtube.com/watch/');
c.media.paused=false;c.api.tick();c.advance(5000);c.media.paused=true;c.api.tick();c.advance(1000);
assert.equal(c.api.state.previousKind,'study');
const gesture=()=>{
 for(const type of ['pointerdown','mousedown','pointerup','mouseup','click']){
   const e=c.dispatch(type,true);
   assert.equal(e.stopped,true,type+' leaked through the window gate');
   assert.equal(e.defaultPrevented,true,type+' default was not suppressed');
 }
};
gesture();assert.equal(c.api.state.manuallyPaused,true);assert.equal(c.media.paused,true);
const stoppedAt=c.api.state.record.study_ms;c.advance(3000);assert.equal(c.api.state.record.study_ms,stoppedAt);
gesture();assert.equal(c.api.state.manuallyPaused,false);assert.equal(c.media.paused,true);
c.advance(3000);assert.equal(c.api.state.record.study_ms,stoppedAt+3000);
console.log('PASS: complete counter click sequence consumed; video remains paused; timer toggles exactly once');
// Normal video click should be untouched, even immediately after counter use.
for(const type of ['pointerdown','mousedown','pointerup','mouseup','click']){
 assert.equal(c.dispatch(type,false).stopped,false,type+' outside counter unexpectedly stopped');
}
console.log('PASS: ordinary video interactions unaffected');
// Drag across the player and release outside the original location.
c.dispatch('pointerdown',true);
const move=c.dispatch('pointermove',false,{clientX:100,clientY:92});
assert.equal(move.stopped,true);
const up=c.dispatch('pointerup',false,{clientX:100,clientY:92});
assert.equal(up.stopped,true);
assert.equal(c.dispatch('click',false,{clientX:100,clientY:92}).stopped,true);
assert.equal(c.api.state.manuallyPaused,false,'drag incorrectly toggled timer');
assert.ok(c.storage.has('p1400.position.v1'),'drag position not saved');
console.log('PASS: drag captured even outside overlay; release click consumed; no timer toggle');
const keyboard=c.dispatch('keydown',true,{key:' ',repeat:false});
assert.equal(keyboard.stopped,true);assert.equal(c.api.state.manuallyPaused,true);
assert.equal(c.dispatch('keyup',true,{key:' '}).stopped,true);
assert.equal(c.dispatch('keydown',true,{key:'Tab'}).stopped,false);
console.log('PASS: keyboard timer activation, normal Tab navigation');
const context=c.dispatch('contextmenu',true,{button:2});
assert.equal(context.stopped,true);assert.equal(c.api.state.dashboardOpen,true);
console.log('PASS: right-click dashboard still works');

// Configurable target regression: settings and entries use legacy storage keys.
const existing={
 id:'prior-session',
 title:'Recorded immersion',
 source:'BetterMelon',
 url:'https://bettermelon.ru/watch/10',
 day:'2026-12-28',
 started_at:'2026-12-28T09:00:00.000Z',
 ended_at:'2026-12-28T10:00:00.000Z',
 playback_ms:125*3600000,
 study_ms:0
};
const migrationStore=new Map([['p1400.settings.v1',{studyIdleMinutes:5}],['p1400.entry.prior-session',existing]]);
const goal=fixture('https://bettermelon.ru/watch/10',migrationStore);
goal.api.openDashboard();
assert.equal(goal.api.goalHours(),1400);assert.equal(goal.api.getField('remaining').textContent,'1,275h 00m 00s');
assert.equal(goal.api.getField('goal-display').textContent,'Goal: 1,400h');
function saveHours(value){goal.api.getField('goal-hours').value=value;goal.api.getField('save-goal').onclick();}
saveHours('200');assert.equal(goal.api.goalHours(),200);
assert.equal(goal.api.getField('remaining').textContent,'75h 00m 00s');
assert.equal(goal.api.getField('percent').textContent,'62.50%');
assert.equal(goal.api.getField('milestone').textContent,'130h');
saveHours('100');assert.equal(goal.api.getField('remaining').textContent,'0h 00m 00s');
assert.equal(goal.api.getField('percent').textContent,'100.00%');
assert.equal(goal.api.getField('projection').textContent,'Goal reached');
assert.equal(goal.api.getField('milestone').textContent,'Complete');
saveHours('500');assert.equal(goal.api.getField('remaining').textContent,'375h 00m 00s');
assert.equal(goal.api.getField('percent').textContent,'25.00%');
assert.equal(goal.api.getField('milestone').textContent,'150h');
for(const invalid of ['0','-10','abc','1.5','100001','']){saveHours(invalid);assert.equal(goal.api.goalHours(),500);}
assert.equal(goal.api.records()[0].playback_ms,existing.playback_ms);
assert.equal(migrationStore.get('p1400.settings.v1').goalHours,500);
const reloaded=fixture('https://bettermelon.ru/watch/10',migrationStore);reloaded.api.openDashboard();
assert.equal(reloaded.api.goalHours(),500);assert.equal(reloaded.api.getField('remaining').textContent,'375h 00m 00s');
goal.api.getField('json').onclick();const exported=goal.api.getDownload();
assert.match(exported.name,/^immersion-tracker-/);
assert.equal(JSON.parse(exported.data).goal_hours,500);
assert.equal(JSON.parse(exported.data).entries[0].id,'prior-session');
assert.equal(JSON.parse(exported.data).schema_version,1);
console.log('PASS: default goal, editable goal, smaller/larger goal, completion, invalid inputs, preserved entries, persisted target and JSON export');

// Non-watch pages cannot track a BetterMelon trailer or preview.
const preview=fixture('https://bettermelon.ru/');
preview.media.paused=false;preview.api.tick();preview.advance(6000);
assert.equal(preview.api.state.record,null);
assert.equal(preview.api.counter.hidden,true);
preview.loc.pathname='/watch/9';preview.api.tick();preview.advance(6000);
assert.equal(preview.api.state.record.playback_ms,6000);
console.log('PASS: BetterMelon tracking is limited to watch pages');

// Independent dashboard button must not pause or unpause the video.
const dash=fixture();dash.media.paused=false;dash.api.tick();dash.advance(3000);
for (const type of ['pointerdown','mousedown','pointerup','mouseup','click']){
 const event=dash.dispatch(type,'dashboard');
 assert.equal(event.stopped,true,type);
}
assert.equal(dash.api.state.dashboardOpen,true);
assert.equal(dash.api.state.manuallyPaused,false);
assert.equal(dash.media.paused,false);
console.log('PASS: dedicated dashboard button uses the isolated event gate');

// A checkpoint edited by another tab must not be overwritten when playback continues.
for (const mode of ['edited','deleted']){
 const conflict=fixture();conflict.media.paused=false;conflict.api.tick();conflict.advance(6000);
 conflict.api.saveRecord(true);
 const id=conflict.api.state.record.id, key='p1400.entry.'+id;
 if(mode==='edited') conflict.storage.set(key,{...conflict.storage.get(key),title:'Edited elsewhere',playback_ms:12000});
 else conflict.storage.delete(key);
 conflict.advance(6000);conflict.api.saveRecord(true);
 assert.equal(conflict.api.state.record,null);
 assert.match(conflict.api.state.stateLabel,/changed in another tab/);
 if(mode==='edited') assert.equal(conflict.storage.get(key).title,'Edited elsewhere');
 else assert.equal(conflict.storage.has(key),false);
 conflict.api.toggleTracking();conflict.advance(2000);
 assert.notEqual(conflict.api.state.record.id,id);
}
console.log('PASS: remote edits and deletions are preserved; explicit resume starts a new session');

// Midnight starts a new local-date session rather than attributing all time to yesterday.
const midnight=fixture('https://bettermelon.ru/watch/11',new Map(),'active','2026-12-29T23:59:58Z');
midnight.media.paused=false;midnight.api.tick();midnight.advance(5000);midnight.api.saveRecord(true);
const dates=midnight.api.records().map(r=>r.day);
assert.equal(dates.length,2);
assert.ok(dates.includes('2026-12-29')&&dates.includes('2026-12-30'));
assert.equal(midnight.api.records().reduce((s,r)=>s+r.playback_ms+r.study_ms,0),5000);
console.log('PASS: midnight creates separate dates with preserved elapsed time');

 
// BetterMelon metadata and grouped session history, using synthetic page nodes.
{
  const f = fixture('https://bettermelon.ru/watch/123/1');
  const { api, document, storage } = f;
  document.title = 'bettermelon';
  const base = document.querySelectorAll;
  let card = true, tooltip = true, tooltipTitle = 'Example Anime - Episode 1';
  document.querySelectorAll = q => {
    if (q === '[data-slot="card-header"] [data-slot="card-title"]') return card ? [{
      querySelector: () => ({ getAttribute: () => 'Example Anime' }),
      childNodes: [{ nodeType: 3, textContent: '1. Pilot' }, { nodeType: 1, textContent: 'Example Anime' }]
    }] : [];
    if (q === '[data-media-player] .vds-slider-chapter-title') return tooltip ? [{ textContent: tooltipTitle }] : [];
    return base(q);
  };
  assert.equal(api.titleFor(), 'Example Anime - Episode 1');
  tooltip = false;
  assert.equal(api.titleFor(), 'Example Anime - Episode 1');
  card = false; tooltip = true;
  assert.equal(api.titleFor(), 'Example Anime - Episode 1');
  tooltipTitle = 'Pilot';
  assert.equal(api.titleFor(), 'bettermelon');
  const entry = (id, title, source, url, ms) => ({
    id, title, source, url, day: '2026-12-29', started_at: '2026-12-29T18:00:00Z',
    ended_at: '2026-12-29T18:05:00Z', playback_ms: ms, study_ms: 0
  });
  const entries = [
    entry('anime-a', 'Example Anime - Episode 1', 'BetterMelon', 'https://bettermelon.ru/watch/123/1', 60000),
    entry('anime-b', 'Example Anime - Episode 2', 'BetterMelon', 'https://bettermelon.ru/watch/123/2', 90000),
    entry('anime-c', 'bettermelon', 'BetterMelon', 'https://bettermelon.ru/watch/123/3', 30000),
    entry('anime-d', 'Other Anime - Episode 1', 'BetterMelon', 'https://bettermelon.ru/watch/456/1', 120000),
    entry('anime-e', 'bettermelon', 'BetterMelon', 'https://bettermelon.ru/watch/789/1', 20000),
    entry('anime-f', 'Japanese vlog', 'YouTube', 'https://www.youtube.com/watch?v=test', 60000)
  ];
  const normalize = x => JSON.parse(JSON.stringify(x));
  const groups = api.animeGroups(entries);
  assert.deepEqual(normalize(groups.map(x => x.label)), ['Example Anime', 'Other Anime', 'Unidentified anime (789)', 'YouTube']);
  assert.deepEqual(normalize(groups[0].entries.map(x => x.displayTitle)), ['Episode 1', 'Episode 2', 'Episode 3']);
  for (const e of entries) storage.set('p1400.entry.' + e.id, e);
  api.renderHistory(entries);
  const history = api.getField('history');
  assert.equal(history.children.length, 4);
  const group = history.children[0], header = group.children[0], body = group.children[1];
  assert.equal(header.children[0].children[0].textContent, 'Example Anime');
  assert.equal(header.children[0].children[1].textContent, '3m 00s');
  assert.equal(body.children.length, 3);
  assert.equal(group.open, true);
  assert.equal(history.children[1].open, false);
  history.children[1].open = true; history.children[1].ontoggle();
  assert.equal(history.children[1].children[1].children.length, 1);
  api.renderHistory(entries);
  assert.equal(history.children[1].open, true);
  api.getField('history-mode').value = 'date';
  api.getField('history-mode').onchange();
  assert.equal(history.children.filter(x => x.className === 'entry').length, 6);
  assert.equal(entries[2].title, 'bettermelon');
  assert.equal(storage.get('p1400.entry.anime-c').title, 'bettermelon');
  console.log('PASS: BetterMelon title fallbacks, anime grouping, legacy matching, totals, expansion, date view and unchanged stored entries');
}

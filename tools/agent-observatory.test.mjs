import test from 'node:test';
import assert from 'node:assert/strict';
import {createObservatory} from '../src/js/agent-observatory.js';
import {bureauLocations} from '../src/js/agent-observatory-data.js';
import {Store,createEmptyProject,migrateProject} from '../src/js/model.js';
import {createGame} from '../src/js/rpg-model.js';

const url='https://example.org/lift';
const photo=url+'.jpg';
const pixel='data:image/jpeg;base64,QUJDRA==';
const capture={ok:true,url,title:'Lift archive',text:'Freight elevator, open doors',author:'Museum',screenshot:pixel,capturedAt:'2026-11-29T12:00:00Z',access:'public',images:[{url:photo,alt:'Open lift door'}],links:[]};
function harness({open=async()=>capture,chat,project=null,store=new Store(),now,readPhoto=async address=>({ok:address===photo,url:address,sourceUrl:url,dataUrl:pixel})}={}) {
  store.setProject(project||createEmptyProject({rpgGame:createGame()}));
  const calls=[],opens=[];
  let aborted=0;
  const ai={abort(){aborted++;},async chat(req){
    calls.push(req);
    if(chat)return chat(req,calls.length);
    return {ok:true,content:req.body.messages[0].content.startsWith('Analyze')?'Yellow cargo doors':JSON.stringify({decision:'accepted',reason:'Doors are visible in original photo'}),usage:{input_tokens:30,output_tokens:11}};
  }};
  const browser={async open(address){opens.push(address);return open(address);},photo:readPhoto,close(){}};
  const core=createObservatory({store,ai,browser,now,getSettings:()=>({ai:{preset:'custom',baseUrl:'http://localhost:9891/v1',model:'base',apiKey:'SECRET_MUST_NOT_PERSIST'}})});
  return {core,store,opens,calls,aborted:()=>aborted};
}
async function until(predicate) {
  for(let i=0;i<100;i++){if(predicate())return;await new Promise(resolve=>setTimeout(resolve,2));}
  assert.fail('Condition timed out');
}

test('three role models receive the original pixels; board, evidence, map notes and measured counters survive re-opening',async()=>{
  const {core,store,calls}=harness();
  core.configure({twoReviewers:true,maxCalls:3,models:{collector:'vision-a',reviewer:'vision-b',verifier:'vision-c'}});
  const id=core.enqueue({url,task:'Study the freight lift'});
  await core.start();
  assert.deepEqual(calls.map(c=>c.body.model),['vision-a','vision-b','vision-c']);
  for(const c of calls)assert.equal(c.body.messages.at(-1).content[1].image_url.url,pixel);
  const snap=core.snapshot();
  assert.equal(snap.board.length,1);assert.equal(snap.jobs[0].sourceUrl,url);
  assert.deepEqual(snap.agents.map(a=>a.tokens),[41,41,41]);
  assert.deepEqual(snap.agents.map(a=>a.photos),[1,1,1]);
  core.annotate(id,{mapId:'map_1',x:.2,y:.5,text:'Door handle'});
  core.postMessage(id,'Keep the grate');
  const json=JSON.stringify(store.project);assert.ok(!json.includes('SECRET_MUST_NOT_PERSIST'));
  const other=harness({project:migrateProject(JSON.parse(json)).project});
  const saved=other.core.snapshot();assert.equal(saved.board[0].annotations[0].mapId,'map_1');
  assert.equal(saved.board[0].imageData,pixel);assert.equal(saved.jobs[0].log.at(-1).message,'Keep the grate');
  assert.equal(other.calls.length,0);
  core.remove(id);assert.equal(core.snapshot().agents[0].calls,1);
});
test('a story location can own a photo annotation in a project without an RPG mockup',async()=>{
  const {core,store}=harness({project:createEmptyProject({locations:[{id:'l_lift',name:'Freight elevator'}]})});
  const id=core.enqueue({url,task:'Study the lift'});
  await core.start();
  assert.deepEqual(bureauLocations(store.project),[{id:'story:l_lift',name:'Freight elevator',kind:'story'}]);
  assert.throws(()=>core.annotate(id,{mapId:'story:l_gone',x:.1,y:.7,text:'Door'}));
  core.annotate(id,{mapId:'story:l_lift',x:.1,y:.7,text:'Door'});
  const reopened=harness({project:migrateProject(JSON.parse(JSON.stringify(store.project))).project});
  assert.equal(reopened.core.snapshot().board[0].annotations[0].mapId,'story:l_lift');
});
test('manual source and photo selections must come from observed results; search follows real href',async()=>{
  const {core,opens}=harness({open:async address=>address===url?capture:{...capture,url:address,images:[],links:[{title:'Museum lift',url:'https://duckduckgo.com/l/?uddg='+encodeURIComponent(url)}]}});
  core.enqueue({task:'Cargo lift',manual:true});const done=core.start();
  await until(()=>core.snapshot().jobs[0].stage==='searchSelect');
  assert.throws(()=>core.chooseSource('https://invented.example'));
  core.chooseSource(url);
  await until(()=>core.snapshot().jobs[0].stage==='select');
  assert.throws(()=>core.chooseImage('https://elsewhere.test/image.jpg'));
  core.chooseImage(photo);await done;
  assert.ok(opens[0].startsWith('https://lite.duckduckgo.com/lite/?q='));
  assert.equal(opens[1],url);assert.equal(core.snapshot().board.length,1);
});
test('site failure and login never start a paid call; text-only provider rejection is not a visual analysis',async()=>{
  for(const bad of [{ok:false,error:'Site unavailable'},{...capture,access:'login'}]){
    const {core,calls}=harness({open:async()=>bad});core.enqueue({url,task:'Check'});await core.start();
    assert.equal(core.snapshot().jobs[0].status,'failed');assert.equal(calls.length,0);
  }
  const {core}=harness({chat:()=>({ok:false,error:'image input not supported'})});
  core.enqueue({url,task:'Check'});await core.start();
  assert.equal(core.snapshot().board.length,0);assert.equal(core.snapshot().jobs[0].analysis,'');
  assert.equal(core.snapshot().agents[0].failures,1);assert.equal(core.snapshot().agents[0].tokens,null);
});
test('Russian subject uses the fallback Commons file search after HTTP 403, ignoring internal menus',async()=>{
  const file='https://commons.wikimedia.org/wiki/File:Elevator_doors.jpg';
  const {core,opens}=harness({open:async address=>{
    if(address.includes('duckduckgo.com'))throw Error('HTTP 403');
    if(address===file)return {...capture,url:file};
    return {...capture,url:address,links:[
      {url:'https://commons.wikimedia.org/wiki/Special:UserLogin',title:'Грузовой лифт'},
      {url:'https://commons.wikimedia.org/wiki/Category:Elevators',title:'Грузовой лифт'},
      {url:file,title:'Двери грузового лифта'}]};
  },readPhoto:async address=>({ok:address===photo,url:address,sourceUrl:file,dataUrl:pixel})});
  core.enqueue({task:'Найди фото грузового лифта для локации ангара, обрати внимание на двери'});
  await core.start();
  assert.equal(new URL(opens[0]).searchParams.get('q'),'грузового лифта');
  assert.equal(new URL(opens[1]).searchParams.get('search'),'грузового лифта');
  assert.equal(core.snapshot().board[0].sourceUrl,file);
  assert.equal(opens.length,3);
});
test('text-only forum evidence is explicitly labelled and retained separately from photo work',async()=>{
  const {core,calls}=harness({open:async()=>({...capture,images:[]})});
  core.enqueue({url,task:'Review forum account'});await core.start();
  assert.equal(core.snapshot().board[0].evidenceType,'text');assert.equal(core.snapshot().board[0].imageData,'');
  for(const c of calls)assert.equal(typeof c.body.messages.at(-1).content,'string');
  assert.equal(core.snapshot().agents[0].photos,0);
});
test('budget checkpoints the job and resumes review without charging for an already completed analysis',async()=>{
  const {core,calls}=harness();core.configure({maxCalls:1});const id=core.enqueue({url,task:'Test'});
  await core.start();assert.equal(calls.length,1);assert.equal(core.snapshot().jobs[0].status,'stopped');
  core.retry(id);await core.start();assert.equal(calls.length,2);assert.equal(core.snapshot().jobs[0].decision,'accepted');
});
test('stop during a real pending call ignores its late result and restores stopped state without auto-start',async()=>{
  let release;
  const {core,store,calls,aborted}=harness({chat:()=>new Promise(resolve=>{release=resolve;})});
  core.enqueue({url,task:'Test'});const done=core.start();await until(()=>calls.length===1);
  core.stop();assert.equal(aborted(),1);release({ok:true,content:'Late reply'});await done;
  assert.equal(core.snapshot().jobs[0].status,'stopped');assert.equal(core.snapshot().jobs[0].analysis,'');
  const opened=harness({project:migrateProject(JSON.parse(JSON.stringify(store.project))).project});
  assert.equal(opened.core.snapshot().jobs[0].status,'stopped');assert.equal(opened.calls.length,0);
});
test('switching project cancels in-flight work and isolates a late result',async()=>{
  let release;
  const {core,store,calls}=harness({chat:()=>new Promise(resolve=>{release=resolve;})});
  core.enqueue({url,task:'Private A'});const done=core.start();await until(()=>calls.length===1);
  const old=migrateProject(JSON.parse(JSON.stringify(store.project))).project;
  assert.equal(old.referenceBureau.jobs[0].status,'stopped');
  store.setProject(createEmptyProject());release({ok:true,content:'Old result'});await done;
  assert.equal(core.snapshot().jobs.length,0);assert.equal(store.project.referenceBureau,null);
});
test('a view disposed by an earlier store subscriber cannot mark a same-ID card in the next project',async()=>{
  const store=new Store();
  let previous,release;
  store.subscribe(event=>{if(event.type==='project')previous?.dispose();});
  const {core,calls}=harness({store,chat:()=>new Promise(resolve=>{release=resolve;})});
  previous=core;
  core.enqueue({url,task:'Source A'});
  const done=core.start();await until(()=>calls.length===1);
  const next=migrateProject(JSON.parse(JSON.stringify(store.project))).project;
  const before=structuredClone(next.referenceBureau);
  store.setProject(next);release({ok:true,content:'Late response'});await done;
  assert.deepEqual(store.project.referenceBureau,before);
  assert.equal(store.dirty,false);
});
test('role work clocks include browsing, exclude the manual picker and pause, and split at handoff',async()=>{
  let time=0,finish;
  const {core,store,calls}=harness({now:()=>time,
    open:async()=>{time+=40;return capture;},
    readPhoto:async address=>{time+=25;return {ok:true,url:address,sourceUrl:url,dataUrl:pixel};},
    chat:async(_req,n)=>{
      if(n===1)return new Promise(resolve=>finish=resolve);
      time+=n===2?31:17;
      return {ok:true,content:JSON.stringify({decision:'accepted',reason:'Verified'})};
    }});
  core.configure({twoReviewers:true});core.enqueue({url,task:'Lift doors',manual:true});
  const done=core.start();await until(()=>core.snapshot().jobs[0].stage==='select');
  time+=10000;assert.equal(core.snapshot().agents[0].workMs,40);
  core.chooseImage(photo);await until(()=>calls.length===1);
  time+=12;core.pause();time+=9000;
  assert.equal(core.snapshot().agents[0].workMs,77);
  core.resume();time+=22;finish({ok:true,content:'Metal doors'});await done;
  const saved=harness({project:migrateProject(JSON.parse(JSON.stringify(store.project))).project}).core.snapshot();
  assert.deepEqual(saved.agents.map(a=>a.workMs),[99,31,17]);
  assert.deepEqual(saved.agents.map(a=>a.durationMs),[9034,31,17]);
});
test('stop flushes browser time even before the first model request',async()=>{
  let time=0,release;
  const {core,calls}=harness({now:()=>time,open:()=>new Promise(resolve=>release=resolve)});
  core.enqueue({url,task:'Find a photo'});const done=core.start();await until(()=>release);
  time+=84;core.stop();time+=600;release(capture);await done;
  assert.equal(core.snapshot().agents[0].workMs,84);assert.equal(calls.length,0);
});
test('a second reviewer can return or reject an otherwise approved card, with independent counters',async()=>{
  for(const decision of ['revise','rejected']){
    const {core}=harness({chat:(_req,n)=>({ok:true,content:n===1?'Analysis':JSON.stringify({decision:n===2?'accepted':decision,reason:'See the photo'})})});
    core.configure({twoReviewers:true});const id=core.enqueue({url,task:'Assess'});await core.start();
    const s=core.snapshot();assert.equal(s.board.length,0);assert.equal(s.jobs[0].decision,decision);
    assert.equal(s.agents[2][decision==='rejected'?'rejected':'returned'],1);
    core.retry(id,{manual:true});assert.equal(core.snapshot().jobs[0].status,'queued');
  }
});

test('automatic search skips navigation and unavailable sources and ranks relevant photos over decorative logos',async()=>{
  const blocked='https://museum.test/lift/archive',other='https://museum.test/cafe';
  const {core,opens}=harness({open:async address=>{
    if(address===blocked)return {ok:false,error:'HTTP 410'};
    if(address===url)return {...capture,images:[{url:'https://example.org/logo.png',alt:'Museum logo'},{url:'https://example.org/latte.png',alt:'Coffee bar'},{url:photo,caption:'Cargo elevator cabin'}]};
    if(address===other)throw Error('Unrelated link was opened');
    return {...capture,url:address,links:[{url:other,title:'Coffee bar'},{url:'https://museum.test/privacy',title:'Cargo elevator privacy'},{url:blocked,title:'Cargo elevator photographs'},{url,title:'Cargo elevator collection'}]};
  }});
  core.enqueue({task:'Cargo elevator photos'});await core.start();
  assert.deepEqual(opens.slice(1),[blocked,url]);
  assert.equal(core.snapshot().board[0].selectedImage,photo);
  assert.ok(core.snapshot().jobs[0].log.some(l=>l.message.includes('410')));
});
test('a returned card retains its previous image, map-linked notes and both reviews for the next collector',async()=>{
  const {core,calls}=harness({chat:(_req,n)=>({ok:true,content:n===1||n===4?'Analysis':JSON.stringify({decision:n===2?'revise':'accepted',reason:'Observe doors'})})});
  core.configure({twoReviewers:true});const id=core.enqueue({url,task:'Review doors'});await core.start();
  core.annotate(id,{mapId:'map_1',x:.1,y:.9,text:'Hinge'});
  core.retry(id);await core.start();
  const r=core.snapshot().board[0].revisions[0];
  assert.equal(r.imageData,pixel);assert.equal(r.decisions.verifier,'accepted');assert.equal(r.decisions.reviewer,'revise');assert.equal(r.annotations[0].text,'Hinge');
  assert.match(calls[3].body.messages[1].content[0].text,/Observe doors/);
});
test('pause finishes the current call, then waits before sending the review',async()=>{
  let release;
  const {core,calls}=harness({chat:(_req,n)=>n===1?new Promise(resolve=>{release=resolve;}):{ok:true,content:'{"decision":"accepted","reason":"Checked"}'}});
  core.enqueue({url,task:'Check'});const done=core.start();await until(()=>calls.length===1);
  core.pause();release({ok:true,content:'Lift cabin'});await until(()=>!!core.snapshot().jobs[0].analysis);
  assert.equal(core.snapshot().paused,true);assert.equal(calls.length,1);
  core.resume();await done;assert.equal(calls.length,2);
  assert.deepEqual(core.snapshot().agents.map(a=>a.finished),[1,1,0]);
});

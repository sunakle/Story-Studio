// Run the normal Electron renderer against a disposable project and a deterministic model endpoint.
// --public-url=... uses the production public browser. Otherwise replace only its network transport.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {setTimeout as sleep} from 'node:timers/promises';
import {createEmptyProject} from '../src/js/model.js';
import {createRpgExample} from '../src/js/rpg-example.js';

const require=createRequire(import.meta.url);
const {_electron:electron}=require(process.env.STORYFORGE_PLAYWRIGHT || 'playwright-core');
const root=fileURLToPath(new URL('../',import.meta.url));
const profile=await fs.mkdtemp(path.join(os.tmpdir(),'StoryForge-ReferenceQA-'));
const story=path.join(profile,'agents.sfproj');
const publicUrl=process.argv.find(v=>v.startsWith('--public-url='))?.slice('--public-url='.length);
const publicSearch=process.argv.includes('--public-search');
const fixturePage='https://archive-fixture.example/lift';
const address=publicUrl || fixturePage;
const title='Проверка бюро референсов';
const task='Как устроена дверь грузового лифта?';
const accepted='Дверь видна, точный размер по одному ракурсу определить нельзя.';
const notes='Эту деталь использовать для двери в серверной.';
const officeAssets=process.env.STORYFORGE_QA_AGENT_TILESETS;
const officeTest=!publicSearch && !publicUrl;
const calls=[],errors=[];
const imageOf=body=>body.messages.at(-1).content.find(x=>x.type==='image_url')?.image_url.url;
const endpoint=http.createServer(async(req,res)=>{
  const chunks=[];
  for await(const chunk of req)chunks.push(chunk);
  const body=JSON.parse(Buffer.concat(chunks));
  calls.push(body);
  if(body.model==='fixture-text'){
    res.writeHead(400,{'content-type':'application/json'});res.end(JSON.stringify({error:{message:'Image content is not supported by this text-only model.'}}));return;
  }
  const review=body.messages[0].content.includes('Independently inspect');
  const content=review ? JSON.stringify({decision:'accepted',reason:accepted}) : 'Контрольный ответ сборщика по переданному кадру.';
  await sleep(officeTest && review ? 2000 : 240);
  res.writeHead(200,{'content-type':'application/json'});
  res.end(JSON.stringify({choices:[{message:{role:'assistant',content},finish_reason:'stop'}],usage:{total_tokens:42}}));
});
let app,page;
const q=selector=>page.locator(selector);
const act=id=>q('[data-ob-act="'+id+'"]');
async function open() {
  const env={...process.env,SF_USERDATA:profile};delete env.ELECTRON_RUN_AS_NODE;
  app=await electron.launch({executablePath:process.env.STORYFORGE_EXE || require('electron'),cwd:root,env,
    args:[...(process.env.STORYFORGE_EXE?[]:['.']),'--user-data-dir='+profile]});
  page=await app.firstWindow();page.setDefaultTimeout(18000);
  if(officeTest) await page.emulateMedia({reducedMotion:'no-preference'});
  page.on('pageerror',e=>errors.push(e.message));
  await page.waitForFunction(t=>document.querySelector('#projectTitle')?.value===t,title);
  if(!publicUrl && !publicSearch){
    await app.evaluate((electron,{entry,pageUrl})=>{
      const {BrowserWindow,ipcMain}=electron;
      const load=process.getBuiltinModule('node:module').createRequire(entry);
      const create=load(entry).createObservatoryBrowser;
      const files=load('node:fs'),path=load('node:path');
      const base=electron.app.getAppPath();
      const photo=pageUrl+'/reference.png';
      const html='<title>Freight lift archive</title><meta name="author" content="Test archive"><article><h1>Грузовой лифт</h1><figure><img width="240" height="240" alt="Дверь грузового лифта" src="'+photo+'"><figcaption>Контрольный кадр</figcaption></figure><p style="height:1500px">Архив</p></article>';
      const main=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().startsWith('file:'));
      const browser=create(electron,()=>main,async url=>{
        if(url===pageUrl)return {bytes:Buffer.from(html),type:'text/html'};
        if(url===photo)return {bytes:files.readFileSync(path.join(base,'src/assets/storyforge-mark.png')),type:'image/png'};
        throw Error('HTTP 404');
      },e=>main.webContents.send('sf:observatory:event',e));
      for(const method of ['open','capture','scroll','photo','show','close']){
        const id='sf:observatory:'+method;ipcMain.removeHandler(id);
        ipcMain.handle(id,async(_e,arg)=>{try{return await browser[method](arg);}catch(err){return {ok:false,error:err.message};}});
      }
    },{entry:path.join(root,'src/native/agent-observatory-browser.cjs'),pageUrl:fixturePage});
  }
  await q('#newWorkspaceTab').click();
  await q('[data-start="observatory"]').click();
  await q('.observatory').waitFor();
}
async function installOfficeAssets(){
  if(!officeAssets)return;
  const dest=path.join(profile,'tilesets');
  await fs.mkdir(dest,{recursive:true});
  // The test profile receives only local office PNGs, never settings or user projects.
  for(const file of await fs.readdir(officeAssets,{withFileTypes:true})){
    if(file.isFile() && /^agent-office-[a-z-]+\.png$/.test(file.name)){
      await fs.copyFile(path.join(officeAssets,file.name),path.join(dest,file.name));
    }
  }
}
const level=id=>q('[data-office-scene][data-level="'+id+'"]');
const actor=(role,level)=>q('[data-office-agent="'+role+'"]'+(level?'[data-level="'+level+'"]':''));
async function captureOffice(label=''){
  const requested=process.env.STORYFORGE_QA_OFFICE_SCREENSHOT;
  if(!requested)return;
  const image=path.parse(requested);
  await page.screenshot({path:label?path.join(image.dir,image.name+'-'+label+'.png'):requested});
}
async function inspectDistrict(){
  await level('district').waitFor();
  const personalLandscape=officeAssets && await fs.access(path.join(officeAssets,'agent-office-atlas-outdoors.png')).then(()=>true,()=>false);
  if(personalLandscape){
    await q('[data-level="district"][data-office-textures="outdoors"]').waitFor();
    const count=await q('.agent-office-tile').evaluateAll(elements=>elements.filter(el=>
      el.style.backgroundImage.includes('--office-outdoors') && getComputedStyle(el).backgroundImage.includes('data:image/png')).length);
    assert.ok(count>600,'custom streets, grass and water are visible across the district');
  }
  const scene=await level('district').boundingBox();
  assert.ok(scene.height>180 && scene.width>260,'the district is a map workspace');
  await captureOffice();
  for(const id of ['queue','browser','analysis','review','archive']){
    const entrance=id==='queue'?'[data-office-house="queue"]':'[data-office-enter="'+id+'"]';
    await q(entrance).click();
    await level(id).waitFor();
    if(personalLandscape){
      assert.equal(await q('.agent-office-tile').evaluateAll(nodes=>nodes.some(n=>n.style.backgroundImage.includes('--office-outdoors'))),false);
    }
    if(['browser','archive'].includes(id))await captureOffice(id);
    await q('[data-office-act="outside"]').click();
    await level('district').waitFor();
  }
  await actor('collector').click();
  await q('[data-ob-agent="collector"][aria-pressed="true"]').waitFor();
  await q('[data-office-scene]').waitFor();
  const follow=q('[data-office-act=follow]');
  if(await follow.getAttribute('aria-pressed')!=='true')await follow.click();
  console.log('PASS: five district entrances open distinct interiors, return to street and character selection keeps the map.');
}

// Sample the rendered pixels' positions across frames in a real renderer. Moving a selection
// outline or updating only the job label must not count as a walking character.
async function observeOffice(){
  await q('[data-office-agent="collector"]').waitFor();
  await page.evaluate(()=>{
    const roles=['collector','reviewer'];
    const record=()=>({distance:0,frames:[],positions:[],levels:[],tiles:[]});
    const records={collector:record(),reviewer:record()};
    const last=new Map();
    window.officeQA=records;
    function sample(){
      if(window.officeQA!==records)return;
      for(const role of roles){
        const button=document.querySelector('[data-office-agent="'+role+'"]');
        const sprite=button?.querySelector('[data-office-sprite]');
        const data=records[role];
        if(button && button.dataset.level && !data.levels.includes(button.dataset.level))data.levels.push(button.dataset.level);
        const tile=button&&[button.dataset.level,button.dataset.tileX,button.dataset.tileY].join(':');
        if(tile && !data.tiles.includes(tile))data.tiles.push(tile);
        if(!sprite || button.dataset.moving!=='true' || !sprite.getClientRects().length){
          last.delete(role);continue;
        }
        const rect=sprite.getBoundingClientRect(), previous=last.get(role);
        const style=getComputedStyle(sprite);
        if(previous)data.distance+=Math.hypot(rect.x-previous.x,rect.y-previous.y);
        if(!data.frames.includes(sprite.dataset.frame))data.frames.push(sprite.dataset.frame);
        if(!data.positions.includes(style.backgroundPosition))data.positions.push(style.backgroundPosition);
        last.set(role,{x:rect.x,y:rect.y});
      }
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  });
}
async function officePosition(role){
  return q('[data-office-agent="'+role+'"] [data-office-sprite]').evaluate(sprite=>{
    const {x,y}=sprite.getBoundingClientRect();return [x,y];
  });
}
async function checkPausedOffice(){
  await q('[data-office-scene][data-paused="true"]').waitFor();
  const taken=await officePosition('collector');
  await sleep(200);
  assert.deepEqual(await officePosition('collector'),taken,'paused office sprite drifted');
  assert.equal(await q('[data-office-agent][data-moving="true"]').count(),0);
}
async function checkReviewedOffice(){
  await page.waitForFunction(()=>window.officeQA.reviewer.levels.includes('archive'),null,{timeout:50000});
  const observations=await page.evaluate(()=>window.officeQA);
  for(const id of ['collector','reviewer'])assert.ok(observations[id].tiles.length>2,id+' crossed multiple tiles');
  assert.ok(observations.collector.levels.includes('browser'),'collector entered the browser building');
  assert.ok(observations.reviewer.levels.includes('review'),'reviewer entered the review building');
  assert.ok(observations.collector.distance>4,'collector sprite physically walked across the map');
  if(officeAssets){
    const walking=observations.collector;
    assert.ok(walking.frames.length>=2 && walking.positions.length>=2,'real walking sprite frames were displayed');
  }
  // Manually visit the completed delivery if the camera is on another building.
  if(!await level('archive').isVisible()){
    if(!await level('district').isVisible()) await q('[data-office-act=outside]').click();
    await q('[data-office-enter=archive]').click();
  }
  await actor('reviewer','archive').click();
  assert.equal(await q('[data-ob-agent="reviewer"]').getAttribute('aria-pressed'),'true');
  await level('archive').waitFor();
  await captureOffice('delivered');
  await q('[data-tab-kind=table]').click();
  assert.equal(await q('[data-office-scene]:visible').count(),0);
  await q('[data-tab-kind=observatory]').click();
  await q('[data-office-scene]').waitFor();
  await act('monitor').click();
  await q('[data-ob-review]').waitFor();
  console.log('PASS: real rendered collector and reviewer motion, clickable characters, pause and tab switching.'+
    (officeAssets?' Verified distinct walk frames on installed role atlases.':''));
}
async function close(){
  if(!app)return;
  const instance=app;app=null;
  const closed=instance.waitForEvent('close',{timeout:7000}).catch(()=>instance.process().kill());
  await instance.evaluate(({app})=>{setImmediate(()=>app.exit(0));}).catch(()=>{});
  await closed;
}
async function queue(description,url,manual=true){
  await q('[data-ob-task]').fill(description);
  await q('[data-ob-url]').fill(url);
  await q('[data-ob-manual]').setChecked(manual);
  await act('enqueue').click();
}
async function persist(check){
  await page.keyboard.press('Control+s');
  for(let i=0;i<100;i++){
    const data=JSON.parse(await fs.readFile(story,'utf8'));
    if(data.referenceBureau && check(data.referenceBureau))return data.referenceBureau;
    await sleep(75);
  }
  throw Error('Expected project changes were not saved.');
}
try{
  await new Promise(r=>endpoint.listen(0,'127.0.0.1',r));
  if(officeTest)await installOfficeAssets();
  await fs.writeFile(story,JSON.stringify(createEmptyProject({meta:{title},rpgGame:createRpgExample()})));
  await fs.writeFile(path.join(profile,'settings.json'),JSON.stringify({language:'ru',lastPath:story,resumeLastProject:true,autosave:true,
    ai:{preset:'custom',model:'fixture-vision',baseUrl:'http://127.0.0.1:'+endpoint.address().port+'/v1',maxTokens:512}}));
  await open();
  if(officeTest){await inspectDistrict();await observeOffice();}
  await queue(publicSearch?'Найди фото грузового лифта':task,publicSearch?'':address);await act('start').click();
  if(officeTest){
    await act('map').click();
    await page.waitForFunction(()=>window.officeQA.collector.levels.includes('browser'),null,{timeout:50000});
    await level('browser').waitFor();
    await actor('collector','browser').waitFor();
    if(process.env.STORYFORGE_QA_OFFICE_SCREENSHOT){
      await page.waitForFunction(()=>{
        const agent=document.querySelector('[data-office-agent="collector"]');
        return agent?.dataset.level==='browser' && agent.dataset.moving==='false';
      });
      await captureOffice('browser-active');
    }
    await act('pause').click();await checkPausedOffice();await act('pause').click();
    await act('choose-material').click();
  }else await act('monitor').click();
  if(publicSearch){
    const results=q('[data-ob-link]');
    await results.first().waitFor({timeout:65000});
    assert.ok(await results.count()>0);
    await results.first().click();
  }
  await q('[data-ob-photo]').first().waitFor({timeout:65000});
  await q('[data-ob-screenshot]').waitFor();assert.match(await q('[data-ob-frame-time]').innerText(),/\d+:\d+/);
  const photoHint=process.env.STORYFORGE_PHOTO_HINT;
  const candidate=photoHint?q('[data-ob-photo]').filter({hasText:photoHint}).first():q('[data-ob-photo]').first();
  await candidate.click();
  if(officeTest){
    await act('map').click();
    await checkReviewedOffice();
  }
  await q('[data-ob-review]').waitFor({timeout:60000});
  const captured=await q('[data-ob-image]').getAttribute('src');
  assert.match(captured,/^data:image\/(png|jpeg|webp);base64,/);
  assert.equal(calls.length,2);
  for(const body of calls)assert.equal(imageOf(body),captured);
  assert.match(await q('[data-ob-review]').innerText(),/точный размер/);
  await q('[data-ob-agent=reviewer]').click();await act('monitor').click();
  await q('[data-ob-stat=approved]').click();
  await q('[data-ob-drill] [data-ob-job]').click();
  await act('journal').click();
  await q('[data-ob-log] [data-ob-job]').first().click();
  // Verify that the next click lands on the marker photo even with no intervening paint.
  const markerReady=page.evaluate(()=>new Promise(resolve=>{
    document.addEventListener('click',()=>{
      const image=document.querySelector('.ob-photo-wrap[data-marking="true"] [data-ob-image]');
      resolve(Boolean(image?.getClientRects().length && document.querySelectorAll('[data-ob-image]').length===1));
    },{once:true});
  }));
  await act('mark').click();
  assert.ok(await markerReady,'marker click exposed an old or ambiguous photo target');
  await q('.ob-photo-wrap[data-marking="true"] [data-ob-image]').click();
  await q('.ob-photo-wrap .ob-pin').waitFor();
  await q('[data-ob-map]').selectOption('garden');await q('[data-ob-note]').fill(notes);
  await act('save-note').click();await act('board').click();
  await q('[data-ob-map-filter]').selectOption('garden');
  await q('.ob-board [data-ob-job]').first().waitFor();
  const saved=await persist(d=>d.jobs[0]?.annotations?.[0]?.text===notes);
  assert.equal(saved.jobs[0].imageData,captured);
  assert.equal(saved.jobs[0].stats.reviewer.tokens,42);
  if(process.env.STORYFORGE_QA_SCREENSHOT){
    await q('.ob-board [data-ob-job]').first().click();
    await page.screenshot({path:process.env.STORYFORGE_QA_SCREENSHOT});
  }
  console.log('PASS: browser capture, manual photo, pause/resume, identical image in two actual HTTP requests, verdict, drill-down, chat link, map annotation, portable project.');
  if(!publicUrl && !publicSearch){
    await queue('Недоступный источник',fixturePage+'-missing',false);await act('start').click();
    await act('monitor').click();
    await q('.ob-warning').first().waitFor();await persist(d=>d.jobs.at(-1)?.status==='failed');
    assert.equal(calls.length,2);
    await act('settings').click();
    const dialog=q('dialog[open]').last();await dialog.locator('[name=collector]').fill('fixture-text');await dialog.locator('button[type=submit]').click();
    await queue('Модель только для текста',address,false);await act('start').click();
    await act('monitor').click();
    await q('.ob-warning').filter({hasText:/зрением/i}).waitFor();await persist(d=>d.jobs.at(-1)?.status==='failed');
    assert.equal(calls.length,3);
    await page.emulateMedia({reducedMotion:'reduce'});
    await queue('Прерванная работа',address);await act('start').click();
    await act('map').click();
    await act('choose-material').waitFor();
    if(!await level('browser').isVisible()){
      if(!await level('district').isVisible()) await q('[data-office-act=outside]').click();
      await q('[data-office-enter=browser]').click();
    }
    const reduced=await officePosition('collector');await sleep(200);
    assert.deepEqual(await officePosition('collector'),reduced,'reduced-motion mode was still moving the character');
    assert.equal(await q('[data-office-agent][data-moving="true"]').count(),0);
    await page.emulateMedia({reducedMotion:'no-preference'});await act('stop').click();
    await persist(d=>d.jobs.at(-1)?.status==='stopped');
    await page.waitForFunction(()=>!document.querySelector('[data-office-agent][data-moving="true"]'));
    const standing=await officePosition('collector');await sleep(200);
    assert.deepEqual(await officePosition('collector'),standing,'stopped office sprite drifted');
    assert.equal(calls.length,3);
    console.log('PASS: unavailable page, text-only provider response and stop while selecting a photo; no extra calls.');
  }
  const expected=calls.length;
  await close();await open();
  await act('board').click();await q('[data-ob-map-filter]').selectOption('garden');
  await q('.ob-board [data-ob-job]').first().click();assert.equal(await q('[data-ob-image]').getAttribute('src'),captured);
  assert.ok((await q('[data-ob-task-details]').innerText()).includes(notes));
  await q('#newWorkspaceTab').click();await q('[data-start=rpg]').click();
  await q('[data-cmd=references]').click();await q('.ob-board [data-ob-job]').first().waitFor();
  assert.equal(await q('[data-ob-map-filter]').inputValue(),'garden');
  assert.equal(calls.length,expected);assert.deepEqual(errors,[]);
  console.log('PASS: full app restart, offline reference and location bookmark, no automatic paid work.');
} catch(err){
  if(page)console.error((await q('.observatory').innerText({timeout:900}).catch(()=>'')).slice(-2400));
  throw err;
} finally{
  await close();endpoint.closeAllConnections();await new Promise(r=>endpoint.close(r));
  const temp=await fs.realpath(profile);
  assert.equal(path.dirname(temp),await fs.realpath(os.tmpdir()));assert.ok(path.basename(temp).startsWith('StoryForge-ReferenceQA-'));
  await fs.rm(temp,{recursive:true,force:true,maxRetries:4,retryDelay:150});
}

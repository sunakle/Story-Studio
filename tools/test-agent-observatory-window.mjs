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
  await sleep(240);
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
  await fs.writeFile(story,JSON.stringify(createEmptyProject({meta:{title},rpgGame:createRpgExample()})));
  await fs.writeFile(path.join(profile,'settings.json'),JSON.stringify({language:'ru',lastPath:story,resumeLastProject:true,autosave:true,
    ai:{preset:'custom',model:'fixture-vision',baseUrl:'http://127.0.0.1:'+endpoint.address().port+'/v1',maxTokens:512}}));
  await open();
  await queue(publicSearch?'Найди фото грузового лифта':task,publicSearch?'':address);await act('start').click();
  if(publicSearch){
    const results=q('[data-ob-link]');
    await results.first().waitFor({timeout:65000});
    assert.ok(await results.count()>0);
    await results.first().click();
  }
  await q('[data-ob-photo]').first().waitFor({timeout:65000});
  await q('[data-ob-screenshot]').waitFor();assert.match(await q('[data-ob-frame-time]').innerText(),/\d+:\d+/);
  await act('pause').click();await act('pause').click();
  const photoHint=process.env.STORYFORGE_PHOTO_HINT;
  const candidate=photoHint?q('[data-ob-photo]').filter({hasText:photoHint}).first():q('[data-ob-photo]').first();
  await candidate.click();
  await q('[data-ob-review]').waitFor({timeout:60000});
  const captured=await q('[data-ob-image]').getAttribute('src');
  assert.match(captured,/^data:image\/(png|jpeg|webp);base64,/);
  assert.equal(calls.length,2);
  for(const body of calls)assert.equal(imageOf(body),captured);
  assert.match(await q('[data-ob-review]').innerText(),/точный размер/);
  await q('[data-ob-agent=reviewer]').click();
  await q('[data-ob-stat=approved]').click();
  await q('[data-ob-drill] [data-ob-job]').click();
  await act('journal').click();
  await q('[data-ob-log] [data-ob-job]').first().click();
  await act('mark').click();await q('[data-ob-image]').click();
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
    await q('.ob-warning').first().waitFor();await persist(d=>d.jobs.at(-1)?.status==='failed');
    assert.equal(calls.length,2);
    await act('settings').click();
    const dialog=q('dialog[open]').last();await dialog.locator('[name=collector]').fill('fixture-text');await dialog.locator('button[type=submit]').click();
    await queue('Модель только для текста',address,false);await act('start').click();
    await q('.ob-warning').filter({hasText:/зрением/i}).waitFor();await persist(d=>d.jobs.at(-1)?.status==='failed');
    assert.equal(calls.length,3);
    await queue('Прерванная работа',address);await act('start').click();
    await q('[data-ob-photo]').first().waitFor();await act('stop').click();
    await persist(d=>d.jobs.at(-1)?.status==='stopped');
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

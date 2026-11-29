// Run via Electron with a temporary user-data-dir. Offline fixtures never call the network.
'use strict';
const assert=require('node:assert/strict');
const {app,BrowserWindow,session,nativeImage}=require('electron');
const {createObservatoryBrowser,checkedUrl}=require('../src/native/agent-observatory-browser.cjs');
const events=[],requests=[];
const start='https://studio-fixture.example/';
const photo='https://pictures-fixture.example/photo.png';
const testHtml='<!doctype html><meta charset=utf-8><title>Elevator materials</title><meta name=author content="Archivist"><header>Metalwork</header><p style="height:1300px">Corrugated steel.</p><figure><img src="'+photo+'" alt="Brass plate"><figcaption>A 1980 plate</figcaption></figure><a href="/thread">Discussion</a><img src="https://127.0.0.1/private.png"><script>document.title="injected"</script>';
const requireLive=process.argv.includes('--live-public');
let browser;
async function test() {
  for(const target of ['http://public.example','file:///a','https://127.0.0.1/x','https://[::1]/x','https://192.168.2.10','https://user:pwd@public.example/x','https://localhost.','https://example.org:1234']) assert.throws(()=>checkedUrl(target));
  const png=nativeImage.createFromBitmap(Buffer.alloc(80*80*4,180),{width:80,height:80}).toPNG();
  async function download(url,opts){
    requests.push(url);
    assert.ok(opts.singleHop);assert.ok(opts.signal);
    if (url===photo) return {bytes:png,type:'image/png'};
    if (url===start+'away') return {redirect:'https://10.1.1.5/private'};
    if (url===start+'hop') return {redirect:start+'page'};
    if (url===start+'login') return {bytes:Buffer.from('<title>Sign in</title><input type=password>'),type:'text/html'};
    if (url===start+'page') return {bytes:Buffer.from(testHtml),type:'text/html'};
    throw Error('Fixture not found');
  }
  browser=createObservatoryBrowser({BrowserWindow,session},()=>null,download,event=>events.push(event));
  const page=await browser.open(start+'hop');
  assert.equal(page.title,'Elevator materials');
  assert.equal(page.url,start+'page');
  assert.equal(page.author,'Archivist');
  assert.equal(page.images.find(i=>i.url===photo)?.caption,'A 1980 plate');
  assert.match(page.screenshot,/^data:image\/jpeg;base64,/);
  assert.equal(page.access,'public');
  assert.ok(page.links.some(i=>i.title==='Discussion'));
  assert.ok(!requests.some(x=>x.includes('127.0.0.1')));
  assert.ok((await browser.scroll(450)).scrollY>0);
  await assert.rejects(browser.photo(start+'another.png'));
  const actualPhoto=await browser.photo(photo);
  assert.equal(actualPhoto.width,80);assert.equal(actualPhoto.height,80);assert.equal(actualPhoto.sourceUrl,page.url);
  assert.match(actualPhoto.dataUrl,/^data:image\/jpeg;base64,/);
  assert.equal((await browser.open(start+'login')).access,'login');
  await assert.rejects(browser.photo(photo));
  await assert.rejects(browser.open(start+'away'));
  browser.close();
  for (const kind of ['navigate','loaded','scroll','photo','error','closed']) assert.ok(events.some(e=>e.kind===kind),kind);
  console.log('PASS: isolated Chromium, real viewport capture and scroll, observed photos and author, redirects, blocked private network and login state.');
  if (requireLive) {
    browser=createObservatoryBrowser({BrowserWindow,session},()=>null);
    const url='https://www.w3.org/Icons/w3c_home.png';
    const page=await browser.open(url);
    const pixels=await browser.photo(page.images[0].url);
    assert.ok(pixels.width>0 && pixels.height>0);
    console.log('Public page, screenshot, photo:',page.url,page.screenshot.length,pixels.width,pixels.height);
    browser.close();
  }
}
app.on('window-all-closed',()=>{});
app.whenReady().then(test).then(()=>app.exit(0)).catch(error=>{console.error(error);browser?.close();app.exit(1);});

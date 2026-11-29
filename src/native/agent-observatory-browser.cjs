'use strict';

const {randomUUID} = require('node:crypto');
const {publicUrl, publicAddress, fetchPublic} = require('./public-reference.cjs');
const {isIP} = require('node:net');

const pageLimit = 4 * 1024 * 1024;
const sessionLimit = 32 * 1024 * 1024;
const policy = [
  "default-src 'none'", "script-src 'none'", "object-src 'none'", "form-action 'none'",
  "frame-src 'none'", "frame-ancestors 'none'", "base-uri 'self'", "style-src https: 'unsafe-inline'",
  "font-src https:", "img-src https: data:", "connect-src 'none'", "worker-src 'none'",
].join('; ');
const safeTypes = new Set(['text/html','text/plain','text/css','image/png','image/webp','image/jpeg',
  'image/gif','image/avif','image/svg+xml','image/x-icon','font/woff','font/woff2','application/font-woff']);
const resources = new Set(['mainFrame','image','stylesheet','font']);

function checkedUrl(input) {
  if (typeof input !== 'string' || !input || input.length > 8192) throw Error('Нужна публичная HTTPS-ссылка.');
  const url = publicUrl(input);
  const host = url.hostname.replace(/^\[|\]$/g,'').replace(/\.$/,'').toLowerCase();
  if ((!host.includes('.') && !isIP(host)) || host === 'localhost' || host.endsWith('.localhost') ||
      host.endsWith('.local') || isIP(host) && !publicAddress(host)) throw Error('Требуется публичный адрес сайта.');
  return url.href;
}

// This function executes in Chromium's isolated world. Page scripts are disabled by CSP.
async function inspectPage() {
  const url = location.href;
  const canonical = raw => {
    if (!raw) return '';
    try {
      const u = new URL(raw,document.baseURI);
      return u.protocol==='https:' && !u.username && !u.password && !u.port && u.href.length<=8192 ? u.href : '';
    } catch { return ''; }
  };
  const images = new Map(), links = new Map();
  const meta = key => (document.querySelector(key)?.content || '').trim().slice(0,300);
  const author = meta('meta[name="author"]') || (document.querySelector('#fileinfotpl_aut + td a, a[rel="author"]')?.textContent || '').trim().slice(0,180);
  const caption = (document.querySelector('#fileinfotpl_desc + td')?.innerText || meta('meta[name="description"]') || meta('meta[property="og:description"]')).trim().slice(0,300);
  function addImage(src, alt, caption) {
    const address = canonical(src);
    if (!address) return;
    const prior=images.get(address);
    if (!prior && images.size>=20) return;
    images.set(address,{url:address,alt:(alt || prior?.alt || '').trim().slice(0,240),caption:(caption || prior?.caption || '').trim().slice(0,300)});
  }
  if (/^image\//.test(document.contentType)) addImage(url,document.title);
  const original=document.querySelector('.fullImageLink a[href] img')?.closest('a');
  if (original && /\.(png|jpe?g|webp|avif|gif)$/i.test(original.pathname)) {
    addImage(original.href,document.title,caption);
    const file=images.get(canonical(original.href));
    if (file) file.author=author;
  }
  for (const meta of document.querySelectorAll('meta[property="og:image"],meta[name="twitter:image"]')) addImage(meta.content,document.title);
  const previews=window.__sfPhotoPreviews ??= new Map(), pendingPreviews=[];
  for (const img of Array.from(document.images).slice(0,240)) {
    if (img.complete && img.naturalWidth>0 && (img.naturalWidth<48 || img.naturalHeight<48)) continue;
    const src=img.currentSrc || img.dataset.src || img.getAttribute('src');
    const figure=img.closest('figure');
    addImage(src,img.alt,figure?.querySelector('figcaption')?.textContent);
    const info=images.get(canonical(src));
    const credit=figure?.querySelector('[itemprop="creator"],[itemprop="author"],[rel="author"]');
    if(info && credit) info.author=(credit.content || credit.textContent || '').trim().slice(0,180);
    if (!info || pendingPreviews.length>=4 || !img.complete || !img.naturalWidth) continue;
    if (!previews.has(info.url) && previews.size<16) {
      // The page already loaded these bytes. Reuse the broker's public cached
      // copy with anonymous CORS so a cross-origin picture can have a thumbnail.
      previews.set(info.url,(async ()=>{
        const pic=new Image();
        pic.crossOrigin='anonymous';
        const timeout=setTimeout(()=>pic.removeAttribute('src'),2000);
        try {
          pic.src=info.url;
          await pic.decode();
          const canvas=document.createElement('canvas'),scale=Math.min(1,144/Math.max(pic.naturalWidth,pic.naturalHeight));
          canvas.width=Math.max(1,Math.round(pic.naturalWidth*scale));canvas.height=Math.max(1,Math.round(pic.naturalHeight*scale));
          canvas.getContext('2d').drawImage(pic,0,0,canvas.width,canvas.height);
          return canvas.toDataURL('image/jpeg',0.72);
        } catch {return '';}
        finally {clearTimeout(timeout);}
      })());
    }
    const preview=previews.get(info.url);
    if (preview) pendingPreviews.push(preview.then(value=>{
      if (!value) return;
      info.thumbnail=value;
      if (original?.contains(img)) {
        const linked=images.get(canonical(original.href));
        if (linked) linked.thumbnail=value;
      }
    }));
  }
  await Promise.all(pendingPreviews);
  const searchEngine=/(^|\.)duckduckgo\.com$/.test(location.hostname);
  const commonsSearch=location.hostname==='commons.wikimedia.org' &&
    (new URL(url).searchParams.get('title')==='Special:Search' || location.pathname==='/wiki/Special:Search');
  let anchors=document.links;
  if(searchEngine) anchors=document.querySelectorAll('a.result-link, a.result__a');
  if(commonsSearch) anchors=document.querySelectorAll('.mw-search-result-heading a, .searchResultImage a, .searchResultImage-text a, .gallerybox .gallerytext a[href*="/wiki/File:"]');
  for (const a of Array.from(anchors).slice(0,350)) {
    const href=canonical(a.getAttribute('href'));
    const title=(a.innerText || a.title || a.getAttribute('aria-label') || a.querySelector('img')?.alt || '').trim().slice(0,180);
    if (href && href!==url && title && !links.has(href)) links.set(href,{url:href,title});
    if (links.size===20) break;
  }
  const text=(document.body?.innerText || '').slice(0,10000);
  const access=document.querySelector('input[type=password]') || /^(\/login|\/signin|\/auth)(\/|$)/i.test(location.pathname) ? 'login' : (!text.trim() && !images.size ? 'empty':'public');
  return {url,title:document.title.slice(0,240),text,author,caption,access,scrollY:Math.round(scrollY),images:[...images.values()],links:[...links.values()]};
}

async function readPhoto(url) {
  const pic = new Image();
  pic.crossOrigin = 'anonymous';
  const timeout = setTimeout(()=>{pic.removeAttribute('src');},10000);
  try {
    pic.src = url;
    await pic.decode();
    const width = pic.naturalWidth, height = pic.naturalHeight;
    if (!width || !height || width*height>36000000) throw Error('Изображение слишком велико.');
    const scale = Math.min(1,1024 / Math.max(width,height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(width*scale));
    canvas.height=Math.max(1,Math.round(height*scale));
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#ffffff';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(pic,0,0,canvas.width,canvas.height);
    return {dataUrl:canvas.toDataURL('image/jpeg',0.82),width,height};
  } finally {clearTimeout(timeout);}
}

function createObservatoryBrowser({BrowserWindow,session}, ownerWindow, download = fetchPublic, sendEvent=()=>{}) {
  let win, isolatedSession, epoch=0, controller, remaining, count, status=0, allowedImages=new Set();
  let lastScrollY=0, transferSlots=0;
  const cache=new Map();
  const emit=(kind,url,extra={})=>sendEvent({kind,url,at:new Date().toISOString(),...extra});
  function clear() {
    epoch++;
    controller?.abort();
    controller=null;
    allowedImages.clear();
    cache.clear();
  }
  function ensureWindow() {
    if (win && !win.isDestroyed()) return win;
    if (!isolatedSession) {
      isolatedSession=session.fromPartition('sf-observatory-'+randomUUID(),{cache:false});
      isolatedSession.setPermissionCheckHandler(()=>false);
      isolatedSession.setPermissionRequestHandler((_w,_p,cb)=>cb(false));
      isolatedSession.setDevicePermissionHandler(()=>false);
      isolatedSession.on('will-download',event=>event.preventDefault());
      isolatedSession.webRequest.onBeforeRequest((details,done)=>{
        try {
          checkedUrl(details.url);
          done({cancel:!resources.has(details.resourceType) || details.method!=='GET'});
        } catch {done({cancel:true});}
      });
      // Chromium never opens the remote connection directly. Every hop, including
      // CSS, fonts and photos, uses the existing DNS-pinned public HTTPS transport.
      isolatedSession.protocol.handle('https',async request=>{
        try {
          const href=checkedUrl(request.url);
          if (request.method!=='GET' || !controller || controller.signal.aborted || ++count>180) throw Error();
          const source=controller;
          const signal=AbortSignal.any([source.signal,AbortSignal.timeout(15000)]);
          let resource=cache.get(href);
          if (!resource) {
            if (remaining<=0 || transferSlots>=12) throw Error();
            transferSlots++;
            try {
              resource=await download(href,{limit:Math.min(pageLimit,remaining),signal,singleHop:true,
                accept:request.headers.get('accept') || '*/*'});
            } finally {transferSlots--;}
            if (source!==controller) throw Error();
            if (resource.redirect) return new Response(null,{status:302,headers:{Location:checkedUrl(resource.redirect)}});
            if (!safeTypes.has(resource.type) || resource.bytes.length>remaining) throw Error();
            remaining-=resource.bytes.length;
            cache.set(href,resource);
          }
          return new Response(resource.bytes,{headers:{'Content-Type':resource.type,'Content-Security-Policy':policy,
            'X-Content-Type-Options':'nosniff','X-DNS-Prefetch-Control':'off','Referrer-Policy':'no-referrer',
            'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'}});
        } catch (err) {
          const statusCode=err.statusCode>=400 && err.statusCode<=599 ? err.statusCode : 403;
          return new Response('Страница или файл недоступны.',{status:statusCode,headers:{'Content-Type':'text/plain;charset=utf-8','Content-Security-Policy':policy}});
        }
      });
    }
    const owner=ownerWindow();
    win=new BrowserWindow({width:960,height:740,minWidth:360,minHeight:280,show:false,title:'StoryForge · Браузер агента',
      autoHideMenuBar:true,backgroundColor:'#252524',parent:owner || undefined,
      webPreferences:{session:isolatedSession,sandbox:true,nodeIntegration:false,contextIsolation:true,
        webviewTag:false,webSecurity:true,devTools:false,spellcheck:false,backgroundThrottling:false}});
    const current=win, wc=win.webContents;
    win.removeMenu();
    wc.setWindowOpenHandler(()=>({action:'deny'}));
    wc.on('will-attach-webview',event=>event.preventDefault());
    wc.on('will-navigate',(event,url)=>{try {checkedUrl(url);} catch {event.preventDefault();}});
    wc.on('did-start-navigation',(_e,url,sameDocument,mainFrame)=>{
      if (mainFrame && !sameDocument) {status=0;allowedImages.clear();lastScrollY=0;emit('navigate',url);}
    });
    wc.on('did-navigate',(_e,url,httpResponseCode)=>{status=httpResponseCode;if(status<400)emit('loaded',url);});
    wc.on('page-title-updated',(event,title)=>{
      event.preventDefault();current.setTitle('StoryForge · '+(title || 'Браузер агента').slice(0,140));
    });
    const closeChild=()=>{if (!current.isDestroyed()) current.destroy();};
    owner?.once('closed',closeChild);
    current.on('closed',()=>{
      owner?.off('closed',closeChild);
      if (win===current) {clear();win=null;emit('closed','');}
    });
    return current;
  }
  function assertLive() {
    if (!win || win.isDestroyed() || !controller) throw Error('Окно браузера закрыто.');
    return win.webContents;
  }
  function runInPage(wc,fn,arg) {
    const code='('+fn.toString()+')('+(arg===undefined?'':JSON.stringify(arg))+')';
    return wc.executeJavaScriptInIsolatedWorld(1001,[{code}]);
  }
  async function capture() {
    const token=epoch, wc=assertLive(), url=checkedUrl(wc.getURL());
    const result=await runInPage(wc,inspectPage);
    if (wc.isLoadingMainFrame()) throw Error('Страница ещё загружается.');
    if (status===401) throw Error('Для просмотра нужен вход на сайт. HTTP 401');
    if (status>=400) throw Error('Страница недоступна. HTTP '+status);
    if (result.url!==url) throw Error('Страница изменилась.');
    const shot=await wc.capturePage(undefined,{stayHidden:true,stayAwake:true});
    if (epoch!==token || wc.isDestroyed() || wc.getURL()!==url) throw Error('Страница изменилась.');
    const preview=shot.getSize().width>760 ? shot.resize({width:760}) : shot;
    const publicEntry=entry=>{try {checkedUrl(entry.url);return true;} catch {return false;}};
    result.images=result.images.filter(publicEntry);
    result.links=result.links.filter(publicEntry);
    allowedImages=new Set(result.images.map(i=>i.url));
    if (lastScrollY!==result.scrollY) {lastScrollY=result.scrollY;emit('scroll',url,{scrollY:lastScrollY});}
    return {ok:true,...result,capturedAt:new Date().toISOString(),screenshot:shot.isEmpty()?'':'data:image/jpeg;base64,'+preview.toJPEG(68).toString('base64')};
  }
  return {
    async open(url) {
      const address=checkedUrl(url);
      clear();
      controller=new AbortController();remaining=sessionLimit;count=0;status=0;
      const token=epoch, browser=ensureWindow();
      const deadline=setTimeout(()=>{if (epoch===token) {controller?.abort();browser.webContents.stop();}},30000);
      try {
        await browser.loadURL(address);
        if (epoch!==token || controller.signal.aborted) throw Error('Открытие страницы прервано.');
        return await capture();
      } catch (err) {if(epoch===token)emit('error',address,{detail:String(err.message || err).slice(0,240)});throw err;}
      finally {clearTimeout(deadline);}
    },
    capture,
    async scroll(deltaY) {
      if (!Number.isFinite(deltaY)) throw Error('Некорректная прокрутка.');
      const wc=assertLive();
      await runInPage(wc,delta=>{window.scrollBy({top:delta,behavior:'instant'});},Math.max(-4000,Math.min(4000,Math.round(deltaY))));
      return capture();
    },
    async photo(url) {
      const wc=assertLive(), address=checkedUrl(url), page=wc.getURL(), token=epoch;
      if (!allowedImages.has(address)) throw Error('Выберите фотографию на открытой странице.');
      const photo=await runInPage(wc,readPhoto,address);
      if (epoch!==token || wc.isDestroyed() || wc.getURL()!==page) throw Error('Страница изменилась.');
      emit('photo',address,{sourceUrl:page});
      return {ok:true,url:address,sourceUrl:page,capturedAt:new Date().toISOString(),...photo};
    },
    show() {assertLive();win.show();return {ok:true};},
    close() {if (win && !win.isDestroyed()) win.destroy();return {ok:true};},
  };
}
module.exports={createObservatoryBrowser,checkedUrl};

import {t} from './i18n.js';
import {portraitStyle} from './agent-observatory-portraits.js';
import {officeLevels} from './agent-office-levels.js';

const unit=24;
const kenney=new URL('../assets/rpg/kenney-tiny-rpg.png',import.meta.url).href;
// The personal outdoor atlas is sparse. Empty pixels within the nine tree
// quadrants are intentional; only the listed cells replace their base tiles.
const outdoorTiles=new Set([
  0,1,2,4,5,6,7,8,12,13,14,18,19,20,24,25,26,28,29,30,31,32,36,37,38,43,
  264,265,266,267,268,269,270,271,272,
]);
const roles=['collector','reviewer','verifier'];
const names={collector:['Сборщик','Collector'],reviewer:['Проверяющий','Reviewer'],verifier:['Второй проверяющий','Second reviewer']};
const directions=['right','up','left','down'];
const png=v=>typeof v==='string'&&v.startsWith('data:image/png;base64,')?v:'';
const floorCell=(level,x,y)=>level.tiles[level.ground[y]?.[x]];
const key=p=>p.level+'|'+p.x+'|'+p.y;
const pos=(level,x,y)=>({level,x,y});
const element=(tag,cls)=>{const el=document.createElement(tag);el.className=cls;return el;};
const collisionCache=new WeakMap();

export function officeWalkable(level,x,y){
  const tile=floorCell(level,x,y);
  if(tile===undefined || tile.blocked)return false;
  let blocked=collisionCache.get(level);
  if(!blocked){
    blocked=new Set((level.props||[]).filter(p=>p.blocked!==false).map(p=>p.x+','+p.y));
    collisionCache.set(level,blocked);
  }
  return !blocked.has(x+','+y);
}

// Walk only between adjacent free tiles, or between the two ends of a real door.
export function officeRoute(levels,start,end){
  return searchRoute(levels,start,end,true) ?? searchRoute(levels,start,end,false);
}
function searchRoute(levels,start,end,roadsOnly){
  const first=key(start),goal=key(end);
  if(first===goal)return [];
  if(!levels[start.level] || !levels[end.level] || !officeWalkable(levels[end.level],end.x,end.y))return null;
  const queue=[start],previous=new Map([[first,null]]);
  for(let i=0;i<queue.length;i++){
    const p=queue[i],level=levels[p.level];
    const neighbors=[[0,1],[1,0],[-1,0],[0,-1]].map(([dx,dy])=>pos(p.level,p.x+dx,p.y+dy));
    for(const door of level.doors)if(door.x===p.x&&door.y===p.y){
      neighbors.push(pos(door.to,...door.arrival));
    }
    for(const n of neighbors){
      const id=key(n);
      if(previous.has(id) || !levels[n.level] || !officeWalkable(levels[n.level],n.x,n.y))continue;
      const map=levels[n.level];
      if(roadsOnly && n.level==='district' && id!==goal && !floorCell(map,n.x,n.y)?.preferred &&
          !map.doors.some(d=>d.x===n.x && d.y===n.y))continue;
      previous.set(id,p);
      if(id===goal){
        const result=[];
        for(let v=n;key(v)!==first;v=previous.get(key(v)))result.push(v);
        return result.reverse();
      }
      queue.push(n);
    }
  }
  return null;
}

function initialTile(role){
  const home=officeLevels.district;
  if(home.desks?.[role])return pos('district',...home.desks[role]);
  const door=home.doors.find(d=>d.to==='queue') || home.doors[0];
  const offsets=role==='collector'?[[-1,1],[0,1]]:role==='reviewer'?[[1,1],[1,0]]:[[0,2],[-1,0]];
  for(const [dx,dy] of offsets)if(officeWalkable(home,door.x+dx,door.y+dy))return pos('district',door.x+dx,door.y+dy);
  return pos('district',door.x,door.y);
}
const deskFor=(level,role)=>pos(level,...officeLevels[level].desks[role]);
const idFor=(job,role,level)=>job+'|'+role+'|'+level;

function applyTile(el,def,art,level){
  const tile=typeof def==='number'?{tile:def}:def;
  const skin=tile.skin;
  const roomSkin=level!=='district' && (skin==='floor'||skin==='wall') ? png(art?.rooms?.[level]?.[skin]) : '';
  if(roomSkin){
    el.style.backgroundImage='url("'+roomSkin+'")';el.style.backgroundSize='100% 100%';return;
  }
  const crop=tile.rect?tile:art?.skins?.[skin];
  const atlas=crop && png(art?.atlases?.[crop.atlas]);
  if(atlas && Array.isArray(crop.rect)){
    const [x,y,w,h]=crop.rect;
    const dims={room:[272,368],interior:[256,1424],furniture:[480,496],pumpkins:[272,32],soil:[1824,768],wood:[544,416]}[crop.atlas];
    if(dims && w>0 && h>0){
      el.style.backgroundImage='url("'+atlas+'")';
      el.style.backgroundSize=(dims[0]/w*100)+'% '+(dims[1]/h*100)+'%';
      el.style.backgroundPosition=(dims[0]===w?0:x/(dims[0]-w)*100)+'% '+(dims[1]===h?0:y/(dims[1]-h)*100)+'%';
      return;
    }
  }
  const baseId=Number.isInteger(tile.tile)?tile.tile:0;
  const outdoorId=tile.outdoorTile ?? baseId;
  const extra=Number.isInteger(tile.outdoorTile) && ((outdoorId>=196 && outdoorId<=204) ||
    (outdoorId>=216 && outdoorId<=224) || (outdoorId>=230 && outdoorId<=240));
  const useOutdoor=level==='district' && art?.atlases?.outdoors && !crop && !skin && (extra || outdoorTiles.has(outdoorId));
  const id=useOutdoor?outdoorId:baseId;
  el.style.backgroundImage=useOutdoor?'var(--office-outdoors)':'url("'+kenney+'")';
  el.style.backgroundSize='1200% 2300%';
  el.style.backgroundPosition=((id%12)/11*100)+'% '+(Math.floor(id/12)/22*100)+'%';
}

export function createAgentOffice(root,{onAgent}={}) {
  const scene=element('section','agent-office-scene');
  scene.dataset.officeScene='';scene.setAttribute('aria-label',t('Карта агентов','Agent map'));
  const bar=element('nav','agent-office-bar');
  const location=element('strong','agent-office-location');location.dataset.officeLocation='';
  const control=(id,title)=>{const b=element('button','agent-office-control');b.type='button';b.dataset.officeAct=id;b.textContent=title;return b;};
  const outside=control('outside',t('В район','Back to district')),followButton=control('follow',t('Следить за агентом','Follow agent'));
  bar.append(outside,location,followButton);
  const viewport=element('div','agent-office-viewport'),world=element('div','agent-office-world'),terrain=element('div','agent-office-terrain');
  world.append(terrain);viewport.append(world);scene.append(bar,viewport);root.append(scene);
  const actors=new Map(),completed=new Set(),reduce=window.matchMedia('(prefers-reduced-motion: reduce)');
  let visibleLevel='district',art=null,selected='collector',follow=false,shown=false,disposed=false,paused=false;
  let raf=0,lastTick=null,clock=0,lastJob='',seen=null,painted=false,hiddenAt=0;
  let jobLookup=new Map();

  function cancel(){cancelAnimationFrame(raf);raf=0;lastTick=null;}
  function fit(){
    const l=officeLevels[visibleLevel],w=l.ground[0].length*unit,h=l.ground.length*unit;
    const cw=viewport.clientWidth,ch=viewport.clientHeight;if(!cw||!ch)return;
    // Align every tile boundary to the display's physical pixels, also on a 125% DPI screen.
    const dpr=window.devicePixelRatio || 1;
    const zoom=Math.max(1,Math.floor(Math.min(cw/w,ch/h)*unit*dpr))/(unit*dpr);
    world.style.width=w+'px';world.style.height=h+'px';
    world.style.setProperty('--office-label-scale',String(Math.min(1,1/zoom)));
    const dx=Math.round((cw-w*zoom)*dpr/2)/dpr,dy=Math.round((ch-h*zoom)*dpr/2)/dpr;
    world.style.transform='translate('+dx+'px,'+dy+'px) scale('+zoom+')';
  }
  function box(node,x,y,w=1,h=1){Object.assign(node.style,{left:x*unit+'px',top:y*unit+'px',width:w*unit+'px',height:h*unit+'px'});}
  function drawMap(){
    const level=officeLevels[visibleLevel],nodes=document.createDocumentFragment();
    scene.dataset.level=visibleLevel;
    scene.dataset.officeTextures=visibleLevel==='district'&&art?.atlases?.outdoors?'outdoors':'bundled';
    location.textContent=t(...level.name);outside.hidden=visibleLevel==='district';
    for(const [y,row] of level.ground.entries())for(let x=0;x<row.length;x++){
      const tile=element('div','agent-office-tile');tile.setAttribute('aria-hidden','true');
      box(tile,x,y);applyTile(tile,level.tiles[row[x]],art,visibleLevel);nodes.append(tile);
    }
    const f=level.furniture,src=png(art?.rooms?.[visibleLevel]?.furniture)||png(art?.stations?.[visibleLevel]);
    for(const p of level.props||[]){
      if(p.atlasOnly && !png(art?.atlases?.[p.atlas]))continue;
      if(f && src && p.skin==='furniture')continue;
      const tile=element('div','agent-office-prop');tile.setAttribute('aria-hidden','true');
      box(tile,p.x-(p.offsetX||0),p.y-(p.offsetY||0),p.w||1,p.h||1);applyTile(tile,p,art,visibleLevel);
      tile.style.zIndex=String(Math.max(0,Math.round((p.y+(p.h||1)-(p.offsetY||0)+(p.zBias||0))*10)));nodes.append(tile);
    }
    if(src&&f){
      const image=element('img','agent-office-furniture');image.alt='';image.src=src;image.draggable=false;
      box(image,f.x,f.y,f.w||2,f.h||2);image.style.zIndex=String(Math.round((f.y+(f.h||2))*10));nodes.append(image);
    }else if(f){
      const arrangement={queue:[199,207],browser:[207,207,207],analysis:[191,213],review:[207,195],archive:[207,222,207]};
      const tiles=arrangement[visibleLevel]||[207];
      for(let n=0;n<tiles.length;n++){
        const tile=element('div','agent-office-prop');tile.setAttribute('aria-hidden','true');
        box(tile,f.x+(f.w-tiles.length)/2+n,f.y+f.h-1);
        applyTile(tile,tiles[n],null,visibleLevel);tile.style.zIndex=String(Math.round((f.y+f.h)*10));nodes.append(tile);
      }
    }
    for(const d of level.doors){
      const area=d.hit && (Array.isArray(d.hit)?d.hit:[d.hit.x,d.hit.y,d.hit.w,d.hit.h]);
      if(area){
        const region=element('button','agent-office-house');
        region.type='button';region.dataset.officeHouse=d.to;region.tabIndex=-1;
        region.setAttribute('aria-label',t(...officeLevels[d.to].name));
        box(region,...area);region.onclick=()=>viewLevel(d.to);nodes.append(region);
      }
      const b=control('enter',visibleLevel==='district'?t(...officeLevels[d.to].name):t('Выход','Exit'));
      b.classList.add('agent-office-door');b.dataset.officeEnter=d.to;b.title=b.textContent;
      if(area && scene.dataset.officeTextures==='outdoors'){
        b.classList.add('agent-office-roof-sign');
        b.style.left=(area[0]+area[2]/2)*unit+'px';
        b.style.top=(area[1]+.12)*unit+'px';
      }else{
        b.style.left=(d.x+.5)*unit+'px';b.style.top=(d.y+.5)*unit+'px';
      }
      if(visibleLevel!=='district')b.classList.add('agent-office-exit');
      b.addEventListener('click',()=>viewLevel(d.to));nodes.append(b);
    }
    terrain.replaceChildren(nodes);painted=true;fit();
    for(const a of actors.values())paint(a);
  }
  function followState(value){follow=value;followButton.setAttribute('aria-pressed',String(follow));}
  function showLevel(id){
    if(visibleLevel!==id || !painted){visibleLevel=id;drawMap();}
  }
  function viewLevel(id) {if(!disposed&&officeLevels[id]){followState(false);showLevel(id);}}
  function focusAgent(id){
    const a=actors.get(id);if(!a)return;
    selected=id;showLevel(a.at.level);
    for(const member of actors.values())paint(member);
  }
  outside.onclick=()=>viewLevel('district');
  followButton.onclick=()=>{followState(!follow);if(follow)focusAgent(selected);};
  followState(false);

  function newActor(id){
    const b=element('button','agent-office-actor');b.type='button';b.dataset.officeAgent=id;
    const sprite=element('span','agent-office-sprite'),tag=element('span','agent-office-name');
    sprite.dataset.officeSprite='';sprite.setAttribute('aria-hidden','true');tag.textContent=t(...names[id]);
    const cargo=element('span','agent-office-cargo');
    cargo.hidden=true;cargo.dataset.officeCargo='';
    b.append(sprite,tag,cargo);b.addEventListener('click',()=>{focusAgent(id);onAgent?.(id);});
    world.append(b);
    const a={id,b,sprite,cargo,carried:null,baseTitle:t(...names[id]),at:initialTile(id),facing:'down',orders:[],planned:new Set(),path:null,segment:null,
      target:'queue',source:null,frameIndex:-1,started:0,walking:false};
    actors.set(id,a);return a;
  }
  function paintCargo(a){
    const order=a.orders[0];
    const transporting=order && (a.id==='collector' ? order.place==='review' : order.place==='archive');
    const job=transporting && a.walking && shown && !paused ? jobLookup.get(order.jobId) : null;
    // Create one thumbnail for this leg of the route; the animation loop only moves its parent.
    if(job && a.carried!==order.receipt){
      const title=job.sourceTitle || job.task;
      a.cargo.replaceChildren();
      if(job.imageData){
        const im=element('img','agent-office-cargo-photo');
        im.alt=title;im.draggable=false;im.src=job.imageData;a.cargo.append(im);
      }else a.cargo.textContent=title;
      a.cargo.title=title;a.cargo.dataset.jobId=job.id;a.cargo.hidden=false;a.carried=order.receipt;
    }else if(!job && a.carried){
      a.cargo.hidden=true;a.cargo.replaceChildren();delete a.cargo.dataset.jobId;a.carried=null;
    }
    const title=a.carried?a.baseTitle+' · '+a.cargo.title:a.baseTitle;
    if(a.b.title!==title){a.b.title=title;a.b.setAttribute('aria-label',title);}
  }
  function paint(a){
    a.b.hidden=a.at.level!==visibleLevel;
    a.b.dataset.level=a.at.level;a.b.dataset.tileX=a.at.x;a.b.dataset.tileY=a.at.y;
    a.b.dataset.station=a.target;a.b.dataset.facing=a.facing;
    const moving=a.walking && !paused && !reduce.matches;
    a.b.dataset.moving=String(moving);a.b.setAttribute('aria-pressed',String(a.id===selected));
    let x=a.at.x,y=a.at.y;
    if(a.segment){x+=(a.segment.to.x-x)*a.segment.fraction;y+=(a.segment.to.y-y)*a.segment.fraction;}
    a.b.style.transform='translate('+((x+.5)*unit)+'px,'+((y+1)*unit)+'px) translate(-50%, -100%)';
    a.b.style.zIndex=String(Math.round((y+1)*10)+1);
    const sheets=art?.characters?.[a.id],source=png(moving?sheets?.walk:sheets?.idle);
    const frame=moving&&source?Math.floor((clock-a.started)/85)%6:0;
    if(a.source!==source){
      a.sprite.style.cssText=source?'':portraitStyle(a.id);
      if(source)a.sprite.style.backgroundImage='url("'+source+'")';
      a.source=source;a.frameIndex=-1;
    }
    if(source){
      const index=directions.indexOf(a.facing)*6+frame;
      if(index!==a.frameIndex)a.sprite.style.backgroundPositionX=(-index*24)+'px';
      a.frameIndex=index;
    }
    a.sprite.dataset.frame=frame;a.sprite.dataset.sheet=source?(moving?'walk':'idle'):'portrait';
    paintCargo(a);
  }
  function enqueue(a,id,place,after=null){
    if(!a)return;
    const receipt=idFor(id,a.id,place);
    if(a.planned.has(receipt))return;
    a.planned.add(receipt);a.orders.push({receipt,jobId:id,place,after});
  }
  function assign(job){
    if(job.currentRole==='collector'){
      const place=['photo','analyze'].includes(job.stage)?'analysis':'browser';
      enqueue(actors.get('collector'),job.id,place);return;
    }
    handoff(job);
  }
  function handoff(job){
    // The provider may finish two stages between renderer frames. Known evidence
    // still has a source and a collector report, so preserve both physical visits.
    if(job.evidenceType)enqueue(actors.get('collector'),job.id,'browser');
    if(job.analysis)enqueue(actors.get('collector'),job.id,'analysis');
    enqueue(actors.get('collector'),job.id,'review');
    enqueue(actors.get('reviewer'),job.id,'review',idFor(job.id,'collector','review'));
    if(job.currentRole==='verifier')enqueue(actors.get('verifier'),job.id,'review',idFor(job.id,'reviewer','review'));
  }
  function finish(job){
    handoff(job);
    if(job.decision==='accepted')enqueue(actors.get(job.currentRole),job.id,'archive');
    if(job.decision==='revise')enqueue(actors.get(job.currentRole),job.id,'analysis');
  }
  function endTravel(a){
    // A stopped partial stride belongs to one of its two legal tiles. Pause
    // bypasses this entirely and preserves exact sub-tile progress.
    if(a.segment && a.segment.fraction>=.5)a.at=a.segment.to;
    a.segment=null;a.path=null;a.walking=false;a.target=a.at.level;
  }
  function stopActors(){
    cancel();
    for(const a of actors.values()){
      a.orders=[];a.planned.clear();endTravel(a);paint(a);
    }
    completed.clear();
  }
  function forgetAttempt(id){
    const prefix=id+'|';
    for(const receipt of completed)if(receipt.startsWith(prefix))completed.delete(receipt);
    for(const a of actors.values()){
      for(const receipt of a.planned)if(receipt.startsWith(prefix))a.planned.delete(receipt);
      if(a.orders[0]?.jobId===id)endTravel(a);
      a.orders=a.orders.filter(order=>!order.receipt.startsWith(prefix));
    }
  }
  function placeNow(a,p){
    const changed=a.at.level!==p.level;a.at=p;
    if(changed&&follow&&selected===a.id)showLevel(p.level);
  }
  function move(a,distance,instant){
    let moved=false;
    while(a.orders.length){
      const order=a.orders[0];a.target=order.place;
      if(a.segment){
        const left=1-a.segment.fraction;
        if(!instant && distance<left){
          if(distance>0){a.segment.fraction+=distance;moved=true;}break;
        }
        placeNow(a,a.segment.to);a.segment=null;distance-=left;moved=true;
      }
      if(!a.path){
        a.path=officeRoute(officeLevels,a.at,deskFor(order.place,a.id));
        if(!a.path){a.b.dataset.routeError=order.place;forgetAttempt(order.jobId);continue;}
      }
      if(!a.path.length){
        if(order.after&&!completed.has(order.after)){
          if([...actors.values()].some(member=>member.orders.some(item=>item.receipt===order.after)))break;
          forgetAttempt(order.jobId);continue;
        }
        a.path=null;completed.add(order.receipt);a.orders.shift();continue;
      }
      const next=a.path.shift();
      if(next.level!==a.at.level || instant){placeNow(a,next);continue;}
      a.facing=next.x>a.at.x?'right':next.x<a.at.x?'left':next.y>a.at.y?'down':'up';
      a.segment={to:next,fraction:0};
      if(distance<=0)break;
    }
    const walking=!instant && a.orders.length>0 && (moved||!!a.segment);
    if(walking&&!a.walking)a.started=clock;
    a.walking=walking;paint(a);
  }
  function advance(dt,instant){
    clock+=dt;
    // Collector first so a handoff delivered this frame can wake its independent reviewer.
    for(const id of roles){const a=actors.get(id);if(a)move(a,dt*.008,instant);}
  }
  function canAdvance(a){
    const order=a.orders[0];
    return !!order && (a.segment || a.path===null || a.path.length || !order.after || completed.has(order.after));
  }
  function schedule(){if(shown && !disposed && !paused && !document.hidden && !raf && [...actors.values()].some(canAdvance)){
    if(reduce.matches){advance(0,true);return;}
    raf=requestAnimationFrame(tick);
  }}
  function tick(now){raf=0;if(!shown||disposed||paused||document.hidden)return;
    advance(lastTick===null?0:Math.min(80,now-lastTick),false);lastTick=now;schedule();if(!raf)lastTick=null;
  }
  function onVisibility(){cancel();if(!document.hidden)schedule();}
  function onReduce(){cancel();schedule();}
  const observer=new ResizeObserver(fit);observer.observe(viewport);
  document.addEventListener('visibilitychange',onVisibility);reduce.addEventListener('change',onReduce);

  function render(s,id,assets){
    if(disposed||!s)return;
    const first=!shown;shown=true;selected=id||selected;paused=!!s.paused;
    jobLookup=new Map(s.jobs.map(j=>[j.id,j]));
    scene.dataset.paused=String(paused);
    const active=s.jobs.find(j=>j.id===s.activeId);
    for(const role of roles){
      if(role==='verifier'&&!s.config?.twoReviewers && active?.currentRole!=='verifier' && !actors.get(role)?.orders.length){
        actors.get(role)?.b.remove();actors.delete(role);continue;
      }
      if(!actors.has(role))newActor(role);
    }
    if(art!==(assets||null)||!painted){
      art=assets||null;
      const outdoors=png(art?.atlases?.outdoors);
      if(outdoors)scene.style.setProperty('--office-outdoors','url("'+outdoors+'")');
      else scene.style.removeProperty('--office-outdoors');
      drawMap();
      for(const a of actors.values())a.source=null;
    }
    if(seen){
      for(const [id,oldStatus] of seen){
        const job=jobLookup.get(id);
        if(!job || (oldStatus!==job.status && ['failed','stopped'].includes(job.status)) ||
          (['done','failed','stopped'].includes(oldStatus)&&['queued','running','waiting'].includes(job.status)))forgetAttempt(id);
      }
      for(const j of s.jobs){
        const sinceHide=first && hiddenAt && (j.log?.at(-1)?.at||0)>=hiddenAt;
        if(j.status==='done' && (seen.has(j.id)||sinceHide) && seen.get(j.id)!=='done')finish(j);
      }
      const prior=s.jobs.find(j=>j.id===lastJob);
      if(prior?.status==='stopped'&&!active)stopActors();
    }
    if(active)assign(active);
    // A quick trip to the browser preserves the courier's route. A long absence
    // restores the current destination without replaying completed errands.
    if(first && ((!seen && active) || (hiddenAt && Date.now()-hiddenAt>5000)))advance(0,true);
    hiddenAt=0;
    seen=new Map(s.jobs.map(j=>[j.id,j.status]));lastJob=active?.id||'';
    if(follow&&actors.has(selected))showLevel(actors.get(selected).at.level);
    for(const a of actors.values()){
      a.baseTitle=t(...names[a.id])+(active?.currentRole===a.id?' · '+active.task:'');paint(a);
    }
    if(paused)cancel();else schedule();
  }
  function hide(){
    if(!shown)return;
    shown=false;hiddenAt=Date.now();cancel();
    for(const a of actors.values()){a.walking=false;paint(a);}
  }
  function dispose(){
    if(disposed)return;disposed=true;hide();observer.disconnect();reduce.removeEventListener('change',onReduce);
    document.removeEventListener('visibilitychange',onVisibility);scene.remove();
  }
  return {render,hide,dispose,focusAgent,locate:focusAgent,viewLevel};
}

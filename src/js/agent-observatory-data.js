// Portable project records. Browser captures, raw HTML, provider keys and live handles never enter this schema.
export const maxJobs = 100;
export const maxPhotoChars = 3 * 1024 * 1024;
export const maxProjectPhotoChars = 32 * 1024 * 1024;
export const roles = ['collector','reviewer','verifier'];
// Keep existing map references readable in old projects. Story locations use their own namespace.
export function bureauLocations(project) {
  const story = (project?.locations || []).map(({id, name}) => ({id: 'story:' + id, name, kind: 'story'}));
  const maps = (project?.rpgGame?.maps || []).map(({id, name}) => ({id, name, kind: 'rpg'}));
  return [...story, ...maps];
}
const ids = roles;
const metrics = ['tasks','finished','pages','photos','calls','workMs','durationMs','failures','approved','returned','rejected','measuredCalls'];
export function freshStats() {
  return {tasks:0,finished:0,pages:0,photos:0,calls:0,workMs:0,durationMs:0,failures:0,approved:0,returned:0,rejected:0,measuredCalls:0,tokens:null};
}
const roleMap=fn=>Object.fromEntries(roles.map(role=>[role,fn(role)]));
export function freshBureau() { return {version:1,jobs:[],config:{models:roleMap(()=>''),twoReviewers:false,maxCalls:12},archived:roleMap(freshStats)}; }
export function httpsUrl(value) {
  if (typeof value !== 'string' || value.length>4096) return '';
  try {
    const url=new URL(value);
    return url.protocol==='https:' && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}
export function isRaster(data) {
  return typeof data==='string' && data.length<=maxPhotoChars && /^data:image\/(?:png|jpeg|webp);base64,[a-zA-Z0-9+/]+={0,2}$/.test(data);
}
export function addStats(target, source) {
  for (const key of metrics) target[key]+=source[key];
  if (source.tokens !== null) target.tokens=(target.tokens??0)+source.tokens;
}
function readStats(raw={}) {
  const stats=freshStats();
  for (const key of [...metrics,'tokens']) {
    if (Number.isSafeInteger(raw?.[key]) && raw[key]>=0) stats[key]=raw[key];
  }
  return stats;
}
const str=(value,limit)=>typeof value==='string'?value.slice(0,limit):'';
export function bureauData(raw, reopening=false, previous=null) {
  if (raw==null) return null;
  if (raw.version!==1 || !Array.isArray(raw.jobs) || raw.jobs.length>maxJobs) throw Error('Invalid reference bureau project.');
  const state=freshBureau(), seen=new Set();
  const cfg=raw.config||{};
  state.config={models:roleMap(role=>str(cfg.models?.[role],160)),twoReviewers:cfg.twoReviewers===true,maxCalls:Number.isInteger(cfg.maxCalls)?Math.max(1,Math.min(100,cfg.maxCalls)):12};
  let size=0;
  for (const id of ids) state.archived[id]=readStats(raw.archived?.[id]);
  const byId=new Map((previous?.jobs || []).map(job=>[job.id,job]));
  for (const j of raw.jobs) {
    if (!j || typeof j.id!=='string' || !/^[\w-]{1,80}$/.test(j.id) || seen.has(j.id) || !str(j.task,1600).trim()) throw Error('Invalid reference task.');
    seen.add(j.id);
    const old=byId.get(j.id);
    if (!reopening && j===old) {state.jobs.push(old);size+=old.imageData.length+old.revisions.reduce((n,r)=>n+r.imageData.length,0);continue;}
    const job={id:j.id,task:str(j.task,1600),url:httpsUrl(j.url),manual:j.manual===true,
      createdAt:Number.isSafeInteger(j.createdAt)?j.createdAt:0,sourceUrl:httpsUrl(j.sourceUrl),sourceTitle:str(j.sourceTitle,250),
      selectedImage:httpsUrl(j.selectedImage),imageData:j.imageData||'',analysis:str(j.analysis,6000),review:str(j.review,2400),
      decision:['accepted','revise','rejected'].includes(j.decision)?j.decision:'',error:str(j.error,420),currentRole:ids.includes(j.currentRole)?j.currentRole:'collector',
      evidenceType:j.evidenceType==='text'?'text':j.evidenceType==='photo'?'photo':'',excerpt:str(j.excerpt,1800),
      review2:str(j.review2,2400),author:str(j.author,200),caption:str(j.caption,500),access:str(j.access,30),capturedAt:str(j.capturedAt,40),
      annotations:(Array.isArray(j.annotations)?j.annotations:[]).filter(a=>Number.isFinite(a?.x)&&a.x>=0&&a.x<=1&&Number.isFinite(a?.y)&&a.y>=0&&a.y<=1).slice(-100).map(a=>({mapId:str(a.mapId,100),x:a.x,y:a.y,text:str(a.text,600)})),
      models:roleMap(role=>str(j.models?.[role],160)),
      decisions:roleMap(role=>['accepted','revise','rejected'].includes(j.decisions?.[role])?j.decisions[role]:''),
      status:['queued','running','waiting','done','failed','stopped'].includes(j.status)?j.status:'stopped',stage:str(j.stage,30),
      log:(Array.isArray(j.log)?j.log:[]).slice(-100).map(l=>({role:l?.role==='user'?'user':ids.includes(l?.role)?l.role:'collector',message:str(l?.message,600),at:Number.isSafeInteger(l?.at)?l.at:0})),
      stats:roleMap(role=>readStats(j.stats?.[role]))};
    if (j.revisions && (!Array.isArray(j.revisions) || j.revisions.length>25)) throw Error('Reference revision limit reached.');
    job.revisions=(j.revisions||[]).map((v,i)=>{
      if (!v || typeof v!=='object') throw Error('Invalid reference revision.');
      if (v===old?.revisions?.[i]) return v;
      const data=v.imageData||'';
      if (data && data!==old?.imageData && !isRaster(data)) throw Error('Invalid revision photo.');
      return {imageData:data,sourceUrl:httpsUrl(v.sourceUrl),selectedImage:httpsUrl(v.selectedImage),sourceTitle:str(v.sourceTitle,250),
        author:str(v.author,200),caption:str(v.caption,500),capturedAt:str(v.capturedAt,40),analysis:str(v.analysis,6000),review:str(v.review,2400),
        review2:str(v.review2,2400),decision:str(v.decision,16),decisions:roleMap(role=>str(v.decisions?.[role],16)),
        annotations:(Array.isArray(v.annotations)?v.annotations:[]).slice(0,100).map(a=>({text:str(a.text,600),mapId:str(a.mapId,100),x:Number(a.x)||0,y:Number(a.y)||0}))};
    });
    if (job.imageData && job.imageData!==old?.imageData && !isRaster(job.imageData)) throw Error('Invalid reference photo.');
    size+=job.imageData.length+job.revisions.reduce((n,r)=>n+r.imageData.length,0);
    if (size>maxProjectPhotoChars) throw Error('Reference photos exceed the 32 MiB project allowance.');
    if (reopening && ['waiting','running'].includes(job.status)) {job.status='stopped';job.stage='stopped';}
    state.jobs.push(job);
  }
  if (size>maxProjectPhotoChars) throw Error('Reference photos exceed the 32 MiB project allowance.');
  return state;
}

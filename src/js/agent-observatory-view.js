import { getLanguage, t } from './i18n.js';
import { createObservatory } from './agent-observatory.js';
import { bureauLocations } from './agent-observatory-data.js';
import { portraitStyle, loadPortraits } from './agent-observatory-portraits.js';
import { createAgentOffice } from './agent-office.js';

const stages = {
  queued:['В очереди','Queued'],search:['Ищет источники','Finding sources'],searchSelect:['Выбор источника','Select a source'],
  open:['Открывает страницу','Opening page'],select:['Выбор фотографии','Select a photo'],photo:['Получает фотографию','Reading photo'],
  analyze:['Анализирует фото','Analyzing photo'],review:['Проверяет источник','Reviewing source'],verify:['Повторная проверка','Second review'],
  review2:['Повторная проверка','Second review'],done:['Завершено','Complete'],failed:['Ошибка','Failed'],stopped:['Остановлено','Stopped'],
  idle:['Ожидает','Idle'],paused:['На паузе','Paused'],
};
const names = {collector:['Сборщик','Collector'],reviewer:['Проверяющий','Reviewer'],verifier:['Второй проверяющий','Second reviewer'],user:['Вы','You']};
const measures = {
  tasks:['Взято задач','Tasks started'],finished:['Завершено','Completed'],pages:['Страницы','Pages'],photos:['Фото','Photos'],calls:['Вызовы API','API calls'],
  approved:['Принято','Accepted'],returned:['На доработку','Returned'],rejected:['Отклонено','Rejected'],failures:['Ошибки','Errors'],tokens:['Токены','Tokens'],workMs:['Время работы','Time working'],durationMs:['Время ответов ИИ','Model response time'],
};
const decisions = {accepted:['Принято','Accepted'],revise:['На доработку','Needs changes'],rejected:['Отклонено','Rejected']};
const nameOf = role => names[role] ? t(...names[role]) : role;
const describe = key => stages[key] ? t(...stages[key]) : key;
const verdict = value => decisions[value] ? t(...decisions[value]) : '';
const alive = job => job && ['running','waiting'].includes(job.status);
function timestamp(value){
  const date=new Date(value);
  if (!value || !Number.isFinite(date.getTime())) return '—';
  return date.toLocaleTimeString(getLanguage(),{hour:'2-digit',minute:'2-digit',second:'2-digit'});
}
function metricValue(key,n){
  if (n==null) return '—';
  if (key==='durationMs' || key==='workMs') {
    if(n<60000)return new Intl.NumberFormat(getLanguage(),{maximumFractionDigits:1}).format(n/1000)+' '+t('с','s');
    const minutes=Math.floor(n/60000),seconds=Math.floor(n/1000)%60;
    if(minutes<60)return minutes+' '+t('мин','min')+' '+seconds+' '+t('с','s');
    return Math.floor(minutes/60)+' '+t('ч','h')+' '+(minutes%60)+' '+t('мин','min');
  }
  return new Intl.NumberFormat(getLanguage()).format(n);
}
const raster = value => typeof value==='string' && /^data:image\/(?:jpeg|png|webp);base64,/i.test(value);
const urlHost = value => { try {return new URL(value).hostname;} catch {return '';} };
const empty = (en,ru) => '<p class="ob-empty">'+t(ru,en)+'</p>';

export function createObservatoryView(store,ui){
  const esc=ui.escapeHTML;
  const root=document.createElement('section');
  root.className='observatory';
  let core,host,language,generation,raf=0,role='collector',jobId='',tab='map',metric='',mapFilter='',notePoint=null,marked=false;
  let reading=null,pendingFrame=0,frameTimer=0,unsubscribe,epoch=0,follow=true;
  let office,officeArt;
  const recentFrames=new Map();
  const button=(text,attrs='',cls='')=>'<button type="button" class="'+cls+'" '+attrs+'>'+esc(text)+'</button>';
  const action=(id,text,attrs='',cls='')=>button(text,'data-ob-act="'+id+'" '+attrs,cls);
  const field=(sel)=>root.querySelector(sel);
  const set=(sel,html)=>{const el=field(sel);if(el && el._markup!==html){el.innerHTML=html;el._markup=html;}};
  const draft={task:'',url:'',manual:false,chat:'',note:''};
  const mainTabs=()=>({map:t('Карта агентов','Agent map'),monitor:t('Браузер','Browser'),board:t('Референсы','References'),journal:t('Общий чат','Team chat')});

  function layout(){
    language=getLanguage();
    office?.dispose();
    root.innerHTML='<header class="ob-top"><h1>'+t('Агенты','Agents')+'</h1><span class="ob-shift" data-ob-shift></span><span class="ob-spacer"></span>'+
      action('settings',t('Настройки смены','Shift settings'))+action('pause',t('Пауза','Pause'))+action('stop',t('Стоп','Stop'))+
      action('start',t('Начать смену','Start shift'),'','ob-primary')+'</header>'+
      '<div class="ob-columns"><aside class="ob-team"><h2>'+t('Команда','Team')+'</h2><nav data-ob-team></nav>'+
      '<h2>'+t('Новое задание','New task')+'</h2><form data-ob-compose><label>'+t('Что найти','Research brief')+
      '<textarea data-ob-task name="task" maxlength="1600" rows="3" placeholder="'+t('Например, панели старых грузовых лифтов','For example, vintage freight elevator panels')+'"></textarea></label>'+
      '<label>'+t('Ссылка на страницу или фото','Page or image URL')+'<input type="url" data-ob-url name="url" placeholder="https://"></label>'+
      '<label class="ob-checkbox"><input type="checkbox" data-ob-manual>'+t('Выбирать материалы вручную','Select materials manually')+'</label>'+
      '<button type="submit" data-ob-act="enqueue">'+t('Добавить в очередь','Add to queue')+'</button></form>'+
      '<h2>'+t('Очередь заданий','Task queue')+'</h2><div data-ob-jobs></div></aside>'+
      '<main class="ob-work"><nav class="ob-tabs" data-ob-tabs></nav><div class="ob-map-work" data-ob-map-work>'+
      '<div data-ob-office></div><div data-ob-map-action hidden></div></div><section data-ob-pane hidden></section></main>'+
      '<aside class="ob-inspector"><h2>'+t('Инспектор агента','Agent inspector')+'</h2><div data-ob-profile></div>'+
      '<h2>'+t('Статистика','Statistics')+'</h2><div class="ob-metrics" data-ob-metrics></div><div data-ob-drill></div>'+
      '<h2>'+t('Находки','Findings')+'</h2><div data-ob-findings></div></aside></div><div data-ob-error role="alert" hidden></div>';
    field('[data-ob-task]').value=draft.task;
    field('[data-ob-url]').value=draft.url;
    field('[data-ob-manual]').checked=draft.manual;
    office=createAgentOffice(field('[data-ob-office]'),{onAgent(id){
      if(core){switchRole(id,core.snapshot());tab='map';refresh();}
    }});
  }
  function selectJob(id,selectRole=true){
    const job=core.snapshot().jobs.find(j=>j.id===id);
    if(!job)return;
    if(jobId!==id){marked=false;notePoint=null;draft.chat='';draft.note='';}
    jobId=id;tab='monitor';follow=false;
    if(selectRole)role=job.currentRole || 'collector';
  }
  function focusJob(s){
    return s.jobs.find(j=>j.id===jobId) || (follow ? s.jobs.find(j=>j.id===s.activeId) || s.jobs.at(-1) : null);
  }
  function feedback(error){
    const out=field('[data-ob-error]');if(!out)return;
    out.hidden=!error;out.textContent=error?.message || error || '';
  }
  function switchRole(id,s){
    role=id;metric='';mapFilter='';follow=false;
    const current=s.jobs.find(j=>j.id===s.activeId && j.currentRole===role) ||
      s.jobs.filter(j=>j.currentRole===role || j.log?.some(l=>l.role===role)).at(-1);
    jobId=current?.id || '';notePoint=null;marked=false;tab='monitor';
  }
  function updateButtons(s,job){
    const start=field('[data-ob-act="start"]'), pause=field('[data-ob-act="pause"]'), stop=field('[data-ob-act="stop"]');
    start.disabled=s.running || !s.jobs.some(j=>j.status==='queued');
    pause.disabled=!s.running;pause.textContent=s.paused?t('Продолжить','Resume'):t('Пауза','Pause');
    stop.disabled=!s.running;
    field('[data-ob-shift]').textContent=(s.paused?t('Пауза','Paused'):s.running?t('Смена идёт','On shift'):t('Смена остановлена','Off shift'))+
      ' · API '+(s.usedCalls ?? 0)+' / '+(s.config?.maxCalls ?? '—');
    set('[data-ob-tabs]', Object.entries(mainTabs()).map(([id,title])=>action(id,title,'aria-pressed="'+(tab===id)+'"')).join(''));
    set('[data-ob-team]',s.agents.filter(a=>a.id!=='verifier' || s.config.twoReviewers || a.calls || role==='verifier').map(agent=>{
      const active=s.jobs.find(j=>j.id===s.activeId && j.currentRole===agent.id);
      return '<button type="button" data-ob-agent="'+agent.id+'" aria-pressed="'+(role===agent.id)+'"><span class="ob-avatar" aria-hidden="true" style="'+esc(portraitStyle(agent.id))+'"></span><span class="ob-status-dot" data-working="'+!!active+'"></span>'+
        '<span class="ob-team-summary"><b>'+esc(nameOf(agent.id))+'</b><small>'+esc(active?describe(active.stage):describe('idle'))+'</small>'+
        (active?'<small class="ob-team-task" title="'+esc(active.task)+'">'+esc(active.task)+'</small>':'')+'</span></button>';
    }).join(''));
    set('[data-ob-jobs]',[...s.jobs].reverse().map(j=>'<button type="button" class="ob-list-item" data-ob-job="'+esc(j.id)+'" aria-pressed="'+(j.id===job?.id)+'">'+
      '<b>'+esc(j.task)+'</b><small>'+esc(describe(j.stage || j.status))+'</small></button>').join('') || empty('No tasks','Пока нет заданий'));
  }
  function inspector(s,job){
    const a=s.agents.find(a=>a.id===role);
    if(!a)return;
    const busy=s.jobs.find(j=>s.activeId===j.id && j.currentRole===role);
    const used=job?.models?.[role];
    const model=job ? used || t('Нет записи о вызове','No recorded call') : s.config?.models?.[role] || t('Из настроек ИИ','From AI settings');
    const label=job?t('Модель в этом задании','Model used for this task'):t('Модель для новых заданий','Model for new tasks');
    set('[data-ob-profile]','<strong>'+esc(nameOf(role))+'</strong><small>'+esc(label)+' · <span data-ob-role-model>'+esc(model)+'</span></small>'+
      (busy ? '<p>'+t('Сейчас','Now')+' · '+esc(busy.task)+'</p><small>'+esc(describe(busy.stage))+'</small>':''));
    set('[data-ob-metrics]',Object.entries(measures).map(([k,v])=>
      '<button type="button" data-ob-stat="'+k+'" aria-pressed="'+(metric===k)+'"><small>'+esc(t(...v))+'</small><b>'+metricValue(k,a[k])+'</b></button>').join(''));
    if(metric){
      const jobs=s.jobs.filter(j=>j.stats?.[role]?.[metric]>0).reverse();
      const archived=(a[metric] || 0)-jobs.reduce((sum,j)=>sum+j.stats[role][metric],0);
      const archiveNote=archived>0?'<p>'+t('Удалённые задания','Removed tasks')+' · '+metricValue(metric,archived)+'</p>':'';
      const coverage=metric==='tokens'?'<small>'+t('Ответы с данными о токенах','Responses reporting usage')+' · '+a.measuredCalls+' / '+a.calls+'</small>':'';
      set('[data-ob-drill]','<h3>'+esc(t(...measures[metric]))+'</h3>'+coverage+jobs.map(j=>button(j.task+' · '+metricValue(metric,j.stats[role][metric]),'data-ob-job="'+esc(j.id)+'"','ob-list-item')).join('')+
        archiveNote+(!jobs.length&&!archived?empty('No recorded entries','Записей пока нет'):''));
    }else set('[data-ob-drill]','');
    const finds=s.jobs.filter(j=>j.imageData && (role==='collector' || j.log?.some(l=>l.role===role))).reverse();
    set('[data-ob-findings]',finds.map(j=>button(j.sourceTitle || j.task,'data-ob-job="'+esc(j.id)+'"','ob-list-item')).join('') || empty('No photos yet','Пока нет фотографий'));
  }
  function showFrame(s,j){
    const live=reading?.jobId===j?.id && s.activeId===j?.id && reading.url===j?.sourceUrl ? reading : j;
    if(j && raster(live?.screenshot) && recentFrames.get(j.id)?.screenshot!==live.screenshot){
      recentFrames.delete(j.id);
      recentFrames.set(j.id,{screenshot:live.screenshot,capturedAt:live.capturedAt,scrollY:live.scrollY,url:live.sourceUrl||live.url});
      if(recentFrames.size>8)recentFrames.delete(recentFrames.keys().next().value);
    }
    const frame=recentFrames.get(j?.id);
    const slot=field('[data-ob-frame]');if(!slot)return;
    const picture=field('[data-ob-screenshot]');
    const reviewing=role!=='collector' && raster(j?.imageData);
    const src=reviewing?j.imageData:raster(frame?.screenshot)?frame.screenshot:'';
    picture.alt=reviewing?t('Оригинал на проверке','Original under review'):t('Снимок страницы браузера агента','Agent browser capture');
    picture.toggleAttribute('data-ob-image',reviewing && !marked && !j?.annotations?.length);
    if(src){
      if(picture.getAttribute('src')!==src) picture.setAttribute('src',src);
    }else picture.removeAttribute('src');
    picture.hidden=!src;slot.dataset.filled=String(!!src);
    const stamp=field('[data-ob-frame-time]');
    stamp.textContent=src ? (reviewing?t('Оригинал получен','Original captured'):t('Снимок страницы','Page captured'))+' '+timestamp(reviewing?j.capturedAt:frame.capturedAt)+(!reviewing&&Number.isFinite(frame.scrollY)?' · Y '+Math.round(frame.scrollY):'') : '';
    field('[data-ob-address]').textContent=reviewing?j.selectedImage:frame?.url || j?.sourceUrl || j?.url || t('Страница ещё не открыта','No open page yet');
  }
  function monitor(s,j){
    const pane=field('[data-ob-pane]');
    if(pane.dataset.show!=='monitor'){
      pane.dataset.show='monitor';pane._markup=null;
      pane.innerHTML='<div class="ob-monitor"><div class="ob-browserbar"><span class="ob-address" data-ob-address></span>'+
        action('show-browser',t('Открыть окно','Show browser'))+'</div><div class="ob-frame" data-ob-frame><span>'+t('Пока нет снимка страницы','No page captured yet')+
        '</span><img data-ob-screenshot hidden alt="'+t('Снимок страницы браузера агента','Agent browser capture')+'"></div>'+
        '<div class="ob-framefoot"><small data-ob-frame-time></small><span class="ob-spacer"></span>'+
        action('scroll-up','↑','title="'+t('Прокрутить вверх','Scroll up')+'"')+action('scroll-down','↓','title="'+t('Прокрутить вниз','Scroll down')+'"')+
        '</div></div><section data-ob-task-details></section>';
    }
    // While choosing a point, show only the original photo with its coordinate overlay.
    field('.ob-monitor').hidden=marked;
    showFrame(s,j);
    field('[data-ob-act="show-browser"]').disabled=!j || (!j.sourceUrl && !j.url && !j.screenshot && !alive(j));
    const canScroll=j?.id===s.activeId && ['select','searchSelect'].includes(j.stage);
    for (const k of ['scroll-up','scroll-down']) field('[data-ob-act="'+k+'"]').disabled=!canScroll;
    if(!j){set('[data-ob-task-details]','');return;}
    let html='<div class="ob-task-head"><h3>'+esc(j.task)+'</h3><small>'+esc(describe(j.stage))+'</small></div>';
    if(j.access==='login')html+='<p class="ob-warning">'+t('Сайт запрашивает вход','The site requires sign-in')+'</p>';
    if(j.error)html+='<p class="ob-warning">'+esc(j.error)+'</p>';
    if(j.evidenceType==='text')html+='<h3>'+t('Текст источника','Source text')+'</h3><p class="ob-prose">'+esc(j.excerpt)+'</p>'+action('source',t('Страница источника','Source page'));
    if(j.id===s.activeId && !s.paused && j.stage==='searchSelect'){
      html+='<h3>'+t('Выбери источник','Choose a source')+'</h3>';
      html+=(j.links || []).map((l,i)=>button((l.title || l.url)+' · '+urlHost(l.url),'data-ob-link="'+i+'"','ob-list-item')).join('');
    }
    if(j.id===s.activeId && !s.paused && j.stage==='select'){
      html+='<h3>'+t('Выбери фотографию','Choose a photo')+'</h3><div class="ob-picker">';
      html+=(j.images || []).map((im,i)=>'<button type="button" data-ob-photo="'+i+'">'+(raster(im.thumbnail)?'<img src="'+im.thumbnail+'" alt="">':'')+
        '<span>'+esc(im.alt || im.caption || t('Фото','Photo')+' '+(i+1))+'</span><small>'+esc(urlHost(im.url))+'</small></button>').join('')+'</div>';
    }
    if(raster(j.imageData)){
      const showDetail=marked || role==='collector' || j.annotations?.length;
      html+=(showDetail?'<h3>'+t('Исследуемая фотография','Photo under review')+'</h3>'+photo(j):'<p>'+esc(caption(j))+'</p>')+
        '<div class="ob-actions">'+action('original',t('Оригинал фото','Original photo'))+action('source',t('Страница источника','Source page'))+
        action('mark',marked?t('Отменить пометку','Cancel marker'):t('Отметить деталь','Mark a detail'))+'</div>';
      if(marked)html+=markerFields(j);
      html+=(j.annotations || []).map(a=>'<div class="ob-note">'+esc(a.text)+'<small>'+esc(mapName(a.mapId))+'</small></div>').join('');
    }
    if(j.analysis)html+='<h3>'+t('Наблюдения сборщика','Collector observations')+'</h3><p class="ob-prose" data-ob-analysis>'+esc(j.analysis)+'</p>';
    if(j.review)html+='<h3>'+t('Проверка источника','Source review')+' · '+esc(verdict(j.decisions?.reviewer))+'</h3><p class="ob-prose" data-ob-review>'+esc(j.review)+'</p>';
    if(j.review2)html+='<h3>'+t('Повторная проверка','Second review')+' · '+esc(verdict(j.decisions?.verifier))+'</h3><p class="ob-prose">'+esc(j.review2)+'</p>';
    if(j.decision)html+='<p class="ob-verdict">'+esc(verdict(j.decision))+'</p>';
    if(j.decision==='revise')html+=action('revise',t('Отправить на доработку','Send for revision'));
    if(j.revisions?.length)html+='<details><summary>'+t('Предыдущие версии','Previous versions')+' · '+j.revisions.length+'</summary>'+j.revisions.map(r=>
      '<article class="ob-revision">'+(raster(r.imageData)?'<img src="'+esc(r.imageData)+'" alt="'+esc(r.caption || j.task)+'">':'')+
      '<p>'+esc(r.analysis)+'</p><p>'+esc(r.review)+'</p><p>'+esc(r.review2)+'</p><small>'+esc(verdict(r.decision))+'</small>'+
      (r.annotations||[]).map(a=>'<div class="ob-note">'+esc(a.text)+'<small>'+esc(mapName(a.mapId))+'</small></div>').join('')+'</article>').join('')+'</details>';
    if(['failed','stopped'].includes(j.status))html+=action('continue',t('Продолжить задание','Continue task'));
    if(['done','failed','stopped'].includes(j.status))html+=action('retry',t('Выбрать другое фото','Choose another photo'));
    if(!alive(j))html+=action('remove',t('Удалить задание','Remove task'));
    const details=field('[data-ob-task-details]'), oldmap=details.querySelector('[data-ob-map]')?.value;
    set('[data-ob-task-details]',html);
    if(marked){
      const text=field('[data-ob-note]'), map=field('[data-ob-map]');
      if(text && text.value!==draft.note)text.value=draft.note;
      if(oldmap && map && [...map.options].some(o=>o.value===oldmap))map.value=oldmap;
    }
  }
  const mapName=id=>bureauLocations(store.project).find(location=>location.id===id)?.name || id;
  const caption=j=>[j.caption,j.author,urlHost(j.sourceUrl)].filter(Boolean).join(' · ');
  function locationOptions(locations,value=''){
    const groups=[
      [true,t('Локации сценария','Story locations')],
      [false,t('Карты игрового макета','Game layout maps')]
    ];
    return groups.map(([story,label])=>{
      const options=locations.filter(l=>(l.kind==='story')===story).map(l=>
        '<option value="'+esc(l.id)+'" '+(l.id===value?'selected':'')+'>'+esc(l.name)+'</option>').join('');
      return options?'<optgroup label="'+esc(label)+'">'+options+'</optgroup>':'';
    }).join('');
  }
  function photo(j){
    const marks=(j.annotations || []).concat(notePoint && marked?[notePoint]:[]);
    return '<figure class="ob-figure"><div class="ob-photo-wrap" data-marking="'+marked+'"><img data-ob-image src="'+j.imageData+'" alt="'+esc(j.caption||j.sourceTitle||j.task)+'">'+
      marks.map((a,i)=>'<span class="ob-pin" style="left:'+Math.min(100,Math.max(0,a.x*100))+'%;top:'+Math.min(100,Math.max(0,a.y*100))+'%" title="'+esc(a.text || '')+'">'+(i+1)+'</span>').join('')+
      '</div><figcaption>'+esc(caption(j))+'</figcaption></figure>';
  }
  function markerFields(j){
    const maps=bureauLocations(store.project);
    return '<fieldset class="ob-mark"><legend>'+t('Пометка для 3D-локации','3D location marker')+'</legend><small>'+
      (notePoint?t('Положение выбрано','Position selected'):t('Нажми на деталь фотографии','Click a point on the photo'))+'</small>'+
      '<label>'+t('Локация','Location')+'<select data-ob-map>'+locationOptions(maps)+'</select></label>'+
      '<label>'+t('Заметка','Note')+'<input data-ob-note maxlength="600"></label>'+action('save-note',t('Сохранить пометку','Save marker'),(!notePoint || !maps.length)?'disabled':'')+
      (maps.length?'':empty('Create a location in the story or the game layout first','Сначала создай локацию в сценарии или игровом макете'))+'</fieldset>';
  }
  function board(s){
    const maps=bureauLocations(store.project);
    const entries=mapFilter ? s.jobs.filter(j=>[j,...(j.revisions||[])].some(v=>v.annotations?.some(a=>a.mapId===mapFilter))) : s.board;
    const pane=field('[data-ob-pane]');pane.dataset.show='board';
    const options=locationOptions(maps,mapFilter);
    set('[data-ob-pane]','<div class="ob-task-head"><h3>'+(mapFilter?t('Пометки локации','Location markers'):t('Принятые референсы','Accepted references'))+'</h3><select aria-label="'+t('Локация','Location')+'" data-ob-map-filter><option value="">'+
      t('Все локации','All locations')+'</option>'+options+'</select></div><div class="ob-board">'+entries.map(b=>'<button type="button" data-ob-job="'+esc(b.id)+'">'+
      (raster(b.imageData)?'<img src="'+b.imageData+'" alt="">':'')+'<strong>'+esc(b.sourceTitle || b.task)+'</strong><small>'+esc(urlHost(b.url))+'</small></button>').join('')+
      '</div>'+(!entries.length?(mapFilter ? empty('No markers for this location yet','У этой локации пока нет пометок') : empty('No accepted references here yet','Здесь пока нет принятых референсов')):''));
  }
  function journal(s,j){
    const pane=field('[data-ob-pane]');
    if(pane.dataset.show!=='journal'){
      pane.dataset.show='journal';pane._markup=null;pane.innerHTML='<div data-ob-log></div><form data-ob-chat-form><label>'+t('Сообщение к заданию','Message for task')+
        '<select data-ob-chat-job></select></label><input data-ob-chat maxlength="600" autocomplete="off"><button type="submit">'+t('Отправить','Send')+'</button></form>';
    }
    set('[data-ob-chat-job]',s.jobs.map(item=>'<option value="'+esc(item.id)+'" '+(j?.id===item.id?'selected':'')+'>'+esc(item.task)+'</option>').join(''));
    field('[data-ob-chat]').value=draft.chat;
    const log=s.jobs.flatMap(job=>(job.log||[]).map(e=>({...e,job}))).sort((a,b)=>b.at-a.at);
    set('[data-ob-log]',log.map(e=>'<button type="button" class="ob-log-entry" data-ob-job="'+esc(e.job.id)+'"><small>'+
      esc(timestamp(e.at))+' · '+esc(nameOf(e.role))+' · '+esc(e.job.task)+'</small><span>'+esc(e.message)+'</span></button>').join('') || empty('No messages yet','Пока нет сообщений'));
    pane.querySelector('[type="submit"]').disabled=!j;
  }
  function render(){
    raf=0;if(!core || !host)return;
    if(language!==getLanguage() || !field('[data-ob-compose]'))layout();
    const s=core.snapshot(),j=focusJob(s);
    if(follow && j?.currentRole)role=j.currentRole;
    updateButtons(s,j);inspector(s,j);
    const mapView=tab==='map';
    field('[data-ob-map-work]').hidden=!mapView;
    field('[data-ob-pane]').hidden=mapView;
    if(mapView){
      office.render(s,role,officeArt ?? null);
      const waiting=s.jobs.find(task=>task.id===s.activeId && task.status==='waiting');
      field('[data-ob-map-action]').hidden=!waiting || s.paused;
      if(waiting)set('[data-ob-map-action]',action('choose-material',waiting.stage==='searchSelect'?t('Выбрать источник','Choose a source'):t('Выбрать фотографию','Choose a photo')));
    }else{
      office.hide();
      if(tab==='board')board(s);else if(tab==='journal')journal(s,j);else monitor(s,j);
    }
  }
  function refresh(){if(host && !raf)raf=requestAnimationFrame(render);}
  function settings(){
    const conf=core.snapshot().config, dialog=document.createElement('dialog');
    dialog.className='ob-settings';
    const available=ui.settings.ai?.model || '';
    dialog.innerHTML='<form><h2>'+t('Настройки смены','Shift settings')+'</h2>'+
      Object.keys(names).filter(k=>k!=='user').map(k=>'<label>'+esc(nameOf(k))+' · '+t('модель для фото','vision model')+
        '<input name="'+k+'" maxlength="160" value="'+esc(conf.models?.[k] || '')+'" placeholder="'+esc(available)+'"></label>').join('')+
      '<label class="ob-checkbox"><input type="checkbox" name="two" '+(conf.twoReviewers?'checked':'')+'>'+t('Второй проверяющий','Use a second reviewer')+'</label>'+
      '<label>'+t('Лимит обращений к API за смену','API calls per shift')+'<input type="number" min="1" max="100" name="maxCalls" value="'+esc(conf.maxCalls)+'" required></label>'+
      '<div class="ob-actions">'+action('close-settings',t('Отмена','Cancel'))+'<button type="submit" class="ob-primary">'+t('Применить','Apply')+'</button></div></form>';
    const form=dialog.firstElementChild;
    form.onsubmit=e=>{e.preventDefault();try{
      const models={};for(const k of ['collector','reviewer','verifier']) models[k]=form.elements[k].value.trim();
      core.configure({models,twoReviewers:form.elements.two.checked,maxCalls:form.elements.maxCalls.valueAsNumber});dialog.close();refresh();
    }catch(err){ui.toast(err.message,'warn');}};
    dialog.querySelector('[data-ob-act]').onclick=()=>dialog.close();
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    root.append(dialog);dialog.showModal();
  }
  function receiveFrame(event){
    if(!host || tab!=='monitor' || !core || event?.kind==='closed')return;
    const state=core.snapshot(), task=state.activeId, turn=epoch;
    if(!task || task!==focusJob(state)?.id || frameTimer)return;
    frameTimer=setTimeout(async()=>{
      frameTimer=0; if(turn!==epoch || !host || core?.snapshot().activeId!==task)return;
      const sequence=++pendingFrame;
      try{
        const frame=await window.sf.observatory.capture();
        if(frame.ok && turn===epoch && sequence===pendingFrame && core?.snapshot().activeId===task && raster(frame.screenshot)){
          reading={...frame,jobId:task}; const s=core.snapshot(); if(host&&tab==='monitor'&&focusJob(s)?.id===task)showFrame(s,focusJob(s));
        }
      }catch{/* The source window may have closed between the event and capture. */}
    },1300);
  }
  function reset(){
    epoch++;clearTimeout(frameTimer);frameTimer=0;reading=null;recentFrames.clear();
    office?.dispose();office=null;
    unsubscribe?.();unsubscribe=null;core?.dispose();core=null;host=null;root.remove();
    language=null;role='collector';tab='map';metric='';jobId='';marked=false;mapFilter='';notePoint=null;follow=true;
    Object.assign(draft,{task:'',url:'',manual:false,chat:'',note:''});
    cancelAnimationFrame(raf);raf=0;
  }
  root.oninput=e=>{
    if(e.target.matches('[data-ob-task]'))draft.task=e.target.value;
    if(e.target.matches('[data-ob-url]'))draft.url=e.target.value;
    if(e.target.matches('[data-ob-chat]'))draft.chat=e.target.value;
    if(e.target.matches('[data-ob-note]'))draft.note=e.target.value;
  };
  root.onchange=e=>{
    if(e.target.matches('[data-ob-manual]'))draft.manual=e.target.checked;
    if(e.target.matches('[data-ob-map-filter]')){mapFilter=e.target.value;refresh();}
    if(e.target.matches('[data-ob-chat-job]'))jobId=e.target.value;
  };
  root.onsubmit=event=>{
    if(!event.target.matches('[data-ob-compose],[data-ob-chat-form]'))return;
    event.preventDefault();feedback('');
    try{
      if(event.target.matches('[data-ob-compose]')){
        let url=draft.url.trim(),task=draft.task.trim();
        if(!url && /^https:\/\/\S+$/i.test(task)) {url=task;task='';}
        if(url && !task)task=t('Изучить источник','Study source')+' · '+urlHost(url);
        const id=core.enqueue({task,url,manual:draft.manual});
        jobId=id;if(tab!=='map')tab='monitor';draft.task=draft.url='';field('[data-ob-task]').value='';field('[data-ob-url]').value='';
      }else{core.postMessage(field('[data-ob-chat-job]').value,draft.chat.trim());draft.chat='';field('[data-ob-chat]').value='';}
      refresh();
    }catch(err){feedback(err);}
  };
  root.onclick=async event=>{
    if(!core || event.target.closest('dialog,[data-ob-office]'))return;
    const btn=event.target.closest('button'), s=core.snapshot(), j=focusJob(s);
    try{
      if(marked && j && event.target.matches('[data-ob-image]')){
        const rect=event.target.getBoundingClientRect();
        notePoint={x:(event.clientX-rect.left)/rect.width,y:(event.clientY-rect.top)/rect.height};refresh();return;
      }
      if(!btn || btn.type==='submit')return;
      feedback('');
      const act=btn.dataset.obAct;
      if(act in mainTabs()){tab=act;refresh();return;}
      if(btn.hasAttribute('data-ob-agent')){
        const mapView=tab==='map';
        switchRole(btn.dataset.obAgent,s);
        if(mapView){tab='map';office.focusAgent?.(role);}
        refresh();return;
      }
      if(btn.hasAttribute('data-ob-job')){selectJob(btn.dataset.obJob);refresh();return;}
      if(btn.hasAttribute('data-ob-stat')){metric=metric===btn.dataset.obStat?'':btn.dataset.obStat;refresh();return;}
      if(btn.hasAttribute('data-ob-link')){await core.chooseSource(j.links[Number(btn.dataset.obLink)].url);}
      if(btn.hasAttribute('data-ob-photo')){await core.chooseImage(j.images[Number(btn.dataset.obPhoto)].url);}
      switch(act){
        case 'choose-material':if(s.activeId){selectJob(s.activeId);role='collector';}break;
        case 'settings':settings();break;
        case 'start':jobId='';follow=true;await core.start();break;
        case 'stop':await core.stop();break;
        case 'pause':await(s.paused?core.resume():core.pause());break;
        case 'retry':{
          if(j.imageData || j.analysis) {
            const id=core.enqueue({task:j.task,url:j.sourceUrl || j.url,manual:true});
            selectJob(id);
          }else await core.retry(j.id,{manual:true});
          break;
        }
        case 'continue':await core.retry(j.id);break;
        case 'revise':await core.retry(j.id,{manual:true});break;
        case 'remove':{
          const gen=store.generation;
          if(await ui.confirm(t('Удалить задание и его материалы?','Remove this task and its findings?'),{detail:j.task,danger:true}) && gen===store.generation){
            core.remove(j.id);jobId='';follow=true;
          }
          break;
        }
        case 'scroll-down':case 'scroll-up':await core.scroll(act==='scroll-down'?550:-550);break;
        case 'show-browser':case 'original':case 'source':{
          const browser=window.sf.observatory;
          const inspectImage=act==='original' || (act==='show-browser'&&role!=='collector'&&raster(j?.imageData));
          const live=!inspectImage&&act==='show-browser' && j?.id===s.activeId;
          const response=live?await browser.show():await browser.showSource(inspectImage?j.selectedImage:j.sourceUrl||j.url);
          if(!response?.ok)throw Error(response?.error || t('Окно недоступно','Window unavailable'));
          break;
        }
        case 'mark':
          marked=!marked;notePoint=null;draft.note='';
          monitor(s,j);
          if(marked)field('.ob-photo-wrap[data-marking="true"]')?.scrollIntoView({block:'nearest'});
          return;
        case 'save-note':{
          const map=field('[data-ob-map]').value;
          if(!map || !notePoint || !draft.note.trim())throw Error(t('Выбери точку, локацию и введи текст.','Choose a point, a location and enter a note.'));
          core.annotate(j.id,{mapId:map,...notePoint,text:draft.note.trim()});marked=false;notePoint=null;draft.note='';break;
        }
      }
      refresh();
    }catch(err){feedback(err);}
  };
  return {
    show(target){
      if(generation!==store.generation){reset();generation=store.generation;}
      host=target;
      if(!core){
        core=createObservatory({store,getSettings:()=>ui.settings,browser:window.sf.observatory,ai:window.sf.ai,onChange:refresh});
        unsubscribe=window.sf.observatory.onEvent?.(receiveFrame);
        loadPortraits().then(refresh);
        if(!officeArt)window.sf.agentOfficeArt?.().then(art=>{officeArt=art || {};refresh();}).catch(()=>{});
      }
      if(root.parentElement!==target)target.replaceChildren(root);
      render();
    },
    hide(){host=null;office?.hide();clearTimeout(frameTimer);frameTimer=0;root.remove();},
    refresh,reset,
    forLocation(id){mapFilter=id;tab='board';refresh();},
  };
}

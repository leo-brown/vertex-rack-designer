import {$,button,setupFullscreen} from '../ui.js';
import {validateWorkspace} from '../workspace.js';
import {demoLinkId} from '../navigation.js';
import {roomRoutes} from '../core/routes.js';
import {checkDemo,duration,shot,demoLayers,allLayers} from '../core/demo.js';
import {roomView} from '../render/room-view.js';
import {cableId,endName} from './annotations.js';
import {player,readVoice} from './playback.js';

function clock(seconds) {
  const ticks=Math.round(seconds*10);
  return Math.floor(ticks/600)+':'+(ticks%600/10).toFixed(1).padStart(4,'0');
}
const template=`
  <div class="film-heading">
    <strong id="film-title">Room demo</strong>
    <select aria-label="Saved demos" id="film-list"></select>
    <input id="film-name" aria-label="Demo title" maxlength="100" placeholder="Demo title">
    <button id="film-save">Save demo</button>
    <button id="film-close" aria-label="Close editor">Done</button>
  </div>
  <div class="film-body">
    <div class="screen">
      <div class="matte">
        <div class="picture workspace">
          <canvas id="film-camera" aria-label="Drag to orbit, right-drag to pan and scroll to zoom"></canvas>
          <canvas id="film-caption" width="1280" height="720" aria-hidden="true"></canvas>
        </div>
      </div>
      <div class="transport">
        <button id="film-play" class="primary">Play demo</button>
        <input type="range" id="film-seek" aria-label="Demo time" min="0" step=".01" value="0">
        <output id="film-clock"></output>
        <button id="film-full">Full screen</button>
      </div>
      <div class="film-edit">
        <div class="film-row">
          <button id="film-fit">Fit view</button>
          <button id="film-original">Room view</button>
          <button id="film-add" class="primary">+ Capture view</button>
        </div>
        <p>Drag to orbit, right-drag to pan and scroll to zoom. Capture a new shot or replace the selected view.</p>
      </div>
      <div id="film-message" role="status"></div>
    </div>
    <div class="film-panel">
      <div class="heading"><h2>Camera shots</h2><span id="film-total"></span></div>
      <div id="film-shots"></div>
      <div class="film-fields">
        <label>Arrive at (s)<input type="number" step=".1" min="0" max="600" id="film-at"></label>
        <label>Pan for (s)<input type="number" step=".1" min="0" max="600" id="film-pan"></label>
      </div>
      <label>Caption<input id="film-text" maxlength="100" placeholder="Optional on-screen text"></label>
      <label class="switch"><input type="checkbox" id="film-dark"> Lights off for this shot</label>
      <label class="switch"><input type="checkbox" id="film-power-off"> Equipment indicators off</label>
      <details id="film-layers"><summary>Visible layers</summary>
        <p>The room stays visible. Clear all layers to show the empty room.</p>
        ${Object.entries(demoLayers).map(([id,name])=>`<label class="switch"><input type="checkbox" value="${id}"> ${name}</label>`).join('')}
      </details>
      <label class="switch"><input type="checkbox" id="film-sound"> Reveal sound on arrival</label>
      <div class="film-row"><button id="film-replace">Replace view</button><button id="film-remove" class="danger">Remove shot</button></div>
      <label class="film-row">Final hold (s)<input id="film-hold" min=".1" max="600" step=".1" type="number"></label>
      <details id="film-traces"><summary>Cable highlights <span id="film-count"></span></summary>
        <label>End-to-end fibre trace<select id="film-trace"></select></label>
        <p>Trace a connected fibre through its splices. Keep it selected across shots to follow the pulse.</p>
        <p>Choose up to four cables. Pick an end for its label, or leave the label blank to trace just the route.</p>
        <div id="film-marks"></div>
        <select aria-label="Highlight a cable" id="film-cable"></select>
      </details>
      <details><summary>Voiceover <span id="film-length"></span></summary>
        <p>Narration starts at 0:00. Choose an audio file up to 4 MB, or record here.</p>
        <input type="file" accept="audio/*" aria-label="Voiceover file" id="film-file">
        <div class="film-row"><button id="film-record">Record voice</button><button id="film-clear">Remove voice</button></div>
      </details>
      <details id="film-music" hidden><summary>Backing music <span id="film-level"></span></summary>
        <label>Level (dB)<input id="film-gain" type="range" min="-60" max="0" step="1"></label>
        <p>Move fully left to mute. Replacing the voice keeps this track.</p>
      </details>
      <label class="switch" id="film-live-setting"><input type="checkbox" id="film-live"> Use the latest saved room layout whenever the public link opens</label>
      <label class="switch" id="film-privacy"><input type="checkbox" id="film-hide-fibres"> Exclude individual fibre labels from the public link</label>
      <div class="film-row"><button id="film-video">Download video</button><button id="film-share" class="primary">Publish link</button></div>
      <div id="film-public" hidden>
        <p>Anyone with this link can play the last published version.</p>
        <input id="film-url" readonly aria-label="Public demo link">
        <div class="film-row"><button id="film-copy">Copy link</button><button id="film-revoke">Revoke link</button></div>
      </div>
      <button class="link danger" id="film-delete">Delete demo</button>
    </div>
  </div>`;

let studio;
// Reuse one WebGL context across editing sessions. Each open rebuilds the
// room from the current layout and releases the old scene on dismissal.
function surface(guest) {
  if (studio) return studio;
  const root=document.createElement(guest?'div':'dialog');
  root.id='demo';
  root.setAttribute('aria-labelledby','film-title');
  root.innerHTML=template;
  if (guest) {
    root.className='cinema';
    root.querySelector('.film-panel').remove();
    root.querySelector('.film-edit').remove();
    root.querySelector('.film-heading').replaceChildren(root.querySelector('strong'));
    document.body.replaceChildren(root);
    document.body.classList.remove('loading');
  } else document.body.append(root);
  const view=roomView($('film-camera'));
  const message=text=>$('film-message').textContent=text;
  const seek=$('film-seek'),play=$('film-play'),screen=root.querySelector('.screen');
  const panel=root.querySelector('.film-panel');
  let demo,exporting=false,resume=false;
  const clockLabel=$('film-clock');
  // Disable changes to the timeline during playback and real-time recording.
  function update(time,active=false,saving=false) {
    if (time!==null) {
      const end=duration(demo);
      if (Number(seek.max)!==end) seek.max=end;
      seek.value=time;
      const text=clock(time)+' / '+clock(end);
      if (text!==clockLabel.textContent) clockLabel.textContent=text;
    }
    if (active===root.classList.contains('running')) return;
    exporting=saving;
    root.classList.toggle('running',active);
    play.textContent=saving?'Cancel export':active?'Pause':'Play demo';
    seek.disabled=saving;
    if (!root.classList.contains('cinema'))
      for (const el of root.querySelectorAll('.film-panel,.film-heading,.film-edit')) el.inert=active;
    if (!active) message('');
  }
  const transport=player(view,$('film-caption'),update,message);
  function jump(seconds,scrub=false,cue) {
    transport.stop();
    resume=scrub;
    if (cue) {
      transport.write(cue);
      view.showPose(cue);
    } else transport.seek(demo,seconds);
    update(seconds);
  }
  function start(save=false) {
    if (transport.active) return transport.stop();
    message('');
    const from=save || !resume || seek.valueAsNumber>=duration(demo)-.01?0:seek.valueAsNumber;
    resume=true;
    transport.play(demo,from,save).catch(e=>message(e.message));
  }
  play.onclick=()=>start();
  seek.oninput=()=>jump(seek.valueAsNumber,true);
  if (!guest) $('film-video').onclick=()=>start(true);
  const full=$('film-full');
  full.innerHTML='<span>Full screen</span>';
  const fullscreen=setupFullscreen(screen,full,()=>{});
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden && transport.active) {
      const cancelled=exporting;
      transport.stop();
      if (cancelled) message('Export cancelled because the tab was hidden.');
    }
  });
  studio={root,view,panel,message,jump,transport,update,fullscreen,start,
    load(next) {demo=checkDemo(next);resume=false;}
  };
  return studio;
}

// Guest playback does not start an editor session or read any private data.
export async function openDemo() {
  window.addEventListener('hashchange',()=>location.reload());
  const status=$('connect-message');
  const link=demoLinkId(location.hash);
  if (!link) {
    status.textContent='This demo link is incomplete or invalid. Copy the full link, including the # and the ID after it.';
    return;
  }
  if (location.hash!=='#'+link) history.replaceState(history.state,'','#'+link);
  status.textContent='Loading the 3D demo and audio…';
  try {
    const response=await fetch('workspace.php',{method:'POST',credentials:'omit',cache:'no-store',
      referrerPolicy:'no-referrer',headers:{'Content-Type':'application/json','X-Vertex-Workspace':'1'},
      body:JSON.stringify({action:'demoPlay',link})});
    if (response.status===404) throw Error('This demo is unavailable or its link has been revoked.');
    if (!response.ok) throw Error('The demo could not load. Please reload to try again.');
    const {workspace,demo}=await response.json();
    const {rooms,racks,rackIds}=validateWorkspace(workspace,true);
    const map=new Map(rackIds.map((id,i)=>[id,racks[i]]));
    $('connect-title').textContent=document.title=demo.title;
    status.textContent='Preparing the 3D room…';
    // Paint the loading state before building the room on the main thread.
    await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
    const ui=surface(true);
    const links=roomRoutes(rooms[0],map);
    ui.transport.bind(links);
    ui.view.draw(rooms[0],map,-1,true,false,true,links);
    ui.load(demo);
    ui.jump(0);
    $('film-title').textContent=demo.title;
  } catch (error) {
    const text=$('connect-message') || $('film-message');
    text.textContent=error.message;
  }
}

// Private preview uses the current room and never opens the public player.
export function previewDemo(room,racks,links,demo,settings) {
  const ui=surface(false);
  const {root,view,transport}=ui;
  if (root.open) return;
  checkDemo(demo);
  root.classList.add('cinema');
  $('film-title').textContent=demo.title;
  const done=$('film-close');
  done.setAttribute('aria-label','Close demo');
  function close() {
    transport.stop();
    ui.fullscreen(false);
    root.close();
    root.classList.remove('cinema');
    $('film-title').textContent='Room demo';
    done.setAttribute('aria-label','Close editor');
    transport.bind([]);
    view.clear();
  }
  done.onclick=close;
  root.oncancel=e=>{e.preventDefault();close();};
  root.showModal();
  transport.bind(links);
  view.draw(room,racks,-1,true,false,true,links,undefined,settings);
  ui.load(demo);
  ui.start();
}

export async function editDemo(room,racks,links,initial,{request,server,record:saved,settings}) {
  const ui=surface(false);
  const {root,view,panel,message,jump,transport,update}=ui;
  if (root.open) return;
  const list=$('film-list'),name=$('film-name'),shots=$('film-shots');
  // Reused row callbacks belong to this editor session only.
  shots.replaceChildren();
  let demo,chosen,dirty=false,busy=false,meta,recorder;
  const ask=(action,params={})=>request({...meta,action,...params});
  const current=()=>demo.shots[chosen];
  const layers=[...$('film-layers').querySelectorAll('input')];
  const changed=()=>{ dirty=true;$('film-save').textContent='Save demo';message(''); };
  const discard=()=>!dirty || confirm('Discard unsaved demo changes?');

  // Edits to published demos stay private until explicit republication.
  function publication() {
    $('film-share').hidden=!server;
    $('film-privacy').hidden=!server;
    $('film-live-setting').hidden=!server;
    $('film-live').checked=!!demo.liveLayout;
    $('film-hide-fibres').checked=!!demo.hideFibreLabels;
    $('film-delete').hidden=!meta.id;
    $('film-public').hidden=!meta.link;
    $('film-share').textContent=meta.link?'Republish':'Publish link';
    $('film-url').value=meta.link?location.origin+location.pathname+'?demo#'+meta.link:'';
    $('film-clear').disabled=!demo.voice;
    $('film-music').hidden=!demo.backing;
    if (demo.backing) {
      $('film-gain').value=demo.backingDb;
      $('film-level').textContent=demo.backingDb===-60?' · Muted':' · '+demo.backingDb+' dB';
    }
    $('film-length').textContent=demo.voice?' · '+clock(demo.seconds):'';
  }
  function rows() {
    $('film-total').textContent=clock(duration(demo));
    // Keep row buttons and keyboard focus stable while typing or scrubbing.
    while (shots.children.length>demo.shots.length) shots.lastElementChild.remove();
    demo.shots.forEach((s,i)=>{
      let row=shots.children[i];
      if (!row) {
        row=button('',()=>choose(i));
        row.replaceChildren(document.createElement('strong'),document.createTextNode(''));
        shots.append(row);
      }
      const stamp=clock(s.at),text=s.caption || (i?'Shot '+(i+1):'Opening view');
      if (row.firstChild.textContent!==stamp) row.firstChild.textContent=stamp;
      if (row.lastChild.data!==text) row.lastChild.data=text;
      if (row.getAttribute('aria-pressed')!==String(i===chosen)) row.setAttribute('aria-pressed',i===chosen);
    });
  }
  // Keep annotations on the shot, independent of editable cable properties.
  const routes=new Map(links.filter(l=>l.points).map(l=>[cableId(l),l]));
  const picker=$('film-cable');
  const trace=$('film-trace');
  // The room's routes are fixed for an editing session, even when
  // the selected shot or one of its highlight labels changes.
  const cables=[new Option('Highlight a cable…','')],fibres=[new Option('No fibre trace','')];
  for (const [id,link] of routes) {
    const text=link.ports.map(endName).join(' ↔ ');
    const option=new Option(text,id);
    option.title=text;
    cables.push(option);
    if (link.cable.type==='fibre') fibres.push(new Option(text,id));
  }
  picker.replaceChildren(...cables);
  trace.replaceChildren(...fibres);
  transport.bind(links);
  function marks() {
    const items=current().highlights??[];
    $('film-count').textContent=items.length?' · '+items.length:'';
    picker.hidden=items.length>=4;
    picker.selectedIndex=0;
    $('film-marks').replaceChildren(...items.map((item,i)=>{
      const link=routes.get(item.id);
      const box=document.createElement('div'),end=document.createElement('select');
      end.setAttribute('aria-label','Label endpoint '+(i+1));
      if (link) link.ports.forEach((port,j)=>end.add(new Option(endName(port),j)));
      else end.add(new Option('Cable missing',item.end));
      end.value=item.end;
      const label=document.createElement('input');
      label.setAttribute('aria-label','Endpoint label '+(i+1));
      label.maxLength=80;
      label.value=item.label;
      label.placeholder='Route only';
      label.oninput=()=>{item.label=label.value;changed();transport.write(current());};
      end.onchange=()=>{
        item.end=Number(end.value);
        label.value=endName(link.ports[item.end]).slice(0,80);
        label.oninput();
      };
      const remove=button('×',()=>{items.splice(i,1);changed();marks();transport.write(current());});
      remove.setAttribute('aria-label','Remove highlight '+(i+1));
      box.append(end,label,remove);
      return box;
    }));
  }
  picker.onchange=()=>{
    const link=routes.get(picker.value);
    if (!link) return;
    (current().highlights??=[]).push({id:picker.value,end:0,label:endName(link.ports[0]).slice(0,80)});
    changed();marks();transport.write(current());
  };
  function choose(i) {
    chosen=i;
    const s=current();
    rows();marks();
    const row=shots.children[i];
    if (row.offsetTop<shots.scrollTop || row.offsetTop+row.offsetHeight>shots.scrollTop+shots.clientHeight)
      shots.scrollTop=row.offsetTop;
    $('film-at').value=s.at;
    $('film-pan').value=s.pan;
    $('film-text').value=s.caption;
    $('film-sound').checked=s.sound;
    $('film-dark').checked=!!s.dark;
    $('film-power-off').checked=!!s.powerOff;
    for (const box of layers) box.checked=(s.layers??allLayers).includes(box.value);
    trace.value=s.trace??'';
    if (s.trace && !trace.value) trace.add(new Option('Cable missing',s.trace,false,true));
    $('film-hold').value=demo.hold;
    for (const key of ['at','pan','sound','remove']) $('film-'+key).disabled=!i;
    // Editing a cue should show its finished layers, even at a fade boundary.
    jump(s.at,false,s);
  }
  function load(data) {
    const {demo:next,...record}=data;
    ui.load(next);
    meta=record;
    demo=next;
    list.value=meta.id??'';
    name.value=demo.title;
    dirty=false;
    $('film-save').textContent=meta.id?'Saved':'Save demo';
    publication();
    choose(0);
  }
  const fresh=()=>load({version:0,demo:{title:room.name+' tour',shots:[shot(initial,0)],hold:2.5}});
  async function refresh() {
    const {demos}=await ask('demoList');
    list.replaceChildren(new Option('+ New demo',''),...demos.map(d=>new Option(d.title,d.guid)));
    list.value=meta.id??'';
  }
  // Lock the editor while a versioned request is in flight.
  function task(action) {
    return async()=>{
      if (busy || transport.active) return;
      busy=true;
      root.inert=true;
      message('');
      try { await action(); }
      catch (e) {
        message(e.status===409?'The demo or room changed in another tab. Reload before publishing.':e.message);
        list.value=meta.id??'';
      } finally { busy=false;root.inert=false; }
    };
  }
  async function save() {
    if (meta.id && !dirty) return;
    Object.assign(meta,await ask('demoSave',{demo:checkDemo(demo)}));
    dirty=false;
    $('film-save').textContent='Saved';
    publication();
    await refresh();
    message(server?'Private draft saved.':'Saved in this browser.');
  }
  name.oninput=()=>{demo.title=name.value;changed();};
  $('film-live').onchange=e=>{demo.liveLayout=e.target.checked;changed();};
  $('film-hide-fibres').onchange=e=>{demo.hideFibreLabels=e.target.checked;changed();};
  list.onchange=task(async()=>{
    if (!discard()) {list.value=meta.id??'';return;}
    if (!list.value) fresh();
    else load(await ask('demoLoad',{id:list.value}));
  });
  $('film-save').onclick=task(save);
  $('film-delete').onclick=task(async()=>{
    if (!confirm('Delete this demo and revoke its public link?')) return;
    await ask('demoDelete');
    fresh();
    await refresh();
  });
  $('film-share').onclick=task(async()=>{
    const scope=demo.liveLayout?'the latest saved room, including future rack and cable changes':'a snapshot of this room, its racks and cables';
    if (!confirm('Publish this demo? Anyone with the link can access the demo audio and '+scope+'.')) return;
    if (demo.shots.some(s=>(s.trace && !routes.has(s.trace)) || s.highlights?.some(h=>!routes.has(h.id))))
      throw Error('A highlighted cable is missing. Choose another cable or remove that highlight before publishing.');
    await save();
    Object.assign(meta,await ask('demoPublish'));
    publication();
    message('Published. Copy your link below.');
    $('film-url').scrollIntoView({block:'nearest'});
  });
  $('film-copy').onclick=async()=>{
    const field=$('film-url');
    field.select();
    try {await navigator.clipboard.writeText(field.value);message('Link copied.');}
    catch {message('Select and copy the link.');}
  };
  $('film-revoke').onclick=task(async()=>{
    if (!confirm('Stop access through this public link?')) return;
    Object.assign(meta,await ask('demoRevoke'));
    publication();
    message('Link revoked.');
  });

  // A new shot gets a short reveal and a pause by default. Changing the
  // timestamp never silently moves or deletes the neighbouring shots.
  $('film-add').onclick=()=>{
    const at=demo.shots.at(-1).at+4;
    const next=shot(view.pose(),Math.round(at*10)/10);
    if (current().layers) next.layers=[...current().layers];
    if (current().dark) next.dark=true;
    if (current().powerOff) next.powerOff=true;
    demo.shots.push(next);
    try { checkDemo(demo); }
    catch (e) {demo.shots.pop();message(e.message);return;}
    changed();choose(demo.shots.length-1);
  };
  $('film-fit').onclick=()=>view.fit();
  $('film-original').onclick=()=>view.showPose(initial);
  $('film-replace').onclick=()=>{Object.assign(current(),view.pose());changed();choose(chosen);message('View replaced.');};
  $('film-remove').onclick=()=>{demo.shots.splice(chosen,1);changed();choose(chosen-1);};
  $('film-text').oninput=e=>{current().caption=e.target.value;changed();transport.write(current());rows();};
  $('film-layers').onchange=()=>{
    const visible=layers.filter(box=>box.checked).map(box=>box.value);
    if (visible.length===allLayers.length) delete current().layers;
    else current().layers=visible;
    changed();transport.write(current());
  };
  $('film-dark').onchange=e=>{current().dark=e.target.checked;changed();transport.write(current());};
  $('film-power-off').onchange=e=>{current().powerOff=e.target.checked;changed();transport.write(current());};
  trace.onchange=()=>{
    if (trace.value) current().trace=trace.value;
    else delete current().trace;
    changed();transport.write(current());
  };
  $('film-sound').onchange=e=>{current().sound=e.target.checked;changed();};
  for (const field of ['at','pan','hold']) $('film-'+field).onchange=e=>{
    const object=field==='hold'?demo:current(),before=object[field];
    object[field]=e.target.valueAsNumber;
    try { checkDemo(demo); }
    catch (error) {object[field]=before;e.target.value=before;message(error.message);return;}
    changed();choose(chosen);
  };

  function voice(clip) {
    delete demo.voice;
    delete demo.seconds;
    if (clip) Object.assign(demo,clip);
    changed();publication();
    $('film-hold').value=demo.hold;
    rows();update(0);jump(0);
  }
  $('film-file').onchange=task(async()=>{
    const file=$('film-file').files[0];
    $('film-file').value='';
    if (file) voice(await readVoice(file));
  });
  $('film-clear').onclick=()=>voice(null);
  $('film-gain').oninput=e=>{
    demo.backingDb=e.target.valueAsNumber;
    changed();publication();
  };
  const record=$('film-record');
  record.hidden=!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder;
  record.onclick=async()=>{
    if (recorder) {recorder.stop();return;}
    if (busy || transport.active) return;
    busy=true;
    let stream,timeout,raf;
    const controls=root.querySelectorAll('button:not(#film-record),input,select,canvas,summary');
    for (const control of controls) control.inert=true;
    const release=()=>{
      clearTimeout(timeout);
      cancelAnimationFrame(raf);
      view.film(false);
      for (const control of controls) control.inert=false;
      stream?.getTracks().forEach(track=>track.stop());
      recorder=null;busy=false;
      record.textContent='Record voice';
      root.classList.remove('recording');
    };
    try {
      stream=await navigator.mediaDevices.getUserMedia({audio:true});
      const chunks=[];
      recorder=new MediaRecorder(stream,{audioBitsPerSecond:48000});
      recorder.ondataavailable=e=>chunks.push(e.data);
      recorder.onstop=async()=>{
        const clip=new Blob(chunks);
        release();
        await task(async()=>voice(await readVoice(clip)))();
      };
      recorder.onerror=()=>{release();message('Recording failed.');};
      // Follow the camera silently so the microphone never picks up the
      // old narration or reveal effects. Recording may outlast the shots.
      jump(0);
      view.film(true);
      recorder.start();
      const start=performance.now();
      function follow() {
        const time=(performance.now()-start)/1000;
        if (time<=duration(demo)) transport.seek(demo,time);
        update(Math.min(time,duration(demo)));
        message('Recording narration · '+clock(time));
        raf=requestAnimationFrame(follow);
      }
      follow();
      root.classList.add('recording');
      record.textContent='Stop recording';
      timeout=setTimeout(()=>recorder?.stop(),600000);
    } catch (e) {release();message(e.message);}
  };
  const warn=e=>{
    if (dirty || busy || transport.active) {e.preventDefault();e.returnValue=true;}
  };
  window.addEventListener('beforeunload',warn);
  const close=()=>{
    if (busy) return;
    if (transport.active) return transport.stop();
    if (!discard()) return;
    ui.fullscreen(false);
    window.removeEventListener('beforeunload',warn);
    root.close();
    transport.bind([]);
    view.clear();
  };
  $('film-close').onclick=close;
  root.oncancel=e=>{e.preventDefault();close();};
  root.showModal();
  view.draw(room,racks,-1,true,false,true,links,undefined,settings);
  if (!initial) { view.fit();initial=view.pose(); }
  if (saved) load(saved);
  else fresh();
  await task(refresh)();
}

const prefix='vertex-rack-designer-view-v1:';
const roomModes=['orbit','aisle','plan'];
const rackModes=['iso','front','rear','left','right','top','bottom','face','detail'];
function read(key) {
  try { return JSON.parse(localStorage.getItem(prefix+key)); }
  catch { return null; }
}
function write(key,value) {
  try { localStorage.setItem(prefix+key,JSON.stringify(value)); }
  catch { /* Navigation still works in browsers without persistent storage. */ }
}

export function fragment(kind,id,mode,options={}) {
  if (kind==='projects') return '#projects';
  const params=new URLSearchParams();
  for (const [name,value] of Object.entries(options)) if (value!=null) params.set(name,value);
  return '#'+kind+'/'+id+'/'+mode+(params.size?'?'+params:'');
}

export function parsePage(hash) {
  const [path,query]=hash.split('?');
  const [kind,id,mode]=path.slice(1).split('/');
  const params=new URLSearchParams(query);
  const number=name=>params.has(name) ? Number(params.get(name)) : null;
  const grid=params.get('grid')!=='0',full=params.get('full')==='1';
  if (kind==='room' && /^[1-9]\d*$/.test(id)) return {
    kind,id:Number(id),mode:roomModes.includes(mode)?mode:'orbit',place:number('place'),
    grid,full,labels:params.get('labels')!=='0'
  };
  if (kind==='rack' && id) return {
    kind,id,mode:rackModes.includes(mode)?mode:'iso',u:number('u'),socket:number('socket'),
    ...(params.has('side') ? {side:params.get('side')} : {}),
    grid,full,style:['shaded','wireframe'].includes(params.get('style'))?params.get('style'):'colour',
    room:number('room'),from:roomModes.includes(params.get('from'))?params.get('from'):'orbit',
    roomGrid:params.get('roomGrid')!=='0',roomLabels:params.get('roomLabels')!=='0',
    library:params.get('library')
  };
  return {kind:'projects'};
}

export function initialPage() {
  const last=read('page');
  return parsePage(location.hash || (typeof last==='string'?last:'#projects'));
}

// A hash always wins over the last page. Replace selection changes in place,
// so Back navigates between views rather than every item clicked on a rack.
export function navigation(current,open) {
  let restoring=false,queued=false;
  function sync() {
    let hash=current();
    if (hash!=='#projects' && document.querySelector('.workspace.full-screen'))
      hash+=(hash.includes('?')?'&':'?')+'full=1';
    if (location.hash!==hash) {
      const replace=restoring || location.hash.split('?')[0]===hash.split('?')[0];
      history[replace?'replaceState':'pushState'](null,'',hash);
    }
    write('page',hash);
  }
  function restore() {
    restoring=true;
    try {
      open(initialPage());
      sync();
    } finally { restoring=false; }
  }
  function changed() {
    if (restoring || queued) return;
    queued=true;
    queueMicrotask(()=>{queued=false;sync();});
  }
  window.addEventListener('hashchange',restore);
  return {restore,changed};
}

// OrbitControls dollies a perspective camera by moving it relative to the
// target. Saving both vectors preserves orbit, pan and zoom in one snapshot.
export function cameraMemory(camera,orbit,render) {
  let key,dragging=false,moved=false;
  const vec=v=>Array.isArray(v) && v.length===3 && v.every(Number.isFinite);
  function store() {
    if (key && moved) write(key,{position:camera.position.toArray(),target:orbit.target.toArray()});
  }
  orbit.addEventListener('start',()=>{dragging=true;});
  orbit.addEventListener('change',()=>{if (dragging) moved=true;});
  orbit.addEventListener('end',()=>{if (dragging) store();dragging=false;});
  window.addEventListener('pagehide',()=>{if (dragging) store();});
  return {
    get moved(){return moved;},
    reset(){moved=false;if (key) write(key,null);},
    restore(next) {
      key='camera:'+next;
      moved=dragging=false;
      const pose=read(key);
      if (!vec(pose?.position) || !vec(pose?.target)) return;
      camera.position.fromArray(pose.position);
      orbit.target.fromArray(pose.target);
      orbit.update();
      moved=true;
      render();
    }
  };
}

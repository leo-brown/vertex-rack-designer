const prefix='vertex-rack-designer-view-v1:';
const roomModes=['orbit','aisle','plan','fibres','metro','connections'];
const rackModes=['iso','front','rear','left','right','top','bottom','face','detail'];
// Treat missing or unreadable browser preferences as an initial visit.
function read(key) {
  try { return JSON.parse(localStorage.getItem(prefix+key)); }
  catch { return null; }
}

// Keep view preferences local to this browser.
function write(key,value) {
  try { localStorage.setItem(prefix+key,JSON.stringify(value)); }
  catch { /* Navigation still works in browsers without persistent storage. */ }
}

// Encode a project route and omit unset selection fields.
export function fragment(kind,id,mode,options={}) {
  if (kind==='projects') return '#projects';
  const params=new URLSearchParams();
  for (const [name,value] of Object.entries(options)) if (value!=null) params.set(name,value);
  return '#'+kind+'/'+id+'/'+mode+(params.size?'?'+params:'');
}

// Chat clients can include closing Markdown or sentence punctuation in
// a link. Accept exactly one published ID and keep it in the fragment.
export function demoLinkId(hash) {
  let fragment;
  try { fragment=decodeURIComponent(hash).trim(); }
  catch { return null; }
  const match=/^#([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})[*_~`.,!;:?)\]>"'”’]*$/i.exec(fragment);
  return match?match[1].toLowerCase():null;
}

// Decode a deep link and fall back to known camera modes.
export function parsePage(hash) {
  const [path,query]=hash.split('?');
  const [kind,id,mode]=path.slice(1).split('/');
  const params=new URLSearchParams(query);
  // Distinguish a missing parameter from a valid zero index.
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

// Give a direct link priority over the most recently viewed page.
export function initialPage() {
  const last=read('page');
  return parsePage(location.hash || (typeof last==='string'?last:'#projects'));
}

// A hash always wins over the last page. Replace selection changes in place,
// so Back navigates between views rather than every item clicked on a rack.
export function navigation(current,open) {
  let restoring=false,queued=false;
  // Push page transitions and replace changes within the same view.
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

  // Apply the route once, then store the resolved state of the editor.
  function restore() {
    restoring=true;
    try {
      open(initialPage());
      sync();
    } finally { restoring=false; }
  }

  // Combine multiple control updates into one history entry.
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
  // Only restore complete finite 3D coordinates.
  const vec=v=>Array.isArray(v) && v.length===3 && v.every(Number.isFinite);
  // Save a user-adjusted camera separately for each project and view.
  function store() {
    if (key && moved) write(key,{position:camera.position.toArray(),target:orbit.target.toArray()});
  }
  orbit.addEventListener('start',()=>{dragging=true;});
  orbit.addEventListener('change',()=>{if (dragging) moved=true;});
  orbit.addEventListener('end',()=>{if (dragging) store();dragging=false;});
  window.addEventListener('pagehide',()=>{if (dragging) store();});
  return {
    // Keep a manually positioned camera stable across redraws.
    get moved(){return moved;},
    // Forget the current pose when the user requests a fresh fit.
    reset(){moved=false;if (key) write(key,null);},
    // Switch storage keys even when the new view has no saved camera.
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

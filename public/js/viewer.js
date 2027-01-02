import {fibreTable,isFibreView} from './fibre-table.js';
import {visibleTypes,showCableControl} from './cable-filter.js';
import {$,pressed,setPressed,setupFullscreen} from './ui.js';
import {graphics} from './render/graphics.js';
import {validateWorkspace} from './workspace.js';
import {baySide} from './core/room.js';
import {rackRoutes,roomRoutes} from './core/routes.js';
import {displayName,unitRange} from './core/rack.js';
import {devices} from './core/catalog.js';
import {cableInspector} from './editor/connection-editor.js';
import {floorPlan} from './floor-plan.js';

// A link is the only credential here. Never use editor cookies, pairing,
// workspace backups or the editor's last visited page in the viewer.
export async function openViewer() {
  window.addEventListener('hashchange',()=>location.reload());
  $('connect-message').textContent='Opening shared view…';
  let workspace;
  try {
    const response=await fetch('workspace.php',{
      method:'POST',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',
      headers:{'X-Vertex-Workspace':'1','Content-Type':'application/json'},
      body:JSON.stringify({action:'view',link:location.hash.slice(1)})
    });
    if (response.status===404) {
      $('connect-message').textContent='This view-only link is invalid or has been revoked.';
      return;
    }
    if (!response.ok) throw Error();
    workspace=validateWorkspace((await response.json()).workspace,true);
  } catch {
    $('connect-message').textContent='Unable to load the shared design. Please reload to try again.';
    return;
  }
  showDesign(workspace);
}

// Retain the rendering surfaces and navigation controls only. No editor
// actions, keyboard shortcuts, save queue or workspace polling are bound.
function showDesign({racks,rackIds,rooms}) {
  const map=new Map(racks.map((r,i)=>[rackIds[i],r])),room=rooms[0];
  const main=document.querySelector('main'),stage=$('room-stage');
  const controls=document.querySelector('header .actions');
  document.querySelectorAll('aside,dialog,#gallery,#rack-history,#room-history,#door-action,#save-warning').forEach(el=>el.remove());
  $('room-schedule').remove();
  $('room-demo').remove();
  document.querySelector('.brand').removeAttribute('href');
  const title=document.createElement('strong'),badge=document.createElement('span');
  badge.textContent='View only';
  const picker=document.createElement('select');
  picker.setAttribute('aria-label','Explore shared room');
  if (room) {
    picker.add(new Option(room.name,''));
    for (const [id,rack] of map) picker.add(new Option(displayName(rack),id));
    picker.onchange=()=>picker.value?openRack(picker.value):openRoom(mode);
  }
  controls.replaceChildren(badge,room?picker:title);
  document.title=(room?.name??displayName(racks[0]))+' · Vertex Rack Designer';
  document.body.classList.add('viewer');
  document.body.classList.remove('loading');
  // Start each shared visit uncluttered. Preserve toggles while navigating
  // this link without reading or changing the editor's label preference.
  const roomLabels=$('room-labels'),rackLabels=$('rack-labels'),grid=$('room-grid');
  setPressed(roomLabels,false);
  setPressed(rackLabels,false);
  const fullRoom=setupFullscreen(stage,$('room-fullscreen'),()=>{});
  setupFullscreen(main.querySelector('.workspace'),$('fullscreen'),()=>{});
  let roomScene,rackScene,active,mode='orbit',selected=-1;
  const fibres=fibreTable();
  const links=room?roomRoutes(room,map):[];
  const trace=cableInspector(stage,link=>roomScene?.highlight(link));
  const localTrace=cableInspector(main.querySelector('.workspace'),link=>rackScene.highlight(link));
  const plan=floorPlan({room:()=>room,map:()=>map,selection:()=>selected,
    active:()=>!active && mode==='plan',runway:{visible:true},select,openProject:openRack});
  // Highlight a placement without offering a move handle.
  function select(index) {
    selected=index;
    if (mode==='plan') plan.highlight();
    else roomScene.select(index);
  }
  // Reuse the room scene across view switches.
  function overlays() {
    if (mode==='plan') return plan.draw();
    const types=visibleTypes($('room-routes'),trace);
    roomScene?.options(pressed(grid),pressed(roomLabels),true,types);
  }
  for (const id of ['room-grid','room-labels','room-routes']) $(id).onclick=overlays;
  showCableControl($('room-routes'),links,racks);
  $('room-fit').onclick=()=>roomScene?.fit();
  for (const b of document.querySelectorAll('[data-room]')) b.onclick=()=>openRoom(b.dataset.room);
  // Show only the room received from the link, including on WebGL fallback.
  async function openRoom(next) {
    trace.close(); localTrace.close(); rackScene?.stopFlashing();
    active=null;
    picker.value='';
    mode=next;
    main.hidden=true;
    $('room-editor').hidden=false;
    const flat=mode==='plan';
    $('room-scene').hidden=$('room-fit').hidden=flat;
    $('floor').hidden=!flat;
    for (const b of document.querySelectorAll('[data-room]')) b.setAttribute('aria-pressed',b.dataset.room===mode);
    $('room-hint').textContent=flat?'Select a rack or bay to open it':'Double-click a rack or bay to open · Drag to orbit · Scroll to zoom';
    if (isFibreView(mode)) return fibres.show(room,map,links,mode);
    fibres.hide();
    if (flat) return plan.draw();
    try {
      const {roomView}=await graphics('room');
      if (active || next!==mode) return;
      if (!roomScene) {
        roomScene=roomView($('room-scene'),select,openRack,trace.show);
        roomScene.draw(room,map,selected,pressed(grid),pressed(roomLabels),true,links);
      }
      roomScene.select(selected);
      overlays();
      roomScene.open(room.guid,mode);
    } catch {
      openRoom('plan');
      $('room-hint').textContent='3D unavailable · Select a rack or bay on the plan';
    }
  }
  // Change camera and shading independently of the underlying design.
  function orient(preset) {
    $('camera').value=preset;
    for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed',b.dataset.view===preset);
    rackScene?.orient(preset);
  }
  for (const b of document.querySelectorAll('[data-view]')) b.onclick=()=>orient(b.dataset.view);
  for (const b of document.querySelectorAll('[data-style]')) b.onclick=()=>{
    for (const other of document.querySelectorAll('[data-style]')) other.setAttribute('aria-pressed',b===other);
    rackScene?.style(b.dataset.style);
  };
  $('camera').onchange=()=>orient($('camera').value);
  $('fit-view').onclick=()=>rackScene?.fit();
  $('grid').onclick=()=>rackScene?.setGrid(pressed($('grid')));
  rackLabels.onclick=$('rack-routes').onclick=()=>{
    const types=visibleTypes($('rack-routes'),localTrace);
    rackScene?.overlays(pressed(rackLabels),types);
  };
  // Clicking a chassis shows its label and mounting position.
  function inspect(item) {
    $('notice').textContent=unitRange(item)+' · '+(item.label || devices[item.type].name);
    rackScene.update(map.get(active),item);
  }
  // A standalone rack has no room data, even when also used in a private room.
  async function openRack(id) {
    if (!map.has(id)) return;
    if (document.fullscreenElement===stage) await document.exitFullscreen();
    fullRoom(false);
    trace.close(); localTrace.close();
    active=id;
    const rack=map.get(id);
    title.textContent=displayName(rack)+' · '+rack.units+'U';
    picker.value=id;
    $('room-editor').hidden=true;
    main.hidden=false;
    $('notice').textContent='';
    try {
      const {createView}=await graphics('rack');
      if (active!==id) return;
      rackScene??=createView($('scene'),inspect,localTrace.show);
      const cables=rackRoutes(id,map,rooms);
      showCableControl($('rack-routes'),cables,[rack]);
      rackScene.setProject('shared/'+rack.guid,baySide(rooms,id));
      rackScene.connections(cables);
      rackScene.update(rack);
      $('rack-routes').onclick();
      $('grid').onclick();
      orient('iso');
    } catch { $('notice').textContent='3D view unavailable. Please enable WebGL.'; }
  }
  if (room) openRoom(mode);
  else openRack(rackIds[0]);
}

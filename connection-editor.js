import {$,button,svg} from './ui.js';
import {fibre,fibrePorts,portKey,readCables} from './cables.js';
import {roomRoutes,rackRoutes} from './routes.js';

// Remember display choices in this browser without changing a shared layout.
export function preference(id,refresh,mirrorId) {
  const box=$(id),key='vertex-view:'+id;
  const mirror=mirrorId && $(mirrorId);
  try {
    const saved=localStorage.getItem(key);
    if (saved!==null) box.checked=saved!=='off';
    else if (!box.checked) localStorage.setItem(key,'off');
  } catch {}
  // Keep the overlay usable even when the browser blocks local storage.
  box.onchange=()=>{
    try { localStorage.setItem(key,box.checked?'on':'off'); } catch {}
    refresh();
  };
  if (mirror) {
    mirror.checked=box.checked;
    box.addEventListener('change',()=>{mirror.checked=box.checked;});
    mirror.addEventListener('change',()=>{
      box.checked=mirror.checked;
      box.onchange();
    });
  }
  return box;
}

// Format measured distances separately from the purchased lead length.
const metres=n=>Number((n/1000).toFixed(2))+' m';
// Report slack even when the physical cable is shorter than the calculated run.
const estimate=link=>link.error || (metres(link.used)+' route · '+metres(Math.abs(link.spare))+(link.spare<0?' short':' spare'));

// Keep the selection inside the viewport, including full screen and mobile.
// All labels originate in project data, so insert them as text only.
export function cableInspector(workspace,highlight) {
  const panel=document.createElement('div');
  panel.className='trace';
  panel.setAttribute('role','region');
  panel.setAttribute('aria-label','Cable details');
  panel.hidden=true;
  workspace.append(panel);
  // Release the highlight before hiding or replacing a route.
  function close() {
    if (panel.hidden) return;
    panel.hidden=true;
    highlight(null);
  }
  document.addEventListener('keydown',e=>{if (e.key==='Escape') close();});
  // Keep the trace visible during a drag so the route can be followed in 3D.
  let start;
  workspace.addEventListener('pointerdown',e=>{
    start=panel.hidden || panel.contains(e.target)?null:e;
  });
  workspace.addEventListener('pointerup',e=>{
    if (start?.pointerId===e.pointerId && Math.hypot(e.clientX-start.clientX,e.clientY-start.clientY)<=5) close();
    start=null;
  },true);
  // Show both physical endpoints even in a cropped rack view.
  function show(link) {
    panel.replaceChildren();
    const heading=document.createElement('strong');
    heading.textContent=link.battery?.name || fibre.name;
    const dismiss=button('×',close);
    dismiss.setAttribute('aria-label','Close cable details');
    panel.append(dismiss,heading);
    for (const [i,port] of link.ports.entries()) {
      const row=document.createElement('div'),letter=document.createElement('b');
      letter.textContent=i?'B':'A';
      row.append(letter,(link.localName?link.localName+' · ':'')+(port?.title || 'Disconnected'));
      panel.append(row);
    }
    const meta=document.createElement('small');
    meta.textContent=link.battery?'Rear power · '+link.battery.projection+' mm projection':
      metres(link.cable.length)+' lead · '+estimate(link);
    if (link.error || link.spare<0) meta.className='short';
    panel.append(meta);
    if (link.room && !link.error) {
      const via=document.createElement('small');
      via.textContent=link.room.name+' · via overhead runway';
      panel.append(via);
    }
    panel.hidden=false;
    highlight(link);
    dismiss.focus({preventScroll:true});
    if (panel.getBoundingClientRect().top<0) panel.scrollIntoView({block:'center'});
  }
  return {show,close};
}

// A transparent hit stroke is wider than the visible line on touch screens.
export function cablePlan(room,links,select) {
  const layer=svg('svg',{class:'runway cable-plan','aria-hidden':true,viewBox:[0,0,room.width,room.depth].join(' ')});
  for (const [index,link] of links.entries()) {
    const {points}=link;
    if (!points?.length) continue;
    const path=points.map(([x,,z])=>x+','+z).join(' ');
    const route=svg('g',{class:'cable-route','data-index':index});
    route.onclick=()=>select(link);
    layer.append(route);
    for (const [stroke,width] of [['transparent',7],['#705010',5],[fibre.jacket,3]])
      route.append(svg('polyline',{points:path,fill:'none',stroke,'stroke-width':width,'vector-effect':'non-scaling-stroke'}));
    for (const [x,,z] of [points[0],points.at(-1)])
      route.append(svg('circle',{cx:x,cy:z,r:32,fill:fibre.connector,stroke:'white','stroke-width':8}));
  }
  return layer;
}

// Build an editor for either local patch cords or links between placed racks.
export function showConnections({room,id,racks,rooms,links,commit,inspect}) {
  const scope=room?'room':'rack',owner=room||racks.get(id);
  const list=$(scope+'-connections');
  list.replaceChildren();
  $(scope+'-link-count').textContent=links.length
    ? links.length+(links.length===1?' cable':' cables')+' · Select a cable to trace it'
    : room?'Link ports in different racks':'Link ports in this rack';
  $(scope+'-routes').parentElement.hidden=!links.length;
  $(scope+'-connect').onclick=()=>edit();
  for (const link of links) {
    const editable=room?!!link.room:!link.room;
    const card=button('',()=>inspect(link));
    card.className='connection';
    const name=document.createElement('strong'),detail=document.createElement('span'),length=document.createElement('small');
    name.textContent=link.ports.map(p=>p?.title??'Disconnected').join(' ↔ ');
    detail.textContent=metres(link.cable.length)+' · Duplex LC/UPC';
    length.textContent=estimate(link);
    if (link.error || link.spare<0) length.className='short';
    card.append(name,detail,length);
    if (!editable) card.append(link.room?'Edit in '+link.room.name:'Edit in rack '+link.localName);
    list.append(card);
    if (editable) {
      const change=button('Edit cable',()=>edit(link.cable));
      change.className='link';
      list.append(change);
    }
  }

  // Assign IDs only to the selected devices and only after a successful save.
  function edit(original) {
    const dialog=$('connection-dialog'),form=$('connection-form');
    const selects=[$('cable-a'),$('cable-b')],length=$('cable-length'),info=$('cable-estimate');
    const occupied=new Set(),ids=new Map(),options=[];
    const projects=room?room.places.map(p=>p.id).filter(Boolean):[id];
    for (const rackId of projects) {
      const rack=racks.get(rackId);
      for (const c of rack.cables??[]) if (c!==original)
        for (const end of c.ends) occupied.add(portKey({...end,rack:rackId}));
      for (const r of room?[room]:rooms) for (const c of r.cables??[]) if (c!==original)
        for (const end of c.ends) occupied.add(portKey(end));
      for (const port of fibrePorts(rack,room?rackId:undefined)) {
        if (!port.end.device) {
          if (!ids.has(port.item)) ids.set(port.item,crypto.randomUUID());
          port.end.device=ids.get(port.item);
        }
        if (!occupied.has(portKey({...port.end,rack:rackId}))) options.push(port);
      }
    }
    $('cable-heading').textContent=original?'Edit fibre':'Connect fibre';
    $('cable-type').textContent=fibre.name+(room?' · Via runway':' · Within rack');
    $('cable-remove').hidden=!original;
    // Remove just this cord without deleting its devices or the physical runway.
    $('cable-remove').onclick=()=>{
      commit({...owner,cables:owner.cables.filter(c=>c!==original)},new Map());
      dialog.close();
    };
    for (const [i,field] of selects.entries()) {
      field.replaceChildren(new Option('Choose a free 100G port…',''),...options.map(p=>new Option(p.title,portKey(p.end))));
      field.value=original?portKey(original.ends[i]):'';
    }
    length.value=(original?.length??(room?7000:1000))/1000;
    // Preview against temporary rack copies so cancelling leaves device identities untouched.
    function candidate() {
      const chosen=selects.map(field=>options.find(p=>portKey(p.end)===field.value));
      if (chosen.some(p=>!p)) throw Error(options.length<2?'Two free 100G ports are required.':'Choose both endpoints.');
      const pending=new Map(chosen.filter(p=>ids.has(p.item)).map(p=>[p.item,p.end.device]));
      const cable={type:fibre.id,length:Math.round(length.valueAsNumber*1000),ends:chosen.map(p=>p.end)};
      const cables=[...(owner.cables??[]).filter(c=>c!==original),cable];
      readCables(cables,room?key=>key:undefined);
      const preview=new Map(racks);
      for (const key of projects) {
        const rack=racks.get(key);
        const items=rack.items.map(item=>pending.has(item)?{...item,deviceId:pending.get(item)}:item);
        preview.set(key,{...rack,items});
      }
      const next={...(room||preview.get(id)),cables};
      if (!room) preview.set(id,next);
      const routes=room?roomRoutes(next,preview):rackRoutes(id,preview,[]);
      const route=routes.find(r=>r.cable===cable);
      if (route.error) throw Error(route.error);
      return {next,pending,route};
    }
    // Recalculate the path while choosing ports and before committing.
    function preview() {
      try {
        const result=candidate();
        info.textContent=estimate(result.route);
        info.className=result.route.spare<0?'short':'';
        $('cable-save').disabled=false;
        return result;
      } catch (e) {
        info.textContent=e.message;
        info.className='short';
        $('cable-save').disabled=true;
      }
    }
    form.oninput=preview;
    // Validate the latest selections before applying both ends together.
    form.onsubmit=e=>{
      e.preventDefault();
      const result=preview();
      if (!result) return;
      try { commit(result.next,result.pending);dialog.close(); }
      catch (error) { info.textContent=error.message; }
    };
    $('cable-cancel').onclick=()=>dialog.close();
    preview();
    dialog.showModal();
  }
}

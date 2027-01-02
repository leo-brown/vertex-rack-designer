import {labelEligible} from '../core/label-settings.js';
import {incomingService,servedStreets,servicePort} from '../core/fibre-map.js';
import {trayFibreNumber} from '../core/cassettes.js';
import {linkedIds} from '../core/room.js';
import {revealCable,showCableControl} from '../cable-filter.js';
import {$,metres,pressed,setPressed,button} from '../ui.js';
import {cableFamily,cableSpec,powerLead} from '../core/cables.js';
import {bindTable} from './connection-table.js';
import {editCable} from './cable-form.js';

// Remember display choices in this browser without changing a shared layout.
export function preference(id,refresh,mirrorId) {
  const toggle=$(id),key='vertex-view:'+id;
  const mirror=mirrorId && $(mirrorId);
  try {
    const saved=localStorage.getItem(key);
    if (saved!==null) setPressed(toggle,saved!=='off');
    else if (!pressed(toggle)) localStorage.setItem(key,'off');
  } catch {}
  // Both label controls share a preference. Refresh the active view only.
  function store(button,other) {
    const enabled=pressed(button);
    if (other) setPressed(other,enabled);
    try { localStorage.setItem(key,enabled?'on':'off'); } catch {}
  }
  toggle.onclick=()=>{store(toggle,mirror);refresh();};
  if (mirror) {
    setPressed(mirror,pressed(toggle));
    mirror.addEventListener('click',()=>store(mirror,toggle));
  }
  return toggle;
}

// Report slack even when the physical cable is shorter than the calculated run.
const estimate=link=>link.error || (metres(link.used)+' route · '+metres(Math.abs(link.spare))+(link.spare<0?' short':' spare'));

// Share the same description between connection cards and the 3D inspector.
function description({cable,ports,room,passthrough,via,serviceIds}) {
  const spec=cableSpec(cable);
  if (ports[1]?.captive) return 'IEC power · captive '+ports[1].end.bank;
  if (spec.type==='power') return 'IEC power · '+powerLead(spec.ends).name+(passthrough?' · '+via:'');
  if (spec.type==='dac10') return '10G DAC · SFP+ ↔ SFP+'+(spec.managerSide?' · '+spec.managerSide+' manager':'');
  if (spec.type==='dac') return '40G DAC · QSFP+ ↔ QSFP+';
  if (spec.type==='breakout') return '40G breakout DAC · QSFP+ → 4 × 10G SFP+';
  if (spec.type==='ethernet') {
    const route=passthrough && !room?via:spec.managerSide && spec.managerSide+' manager';
    return 'Ethernet · RJ45'+(route?' · '+route:'');
  }
  if (spec.type==='bundle') return '24F bundle · bare splices'+(spec.managerSide?' · '+spec.managerSide+' manager':'');
  const route=spec.managerSide?' · '+spec.managerSide+' manager':'';
  if (spec.type==='aoc') return '25G AOC · SFP28 ↔ SFP28'+route;
  const tags=serviceIds?.map(id=>' · #'+id).join('')??'';
  return (spec.mode==='simplex'?'Simplex':'Duplex')+' · '+spec.ends.map(e=>e.termination).join(' ↔ ')+route+tags;
}

// Include text for readers who cannot distinguish the jacket colours.
function jacketInfo(cable) {
  const {jacket,diameter}=cableSpec(cable);
  const line=document.createElement('span'),chip=document.createElement('span');
  line.className='cable-info';
  chip.className='jacket';
  chip.style.backgroundColor=jacket;
  line.append(chip,jacket.toUpperCase()+' · Ø '+diameter+' mm');
  return line;
}

// Both toolbars share a preference. A temporary change updates the scenes
// without saving it. A manual click cancels the pending restoration.
export function traceLighting(workspace) {
  const lights=workspace.querySelector('[data-icon="lights"]');
  let restore=false;
  lights?.addEventListener('click',()=>{restore=false;});
  return link=>{
    if (!lights) return;
    const fibre=link && (link.input || cableFamily(link)==='Fibre');
    if (fibre ? !pressed(lights) : !restore) return;
    restore=!!fibre;
    for (const toggle of document.querySelectorAll('[data-icon="lights"]')) setPressed(toggle,!fibre);
    lights.dispatchEvent(new Event('change'));
  };
}

// Keep the selection inside the viewport, including full screen and mobile.
// All labels originate in project data, so insert them as text only.
export function cableInspector(workspace,highlight,edit,openLabels) {
  let selected;
  const lightTrace=traceLighting(workspace);
  const panel=document.createElement('div');
  panel.className='trace';
  panel.setAttribute('role','region');
  panel.setAttribute('aria-label','Cable details');
  panel.hidden=true;
  workspace.append(panel);
  // Release the highlight before hiding or replacing a route.
  function close() {
    if (panel.hidden) return;
    selected=undefined;
    panel.hidden=true;
    highlight(null);
    lightTrace(null);
  }
  document.addEventListener('keydown',e=>{if (e.key==='Escape' && !document.querySelector('dialog[open]')) close();});
  // Keep the trace visible during a drag so the route can be followed in 3D.
  let start;
  workspace.addEventListener('pointerdown',e=>{
    start=panel.hidden || panel.contains(e.target) || e.target.closest('.cable-controls,[data-icon="lights"]')?null:e;
  });
  workspace.addEventListener('pointerup',e=>{
    if (start?.pointerId===e.pointerId && Math.hypot(e.clientX-start.clientX,e.clientY-start.clientY)<=5) close();
    start=null;
  });
  workspace.addEventListener('pointercancel',()=>{start=null;});
  // Show both physical endpoints even in a cropped rack view.
  function show(link) {
    // Canvas picks run before pointerup bubbles here. A second click on
    // the same cable clears it. Switching fibres keeps the room dark.
    const repeat=start && (selected===link || (link.input && link.input===selected?.input));
    start=null;
    if (repeat) return close();
    selected=link;
    panel.replaceChildren();
    const heading=document.createElement('strong');
    const input=link.input;
    heading.textContent=input ? input.name :
      link.cable?.type==='bundle'?'24F fibre bundle':link.battery?.name || description(link);
    const dismiss=button('×',close);
    dismiss.setAttribute('aria-label','Close cable details');
    panel.append(dismiss);
    // View-only links omit the callback. The battery jumper is a fitted
    // accessory, with no editable A/B ports or cable properties.
    if (edit && link.cable) {
      const change=button('Edit',()=>edit(link));
      change.className='trace-edit';
      change.setAttribute('aria-label','Edit cable');
      panel.append(change);
    }
    panel.append(heading);
    for (const [i,port] of link.ports.entries()) {
      const row=document.createElement('div'),letter=document.createElement('b');
      letter.textContent=i?'B':'A';
      letter.setAttribute('aria-label','End '+letter.textContent);
      const name=port?.role && port.routeLabel
        ?[port.rackName,port.role==='modular'?port.device:null,port.routeLabel].filter(Boolean).join(' · ')
        :(link.localName?link.localName+' · ':'')+(port?.title || 'Disconnected');
      row.append(letter,name);
      panel.append(row);
    }
    const meta=document.createElement('small');
    if (input) {
      const element=input.element?' · Element '+input.element:'';
      meta.textContent=input.tubes?input.print+' · '+input.tubes.length+' × 12F':
        '12F sleeve'+element;
    } else meta.textContent=link.battery?'Rear power · '+link.battery.projection+' mm projection':
      metres(link.cable.length)+' lead · '+estimate(link);
    if (link.error || link.spare<0) meta.className='short';
    if (link.cable) panel.append(jacketInfo(link.cable));
    panel.append(meta);
    if (openLabels && labelEligible(link)) {
      const labels=button('Cable labels',()=>openLabels([link]));
      labels.className='link';
      panel.append(labels);
    }
    if (link.room && !link.error) {
      const via=document.createElement('small');
      via.textContent=link.room.name+' · '+link.via;
      panel.append(via);
    }
    if (link.feed) {
      const note=document.createElement('small');
      note.textContent=link.feed.name;
      panel.append(note);
    }
    if (link.through) {
      const next=document.createElement('small');
      next.textContent='Through coupler to '+link.through;
      panel.append(next);
    }
    if (link.cable?.type==='fibre') {
      const patch=link.splices?.find(s=>s.patch)?.patch;
      for (const offset of link.cable.mode==='duplex'?[0,1]:[0]) {
        const row=incomingService(patch?.route??link,(patch?.offset??0)+offset);
        if (!row || !(row.node || row.destination)) continue;
        const n=trayFibreNumber(row.incoming);
        const info=document.createElement('small');
        info.className='trace-path';
        info.textContent=[n===null?null:'F'+n,row.node,servicePort(row.destination),
          servedStreets(row.destination).join(', ')].filter(Boolean).join(' · ');
        panel.append(info);
      }
    }
    for (const splice of link.splices??[]) {
      for (const step of [splice,splice.patch]) {
        if (!step) continue;
        const next=document.createElement('small');
        next.className='trace-path';
        next.textContent='› '+step.title;
        panel.append(next);
      }
    }
    if (!link.error && link.points?.length>1) {
      const fly=button('Fly through',async()=>{
        fly.disabled=true;
        try {
          const {flyThrough}=await import('../render/cable-flight.js');
          if (selected===link && fly.isConnected) flyThrough(link);
        } catch (error) {
          console.error(error);
          fly.textContent='3D unavailable · Retry';
        } finally { fly.disabled=false; }
      });
      fly.className='trace-fly';
      panel.append(fly);
    }
    panel.hidden=false;
    lightTrace(link);
    highlight(link);
    dismiss.focus({preventScroll:true});
    if (panel.getBoundingClientRect().top<0) panel.scrollIntoView({block:'center'});
  }
  return {show,close,get selected(){return selected;}};
}

// Reuse the full editor even when the selected route is cropped to a rack.
export function editTrace(context,cable,picks) {
  editCable(context,cable,estimate,picks);
}

// Build an editor for either local patch cords or links between placed racks.
export function showConnections(context) {
  const {room,links}=context;
  const scope=room?'room':'rack';
  // Explicitly tracing a hidden route should reveal it in the current view.
  const inspect=link=>{
    const toggle=$(scope+'-routes');
    if (!link.error) revealCable(toggle,link);
    context.linker?.cancel();
    context.inspect(link);
  };
  context.linker?.reset(links,picks=>editCable(context,null,estimate,picks),inspect);
  const edit=original=>{
    context.linker?.cancel();
    editCable(context,original,estimate);
  };
  const openTable=bindTable({...context,inspect},edit,description);
  const list=$(scope+'-connections');
  list.replaceChildren();
  $(scope+'-link-count').textContent=links.length
    ? links.length+(links.length===1?' cable':' cables')+' · Select a cable to trace it'
    : room?'Link ports in different racks':'Link ports in this rack';
  const ids=room?room.places.flatMap(linkedIds):[context.id];
  showCableControl($(scope+'-routes'),links,ids.map(id=>context.racks.get(id)));
  $(scope+'-connect').onclick=()=>edit();
  for (const link of links) {
    const editable=room?!!link.room:!link.room;
    const card=button('',()=>inspect(link));
    card.className='connection';
    const name=document.createElement('strong'),detail=document.createElement('span'),length=document.createElement('small');
    name.textContent=link.ports.map(p=>p?.title??'Disconnected').join(' ↔ ');
    detail.textContent=metres(link.cable.length)+' · '+description(link);
    length.textContent=estimate(link);
    if (link.error || link.spare<0) length.className='short';
    card.append(name,detail,jacketInfo(link.cable),length);
    if (!editable) card.append(link.room?'Saved in '+link.room.name:'Saved in rack '+link.localName);
    list.append(card);
    if (editable || (room && ['fibre','ethernet','aoc','dac10','dac','breakout'].includes(cableSpec(link.cable).type))) {
      const change=button('Edit cable',()=>editable?edit(link.cable):context.editLocal(link));
      change.className='link';
      list.append(change);
    }
  }
  return openTable;
}

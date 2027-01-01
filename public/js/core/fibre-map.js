import {connectionPorts} from './ports.js';
import {portKey,socketKeys} from './cables.js';
import {fittedSlots,trayFibreNumber} from './cassettes.js';
import {deviceFor} from './catalog.js';
import {displayName} from './rack.js';
import {linkedIds} from './room.js';
import {bundleFibres,spliceKey} from './routes.js';

// Streets describe services on a PON, not the location of a splitter.
export function servedStreets(port) {
  return port?.end.bank==='PON' ? port.item.ponStreets?.[port.end.port]??[] : [];
}

export function servicePort(port) {
  return port ? port.deviceName+' · '+port.label : '';
}

// Share one lazy trace per room snapshot. Edits rebuild the routes, so a
// repatch cannot carry forward the old device or its streets.
const byContext=new WeakMap();
export function incomingService(link,offset=0) {
  const route=link.fullRoute??link;
  const {context}=route;
  if (route.error || !context?.routes || route.cable?.type!=='fibre') return;
  const port=route.ports.find(p=>p?.frame.odf && p.frame.index===0 && p.end.bank==='panel');
  if (!port) return;
  if (!byContext.has(context)) {
    const index=new Map();
    for (const group of fibreMap(context.room,context.racks,context.routes())) {
      for (const row of group.rows) {
        if (row.incoming.end.device) index.set(portKey(row.incoming.end),row);
      }
    }
    byContext.set(context,index);
  }
  return byContext.get(context).get(portKey({...port.end,rack:port.frame.rackId,port:port.end.port+offset}));
}

// Use physical sockets for duplex pairs and qualify rack-local leads before
// joining them to a room trunk. A failed lead must never imply continuity.
function patchIndex(links) {
  const patches=new Map(),pairs=new Map();
  for (const {cable,ports,error} of links) {
    if (cable.type!=='fibre') continue;
    const keys=ports.map(p=>p?socketKeys({...p.end,rack:p.frame.rackId},cable.mode):[]);
    keys.forEach((side,i)=>side.forEach((key,n)=>{
      if (!error && cable.mode==='duplex' && side.length===2) pairs.set(key,side[1-n]);
      const remote=keys[1-i];
      patches.set(key,error?null:remote[n]??remote[0]);
    }));
  }
  return {patches,pairs};
}

// Index fitted trays by their actual row, including separate A/B splice feeds.
function trayRows(item) {
  const rows=new Map();
  for (const {slot,rows:faces} of fittedSlots(deviceFor(item),item.cassettes)) {
    faces.forEach(({index,suffix},bank)=>rows.set(index,{slot,bank,face:suffix.replace(/^ · /,'')}));
  }
  return rows;
}

// Follow the front patch and rear splice alternately. Keep incomplete paths
// visible, and stop at cycles instead of presenting them as a destination.
function trace(start,ports,patches,splices) {
  const via=[],seen=new Set();
  let key=start,front=true;
  while (key && !seen.has(key)) {
    seen.add(key);
    let next;
    if (front) {
      if (!patches.has(key)) return {via,status:via.length?'Partial':'Unpatched'};
      next=patches.get(key);
    } else {
      const splice=splices.get(key);
      if (!splice) return {via,status:'Partial'};
      next=spliceKey(splice.other.end,splice.n);
    }
    const port=ports.get(next);
    if (!port || seen.has(next)) return {via,status:'Broken'};
    if (port.end.bank!=='panel') return {via,destination:port,status:'Routed'};
    via.push(port);
    key=next;
    front=!front;
  }
  return {via,status:'Unpatched'};
}

// Adjacent 24F trays can span chassis. Group named services within one
// Incoming bay only, and keep unlabelled trays identifiable by position.
export function fibreMap(room,racks,links) {
  const ports=new Map(),groups=new Map(),starts=[];
  const {patches,pairs}=patchIndex(links),splices=bundleFibres(links);
  for (const place of room.places) for (const id of linkedIds(place)) {
    const rack=racks.get(id),incoming=place.odf && place.bays[0]===id;
    const trays=new Map();
    for (const p of connectionPorts(rack,id)) {
      if (p.type!=='fibre') continue;
      const {item,end,tag}=p;
      p.rackName=displayName(rack);
      const key=end.device?portKey(end):null;
      if (key) ports.set(key,p);
      if (end.bank!=='panel') continue;
      // A Cablelink terminates the incoming cable directly in the rack.
      // Keep separate chassis distinct even if their service labels match.
      if (deviceFor(item).geometry.cablelink) {
        const groupKey=JSON.stringify([id,'cablelink',item.deviceId??[item.side,item.u]]);
        const name=item.label || p.device;
        if (!groups.has(groupKey)) groups.set(groupKey,{id:groupKey,name,bay:p.rackName,panelNote:item.fibreNotes?.panel??'',rows:[]});
        p.tray='U'+item.u+(item.modules?' · '+p.label.split(' · ')[0]:'');
        starts.push({group:groups.get(groupKey),key,number:end.port,node:'',incoming:p});
        continue;
      }
      if (!item.cassettes) continue;
      if (!trays.has(item)) trays.set(item,trayRows(item));
      const {slot,bank,face}=trays.get(item).get(Math.floor((end.port-1)/24));
      p.tray=['U'+item.u,'C'+(slot+1),face].filter(Boolean).join(' · ');
      p.face=face;
      if (!incoming) continue;
      const name=tag?.service?.trim() || [tag?.code,p.tray].filter(Boolean).join(' · ');
      const groupKey=JSON.stringify([id,name]);
      if (!groups.has(groupKey)) groups.set(groupKey,{id:groupKey,name,bay:p.rackName,colour:tag?.colour,rows:[]});
      const group=groups.get(groupKey);
      const offset=bank*24+p.number-1;
      const number=trayFibreNumber(p);
      starts.push({group,key,number,node:tag?.fibres?.[offset]||'',incoming:p});
    }
  }
  // Wait for all placements to be indexed, regardless of their saved order.
  for (const {group,key,...row} of starts) {
    const {item,end}=row.incoming;
    const note=item.fibreNotes?.[end.port]??'';
    const pairPort=ports.get(pairs.get(key))?.end.port;
    group.rows.push({...row,note,pairPort,...trace(key,ports,patches,splices)});
  }
  for (const group of groups.values()) {
    group.rows.sort((a,b)=>(a.number??Infinity)-(b.number??Infinity) ||
      a.incoming.item.u-b.incoming.item.u || a.incoming.end.port-b.incoming.end.port);
    group.rows.forEach((row,i)=>row.number??=i+1);
    group.routed=group.rows.filter(row=>row.status==='Routed').length;
  }
  return [...groups.values()];
}

// Build once per scene. A physical panel socket joins one front patch to
// one rear splice. Parallel fibres share a jacket, never a connection.
// Mounted item identity keeps repeated cassette numbers in different racks
// separate and also works for unnumbered equipment in a rack preview.
export function fibreTraces(links,inputs) {
  const panels=new Map(),seeds=new Map();
  function socket(item,number) {
    if (!panels.has(item)) panels.set(item,new Map());
    const row=panels.get(item);
    if (!row.has(number)) row.set(number,[]);
    return row.get(number);
  }
  for (const {cable,ports,error} of links) {
    if (error || !['bundle','fibre'].includes(cable.type)) continue;
    const bundle=cable.type==='bundle';
    const count=bundle?24:cable.mode==='duplex'?2:1;
    const fibres=[];
    for (let i=0;i<count;i++) {
      const strand={cable,index:bundle?0:i,nodes:[]};
      fibres.push(strand);
      for (const p of ports) {
        if (!p || (!bundle && p.end.bank!=='panel')) continue;
        const first=bundle?(p.end.port-1)*24+1:p.end.port;
        const node=socket(p.item,first+i);
        node.push(strand);
        strand.nodes.push(node);
      }
    }
    seeds.set(cable,fibres);
  }
  for (const jacket of inputs) {
    const all=[];
    for (const tube of jacket.tubes) {
      const fibres=[];
      for (let i=0;i<12;i++) {
        const node=socket(tube.item,tube.first+i);
        const strand={jacket,tube,nodes:[node]};
        node.push(strand);
        fibres.push(strand);
        all.push(strand);
      }
      seeds.set(tube,fibres);
    }
    seeds.set(jacket,all);
  }

  // Fan out only at the clicked object. A selected strand can light a
  // shared sleeve without selecting its other eleven services.
  return function trace(link) {
    const cables=new Map(),parts=new Set(),visited=new Set();
    const queue=[...(seeds.get(link.input??link.cable)??[])];
    while (queue.length) {
      const strand=queue.pop();
      if (visited.has(strand)) continue;
      visited.add(strand);
      const {cable,index,jacket,tube,nodes}=strand;
      if (cable) cables.set(cable,(cables.get(cable)??0) | (1<<index));
      else {parts.add(tube);parts.add(jacket);}
      for (const node of nodes) for (const next of node)
        if (!visited.has(next)) queue.push(next);
    }
    return {cables,parts};
  };
}

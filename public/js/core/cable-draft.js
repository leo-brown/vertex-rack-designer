import {connectionPorts,supplyPorts,forMode,samePort,withModule} from './ports.js';
import {cableSpec,cableSockets,assemblyBanks,defaults,socketNumbers,pairStart,portKey,readCables,socketKeys} from './cables.js';
import {roomRoutes,rackRoutes} from './routes.js';
import {linkedIds} from './room.js';

// Collect sockets across the two scopes without assigning IDs to saved items.
// A rack may occur in several room designs which share its local patch cords.
function inventory(racks,projects,rooms,room,original) {
  const occupied=new Set(),ids=new Map(),ports=[];
  // Union occupied sockets across rooms without treating independent rooms as one layout.
  function mark(cable,rack) {
    if (cable===original) return;
    for (const key of cableSockets(cable,rack)) occupied.add(key);
  }
  for (const layout of room?[room]:rooms) for (const c of layout.cables??[]) mark(c);
  for (const rackId of projects) {
    const rack=racks.get(rackId);
    for (const c of rack.cables??[]) mark(c,rackId);
    for (const port of connectionPorts(rack,room?rackId:undefined)) {
      if (!port.end.device) {
        if (!ids.has(port.item)) ids.set(port.item,crypto.randomUUID());
        port.end.device=ids.get(port.item);
      }
      port.rackId=rackId;
      port.deviceKey=JSON.stringify([rackId,port.end.device]);
      ports.push(port);
    }
  }
  for (const p of room?.places??[]) if (p.powerId) ports.push(...supplyPorts(p));
  return {ports,occupied,ids};
}

// Preview just the affected racks. Only the chosen devices get IDs on Save.
function withDeviceIds(racks,chosen,pending) {
  const preview=new Map(racks);
  for (const key of new Set(chosen.map(p=>p.rackId))) {
    const rack=racks.get(key);
    if (!rack) continue; // Manager outlets already have stable room addresses.
    const items=rack.items.map(item=>pending.has(item)?{...item,deviceId:pending.get(item)}:item);
    preview.set(key,{...rack,items});
  }
  return preview;
}

// Convert raw 3D clicks to form selections. Preserve the exact picked
// socket separately so switching to simplex restores the correct half.
function pickedCable(picks,ports,occupied) {
  const chosen=picks.map(pick=>pick && ports.find(p=>samePort(p,pick)));
  const ends=chosen.map(p=>p?.end);
  // An IEC inlet picked first occupies the second slot.
  const type=(picks[0]??picks[1]).type;
  if (chosen[0]?.down) return {type,...defaults.power,diameter:12,jacket:chosen[0].colour,ends};
  if (type!=='fibre') return {type,...defaults[type],ends};
  const reserved=new Set();
  const duplex=!picks[0].singleFibre && chosen.every(p=>{
    if (!p) return true;
    if (p.end.bank==='PON') return false;
    for (const key of socketKeys({...pairStart(p.end),rack:p.rackId},'duplex')) {
      if (occupied.has(key) || reserved.has(key)) return false;
      reserved.add(key);
    }
    return true;
  });
  return {type:'fibre',...defaults.fibre,mode:duplex?'duplex':'simplex',ends};
}

// A draft is scoped to one dialog. Temporary IDs survive changes to either
// end while cancellation leaves racks, rooms and undo history untouched.
export function cableDraft({room,id,racks,rooms=[],placementRoom},original,picks) {
  const owner=room||racks.get(id);
  const projects=room?room.places.flatMap(linkedIds):[id];
  const {ports,occupied,ids}=inventory(racks,projects,rooms,room,original);
  const indexed=new Set(ports.map(p=>portKey(p.end)));
  const outgoing=new Set(room?.places.filter(p=>p.odf).map(p=>p.bays[1]));
  const initial=original?cableSpec(original):picks && pickedCable(picks,ports,occupied);

  // A new patch in the room can stay in one rack. Edits retain their owner.
  const allowLocal=type=>!!(room && !original && type!=='bundle');

  // Build the extra RJ45 module choices once per dialog, on demand.
  let ethernetPorts;
  // Apply compatibility first, then reserve both halves of a duplex adaptor.
  function available(index,{type,mode,lead},other) {
    const count=type==='fibre'?mode:type==='breakout'?'breakout':undefined;
    // Offer native RJ45 jacks first, followed by cages with copper modules.
    if (type==='ethernet' && !ethernetPorts) {
      const modules=ports.map(p=>withModule(p,type)).filter(p=>p.copperModule);
      ethernetPorts=ports.filter(p=>p.type==='ethernet').concat(modules);
    }
    const candidates=type==='ethernet'?ethernetPorts:ports;
    return candidates.filter(p=>{
      if (Object.hasOwn(assemblyBanks,type)) {
        if (!assemblyBanks[type][index].includes(p.end.bank) || other?.item===p.item) return false;
        if (!socketNumbers(p.end,count).every(port=>indexed.has(portKey({...p.end,port})))) return false;
      } else if (p.type!==type) return false;
      if (type==='power') {
        if (p.end.bank!==(index?lead.inlet:lead.outlet)) return false;
        if (other?.item===p.item) return false;
      }
      if (type==='bundle') {
        if (index && p.role!=='modular') return false;
        if (!index && (p.role!=='cassette' || !outgoing.has(p.rackId))) return false;
      }
      if (index && other) {
        if (room && !allowLocal(type) && other.rackId===p.rackId) return false;
        if (portKey(other.end)===portKey(p.end)) return false;
      }
      return !socketKeys({...p.end,rack:p.rackId},count).some(key=>occupied.has(key));
    }).map(p=>forMode(p,count)).filter(Boolean);
  }

  // Use rack-local addresses for a lead inside one placement. Cross-rack
  // connections retain qualified endpoints and are owned by the room.
  function preview(chosen,properties,terminations,managers=[]) {
    const local=allowLocal(properties.type) && chosen[0].rackId===chosen[1].rackId;
    const rackId=local?chosen[0].rackId:id;
    const layout=local?racks.get(rackId):owner;
    const ends=chosen.map((port,i)=>{
      const end={...port.end};
      if (local) delete end.rack;
      if (properties.type==='fibre') {
        end.termination=terminations[i];
        if (!rackId && managers[i]) end.managerSide=managers[i];
      }
      return end;
    });
    const cable={...properties,ends};
    // A recorded rate belongs to this circuit, not a repatched lead.
    if (original?.speedMbps && cable.type==='fibre' &&
        ends.every((end,i)=>portKey(end)===portKey(original.ends[i]))) cable.speedMbps=original.speedMbps;
    if (original?.printLabel) cable.printLabel=original.printLabel;
    if (original?.guid) cable.guid=original.guid;
    const current=layout.cables??[];
    const cables=original?current.map(c=>c===original?cable:c):[...current,cable];
    readCables(cables,rackId?undefined:key=>key);

    const pending=new Map(chosen.filter(p=>ids.has(p.item)).map(p=>[p.item,p.end.device]));
    const updated=withDeviceIds(racks,chosen,pending);
    const next={...(rackId?updated.get(rackId):room),cables};
    if (rackId) updated.set(rackId,next);
    const routes=rackId?rackRoutes(rackId,updated,room?[room]:rooms,room??placementRoom):roomRoutes(next,updated);
    const route=routes.find(r=>r.cable===cable);
    if (route.error) throw Error(route.error);
    return {next,pending,route,local,rackId};
  }

  return {owner,initial,available,preview};
}

import {connectionPorts,forMode,samePort} from './ports.js';
import {cableSpec,cableSockets,defaults,portKey,readCables,socketKeys} from './cables.js';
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
  return {ports,occupied,ids};
}

// Preview just the affected racks. Only the chosen devices get IDs on Save.
function withDeviceIds(racks,chosen,pending) {
  const preview=new Map(racks);
  for (const key of new Set(chosen.map(p=>p.rackId))) {
    const rack=racks.get(key);
    const items=rack.items.map(item=>pending.has(item)?{...item,deviceId:pending.get(item)}:item);
    preview.set(key,{...rack,items});
  }
  return preview;
}

// A draft is scoped to one dialog. Temporary IDs survive changes to either
// end while cancellation leaves racks, rooms and undo history untouched.
export function cableDraft({room,id,racks,rooms=[]},original,picks) {
  const owner=room||racks.get(id);
  const projects=room?room.places.flatMap(linkedIds):[id];
  const {ports,occupied,ids}=inventory(racks,projects,rooms,room,original);
  const outgoing=new Set(room?.places.filter(p=>p.odf).map(p=>p.bays[1]));
  const initial=original?cableSpec(original):picks && {
    type:'power',...defaults.power,
    ends:picks.map(pick=>pick && ports.find(p=>samePort(p,pick))?.end)
  };

  // Starting a lead in the room canvas also permits two sockets in one rack.
  const allowLocal=type=>!!(room && picks && type==='power');

  // Apply compatibility first, then reserve both halves of a duplex adaptor.
  function available(index,{type,mode,lead},source) {
    const count=type==='fibre'?mode:undefined;
    return ports.filter(p=>{
      if (p.type!==type) return false;
      if (type==='power') {
        if (p.end.bank!==(index?lead.inlet:lead.outlet)) return false;
        if (index && source?.item===p.item) return false;
      }
      if (type==='bundle') {
        if (index && p.role!=='modular') return false;
        if (!index && (p.role!=='cassette' || !outgoing.has(p.rackId))) return false;
      }
      if (index && source) {
        if (room && !allowLocal(type) && source.rackId===p.rackId) return false;
        if (!room && portKey(source.end)===portKey(p.end)) return false;
      }
      return !socketKeys({...p.end,rack:p.rackId},count).some(key=>occupied.has(key));
    }).map(p=>forMode(p,count)).filter(Boolean);
  }

  // Use rack-local addresses for a lead inside one placement. Cross-rack
  // connections retain qualified endpoints and are owned by the room.
  function preview(chosen,properties,terminations) {
    const local=allowLocal(properties.type) && chosen[0].rackId===chosen[1].rackId;
    const rackId=local?chosen[0].rackId:id;
    const layout=local?racks.get(rackId):owner;
    const ends=chosen.map((port,i)=>{
      const end={...port.end};
      if (local) delete end.rack;
      if (properties.type==='fibre') end.termination=terminations[i];
      return end;
    });
    const cable={...properties,ends};
    if (original?.guid) cable.guid=original.guid;
    const current=layout.cables??[];
    const cables=original?current.map(c=>c===original?cable:c):[...current,cable];
    readCables(cables,rackId?undefined:key=>key);

    const pending=new Map(chosen.filter(p=>ids.has(p.item)).map(p=>[p.item,p.end.device]));
    const updated=withDeviceIds(racks,chosen,pending);
    const next={...(rackId?updated.get(rackId):room),cables};
    if (rackId) updated.set(rackId,next);
    const routes=rackId?rackRoutes(rackId,updated,[]):roomRoutes(next,updated);
    const route=routes.find(r=>r.cable===cable);
    if (route.error) throw Error(route.error);
    return {next,pending,route,local,rackId};
  }

  return {owner,initial,allowLocal,available,preview};
}

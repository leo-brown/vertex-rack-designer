import {supplyId} from './ports.js';
import {readCables,reserve} from './cables.js';
import {readRunway,checkRunway} from './runway.js';
import {postOffset,projections} from './mounting.js';
import {frameSpec,managerFor,frameById,bayModel} from './catalog.js';
import {isBay,frameHeight,isComms,commsWidth,mountingPlane} from './rack.js';

export const faces = ['Towards entrance','Right','Towards far wall','Left'];
// Untiled rooms keep the original light finish until a colour is edited.
export const roomColours = {tiles:'#cedce6',walls:'#e2e8f0'};
// Create an empty room with dimensions in millimetres.
export const newRoom = name=>({name,width:5000,depth:4000,height:2700,places:[]});

// Resolve all project references for a placement, including both ODF bays.
export const linkedIds=p=>p.odf ? p.bays : p.id ? [p.id] : [];

// Bay names are editable. Only the frame placement determines which
// side carries the outside wall. Unplaced projects have no enclosure.
export function baySide(rooms,id) {
  for (const room of rooms) for (const place of room.places) {
    if (place.odf && place.bays.includes(id)) return place.bays[0]===id?-1:1;
  }
  return 0;
}

// Both views give us a point in the axis-aligned footprint, normalised
// from the far left corner. Undo the quarter turn before testing bay edges.
export function projectAt(place,x,z) {
  if (!place.odf) return place.id;
  const model=frameById(place.odf);
  const along=[x,1-z,1-x,z][place.turn];
  const fraction=model.bay.width/model.width;
  if (along<fraction) return place.bays[0];
  if (along>1-fraction) return place.bays[1];
  // The central spool column belongs to the frame itself.
}

// Unplace a frame and its room leads together. Standalone rack projects,
// including their local patching, stay available in the project browser.
export function unplace(room,index) {
  const placement=room.places[index];
  if (!placement) return room;
  const ids=placement.powerId?[supplyId(placement)]:linkedIds(placement);
  const next={...room,places:room.places.filter(p=>p!==placement)};
  if (room.cables) next.cables=room.cables.filter(c=>!c.ends.some(e=>ids.includes(e.rack)));
  return next;
}

// Rotate the physical footprint and resolve its current linked project name.
export function footprint(p,racks) {
  const r = racks.get(p.id);
  const odf=frameById(p.odf);
  const {width,depth} = p.odf ? odf : r || p;
  const across = p.turn%2===1;
  return {
    x:p.x,z:p.z,width:across?depth:width,depth:across?width:depth,
    height:p.odf ? odf.height : r ? frameHeight(r) : p.height ?? 0,
    name:p.label || (p.odf && odf.name) || r?.name || (p.manager ? managerSize(p.width)+' cable manager' : p.space), rack:r
  };
}

// Centre a 150 mm cut-out on each fitted rack's uprights. Unequal
// two-post feet shift the uprights relative to the plan footprint.
export function floorOpenings(room,racks) {
  return room.places.filter(p=>p.floorPort).map(p=>{
    const b=footprint(p,racks);
    const offset=postOffset(b.rack)*(p.turn<2?1:-1);
    return {x:b.x+b.width/2+(p.turn%2?offset:0),
      z:b.z+b.depth/2+(p.turn%2?0:offset),radius:75};
  });
}

// Allow touching edges while rejecting shared floor area.
const overlaps = (a,b)=>a.x<b.x+b.width && b.x<a.x+a.width &&
  a.z<b.z+b.depth && b.z<a.z+a.depth;
// Test the entire rotated footprint against the room walls.
const outside = (a,room)=>a.x<0 || a.z<0 || a.x+a.width>room.width || a.z+a.depth>room.depth;
// Require whole millimetres within the allowed range.
const valid = (n,min,max)=>Number.isInteger(n) && n>=min && n<=max;
// Check the text used to identify a room or placement.
const named = s=>typeof s==='string' && !!s.trim() && s.length<=80;

// Validate all links, dimensions and clearances before accepting a layout.
export function checkRoom(room,racks) {
  if (!room || !named(room.name) || !Array.isArray(room.places)) throw Error('Enter a room name.');
  if (!valid(room.width,500,100000) || !valid(room.depth,500,100000) || !valid(room.height,500,20000))
    throw Error('Use whole millimetres, 500–100,000 for the floor and 500–20,000 for height.');
  if (room.finishes!==undefined) {
    const {tileSize,tiles,walls}=room.finishes??{};
    const colour=value=>typeof value==='string' && /^#[0-9a-f]{6}$/i.test(value);
    if ((tileSize!==undefined && !valid(tileSize,1,100000)) || !colour(tiles) || !colour(walls))
      throw Error('Room finishes need two hex colours and any tile size must be in whole millimetres.');
  }
  const boxes = [];
  const ids = new Set(),feeds=new Set();
  for (const p of room.places) {
    if (!p || !Number.isInteger(p.x) || !Number.isInteger(p.z) || !valid(p.turn,0,3) ||
        (p.label!==undefined && !named(p.label))) throw Error('Invalid position, orientation or label.');
    if (p.floorPort!==undefined && (!p.id || typeof p.floorPort!=='boolean'))
      throw Error('Floor openings require a rack placement.');
    if (p.odf!==undefined) {
      const odf=frameById(p.odf);
      if (!odf || p.id!==undefined || p.manager!==undefined || p.space!==undefined ||
          !Array.isArray(p.bays) || p.bays.length!==2 || !Array.isArray(p.doors) ||
          p.doors.length!==odf.doors.length || p.doors.some(value=>typeof value!=='boolean'))
        throw Error('Invalid distribution frame.');
      for (const id of p.bays) {
        if (!racks.has(id) || !isBay(racks.get(id)) || bayModel(racks.get(id))!==odf) throw Error('Select a matching project for each ODF bay.');
        if (ids.has(id)) throw Error('Each bay can only be placed once in a room.');
        ids.add(id);
      }
    } else if (p.manager!==undefined) {
      if (p.powerId!==undefined) {
        if (typeof p.powerId!=='string' || !/^[\w-]{1,32}$/.test(p.powerId) ||
            p.width!==200 || p.height<400 || feeds.has(supplyId(p)) ||
            (p.reverseFeeds!==undefined && typeof p.reverseFeeds!=='boolean'))
          throw Error('Use a unique power zone on a full-width 200 mm manager.');
        feeds.add(supplyId(p));
      }
      if (p.manager!==true || p.id!==undefined || p.space!==undefined || !managerFor(p.width) ||
          (p.doorOpen!==undefined && (typeof p.doorOpen!=='boolean' || !managerFor(p.width).covered)) ||
          !valid(p.height,100,20000) || !valid(p.depth,60,1500))
        throw Error('Choose a listed cable manager, 60–1500 mm deep and at least 100 mm high.');
    } else if (p.id!==undefined) {
      if (!racks.has(p.id)) throw Error('A rack is missing from Projects.');
      if (isBay(racks.get(p.id))) throw Error('Add this bay as part of a distribution frame.');
      if (ids.has(p.id)) throw Error('Each rack can only be placed once in a room.');
      ids.add(p.id);
    } else if (!named(p.space) || !valid(p.width,1,100000) || !valid(p.depth,1,100000)) {
      throw Error('Give the reserved space a name, width and depth.');
    }
    const a = footprint(p,racks);
    if (outside(a,room)) throw Error(a.name+' extends outside the room.');
    if (a.height>room.height) throw Error(a.name+' is taller than the ceiling.');
    const other = boxes.find(b=>overlaps(a,b));
    if (other) throw Error(a.name+' overlaps '+other.name+'.');
    boxes.push(a);
  }
  if (room.cables!==undefined) {
    const cables=readCables(room.cables,id=>id);
    const occupied=new Set();
    for (const id of ids) for (const local of racks.get(id).cables??[]) reserve(occupied,local,id);
    for (const cable of cables) {
      if (cable.ends.some(end=>!(end.bank==='32A'?feeds:ids).has(end.rack))) throw Error('Remove or reconnect the cable before removing its rack.');
      try { reserve(occupied,cable); }
      catch { throw Error('The port already has a cable in its rack.'); }
    }
  }
  checkRunway(room,boxes);
  return room;
}

// Chassis overhang can be intentional. Distinguish it from overlapping base plates.
export function projectionWarnings(room,racks) {
  const boxes=room.places.map(p=>footprint(p,racks));
  const alerts=[];
  boxes.forEach((box,i)=>{
    const r=box.rack;
    if (!r) return;
    const {front,rear}=projections(r);
    if (!front && !rear) return;
    const turn=room.places[i].turn;
    const zone={...box};
    // The plan stores the upper-left corner. At turns 2 and 3 the rack
    // front points towards decreasing floor coordinates.
    zone[turn%2 ? 'width' : 'depth']+=front+rear;
    zone[turn%2 ? 'x' : 'z']-=turn<2 ? rear : front;
    if (outside(zone,room)) alerts.push(box.name+' projects through a wall.');
    for (const other of boxes) if (other!==box && overlaps(zone,other))
      alerts.push(box.name+' projects into '+other.name+'.');
  });
  return alerts;
}

// Search for available floor space using the edges of existing placements.
export function firstFree(room,racks,place) {
  const boxes=room.places.map(p=>footprint(p,racks));
  const xs=[0,...boxes.map(b=>b.x+b.width)].sort((a,b)=>a-b);
  const zs=[0,...boxes.map(b=>b.z+b.depth)].sort((a,b)=>a-b);
  for (const z of zs) for (const x of xs) {
    const a=footprint({...place,x,z},racks);
    if (!outside(a,room) && !boxes.some(b=>overlaps(a,b))) return {...place,x,z};
  }
  throw Error('No free space at this orientation. Enlarge the room or move a rack.');
}

// Use project names in portable exports so local IDs stay private.
export function roomFile(room,racks) {
  const places=room.places.map(({id,...p})=>{
    if (p.odf) return {...p,bays:p.bays.map(bay=>racks.get(bay).name)};
    return id ? {...p,rack:racks.get(id).name} : p;
  });
  const output={...room,places};
  if (room.cables) output.cables=readCables(room.cables,id=>racks.get(id).name);
  return {version:1,room:output};
}

// Resolve imported references and validate the reconstructed layout.
export function readRoom(data,racks,stored=false) {
  if (data?.version!==1 || !Array.isArray(data.room?.places)) throw Error('Invalid room file.');
  const {name,width,depth,height}=data.room;
  // Require an unambiguous project match for each portable reference.
  function byName(name) {
    const choices=[...racks].filter(([,r])=>r.name===name);
    if (choices.length!==1) throw Error('Expected one project named “'+name+'”. Check the rack names.');
    return choices[0][0];
  }
  const places=data.room.places.map(p=>{
    const place={x:p.x,z:p.z,turn:p.turn??0};
    if (p.label!==undefined) place.label=p.label;
    if (p.floorPort!==undefined) place.floorPort=p.floorPort;
    if (p.odf!==undefined) {
      if (!Array.isArray(p.bays) || !Array.isArray(p.doors) || p.id!==undefined || p.manager!==undefined || p.space!==undefined)
        throw Error('Invalid distribution frame.');
      Object.assign(place,{odf:p.odf,bays:stored?[...p.bays]:p.bays.map(byName),doors:[...p.doors]});
    } else if (stored && p.id!==undefined) place.id=p.id;
    else if (p.rack!==undefined) {
      place.id=byName(p.rack);
    } else if (p.manager===true) {
      if (p.doorOpen!==undefined) place.doorOpen=p.doorOpen;
      Object.assign(place,{manager:true,width:p.width,depth:p.depth,height:p.height});
      if (p.powerId!==undefined) place.powerId=p.powerId;
      if (p.reverseFeeds!==undefined) place.reverseFeeds=p.reverseFeeds;
    } else Object.assign(place,{space:p.space,width:p.width,depth:p.depth});
    return place;
  });
  const room={name,width,depth,height,places};
  if (data.room.finishes!==undefined) {
    const {tileSize,tiles,walls}=data.room.finishes??{};
    room.finishes={tiles,walls};
    if (tileSize!==undefined) room.finishes.tileSize=tileSize;
  }
  if (data.room.cables!==undefined) room.cables=readCables(data.room.cables,stored?id=>id:byName);
  if (data.room.runway!==undefined) room.runway=readRunway(data.room.runway);
  return checkRoom(room,racks);
}

// Resolve the short plan label from a saved width.
export const managerSize=width=>managerFor(width)?.name;

// A row runs from the left wall or far wall towards increasing plan coordinates.
// Centre on two-post uprights. Measure four-post projection towards the aisle.
function managerOffset(p,r,depth,projection=0) {
  const offset=isComms(r) ? (r.depth-depth)/2+(p.turn<2?1:-1)*postOffset(r) : p.turn<2 ? r.depth-depth+projection : -projection;
  return (p.turn%2?p.x:p.z)+Math.round(offset);
}

// Return mounting positions in the manager's own coordinates. Only show
// fixings where a post physically touches the side of the channel.
export function managerMounts(room,racks,manager) {
  const [along,cross]=manager.turn%2 ? ['z','x'] : ['x','z'];
  const mounts=[];
  for (const p of room.places) {
    const rack=racks.get(p.id);
    if (!rack || p.turn!==manager.turn || (isComms(rack) && rack.width!==commsWidth)) continue;
    const before=p[along]+rack.width===manager[along];
    if (!before && p[along]!==manager[along]+manager.width) continue;
    const side=(before?-1:1)*([1,2].includes(p.turn)?-1:1);
    const centre=p[cross]+rack.depth/2-manager[cross]-manager.depth/2;
    const z=(p.turn<2?centre:-centre)+(isComms(rack)?postOffset(rack):mountingPlane(rack)-13);
    if (Math.abs(z)+9<=manager.depth/2)
      mounts.push({side,z,height:Math.min(manager.height,frameHeight(rack))});
  }
  return mounts;
}

// Walk contiguous neighbours of the same style and orientation.
export function rackRow(room,racks,index) {
  const anchor=room.places[index], rack=racks.get(anchor?.id);
  if (!rack) throw Error('Select a rack to fit cable managers.');
  const [axis,cross]=anchor.turn%2 ? ['z','x'] : ['x','z'];
  // Derive the projection from plan coordinates so existing flush rows and
  // imported layouts need no extra field to stay attached when refitted.
  const proud=p=>(p[cross]-managerOffset(anchor,rack,p.depth))*(anchor.turn<2?1:-1);
  const candidates=room.places.filter(p=>{
    if (p.turn!==anchor.turn) return false;
    if (p.manager) return proud(p)===0 || (!isComms(rack) && proud(p)>0 && proud(p)<p.depth);
    const r=racks.get(p.id);
    return r && r.style===rack.style && r.depth===rack.depth && postOffset(r)===postOffset(rack) && p[cross]===anchor[cross];
  }).sort((a,b)=>a[axis]-b[axis]);
  // Project the far edge of a rack or manager onto the row axis.
  const end=p=>p[axis]+(racks.get(p.id)??p).width;
  let lo=candidates.indexOf(anchor), hi=lo;
  while (lo>0 && end(candidates[lo-1])===candidates[lo][axis]) lo--;
  while (hi+1<candidates.length && end(candidates[hi])===candidates[hi+1][axis]) hi++;
  const row=candidates.slice(lo,hi+1);
  if (row.some((p,i)=>p.manager && row[i-1]?.manager))
    throw Error('Separate adjacent managers before fitting this row.');
  const manager=row.find(p=>p.manager);
  return {row,axis,cross,projection:manager?proud(manager):0};
}

// Rebuild one row from its starting edge and reject new clearance conflicts.
export function fitManagers(room,racks,index,{start,between,end,depth,projection}) {
  const layout=rackRow(room,racks,index);
  const {row,axis,cross}=layout;
  projection??=layout.projection;
  if ((start||between||end) && (!Number.isInteger(projection) || projection<0 || projection>=depth))
    throw Error('Front projection must be at least zero and less than the channel depth.');
  const frames=row.filter(p=>p.id);
  const old=row.filter(p=>p.manager);
  const places=room.places.filter(p=>!old.includes(p));
  let pos=row[0][axis];
  // Keep any existing manager metadata when changing its size or position.
  function insert(width,p,previous) {
    if (width===0) return;
    const r=racks.get(p.id);
    const manager={...previous};
    if (!managerFor(width)?.covered) delete manager.doorOpen;
    places.push({...manager,manager:true,width,depth,height:Math.round(frameHeight(r)),
      turn:p.turn,[axis]:pos,[cross]:managerOffset(p,r,depth,projection)});
    pos+=width;
  }
  // Look up the original neighbour before replacing the row.
  const before=p=>row[row.indexOf(p)-1];
  for (const [i,p] of frames.entries()) {
    const prev=before(p);
    insert(i?between:start,p,prev?.manager?prev:undefined);
    places[places.indexOf(p)]={...p,[axis]:pos};
    pos+=racks.get(p.id).width;
  }
  insert(end,frames.at(-1),row.at(-1).manager?row.at(-1):undefined);
  const next=checkRoom({...room,places},racks);
  const warnings=projectionWarnings(room,racks);
  const conflict=projectionWarnings(next,racks).find(message=>!warnings.includes(message));
  if (conflict) throw Error(conflict);
  return next;
}

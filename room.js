import {frameHeight,footMargin,devices} from './rack.js';

export const faces = ['Towards entrance','Right','Towards far wall','Left'];
export const newRoom = name=>({name,width:5000,depth:4000,height:2700,places:[]});

export function footprint(p,racks) {
  const r = racks.get(p.id);
  const {width,depth} = r || p;
  const across = p.turn%2===1;
  return {
    x:p.x,z:p.z,width:across?depth:width,depth:across?width:depth,
    height:r ? frameHeight(r) : 0,
    name:p.label || r?.name || p.space, rack:r
  };
}

const overlaps = (a,b)=>a.x<b.x+b.width && b.x<a.x+a.width &&
  a.z<b.z+b.depth && b.z<a.z+a.depth;
const outside = (a,room)=>a.x<0 || a.z<0 || a.x+a.width>room.width || a.z+a.depth>room.depth;
const valid = (n,min,max)=>Number.isInteger(n) && n>=min && n<=max;
const named = s=>typeof s==='string' && !!s.trim() && s.length<=80;

export function checkRoom(room,racks) {
  if (!room || !named(room.name) || !Array.isArray(room.places)) throw Error('Enter a room name.');
  if (!valid(room.width,500,100000) || !valid(room.depth,500,100000) || !valid(room.height,500,20000))
    throw Error('Use whole millimetres, 500–100,000 for the floor and 500–20,000 for height.');
  const boxes = [];
  const ids = new Set();
  for (const p of room.places) {
    if (!p || !Number.isInteger(p.x) || !Number.isInteger(p.z) || !valid(p.turn,0,3) ||
        (p.label!==undefined && !named(p.label))) throw Error('Invalid position, orientation or label.');
    if (p.id!==undefined) {
      if (!racks.has(p.id)) throw Error('A rack is missing from Projects.');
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
  return room;
}

// Chassis overhang can be intentional. Distinguish it from overlapping base plates.
export function projectionWarnings(room,racks) {
  const boxes=room.places.map(p=>footprint(p,racks));
  const alerts=[];
  boxes.forEach((box,i)=>{
    const r=box.rack;
    if (!r) return;
    const extra=r.items.reduce((n,item)=>Math.max(n,-footMargin(r,devices[item.type])),0);
    if (!extra) return;
    const zone={...box};
    if (room.places[i].turn%2) zone.width+=extra;
    else zone.depth+=extra;
    if (room.places[i].turn===0) zone.z-=extra;
    if (room.places[i].turn===1) zone.x-=extra;
    if (outside(zone,room)) alerts.push(box.name+' projects through a wall.');
    for (const other of boxes) if (other!==box && overlaps(zone,other))
      alerts.push(box.name+' projects into '+other.name+'.');
  });
  return alerts;
}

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

export function roomFile(room,racks) {
  const places=room.places.map(({id,...p})=>id ? {...p,rack:racks.get(id).name} : p);
  return {version:1,room:{...room,places}};
}

export function readRoom(data,racks,stored=false) {
  if (data?.version!==1 || !Array.isArray(data.room?.places)) throw Error('Invalid room file.');
  const {name,width,depth,height}=data.room;
  const places=data.room.places.map(p=>{
    const place={x:p.x,z:p.z,turn:p.turn??0};
    if (p.label!==undefined) place.label=p.label;
    if (stored && p.id!==undefined) place.id=p.id;
    else if (p.rack!==undefined) {
      const choices=[...racks].filter(([,r])=>r.name===p.rack);
      if (choices.length!==1) throw Error('Expected one project named “'+p.rack+'”. Check the rack names.');
      place.id=choices[0][0];
    } else Object.assign(place,{space:p.space,width:p.width,depth:p.depth});
    return place;
  });
  return checkRoom({name,width,depth,height,places},racks);
}

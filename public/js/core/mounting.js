import {devices,frameSpec} from './catalog.js';

export const {pitch}=frameSpec;
export const {width:commsWidth,postDepth}=frameSpec.twoPost;
// Identify a rack whose dimensions are fixed by its distribution frame.
export const isBay=rack=>rack.style==='odf';
// Two-post frames use the post centreline as their depth reference.
export const isComms=rack=>rack.style==='two-post';
// Local Z is zero at the uprights. In a plan the origin is the centre
// of the whole base, so unequal feet shift the posts towards the shorter end.
export const postOffset=rack=>isComms(rack) && rack.rearFoot!==undefined ? rack.rearFoot-rack.depth/2 : 0;
// Return the catalogue height in usable rack units.
export const span=type=>devices[type].units;
// Convert a one-based bottom U to a centre height above U1 in millimetres.
export const position=(u,units=1)=>(u-1+units/2)*pitch;
// Include the full height of a multi-unit chassis when centring it.
export const centreY=item=>position(item.u,span(item.type));
// Measure the outer mounting face from the centre of the frame.
export const mountingPlane=rack=>isComms(rack) ? postDepth/2 : rack.depth/2-rack.inset;
// Only frames with opposing rails have a rail-to-rail clearance.
export const clearance=rack=>isComms(rack) ? null : 2*mountingPlane(rack);

// A location is the bottom U and the rail pair. Old files and numeric
// callers refer to the outer front pair, so keep its side implicit on disk.
export const railNames={front:'Front','front-inner':'Front inner','rear-inner':'Rear inner',rear:'Rear'};
// Resolve the implicit front rail on older layouts.
export const sideOf=location=>location?.side===undefined ? 'front' : location.side;
// Return the direction of the faceplate along the rack Z axis.
export const facing=location=>['rear','rear-inner'].includes(sideOf(location)) ? -1 : 1;
// Omit the default rail when serialising a mounting position.
export const address=(u,side='front')=>side==='front' ? {u} : {u,side};
// Match both rail and U while accepting a numeric front position.
export const sameMount=(item,location)=>item.u===(location?.u ?? location) && sideOf(item)===sideOf(location);
// Resolve a mounting address to the device starting there.
export const itemAt=(rack,location)=>rack.items.find(item=>sameMount(item,location));

const {innerOffset:defaultOffset,stripThickness}=frameSpec.fourPost;
// Use the catalogue offset only where both inner strips will fit.
export function innerOffset(rack) {
  if (rack.style!=='four-post') return 0;
  // Shallow legacy frames may only have space for the two outer pairs.
  return rack.innerOffset ?? (clearance(rack)>=2*(defaultOffset+stripThickness) ? defaultOffset : 0);
}

// List available rail pairs in physical order from front to back.
export function railSides(rack) {
  if (rack.style!=='four-post') return ['front'];
  return innerOffset(rack) ? Object.keys(railNames) : ['front','rear'];
}

// The frame centre is z=0. Every device has its own face at local z=0
// and extends into the rack along local -Z. A rear mount turns it 180°.
export function mountZ(rack,item) {
  const offset=sideOf(item).endsWith('-inner') ? innerOffset(rack) : 0;
  return facing(item)*(mountingPlane(rack)-offset);
}

// Align the local faceplate with its rail and turn rear devices around.
export function placeModel(object,rack,item) {
  object.rotation.y=facing(item)<0 ? Math.PI : 0;
  object.position.set(0,centreY(item),mountZ(rack,item));
  object.updateMatrix();
  return object;
}

// Measure from the mounting face to the opposite outer rail.
export const railDepth=(rack,item)=>mountingPlane(rack)+Math.abs(mountZ(rack,item));
// Negative clearance means the device projects beyond the footprint.
export const footMargin=(rack,device,item)=>rack.depth/2+postOffset(rack)+Math.abs(mountZ(rack,item))-device.depth;
// Allow overhang on open frames and check the rail depth otherwise.
const fitsDepth=(rack,item,depth)=>isComms(rack) || rack.openRear || depth<=railDepth(rack,item);

// A short lead belongs to the lower module. Resolve the matching unit by
// rail and U so project imports and reordering never rely on array indices.
export function batteryPair(rack,item) {
  if (!item) return;
  const battery=devices[item.type].batteryLink ? item : rack.items.find(other=>
    devices[other.type].batteryLink?.partner===item.type &&
    other.u+span(other.type)===item.u && sideOf(other)===sideOf(item));
  if (!battery) return;
  const link=devices[battery.type].batteryLink;
  const ups=itemAt(rack,address(battery.u+span(battery.type),sideOf(battery)));
  if (ups?.type===link.partner) return {battery,ups,link};
}

// A captive cord is always fitted, even with no other equipment in the rack.
export const fittedDepth=device=>device.depth+(device.geometry.lead?.projection ?? 0);

// Include the lead projection across both members of a connected pair.
export function installedDepth(rack,item) {
  const device=devices[item.type];
  if (!device.batteryLink && device.geometry.batteryX===undefined) return fittedDepth(device);
  const pair=batteryPair(rack,item);
  return device.depth+(pair?.battery.batteryLead ? pair.link.projection : 0);
}

// Find the largest overhang at each end, including any requested padding.
export function projections(rack,padding=0) {
  const excess={front:0,rear:0};
  for (const item of rack.items) {
    const end=facing(item)>0 ? 'rear' : 'front';
    excess[end]=Math.max(excess[end],padding-footMargin(rack,{depth:installedDepth(rack,item)},item));
  }
  return excess;
}

// Describe occupied space with an exclusive upper U and ordered depth bounds.
function envelope(rack,location,size,depth) {
  const start=mountZ(rack,location), end=start-facing(location)*depth;
  return {u:location.u,top:location.u+size,side:sideOf(location),min:Math.min(start,end),max:Math.max(start,end)};
}
// Adjacent devices may touch at a unit boundary.
const overlapsU=(a,b)=>a.u<b.top && b.u<a.top;
// Devices sharing a U on different rails must be separated in depth.
const intersects=(a,b)=>overlapsU(a,b) && (a.side===b.side || (a.min<b.max && b.min<a.max));
// Build the collision volume for the fitted hardware and its accessories.
export const chassis=(rack,item)=>envelope(rack,item,span(item.type),installedDepth(rack,item));

// Check rail availability, accessory pairing, depth and mutual clearance.
export function validateMounts(rack) {
  const offset=innerOffset(rack);
  const explicit=rack.innerOffset!==undefined;
  const invalid=explicit && (rack.style!=='four-post' || !Number.isInteger(rack.innerOffset));
  if (invalid || (offset!==0 && (offset<stripThickness || 2*(offset+stripThickness)>clearance(rack))))
    throw Error('Inner rails must fit between the outer rails. Use 0 to omit them.');
  const sides=railSides(rack), occupied=[];
  for (const item of rack.items) {
    if (!sides.includes(sideOf(item))) throw Error('Move devices off unavailable rails before changing the frame.');
    if (item.batteryLead!==undefined && (typeof item.batteryLead!=='boolean' ||
        !devices[item.type].batteryLink || (item.batteryLead && !batteryPair(rack,item))))
      throw Error('A battery lead needs a compatible UPS directly above the battery on the same rails.');
    const device=devices[item.type], box=chassis(rack,item);
    const other=occupied.find(b=>intersects(b,box));
    if (other) {
      const u=Math.max(other.u,item.u);
      if (other.side===box.side) throw Error('U'+u+' is occupied on '+railNames[box.side]+' rails.');
      const overlap=Math.min(box.max,other.max)-Math.max(box.min,other.min);
      throw Error(railNames[box.side]+' and '+railNames[other.side]+' devices overlap at U'+u+' by '+
        Number(overlap.toFixed(1))+' mm.');
    }
    if (!fitsDepth(rack,item,device.depth))
      throw Error(device.name+' needs '+device.depth+' mm between the rails. Increase the depth or reduce the inset.');
    occupied.push(box);
  }
}

// Use the same volume test for auto-placement, explicit edits and imports.
// An open frame permits overhang, never an intersection with another chassis.
export function freeUnit(rack,size=1,side='front',depth=0,occupiedDepth=depth) {
  if (!railSides(rack).includes(side)) return null;
  if (!fitsDepth(rack,{side},depth)) return null;
  const occupied=rack.items.map(item=>chassis(rack,item));
  for (let u=rack.units-size+1;u>0;u--) {
    const box=envelope(rack,{u,side},size,occupiedDepth);
    if (!occupied.some(b=>intersects(b,box))) return u;
  }
  return null;
}

// Find the nearest obstruction behind this device across its full U span.
export function deviceGap(rack,item) {
  const box=chassis(rack,item);
  let gap=Infinity;
  for (const other of rack.items) {
    if (sameMount(other,item)) continue;
    const b=chassis(rack,other);
    if (!overlapsU(box,b)) continue;
    const distance=facing(item)>0 ? box.min-b.max : b.min-box.max;
    if (distance>=0) gap=Math.min(gap,distance);
  }
  return gap;
}

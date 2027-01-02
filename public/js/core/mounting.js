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
// A brush has two solid end plates. Drawing and cable entry use the same
// clear width, including when a narrower model overrides the standard lip.
export const brushWidth=device=>device.width-2*(device.geometry.endPlate??19);
// Measure the outer mounting face from the centre of the frame.
export const mountingPlane=rack=>isComms(rack) ? postDepth/2 : rack.depth/2-rack.inset;
// Only frames with opposing rails have a rail-to-rail clearance.
export const clearance=rack=>isComms(rack) ? null : 2*mountingPlane(rack);

// A location is the bottom U and the rail pair. Old files and numeric
// callers refer to the outer front pair, so keep its side implicit on disk.
export const railNames={front:'Front','front-inner':'Front inner','rear-inner':'Rear inner',rear:'Rear'};
// Resolve the implicit front rail on older layouts.
export const sideOf=location=>location?.side===undefined ? 'front' : location.side;
// A rail has a natural outside face, but a device can bolt to either side.
export const railOrientation=side=>side==='rear' || side==='rear-inner' ? 'rear' : 'front';
export const orientationOf=item=>item?.orientation ?? railOrientation(sideOf(item));
export const facing=item=>orientationOf(item)==='rear' ? -1 : 1;

// A U and rail pair identify a slot regardless of which way the device faces.
export const address=(u,side='front')=>side==='front' ? {u} : {u,side};
// Keep outward-facing equipment in the original compact layout format.
export function mount(u,side='front',orientation=railOrientation(side)) {
  const location=address(u,side);
  if (orientation!==railOrientation(side)) location.orientation=orientation;
  return location;
}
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

// Both sides use the clear bristle span, excluding the solid end plates.
// Keep the opening in rack coordinates until a route leaves the frame.
export const isBrush=item=>item && devices[item.type].geometry.kind==='brush';
export function brushOpening(frame,item,radius=4.5) {
  const device=devices[item.type];
  return {u:item.u,y:centreY(item),z:mountZ(frame.rack,item),
    limit:brushWidth(device)/2-radius,depth:device.depth+3};
}

// List available rail pairs in physical order from front to back.
export function railSides(rack) {
  if (isBay(rack)) return ['front'];
  return innerOffset(rack) ? Object.keys(railNames) : ['front','rear'];
}

// The rail selects the flange on both frame styles. Turning equipment
// around moves the fixing surface just one strip thickness inwards.
export function mountZ(rack,item) {
  const side=sideOf(item);
  const offset=side.endsWith('-inner') ? innerOffset(rack) : 0;
  const reverse=orientationOf(item)!==railOrientation(side);
  const sign=railOrientation(side)==='front'?1:-1;
  return sign*(mountingPlane(rack)-offset-(reverse?stripThickness:0))+facing(item)*(item?.railExtension??0);
}

// Align the local faceplate with its rail and turn rear devices around.
export function placeModel(object,rack,item) {
  object.rotation.y=facing(item)<0 ? Math.PI : 0;
  object.position.set(0,centreY(item),mountZ(rack,item));
  object.updateMatrix();
  return object;
}

// Measure along the chassis axis, including when an inner rail faces inward.
export const railDepth=(rack,item)=>mountingPlane(rack)+facing(item)*mountZ(rack,item);
// Negative clearance means the device projects beyond the footprint.
export const footMargin=(rack,device,item)=>rack.depth/2+facing(item)*(postOffset(rack)+mountZ(rack,item))-device.depth;
// Allow overhang on open frames and check the rail depth otherwise.
const fitsDepth=(rack,item,depth)=>isComms(rack) || rack.openRear || depth<=railDepth(rack,item);

// The battery owns the lead. Prefer the original UPS-above layout when
// there is a compatible neighbour on both sides of the battery.
function adjacentUps(rack,battery) {
  const {partner}=devices[battery.type].batteryLink;
  for (const u of [battery.u+span(battery.type),battery.u-span(partner)]) {
    const ups=itemAt(rack,address(u,sideOf(battery)));
    if (ups?.type===partner && facing(ups)===facing(battery)) return ups;
  }
}

// Resolve the same pair from either end. A fitted lead occupies the UPS
// socket even if another battery is subsequently added on the other side.
export function batteryPair(rack,item) {
  if (!item) return;
  const isBattery=!!devices[item.type].batteryLink;
  const ups=isBattery ? adjacentUps(rack,item) : item;
  if (!ups || devices[ups.type].geometry.batteryX===undefined) return;
  const candidates=rack.items.filter(other=>
    devices[other.type].batteryLink?.partner===ups.type &&
    sameMount(ups,adjacentUps(rack,other)));
  const battery=candidates.find(other=>other.batteryLead) ??
    candidates.find(other=>other.u<ups.u) ?? candidates[0];
  if (battery && (!isBattery || sameMount(battery,item)))
    return {battery,ups,link:devices[battery.type].batteryLink};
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
    const bezel=devices[item.type].geometry.frontProjection??0;
    if (item.railExtension || bezel) {
      const face=end==='rear'?'front':'rear';
      const front=facing(item)*(postOffset(rack)+mountZ(rack,item));
      excess[face]=Math.max(excess[face],front+bezel+padding-rack.depth/2);
    }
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
    if (item.orientation!==undefined && !['front','rear'].includes(item.orientation))
      throw Error('Choose a front or rear orientation.');
    if (isBay(rack) && facing(item)<0) throw Error('Distribution bay equipment must face front.');
    if (item.batteryLead!==undefined && (typeof item.batteryLead!=='boolean' ||
        !devices[item.type].batteryLink || (item.batteryLead && !batteryPair(rack,item))))
      throw Error('A battery lead needs a compatible UPS directly above or below the battery on the same rails facing the same way.');
    const device=devices[item.type], box=chassis(rack,item);
    const other=occupied.find(b=>intersects(b,box));
    if (other) {
      const u=Math.max(other.u,item.u);
      if (other.side===box.side) throw Error('U'+u+' is occupied on '+railNames[box.side]+' rails.');
      const overlap=Math.min(box.max,other.max)-Math.max(box.min,other.min);
      throw Error(railNames[box.side]+' and '+railNames[other.side]+' devices overlap at U'+u+' by '+
        Number(overlap.toFixed(1))+' mm.');
    }
    if (!fitsDepth(rack,item,device.depth)) {
      if (orientationOf(item)!==railOrientation(sideOf(item)))
        throw Error(device.name+' needs '+device.depth+' mm. Choose another rail, flip the orientation or enable Allow chassis overhang in rack settings.');
      throw Error(device.name+' needs '+device.depth+' mm between the rails. Increase the depth or reduce the inset.');
    }
    occupied.push(box);
  }
}

// Use the same volume test for auto-placement, explicit edits and imports.
// An open frame permits overhang, never an intersection with another chassis.
export function freeUnit(rack,size=1,side='front',depth=0,occupiedDepth=depth,orientation) {
  if (!railSides(rack).includes(side)) return null;
  const location={side,orientation};
  if (!fitsDepth(rack,location,depth) || (isBay(rack) && facing(location)<0)) return null;
  const occupied=rack.items.map(item=>chassis(rack,item));
  for (let u=rack.units-size+1;u>0;u--) {
    const box=envelope(rack,{...location,u},size,occupiedDepth);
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

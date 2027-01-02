import {mount,innerOffset,postOffset,mountZ,railSides,sideOf,facing,span} from '../core/mounting.js';
import * as THREE from '../../vendor/three.module.js';
import {isBay,pitch,position,mountingPlane,isComms,commsWidth,postDepth} from '../core/rack.js';
import {frameSpec,managerFor,bayModel} from '../core/catalog.js';
import {bayWall} from './fibre.js';
import {supplyPorts,managerRows} from '../core/ports.js';
import {labels,builder,material,cylinder,drilledPlate,black} from './parts.js';

const {fixingX,fixingY,fourPost:{stripThickness}}=frameSpec;
const railFace = drilledPlate(25,pitch,stripThickness,fixingX-237.5,[-fixingY,0,fixingY],3.4);

// Distribution bays have a single numbered channel at the back of the frame.
export const stripZ=(rack,location)=>isBay(rack) ? -mountingPlane(rack) : mountZ(rack,location);

// Hit the numbered strips, including the space between screw holes.
// Use the nearest strip before checking occupancy so a full U never
// falls through to a vacant inner rail. Distances are along a unit ray.
export function pickRail(rack,ray,limit=Infinity) {
  const dz=ray.direction.z;
  if (Math.abs(dz)<1e-6) return;
  let location;
  for (const side of railSides(rack)) {
    const candidate=mount(1,side);
    const sign=facing(candidate);
    if (sign*dz>=0) continue;
    const z=stripZ(rack,candidate);
    const distance=(z-ray.origin.z)/dz;
    if (distance<0 || distance>=limit) continue;
    const x=Math.abs(ray.origin.x+distance*ray.direction.x);
    // Include the outer edge of the printed number on either upright.
    if (x<225 || x>255) continue;
    const u=1+Math.floor((ray.origin.y+distance*ray.direction.y)/pitch);
    if (u<1 || u>rack.units) continue;
    location={...candidate,u};
    limit=distance;
  }
  if (!location) return;
  const item=rack.items.find(part=>sideOf(part)===sideOf(location) &&
    part.u<=location.u && location.u<part.u+span(part.type));
  return {location,item};
}

// Frames with the same U count share their number strip. Drop the texture
// when the last frame using it leaves the room, rack or preview.
const strips=new Map();
function acquireStrip(units) {
  if (!strips.has(units)) strips.set(units,{
    material:railNumbers(units),geometry:new THREE.PlaneGeometry(11,pitch*units),users:0
  });
  const strip=strips.get(units);
  strip.users++;
  return strip;
}

// Paint the unit numbers once for a rail of the requested height.
function railNumbers(units) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = units*128;
  const ctx = canvas.getContext('2d');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.scale(2,1);
  ctx.font = 'bold 20px Arial';
  ctx.fillStyle = 'white';
  for (let u=1; u<=units; u++) ctx.fillText(String(u),16,(units-u+0.5)*128);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false});
}

// The two foot plates meet under the base walls only. Matching notches
// leave an opening down to the floor, even on racks with unequal feet.
const baseWall=4;
function commsPlate(group,steel,width,reach,y,thickness,end,foot=false) {
  const w = width/2;
  const plate = new THREE.Shape();
  const halfGap=foot?commsWidth/2-baseWall:0;
  const notch=foot?postDepth/2-baseWall:0;
  const bevel=Math.min(8,reach-notch);
  plate.moveTo(-w,0);
  for (const [x,y] of [[-w,reach-bevel],[bevel-w,reach],[w-bevel,reach],[w,reach-bevel],[w,0]]) plate.lineTo(x,y);
  if (foot) {
    plate.lineTo(halfGap,0);
    plate.lineTo(halfGap,notch);
    plate.lineTo(-halfGap,notch);
    plate.lineTo(-halfGap,0);
  }
  plate.closePath();
  // Omit bolt holes if a very short foot would put them inside the opening.
  if (reach-36>notch || w-43>halfGap) for (const side of [-1,1]) {
    const hole = new THREE.Path();
    hole.absarc(side*(w-35),reach-28,8,0,Math.PI*2,true);
    plate.holes.push(hole);
  }
  const geometry = new THREE.ExtrudeGeometry(plate,{depth:thickness,bevelEnabled:false});
  geometry.rotateX(-Math.PI/2);
  const mesh = new THREE.Mesh(geometry,material(steel));
  mesh.position.y = y;
  if (end>0) mesh.rotation.y = Math.PI;
  group.add(mesh);
}

// Build the rack around its usable mounting origin.
export function frame(rack,outerSide=0) {
  const {width,depth,units} = rack;
  const h = pitch*units;
  const {add,box,disk,finish,group} = builder();
  const {material:numbers,geometry:strip}=acquireStrip(units);
  group.userData.railUnits=units;
  const comms = isComms(rack);
  const odf=isBay(rack)?bayModel(rack):null;
  if (odf) {
    if (outerSide) bayWall(box,odf,outerSide,outerSide*width/2,-odf.baseHeight,0);
    // Back-mounted channels leave the front clear for the cassette guides.
    const y=odf.height/2-odf.baseHeight;
    box(0,y,4-depth/2,width-2,odf.height,8,odf.finish);
    for (const side of [-1,1]) {
      box(side*246,y,16-depth/2,12,odf.height,14,odf.rail);
      for (const offset of [-1,1]) {
        const edge=y+offset*(odf.height/2-17);
        box(side*(width/2-23),edge,0,36,34,depth,odf.rail);
        box(0,edge,side*(depth/2-12),width-8,34,24,odf.finish);
      }
    }
    box(0,14-odf.baseHeight,0,width-4,28,depth-4,odf.finish);
  }
  const steel = comms ? 0x242b35 : 0x333e4b;
  if (comms) {
    const {earProjection,earThickness,footThickness}=frameSpec.twoPost;
    for (const end of [-1,1]) {
      commsPlate(group,steel,width,depth/2-end*postOffset(rack),-2*pitch,footThickness,end,true);
      commsPlate(group,steel,width,postDepth/2+earProjection,h+pitch-earThickness,earThickness,end);
    }
    // The 2U plinth is open at both top and bottom. Keep the 1U header solid.
    const base=2*pitch-footThickness,header=pitch-earThickness;
    for (const side of [-1,1]) {
      box(0,-base/2,side*(postDepth-baseWall)/2,commsWidth,base,baseWall,steel);
      box(side*(commsWidth-baseWall)/2,-base/2,0,baseWall,base,postDepth-2*baseWall,steel);
    }
    box(0,h+header/2,0,commsWidth,header,postDepth,steel);
    for (const [y,height] of [[-base/2,base],[h+header/2,header]]) {
      for (const side of [-1,1]) for (const end of [-1,1]) {
        for (const sign of [-1,1])
          disk(side*233,y+sign*(height/2-9),end*(postDepth/2+1),5,2,0x65707a);
      }
    }
  }

  // Place one vertical mounting strip at the specified depth.
  function rail(side,end,z) {
    const labels=new THREE.Mesh(strip,numbers);
    labels.position.set(side*245.5,h/2,z+end*0.9);
    if (end<0) labels.rotation.y=Math.PI;
    group.add(labels);
    for (let u=1;u<=units;u++) {
      add(railFace,comms?0x38414e:0x5b6979,side*237.5,position(u),z-end*stripThickness/2,1,1,1,side<0?Math.PI:0);
      box(side*245.5,u*pitch,z+end*0.6,9,1.1,0.5,0xf4f6fa);
    }
  }
  for (const side of [-1,1]) {
    const x = side*(width/2-12);
    if (odf) {
      const z=stripZ(rack);
      const labels=new THREE.Mesh(strip,numbers);
      labels.position.set(side*246,h/2,z+2);
      group.add(labels);
      for (let u=1;u<=units;u++) {
        add(railFace,odf.rail,side*237.5,position(u),z-2,1,1,1,side<0?Math.PI:0);
        box(side*246,u*pitch,z+1,9,1,1,black);
      }
      continue;
    }
    // Each comms upright is a single channel with a flange on either face.
    if (comms) box(side*(commsWidth/2-2),h/2,0,4,h,postDepth-8,steel);
    for (const end of [-1,1]) {
      const z = end*mountingPlane(rack);
      if (!comms) {
        const postWidth = Math.min(22,width/2-238);
        box(side*(width/2-1-postWidth/2),h/2,z-end*13,postWidth,h,18,steel);
        box(side*249,h/2,z-end*14,4,h,20,steel);
        box(side*(width/2-2),h/2,z-end*11,2,h,22,0x485567);
      }
      const offset=innerOffset(rack);
      if (offset) {
        // A return on the same upright supports the second perforated strip.
        box(side*249,h/2,z-end*offset/2,3,h,offset,steel);
        rail(side,end,z-end*offset);
      }
      rail(side,end,z);
    }
    if (comms) continue;
    if (rack.endPlates) {
      for (const [y,height] of [[-pitch,2*pitch],[h+pitch/2,pitch]]) {
        box(0,y,side*(depth/2-12),width,height,24,steel);
        for (const edge of [-1,1]) for (const sign of [-1,1])
          disk(edge*232,y+sign*(height/2-9),side*(depth/2+1),5,2,0x65707a);
        box(x,y,0,24,height,depth-48,steel);
      }
      continue;
    }
    for (const y of [-12,h+12]) {
      box(x,y,0,24,24,depth,steel);
      box(0,y,side*(depth/2-12),width-48,24,24,steel);
      box(x,y+12,0,14,1,depth-45,0x475769);
    }
    for (const z of [-depth/2+30,depth/2-30]) box(x,-30,z,30,12,30,black);
  }
  return finish();
}

// Release frame-specific resources while preserving shared materials.
export function disposeFrame(group) {
  const units=group.userData.railUnits;
  const strip=strips.get(units);
  if (!strip) return;
  delete group.userData.railUnits;
  if (--strip.users===0) {
    strip.material.map.dispose();
    strip.material.dispose();
    strip.geometry.dispose();
    strips.delete(units);
  }
  for (const mesh of group.children) {
    if (mesh.isInstancedMesh) mesh.dispose();
    else if (mesh.geometry!==strip.geometry) mesh.geometry.dispose();
  }
}

// Reuse a perforated section across the full channel. The openings pass
// through the backplate so the room and cables can be seen from either side.
function managerPanel(width,slim=false,side=false) {
  const half=width/2-2;
  const panel=new THREE.Shape();
  panel.moveTo(-half,-65);
  panel.lineTo(half,-65);
  panel.lineTo(half,65);
  panel.lineTo(-half,65);
  panel.closePath();
  const columns=side?1:slim?2:Math.max(1,Math.floor(width/80));
  const radius=side?8:slim?Math.min(width/6,18):24;
  const offset=41-radius;
  for (let i=0;i<columns;i++) {
    const x=(i-(columns-1)/2)*(slim?width:width-8)/columns;
    const hole=new THREE.Path();
    hole.absarc(x,offset,radius,0,Math.PI,false);
    hole.absarc(x,-offset,radius,Math.PI,Math.PI*2,false);
    hole.closePath();
    panel.holes.push(hole);
  }
  const plate=new THREE.ExtrudeGeometry(panel,{depth:3,curveSegments:8,bevelEnabled:false});
  return side?plate.rotateY(Math.PI/2):plate;
}
const panels=new Map();
const sideStrip=managerPanel(28,true,true);
const outletBarrel=new THREE.CylinderGeometry(.5,.5,1,32);

// Each box straddles one oval. The feed strip identifies the source
// separately from the blue connector body and its hinged retaining lid.
function supplyPair(place,{group,box,add,disk}) {
  const ports=supplyPorts(place),blue=0x1756ad;
  for (const {point:[x,y,z],colour} of ports) {
    // The backplate fixes over the bottom opening behind the plug.
    box(x,y+7,z+44,88,210,8,0x505963);
    for (const side of [-1,1]) disk(x+side*34,y-86,z+39,3,3,0x919ba6);
    box(x,y+73,z+6,77,80,72,0xc2c8ce);
    box(x,y+73,z-31,78,81,5,0x89919b);
    box(x,y+73,z-35,74,76,4,0xd8dce0);
    box(x,y+73,z-38,66,51,2,colour);
    for (const side of [-1,1]) {
      for (const dy of [41,105]) disk(x+side*30,y+dy,z-38,2.7,3,0x505a64);
      box(x+side*29,y+15,z-24,6,20,12,blue);
    }
    add(outletBarrel,blue,x,y+20,z,64,32,64);
    add(outletBarrel,0x103c83,x,y+4,z,70,8,70);
    add(outletBarrel,0x142031,x,y,z,57,1,57);
    disk(x,y-17,z-36,33,6,blue);
    disk(x,y-17,z-40,27,2,0x124893);
    box(x,y+13,z-36,58,8,10,0x163969);
    box(x,y-48,z-38,20,5,10,blue);
  }
  labels(group,ports[0].point[2]-39.4,true,'white',text=>{
    for (const {point:[x],circuit,source} of ports) {
      text(place.powerId+' · '+circuit,-x,10,Math.min(19,92/(place.powerId.length+3)),true);
      text(source.toUpperCase(),-x,-6,6.2,true);
      text('32 A',-x,-16,8,true);
    }
  },54,3);
  const plate=group.children.at(-1);
  plate.position.y=ports[0].point[1]+73;
  plate.raycast=()=>{}; // Transparent label margins must not block picking.
}

const sideFastener=cylinder.clone().rotateY(Math.PI/2);

// A shallow plastic shell clips over the finger tips. Share the rounded
// profile across heights and keep the perforated rear panel independent.
const covers=new Map();
const plastic=new THREE.MeshStandardMaterial({color:0x222730,roughness:.68});
function managerCover(width,height,front) {
  if (!covers.has(width)) {
    const x=width/2-2,shape=new THREE.Shape();
    shape.moveTo(-x,17);
    shape.lineTo(-x,7);
    shape.quadraticCurveTo(-x,0,-x+7,0);
    shape.lineTo(x-7,0);
    shape.quadraticCurveTo(x,0,x,7);
    shape.lineTo(x,17);
    shape.lineTo(x-3,17);
    shape.lineTo(x-3,7);
    shape.quadraticCurveTo(x-3,3,x-7,3);
    shape.lineTo(-x+7,3);
    shape.quadraticCurveTo(-x+3,3,-x+3,7);
    shape.lineTo(-x+3,17);
    shape.closePath();
    const profile=new THREE.ExtrudeGeometry(shape,{depth:1,bevelEnabled:false,curveSegments:5});
    covers.set(width,profile.rotateX(-Math.PI/2));
  }
  // Leave space above the front cover for the waterfall.
  const cover=new THREE.InstancedMesh(covers.get(width),plastic,1);
  cover.name='Manager cover';
  cover.position.set(0,18,front);
  cover.scale.y=height-18-Math.min(70,height/4);
  return cover;
}

// Build a perforated channel and add fixings at adjoining rails.
export function cableManager(place,mounts=[]) {
  const {width,depth,height:h,doorOpen=false}=place;
  const {add,box,disk,finish,group}=builder();
  const steel=0x242933, edge=0x343a44, front=depth/2, back=-front;
  // A folded side strip meets each adjacent post. Screw heads face into
  // the channel and stay within the manager's floor footprint.
  for (const {side,z,height} of mounts) {
    const edgeX=side*width/2;
    box(edgeX-side*4,height/2,z,8,height-32,18,steel);
    for (const fraction of [.08,.36,.64,.92]) {
      const y=height*fraction;
      add(sideFastener,black,edgeX-side*9,y,z,2,15,15);
      add(sideFastener,0x7e8790,edgeX-side*11,y,z,3,10,10);
      box(edgeX-side*12.6,y,z,0.6,6,1.5,black);
    }
  }
  // Keep the removable parts separate from the channel's fixed batches.
  // A narrow door includes the handle and trim as well as the steel face.
  group.lid=[];
  function fitLid(mesh) {
    group.lid.push(mesh);
    group.add(mesh);
  }
  const {covered,clipCover}=managerFor(width);
  if (covered) {
    // Omit the entire lid, including its handle, from rendering and picking.
    // The slotted frame stays in place with or without its front door.
    if (!doorOpen) {
      const lid=builder(),handle=width/2-26;
      lid.box(0,h/2,front-9,width-10,h-32,9,black);
      lid.box(0,h/2,front-4.5,width-14,h-40,6,edge);
      lid.box(handle,h/2,front-1.5,23,68,1,0x636873);
      lid.box(handle,h/2,front-1,20,65,1,black);
      lid.box(handle+5,h/2,front-.5,4,57,1,0x49515b);
      for (const mesh of [...lid.finish().children]) {
        mesh.name='Manager door';
        fitLid(mesh);
      }
    }
  } else {
    if (clipCover) fitLid(managerCover(width,h,front));
    if (place.powerId) supplyPair(place,{group,box,add,disk});
  }
  // The narrow channel has paired rear slots and two pierced returns.
  // Terminate each finger at the return so it cannot bridge an opening.
  if (!panels.has(width)) panels.set(width,managerPanel(width,covered));
  const count=managerRows(h),step=h/count;
  for (let i=0;i<count;i++) {
    const y=step*(i+.5);
    add(panels.get(width),steel,0,y,back,1,step/130,1);
    disk(0,y,back+4,3,2,0x68717a);
    if (covered) for (const side of [-1,1])
      add(sideStrip,steel,side*(width/2-3.5)-1.5,y,back+12,1,step/130,1);
  }
  for (const side of [-1,1]) {
    const x=side*(width/2-4);
    if (!covered) box(x,h/2,back+12,7,h,24,steel);
    const inset=covered?22:0;
    for (let y=30;y<h-25;y+=pitch) {
      box(x,y,-7+inset/2,6,13,depth-18-inset,steel);
      box(x-side*5,y,front-19,16,26,6,edge);
      box(x-side*11,y,front-26,4,22,10,steel);
    }
  }
  // The bottom plate ties the sides together. Both sizes are open above,
  // independently of whether the removable front is fitted.
  box(0,8,0,width,16,depth,steel);
  for (const sign of [-1,1]) disk(sign*(width/2-11),8,front-1,3,2,0x66707c);
  return finish();
}

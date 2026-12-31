import {mount,innerOffset,postOffset,mountZ,railSides,sideOf,facing,span} from '../core/mounting.js';
import * as THREE from '../../vendor/three.module.js';
import {isBay,pitch,position,mountingPlane,isComms,commsWidth,postDepth} from '../core/rack.js';
import {frameSpec,managerFor,bayModel} from '../core/catalog.js';
import {bayWall} from './fibre.js';
import {builder,material,cylinder,drilledPlate,black} from './parts.js';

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

// Each plate starts at the post centreline. Keep the bolt holes a
// fixed distance from the outer edge even when the feet differ in depth.
function commsPlate(group,steel,width,reach,y,thickness,end) {
  const w = width/2;
  const plate = new THREE.Shape();
  plate.moveTo(-w,0);
  for (const [x,y] of [[-w,reach-8],[8-w,reach],[w-8,reach],[w,reach-8],[w,0]]) plate.lineTo(x,y);
  plate.closePath();
  for (const side of [-1,1]) {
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
      commsPlate(group,steel,width,depth/2-end*postOffset(rack),-2*pitch,footThickness,end);
      commsPlate(group,steel,width,postDepth/2+earProjection,h+pitch-earThickness,earThickness,end);
    }
    // Allow for the plates within the fixed 2U base and 1U header.
    const header=pitch-earThickness;
    for (const [y,height] of [[footThickness/2-pitch,2*pitch-footThickness],[h+header/2,header]]) {
      box(0,y,0,commsWidth,height,postDepth,steel);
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
function managerPanel(width) {
  const half=width/2-2;
  const panel=new THREE.Shape();
  panel.moveTo(-half,-65);
  panel.lineTo(half,-65);
  panel.lineTo(half,65);
  panel.lineTo(-half,65);
  panel.closePath();
  const columns=Math.max(1,Math.floor(width/80));
  for (let i=0;i<columns;i++) {
    const x=(i-(columns-1)/2)*(width-8)/columns;
    const hole=new THREE.Path();
    hole.absarc(x,17,24,0,Math.PI,false);
    hole.absarc(x,-17,24,Math.PI,Math.PI*2,false);
    hole.closePath();
    panel.holes.push(hole);
  }
  return new THREE.ExtrudeGeometry(panel,{depth:3,curveSegments:8,bevelEnabled:false});
}
const panels=new Map();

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
  // Leave the waterfall entry below the top cap clear of the lip.
  const cover=new THREE.InstancedMesh(covers.get(width),plastic,1);
  cover.name='Manager cover';
  cover.position.set(0,18,front);
  cover.scale.y=height-18-Math.min(70,height/4);
  return cover;
}

// Build a covered or perforated channel and add fixings at adjoining rails.
export function cableManager({width,depth,height:h,doorOpen=false},mounts=[]) {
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
  const {covered,clipCover}=managerFor(width);
  if (covered) {
    box(0,h/2,back+2,width-4,h,4,steel);
    // Match the full channel depth of the open manager. Rotate the leaf
    // around its left edge in local coordinates, before rotating the row.
    const leaf=builder(), span=width-10,handle=span-21;
    leaf.box(span/2,h/2,-9,span,h-32,9,black);
    leaf.box(span/2,h/2,-4.5,span-4,h-40,6,edge);
    leaf.box(handle,h/2,-1.5,23,68,1,0x636873);
    leaf.box(handle,h/2,-1,20,65,1,black);
    leaf.box(handle+5,h/2,-.5,4,57,1,0x49515b);
    for (const mesh of [...leaf.finish().children]) {
      mesh.name='Manager door';
      mesh.position.set(-span/2,0,front);
      mesh.rotation.y=doorOpen?-Math.PI/2:0;
      group.add(mesh);
    }
  } else {
    if (clipCover) group.add(managerCover(width,h,front));
    if (!panels.has(width)) panels.set(width,managerPanel(width));
    const perforated=panels.get(width);
    const count=Math.max(1,Math.round(h/(3*pitch))), step=h/count;
    for (let i=0;i<count;i++) {
      const y=step*(i+.5);
      add(perforated,steel,0,y,back,1,step/130,1);
      disk(0,y,back+4,3,2,0x68717a);
    }
  }
  for (const side of [-1,1]) {
    const x=side*(width/2-4);
    box(x,h/2,back+12,7,h,24,steel);
    for (let y=30;y<h-25;y+=pitch) {
      box(x,y,-7,6,13,depth-18,steel);
      box(x-side*5,y,front-19,16,26,6,edge);
      box(x-side*11,y,front-26,4,22,10,steel);
    }
    const y=side===1?h-8:8;
    // Leave a top opening behind the door for the waterfall feeds.
    if (covered && side===1) {
      for (const edge of [-1,1]) box(edge*(width/2-7),y,0,14,16,depth,steel);
      box(0,y,front-8,width-28,16,16,steel);
    } else box(0,y,0,width,16,depth,steel);
    for (const sign of [-1,1]) disk(sign*(width/2-11),y,front-1,3,2,0x66707c);
  }
  return finish();
}

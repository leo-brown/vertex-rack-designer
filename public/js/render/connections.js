import {addCableTags,focusCableTags} from './cable-tags.js';
import {fibreTraces} from '../core/fibre-map.js';
import * as T from '../../vendor/three.module.js';
import {FixedInstances,withOverview} from './detail.js';
import {batteryPair} from '../core/mounting.js';
import {devices} from '../core/catalog.js';
import {cableSpec,fibre,lcHalfPitch,cableFamily,assemblyBanks,dacOffset,isDac} from '../core/cables.js';
import {traceSpeed} from '../ui.js';
import {managerRows} from '../core/ports.js';
import {builder} from './parts.js';

const plugBlock=new T.BoxGeometry();
const commando=new T.CylinderGeometry(1,1,1,32);
const plugTail=new T.CylinderGeometry(1,1,1,8);
const plugMaterial=new T.MeshStandardMaterial();
// Keep selection independent of the room lights and the jacket palette.
const pink=new T.Color(0xff246f),lightPink=new T.Color(0xffacb6),pulseMs=2100;
const up=new T.Vector3(0,1,0);

// Shared LC profiles in millimetres. The clip is extruded sideways so the
// spring has an open gap under the release pad, even on a rotated ODF tray.
function profile(points,depth) {
  const outline=new T.Shape(points.map(([x,y])=>new T.Vector2(x,y)));
  return new T.ExtrudeGeometry(outline,{depth,bevelEnabled:false});
}
const lcHousing=profile([
  [-1.9,-2.8],[1.9,-2.8],[2.25,-2.45],[2.25,2],[1.6,2.65],
  [-1.6,2.65],[-2.25,2],[-2.25,-2.45]
],14);
const lcSpring=profile([
  [.3,2.5],[2,2.5],[2.2,2.9],[12,4.35],[16,4.35],[16,4.95],
  [15.6,5.25],[11.6,5.25],[11.1,4.95],[4.2,3.95],[4.2,4.4],
  [3.3,4.4],[2.4,3.7],[.3,3.35]
],2.4).translate(0,0,-1.2).rotateY(-Math.PI/2);
// A ribbed rubber boot tapers onto the jacket at the existing cable exit.
const lcBoot=new T.LatheGeometry([
  [2.1,0],[2.1,2.6],[1.85,2.8],[1.85,3.4],[2,3.5],
  [1.94,4.6],[1.72,4.8],[1.72,5.4],[1.88,5.5],[1.7,9],[0,9]
].map(([r,z])=>new T.Vector2(r,z)),10).rotateX(Math.PI/2);

// Below a pixel per millimetre, preserve the silhouettes without drawing
// the clip teeth and rubber ribs. Picking always uses the detailed parts.
withOverview(lcHousing,new T.BoxGeometry(4.5,5.45,14).translate(0,-.075,7));
withOverview(lcSpring,new T.BoxGeometry(2.4,1,16).rotateX(-.13).translate(0,3.9,8));
withOverview(lcBoot,new T.CylinderGeometry(1.7,2.1,9,6).rotateX(Math.PI/2).translate(0,0,4.5));

// Only the exposed portion of an SFP module projects beyond the cage.
// Dimensions follow the local plug axis (+Z), including on rear mounts.
const shell=profile([[-6,-4.2],[6,-4.2],[6.6,-3.6],[6.6,3.6],[6,4.2],
  [-6,4.2],[-6.6,3.6],[-6.6,-3.6]],15);
const alloy=new T.MeshStandardMaterial({roughness:.32,metalness:.22});
const rubber=0x202126;
const relief=new T.LatheGeometry([
  [3.6,0],[3.6,2],[3.25,2.25],[3,7],[2.55,7.2],[2.55,7.8],
  [2.95,8],[2.83,10],[2.35,10.2],[2.35,10.8],[2.76,11],[2.62,13],
  [2.15,13.2],[2.15,13.8],[2.55,14],[2.4,16],[2,16.2],[2,16.8],
  [2.34,17],[2,20],[0,20]
].map(([r,z])=>new T.Vector2(r,z)),16).rotateX(Math.PI/2);
// Two thin arms leave the centre open for the moulded boot. The grip is
// lifted above the fibre so it can be pulled without bending the jacket.
const arm=profile([
  [11,-2.2],[18,-2.2],[22,-1.7],[25,-.6],[32,3],[35,3.5],[38,3.5],
  [38,5.2],[34,5.2],[31,4.8],[28,3.8],[22,.9],[19,.1],[11,.1]
],1.1).translate(0,0,-.55).rotateY(-Math.PI/2);
const grip=profile([
  [-6.2,34],[6.2,34],[6.2,44.5],[5.9,45.3],[5.1,45.6],
  [-5.1,45.6],[-5.9,45.3],[-6.2,44.5]
],1.7).rotateX(Math.PI/2).translate(0,5.2,0);
withOverview(relief,new T.CylinderGeometry(2,3.6,20,6).rotateX(Math.PI/2).translate(0,0,10));

function transceiver(port,add,block) {
  const w=Math.min(13.2,port.width-.5);
  add(shell,new T.Matrix4().makeScale(w/13.2,1,1),0xd0d4d6);
  // Spring fingers around the cage lip and a rolled seam on each side.
  block(0,0,5,w+.2,8.55,3.6,0x60686c);
  for (let i=-3;i<=3;i++) block(i*1.7,4.3,5,1.35,.32,3.8,0xd8dbdb);
  for (const side of [-1,1]) {
    block(side*w/2,-1.7,10.8,.15,.23,8,0x696f78);
    for (let i=-2;i<=2;i++) block(side*w/2,i*1.45,5,.4,1.12,3.7,0xbbc4cb);
  }
}

// The SC push-pull sleeve slides inside the metal rim. Its narrow key
// sits under the bail, which belongs to the optic and stays clear of it.
const scSleeve=profile([
  [-4,-3.15],[4,-3.15],[4.45,-2.7],[4.45,2.7],[4,3.15],
  [1.15,3.15],[1.15,3.95],[-1.15,3.95],[-1.15,3.15],[-4,3.15],
  [-4.45,2.7],[-4.45,-2.7]
],12.6);
const scCollar=profile([
  [-4.1,-3.45],[4.1,-3.45],[4.75,-2.8],[4.75,2.8],
  [4.1,3.45],[-4.1,3.45],[-4.75,2.8],[-4.75,-2.8]
],3.2);
const scBoot=new T.LatheGeometry([
  [3,0],[3,1.5],[2.75,1.8],[2.75,4.8],[2.4,5.1],[2.4,5.8],
  [2.7,6],[2.55,7.6],[2.2,7.8],[2.2,8.5],[2.48,8.7],[2.35,10],
  [2,10.2],[2,10.9],[2.25,11.1],[1.85,15],[0,15]
].map(([r,z])=>new T.Vector2(r,z)),14).rotateX(Math.PI/2);
withOverview(scSleeve,new T.BoxGeometry(8.9,6.3,12.6).translate(0,0,6.3));
withOverview(scBoot,new T.CylinderGeometry(1.85,3,15,7).rotateX(Math.PI/2).translate(0,0,7.5));

// A bent wire runs up the sides of the socket and through the blue grip.
// Share one mesh across all PONs, including inverted lower cages.
const bailPath=new T.CatmullRomCurve3([
  [-6.7,-3.4,12.8],[-6.7,-3.4,16.1],[-6.6,-3.1,16.7],
  [-6.45,3.85,16.7],[-6.1,4.4,16.7],[-4.65,5.1,16.7],[-4,5.15,16.7],
  [4,5.15,16.7],[4.65,5.1,16.7],[6.1,4.4,16.7],[6.45,3.85,16.7],
  [6.6,-3.1,16.7],[6.7,-3.4,16.1],[6.7,-3.4,12.8]
].map(p=>new T.Vector3(...p)),false,'catmullrom',.15);
const scBail=withOverview(new T.TubeGeometry(bailPath,48,.3,8),
  new T.TubeGeometry(bailPath,14,.3,4));
const scGrip=new T.CylinderGeometry(.84,.84,9.1,14).rotateZ(Math.PI/2);
const scArrow=profile([[-1.25,0],[0,1.6],[1.25,0],[0,.55]],.16).rotateX(Math.PI/2);

function scOptic(port,add,block) {
  transceiver(port,add,block);
  block(0,0,15.15,11.8,7.75,.5,0x111820);
  block(0,-3.87,15.5,12.25,.58,1.2,0xe2e4e3);
  add(scArrow,new T.Matrix4().makeTranslation(0,4.35,11.7),0x9ea4a6);
  for (const side of [-1,1]) {
    block(side*5.58,0,15.5,1.3,7.7,1.25,0xc2c8cb);
    // Leave a slot between the two upper lips for the SC key.
    block(side*3.75,3.87,15.5,4.75,.58,1.2,0xe2e4e3);
    block(side*1.55,4.22,8.8,1.9,.08,2.25,0x62696d);
    block(side*1.55,4.32,8.55,1.55,.19,1.75,0xb6bcbf);
    block(side*6.6,-3.15,13.5,.65,1.55,2.3,0x8d9499);
  }
  add(scBail,new T.Matrix4(),0xd7dadb);
  add(scGrip,new T.Matrix4().makeTranslation(0,5.15,16.7),0x1164c7);
}

function scPlug(x,start,colour,add,block) {
  add(scSleeve,new T.Matrix4().makeTranslation(x,0,start),colour);
  for (let i=0;i<4;i++) {
    for (const side of [-1,1]) block(x+side*4.49,0,start+7.5+i*1.12,.34,4.65,.48,colour);
  }
  add(scCollar,new T.Matrix4().makeTranslation(x,0,start+12.35),colour);
  add(scBoot,new T.Matrix4().makeTranslation(x,0,start+15.5),colour);
}

function activeOpticalEnd(port,spec,add,block) {
  transceiver(port,add,block);
  block(0,0,15,12.6,7.9,1,0x909ca6);
  add(relief,new T.Matrix4().makeTranslation(0,0,15.4),rubber);
  if (spec.pullTabs!==false) {
    for (const side of [-1,1]) {
      block(side*6.5,-1,12.5,1,3,5,0x383b42);
      add(arm,new T.Matrix4().makeTranslation(side*5.65,0,0),rubber);
    }
    add(grip,new T.Matrix4(),rubber);
    for (let i=0;i<8;i++) block(0,5.35,35.7+1.2*i,10.5,.4,.5,0x34353a);
  }
  const start=34.5;
  add(plugTail,new T.Matrix4().makeRotationX(Math.PI/2)
    .scale(new T.Vector3(spec.diameter/2,port.bootLength+1-start,spec.diameter/2))
    .setPosition(0,0,(port.bootLength+1+start)/2),spec.jacket);
}

// Batch by shared geometry and cable family. Instance IDs preserve picking.
function addPlugs(group,parts) {
  const ink=new T.Color();
  for (const [geometry,entries] of parts) {
    const metal=geometry===shell || geometry===scBail || geometry===scArrow;
    const mesh=new FixedInstances(geometry,metal?alloy:plugMaterial,entries.length);
    const owners=mesh.userData.owners=[];
    entries.forEach(({matrix,color,link},i)=>{
      mesh.setMatrixAt(i,matrix);
      mesh.setColorAt(i,ink.set(color));
      owners.push(link);
    });
    group.add(mesh);
  }
}

// Build directly in the scene's coordinates, including rear-facing ports.
function plug(parts,port,spec,link) {
  const body=new T.Matrix4().makeRotationY(Math.atan2(...port.normal));
  body.setPosition(...port.point);
  function add(geometry,matrix,color) {
    if (!parts.has(geometry)) parts.set(geometry,[]);
    parts.get(geometry).push({matrix:matrix.premultiply(body),color,link});
  }
  function block(x,y,z,w,h,d,color) {
    add(plugBlock,new T.Matrix4().makeScale(w,h,d).setPosition(x,y,z),color);
  }
  if (spec.type==='aoc') {
    if (port.inverted) body.multiply(new T.Matrix4().makeRotationZ(Math.PI));
    return activeOpticalEnd(port,spec,add,block);
  }
  if (Object.hasOwn(assemblyBanks,spec.type)) {
    const w=port.width-1;
    const count=spec.type==='breakout' && port.end.bank==='QSFP+'?4:1;
    block(0,0,8,w,8.4,16,0x9aa6ae);
    block(0,0,19,w-1,8,7,0x282e35);
    block(0,0,26,w-2,7,8,spec.jacket);
    for (let i=0;i<count;i++) {
      const x=dacOffset(i,count,spec.diameter);
      const radius=spec.diameter/2;
      add(plugTail,new T.Matrix4().makeRotationX(Math.PI/2)
        .scale(new T.Vector3(radius,port.bootLength-28,radius))
        .setPosition(x,0,(port.bootLength+29)/2),spec.jacket);
    }
    return;
  }
  // A simplex transceiver uses one side of the duplex insert. Its boot
  // has already been offset in rack coordinates by the route planner.
  const jack=(port.inverted?-1:1)*(port.jackOffset??0);
  if (spec.type==='power') {
    if (port.down) {
      const ring=(from,to,r,ink)=>add(commando,new T.Matrix4()
        .makeScale(r,to-from,r).setPosition(0,-(from+to)/2,0),ink);
      ring(-1,14,30,0x2464bf);
      ring(14,44,27,0xd6d9dc);
      ring(44,56,22,0x174f97);
      ring(56,72,16,0x202a34);
      for (let i=0;i<3;i++) ring(45+i*4,47+i*4,24,0x276fc4);
      for (let i=0;i<3;i++) ring(57+i*5,60+i*5,17,0x404953);
      ring(32,42,27.5,spec.jacket);
      ring(72,port.bootLength+1,spec.diameter/2,spec.jacket);
      return;
    }
    // Match the sideways PDU outlets and upright NAS sockets independently.
    if (port.vertical) body.multiply(new T.Matrix4().makeRotationZ(Math.PI/2));
    const large=['C19','C20'].includes(port.end.bank);
    const w=large?32:24,h=large?24:18;
    block(0,0,3,w-3,h-3,9,0x17191e);
    block(0,0,17,w,h,25,0x292d32);
    block(0,0,31,w-5,h-4,5,0x16191e);
    if (link.feed) block(0,0,22,w+.6,h+.6,7,link.feed.colour);
    for (let i=0;i<5;i++) block(0,0,35+i*4,15-i,15-i,3,spec.jacket);
  } else if (spec.type==='ethernet') {
    if (port.copperModule) {
      if (port.inverted) body.multiply(new T.Matrix4().makeRotationZ(Math.PI));
      transceiver(port,add,block);
      block(0,0,15,13,10,2,0x89949c);
      block(0,0,16,12,9,.8,0x202126);
      body.multiply(new T.Matrix4().makeTranslation(0,0,15));
    }
    block(0,0,8,11.6,8,14,0xa7bcc7);
    for (let i=0;i<8;i++) block(i-3.5,3.9,6,.55,.6,8,0xc7a250);
    block(0,-4.6,13,4,1.5,16,0xc6d8df);
    block(0,0,22,12,10,16,spec.jacket);
    for (let i=0;i<5;i++) block(0,0,31+4*i,10-i*.7,9-i*.5,3.8,spec.jacket);
  } else if (spec.type==='bundle') {
    // Bare fibres enter a tray through a strain relief, without a patch plug.
    block(0,0,5,12,11,10,0x343a46);
    block(0,0,13,9,8,8,0x202730);
  } else {
    const sc=port.termination.startsWith('SC');
    const colour=port.termination.endsWith('APC')?0x1aab62:fibre.connector;
    const panel=port.end.bank==='panel';
    const start=panel?0:15;
    if (!panel && port.inverted) body.multiply(new T.Matrix4().makeRotationZ(Math.PI));
    if (!panel && !sc) {
      transceiver(port,add,block);
      block(0,0,15,12.5,7.5,.8,0x272b30);
      // The other half of a BiDi face is closed by a metal blank.
      if (spec.mode==='simplex') block(lcHalfPitch,0,15.7,5.75,6.7,1.4,0xc2c7c9);
      block(0,3.65,15.7,12.5,.7,1.4,0x969ea6);
      block(0,-3.65,15.7,12.5,.7,1.4,0x969ea6);
      block(0,0,15.6,.65,6.8,1.1,0xadb4bb);
    } else if (!panel) scOptic(port,add,block);
    for (const side of spec.mode==='simplex'?[0]:[-1,1]) {
      const x=jack+side*(sc?6.2:lcHalfPitch);
      if (sc) scPlug(x,start,colour,add,block);
      else {
        const origin=new T.Matrix4().makeTranslation(x,0,start);
        add(lcHousing,origin.clone(),colour);
        add(lcSpring,origin,colour);
        block(x,0,start+15,4.8,5,2,colour);
        block(x,0,start+18.5,4,4.4,5,colour);
        add(lcBoot,new T.Matrix4().makeTranslation(x,0,start+21),0x25374e);
      }
    }
  }
  // Continue the jacket through the tail of the boot.
  const radius=spec.diameter/2;
  const tail=spec.type==='power'?30:spec.type==='bundle'?16:spec.type==='ethernet'?44:port.end.bank==='panel'?29:43;
  for (const sign of spec.mode==='duplex'?[-1,1]:[0]) {
    const x=jack+sign*(port.termination?.startsWith('SC')?6.2:lcHalfPitch);
    const start=new T.Vector3(x,0,tail);
    const end=new T.Vector3(jack+sign*radius,0,(port.bootLength??fibre.bootLength)+1-(port.copperModule?15:0));
    const axis=end.clone().sub(start);
    const scale=new T.Vector3(radius,axis.length(),radius);
    const turn=new T.Quaternion().setFromUnitVectors(up,axis.normalize());
    add(plugTail,new T.Matrix4().compose(start.lerp(end,.5),turn,scale),spec.jacket);
  }
}

// Manager arcs and runway bends already contain explicit samples. Sweep
// at those stations instead of adding hundreds of rings to straight spans.
// Average unit directions so a long straight never distorts a short elbow.
class RouteRings extends T.Curve {
  constructor(points) {
    super();
    this.points=points;
  }
  getPointAt(t,out=new T.Vector3()) {
    return out.copy(this.points[Math.round(t*(this.points.length-1))]);
  }
  getTangentAt(t,out=new T.Vector3()) {
    const p=this.points,i=Math.round(t*(p.length-1));
    out.set(0,0,0);
    if (i) out.subVectors(p[i],p[i-1]).normalize();
    if (i+1<p.length) out.add(p[i+1].clone().sub(p[i]).normalize());
    return out.normalize();
  }
}

// A distant cable is at most two pixels across. Connect alternate vertices
// around each ring, keeping every bend and both ends. Both levels share the
// same vertex buffers, so switching views never resamples the route.
function jacketGeometry(path,segments,radius,sampled,radialSegments) {
  const curve=sampled?new RouteRings(path.points):path;
  const tube=new T.TubeGeometry(curve,segments,radius,radialSegments,false);
  // Keep the distance-parameterised path for measurements and inspection.
  tube.parameters.path=path;
  const overview=new T.BufferGeometry();
  for (const [name,attribute] of Object.entries(tube.attributes)) overview.setAttribute(name,attribute);
  const {radialSegments:sides}=tube.parameters;
  const stride=sides+1; // The seam vertex is duplicated for the texture.
  const index=new tube.index.array.constructor(tube.index.count/2);
  let i=0;
  for (let row=0;row<segments;row++) {
    for (let side=0;side<sides;side+=2) {
      const a=row*stride+side,b=a+stride;
      index[i++]=a; index[i++]=b; index[i++]=a+2;
      index[i++]=b; index[i++]=b+2; index[i++]=a+2;
    }
  }
  overview.setIndex(new T.BufferAttribute(index,1));
  tube.addEventListener('dispose',()=>overview.dispose());
  return withOverview(tube,overview,radius);
}

// A long, bent jacket can fill a rack-sized bounding box. Test short
// runs of rings first, then let Three intersect the original triangles
// only inside those runs. This also accelerates zoom and LED occlusion.
class Jacket extends T.Mesh {
  #runs=[];
  #ray=new T.Ray();
  #inverse=new T.Matrix4();

  constructor(tube,finish) {
    super(tube,finish);
    const {tubularSegments,radialSegments}=tube.parameters;
    const stride=radialSegments+1,indices=radialSegments*6;
    const vertices=tube.attributes.position.array;
    tube.boundingBox=new T.Box3();
    for (let i=0;i<tubularSegments;i+=12) {
      const end=Math.min(i+12,tubularSegments);
      // Neighbouring runs share the entire ring at their boundary.
      const box=new T.Box3().setFromArray(vertices.subarray(i*stride*3,(end+1)*stride*3));
      tube.boundingBox.union(box);
      this.#runs.push({box,start:i*indices,count:(end-i)*indices});
    }
  }

  raycast(caster,hits) {
    const tube=this.geometry;
    const ray=this.#ray.copy(caster.ray).applyMatrix4(this.#inverse.copy(this.matrixWorld).invert());
    if (!ray.intersectsBox(tube.boundingBox)) return;
    const {start,count}=tube.drawRange;
    try {
      for (const run of this.#runs) {
        if (!ray.intersectsBox(run.box)) continue;
        tube.setDrawRange(run.start,run.count);
        super.raycast(caster,hits);
      }
    } finally {
      tube.setDrawRange(start,count);
    }
  }
}

// Share a finish across strands of the same colour and brightness. The
// palette belongs to one view, so a rack and room can be disposed separately.
function jacketMaterial(palette,spec) {
  const glow=spec.type==='fibre' ? .08 : .2;
  const key=spec.jacket+':'+glow;
  if (!palette.has(key)) {
    const material=new T.MeshStandardMaterial({color:spec.jacket,emissive:spec.jacket,roughness:.65});
    material.userData.glow=glow;
    palette.set(key,material);
  }
  return palette.get(key);
}

export function lightCables(group,dark) {
  if (!group) return;
  for (const material of group.userData.palette.values()) {
    material.emissiveIntensity=material.userData.glow*(dark ? .28 : 1);
  }
}

// One selectable assembly can carry several independent copper jackets.
function addJacket(group,link,spec,points,material) {
  const path=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)));
  const sampled=spec.type==='breakout' || link.passthrough || link.via==='Underfloor' || link.via==='ODF spools' || spec.type==='bundle' || (spec.managerSide && spec.mode==='simplex');
  if (spec.type==='bundle') path.arcLengthDivisions=4*(points.length-1);
  const segments=sampled?points.length-1:Math.max(32,Math.min(600,points.length*2));
  // TubeGeometry already computes its own frames. Only paired strands
  // need a second frame along the centreline to offset the jackets.
  const spine=sampled && spec.mode==='duplex'?new RouteRings(path.points):path;
  const normals=spec.mode==='duplex'?spine.computeFrenetFrames(segments,false).normals:null;
  const radius=spec.diameter/2;
  for (const sign of spec.mode==='duplex'?[-1,1]:[0]) {
    const strand=sign===0?path:new T.CatmullRomCurve3(normals.map((n,i)=>spine.getPointAt(i/segments).addScaledVector(n,sign*radius)));
    const mesh=new Jacket(jacketGeometry(strand,segments,radius,sampled,isDac(spec.type)?16:8),material);
    mesh.userData.link=link;
    mesh.userData.finish=material;
    group.userData.strands.get(link.cable).push(mesh);
    group.add(mesh);
  }
}

// Share a pair of hook-and-loop ties at each occupied row. The narrow
// end threads through the rear slot, the return through the side slot.
function tieLoops(group,routes) {
  const rows=new Map();
  for (const link of routes) {
    if (!link.strap || link.remote) continue;
    const {manager,from,to,depth}=link.strap;
    const pitch=manager.height/managerRows(manager.height);
    if (!rows.has(manager)) rows.set(manager,new Map());
    const bands=rows.get(manager);
    // Use the top and bottom of a slot when the drop spans two rows.
    for (let i=Math.floor(from/pitch);i<=Math.floor(to/pitch);i++) {
      const centre=(i+.5)*pitch;
      if (centre<from-24 || centre>to+24) continue;
      const y=centre+(centre<from?19:centre>to?-19:0);
      if (!bands.has(i) || bands.get(i).depth<depth) bands.set(i,{y,depth,link});
    }
  }
  for (const [m,bands] of rows) {
    if (!bands.size) continue;
    const {box,finish}=builder(),colour=0x17191e;
    const outside=m.width/2+1,inside=m.width/4-11;
    for (const {y,depth} of bands.values()) for (const side of [-1,1]) {
      const z=-m.depth/2,back=z-depth-5,front=z+12;
      for (const edge of [inside,outside]) box(side*edge,y,(back+front)/2,2,18,front-back,colour);
      for (const face of [back,front]) box(side*(inside+outside)/2,y,face,outside-inside+2,18,2,colour);
    }
    const ties=finish(),rotated=m.turn%2;
    ties.position.set(m.x+(rotated?m.depth:m.width)/2,0,m.z+(rotated?m.width:m.depth)/2);
    ties.rotation.y=m.turn*Math.PI/2;
    ties.userData.link=bands.values().next().value.link;
    for (const mesh of ties.children) mesh.raycast=()=>{};
    group.add(ties);
  }
}

// Sweep one or two jackets along the shared route and keep both connectors independently positioned.
export function cableMeshes(routes,dark=false,settings) {
  const group=new T.Group();
  group.userData.links=routes;
  const palette=group.userData.palette=new Map();
  const strands=group.userData.strands=new Map();
  group.userData.highlighted=[];
  group.userData.entries=[];
  // Track the installed items, never the catalogue type. Another copy of
  // the same PDU in this room may still have its loose plug.
  const feeds=group.userData.feeds=new Set();
  const batches=new Map();
  for (const link of routes) {
    const {points,ports,plugs=ports}=link;
    if (!points || points.length<2) continue;
    const spec=cableSpec(link.cable);
    for (const p of plugs) {
      if (p.captive) feeds.add(p.item);
      else {
        // Small layouts keep per-plug culling. In larger rooms visibility
        // filters act on whole families, so their connectors can be batched.
        const key=routes.length>=12?cableFamily(link):p;
        if (!batches.has(key)) batches.set(key,new Map());
        plug(batches.get(key),p,spec,link);
      }
    }
    if (!strands.has(link.cable)) strands.set(link.cable,[]);
    const material=jacketMaterial(palette,spec);
    for (const line of link.paths??[points]) addJacket(group,link,spec,line,material);
  }
  for (const parts of batches.values()) {
    const body=new T.Group();
    addPlugs(body,parts);
    body.userData.link=body.children[0].userData.owners[0];
    group.add(body);
  }
  tieLoops(group,routes);
  if (settings) addCableTags(group,routes,settings);
  lightCables(group,dark);
  return group;
}

// Hide complete runs and both plugs without rebuilding paths or changing
// the installed feed inventory. Raycasters also need an explicit filter.
export function filterCables(group,types,leads=[],sockets) {
  if (group) {
    // A rack rebuild can replace its plate while keeping the route list.
    const entries=leads.filter(m=>m.userData?.fibreEntry).flatMap(m=>m.isGroup?m.children:[m]);
    const data=group.userData;
    if (entries.length!==data.entries.length || entries.some((m,i)=>m!==data.entries[i])) {
      data.entries=entries;
      data.walk=null;
    }
    group.visible=types.size>0;
    const visible=group.userData.visibleLinks=new Set(
      group.userData.links.filter(link=>types.has(cableFamily(link))));
    for (const part of group.children)
      part.visible=visible.has(part.userData.link) && (!part.userData.cableTags || data.showTags!==false);
  }
  const power=types.has('Power');
  for (const mesh of leads) mesh.visible=mesh.userData?.fibreEntry?types.has('Fibre'):power;
  sockets?.showLoosePlugs(power);
}

// The unit block stays shared across the room and rack renderers.
export function disposeCables(group) {
  clearTrace(group);
  group.userData.trace?.dispose();
  group.traverse(mesh=>{
    if (!mesh.isMesh) return;
    if (mesh.isInstancedMesh) mesh.dispose();
    if (mesh.parent.userData.cableTags) {
      mesh.material.map?.dispose();
      mesh.material.dispose();
      mesh.geometry.dispose();
    } else if (!mesh.isInstancedMesh) mesh.geometry.dispose();
  });
  for (const material of group.userData.palette.values()) material.dispose();
  group.removeFromParent();
}

// Attach endpoint information to the installed copy, never the cached model.
export function tagBatteryLead(object,rack,item) {
  if (!item.batteryLead) return;
  const pair=batteryPair(rack,item);
  if (!pair) return;
  const ports=[pair.battery,pair.ups].map(part=>({
    title:[rack.name,part.label || devices[part.type].name,'U'+part.u,'Battery port'].join(' · ')
  }));
  const link={battery:pair.link,batteryItem:pair.battery,ports};
  // Both sockets are on the chassis centreline. Mirror just the cloned
  // plugs and loop when the UPS sits below its battery.
  for (const mesh of object.children) if (mesh.userData.powerLead) {
    mesh.scale.y=pair.ups.u<pair.battery.u ? -1 : 1;
    mesh.updateMatrix();
    mesh.userData.link=link;
  }
}

// Three's raycaster also reports children of hidden groups.
function visible(mesh) {
  for (let m=mesh;m;m=m.parent) if (!m.visible) return false;
  return true;
}

// Match a triangle to the jacket or the 12F sleeve it came from. The
// plate and its straps have no cable identity. Fitted leads are read-only.
export function intakeHit(hit) {
  if (!hit) return;
  const {input,intakeRanges}=hit.object.userData;
  const index=hit.faceIndex*3;
  const part=input??intakeRanges?.find(r=>r.start<=index && index<r.end)?.input;
  if (!part) return;
  const plate='ODF Incoming · U'+part.plate+' · Breakout plate';
  const ends=part.tubes?['Street · South wall',plate]:
    [plate,'U'+part.item.u+' · '+part.row+' · '+(part.first%24===1?'F1–12':'F13–24')];
  return {input:part,ports:ends.map(title=>({title}))};
}

// Route polylines are immutable for the lifetime of a cable mesh. Cache
// their bounds lazily so a precise pick pays no proximity-search cost.
const pickBounds=new WeakMap();
function lineBounds(line,world) {
  let bounds=pickBounds.get(line);
  if (!bounds) {
    const box=new T.Box3(),point=new T.Vector3();
    for (const p of line) box.expandByPoint(world?p:point.fromArray(p));
    bounds={box,sphere:box.getBoundingSphere(new T.Sphere())};
    pickBounds.set(line,bounds);
  }
  return bounds;
}

// Select actual boots and jackets first. The extra screen-space tolerance
// keeps a millimetre-scale strand tappable even at whole-room zoom.
export function pickCable(ray,group,camera,height,pixels,limit=Infinity) {
  if (!group?.visible) return;
  const direct=ray.intersectObjects(group.children.filter(part=>part.visible),true)[0];
  if (group.userData.entries.length) {
    const entry=ray.intersectObjects(group.userData.entries.filter(visible),false)[0];
    if (entry && entry.distance<=limit && (!direct || entry.distance<direct.distance)) {
      const link=intakeHit(entry);
      if (link) return link;
    }
  }
  if (direct && direct.distance<=limit) {
    const {owners,link}=direct.object.userData;
    return owners?owners[direct.instanceId]:link;
  }
  if (pixels<=0 || limit<=camera.near) return;
  const scale=2*Math.tan(camera.fov*Math.PI/360)/height;
  const a=new T.Vector3(),b=new T.Vector3(),closest=new T.Vector3(),padded=new T.Box3();
  let best=pixels,found;
  function consider(line,link,world=false) {
    // Expand at the furthest possible depth. A fixed world-space margin
    // would miss thin cables when tapping from across the room.
    const {box,sphere}=lineBounds(line,world);
    const far=Math.min(limit,ray.ray.origin.distanceTo(sphere.center)+sphere.radius);
    padded.copy(box).expandByScalar(best*scale*far);
    if (!ray.ray.intersectsBox(padded)) return;
    if (world) a.copy(line[0]);
    else a.fromArray(line[0]);
    for (let i=1;i<line.length;i++) {
      if (world) b.copy(line[i]);
      else b.fromArray(line[i]);
      const gap=Math.sqrt(ray.ray.distanceSqToSegment(a,b,closest));
      const depth=closest.distanceTo(ray.ray.origin);
      const offset=gap/(scale*depth);
      if (depth>camera.near && depth<=limit && offset<best) {
        found=link;
        best=offset;
      }
      a.copy(b);
    }
  }
  for (const mesh of group.userData.entries) {
    if (mesh.userData.pickLine && visible(mesh))
      consider(mesh.userData.pickLine,mesh,true);
  }
  for (const link of group.userData.visibleLinks ?? group.userData.links) {
    if (!link.points?.length) continue;
    for (const line of link.paths??[link.points]) consider(line,link);
  }
  if (found?.isMesh) return intakeHit({object:found});
  return found;
}

// Only split the loom into material groups for an active trace. Adjacent
// sleeves in a large selection share one range. Ties retain their finish.
function traceLoom(mesh,parts,trace) {
  const {geometry}=mesh;
  let offset=0;
  for (const {start,end,input} of mesh.userData.intakeRanges) {
    if (!parts.has(input)) continue;
    if (start>offset) geometry.addGroup(offset,start-offset,0);
    const last=geometry.groups.at(-1);
    if (last?.materialIndex===1) last.count+=end-start;
    else geometry.addGroup(start,end-start,1);
    offset=end;
  }
  if (!offset) return false;
  if (offset<geometry.index.count) geometry.addGroup(offset,geometry.index.count-offset,0);
  mesh.material=[mesh.material,trace];
  return true;
}

function clearTrace({userData:data}) {
  clearInterval(data.pulse);
  delete data.pulse;
  for (const mesh of data.highlighted) {
    if (mesh.userData.intakeRanges) {
      mesh.geometry.clearGroups();
      mesh.material=mesh.material[0];
    } else mesh.material=mesh.userData.finish;
  }
  data.highlighted.length=0;
}

export function pulseTrace(trace,elapsedMs,speed=traceSpeed) {
  const phase=elapsedMs*speed*2*Math.PI/pulseMs;
  // Keep the pale crest brief while easing smoothly back to saturated pink.
  const wave=(1-Math.cos(phase))/2;
  trace.color.lerpColors(pink,lightPink,wave**3);
}

// One shared unlit finish pulses from the selected patch to the street.
// Geometry, socket traversal and pick data are independent of the timer.
export function highlightCable(group,link,render,canvas) {
  if (!group) return;
  clearTrace(group);
  if (!link) return focusCableTags(group);
  const data=group.userData,{strands,highlighted,entries}=data;
  const trace=data.trace??=new T.MeshBasicMaterial({color:pink});
  trace.color.copy(pink);
  function mark(mesh) {
    if (mesh.material===trace) return;
    mesh.material=trace;
    highlighted.push(mesh);
  }
  const selected=new Set();
  function select(cable,mask=-1) {
    selected.add(cable);
    strands.get(cable)?.forEach((mesh,i)=>{if (mask & (1<<i)) mark(mesh);});
  }
  select(link.cable);
  for (const cable of link.copperPath??[]) if (cable!==link.cable) select(cable);
  if (link.input || link.cable?.type==='fibre' || link.cable?.type==='bundle') {
    data.walk??=fibreTraces(data.links,entries.flatMap(m=>m.userData.jacketEntries?.map(e=>e.input)??[]));
    const {cables,parts}=data.walk(link);
    for (const [cable,mask] of cables) select(cable,mask);
    if (parts.size) for (const mesh of entries) {
      if (mesh.userData.intakeRanges) {
        if (traceLoom(mesh,parts,trace)) highlighted.push(mesh);
      } else if (parts.has(mesh.userData.input)) mark(mesh);
    }
  }
  // Cropped views can also receive a trace from the parent room.
  for (const splice of link.splices??[]) {
    select(splice.cable);
    if (splice.patch && !strands.has(link.cable)) select(splice.patch.route.cable);
  }
  focusCableTags(group,selected);
  if (!render || !highlighted.length) return;
  const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
  if (motion.matches) return;
  const start=performance.now();
  data.pulse=setInterval(()=>{
    if (motion.matches) {
      clearInterval(data.pulse);
      trace.color.copy(pink);
    } else {
      if (document.hidden || !canvas.clientWidth || !group.visible || !highlighted.some(visible)) return;
      pulseTrace(trace,performance.now()-start);
    }
    render();
  },66);
}

import * as T from '../../vendor/three.module.js';
import {batteryPair} from '../core/mounting.js';
import {devices} from '../core/catalog.js';
import {cableSpec,fibre,cableFamily} from '../core/cables.js';

const plugBlock=new T.BoxGeometry();
const plugTail=new T.CylinderGeometry(1,1,1,8);
const plugMaterial=new T.MeshStandardMaterial();
const jacketGlow=spec=>spec.type==='fibre' ? .08 : .2;
const up=new T.Vector3(0,1,0);

// Pack the repeated blocks and strain reliefs into two draw calls per
// family. Instance IDs keep every plug independently pickable.
function addPlugs(group,parts) {
  const ink=new T.Color();
  for (const [geometry,entries] of parts) {
    const mesh=new T.InstancedMesh(geometry,plugMaterial,entries.length);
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
  if (spec.type==='power') {
    // Match the sideways PDU outlets and upright NAS sockets independently.
    if (port.vertical) body.multiply(new T.Matrix4().makeRotationZ(Math.PI/2));
    const large=['C19','C20'].includes(port.end.bank);
    const w=large?32:24,h=large?24:18;
    block(0,0,3,w-3,h-3,9,0x17191e);
    block(0,0,17,w,h,25,0x292d32);
    block(0,0,31,w-5,h-4,5,0x16191e);
    for (let i=0;i<5;i++) block(0,0,35+i*4,15-i,15-i,3,spec.jacket);
  } else if (spec.type==='ethernet') {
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
    if (!panel) {
      const w=port.width-1;
      block(0,0,8,w,8.4,14,0x98a9b8);
      block(0,0,15,w-1,7,2,0x17263a);
    }
    for (const side of spec.mode==='simplex'?[0]:[-1,1]) {
      const x=side*(sc?6.2:3.2);
      block(x,0,start+7,sc?11:5.8,sc?8:6,14,colour);
      block(x,sc?4.3:3.3,start+7,sc?5:3,1,10,colour);
      block(x,0,start+18,sc?8:5,5,9,colour);
      block(x,0,start+26,sc?7:4,4,8,0x25374e);
    }
  }
  // Continue the jacket through the tail of the boot.
  const radius=spec.diameter/2;
  const tail=spec.type==='power'?30:spec.type==='bundle'?16:spec.type==='ethernet'?44:port.end.bank==='panel'?29:43;
  for (const sign of spec.mode==='duplex'?[-1,1]:[0]) {
    const x=sign*(port.termination?.startsWith('SC')?6.2:3.2);
    const start=new T.Vector3(x,0,tail);
    const end=new T.Vector3(sign*radius,0,(port.bootLength??fibre.bootLength)+1);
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

function jacketGeometry(path,segments,radius,sampled) {
  if (!sampled) return new T.TubeGeometry(path,segments,radius,8,false);
  const stations=new RouteRings(path.points);
  const tube=new T.TubeGeometry(stations,path.points.length-1,radius,8,false);
  // Keep the distance-parameterised path for measurements and inspection.
  tube.parameters.path=path;
  return tube;
}

// Sweep one or two jackets along the shared route and keep both connectors independently positioned.
export function cableMeshes(routes) {
  const group=new T.Group();
  group.userData.links=routes;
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
    const path=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)));
    const sampled=spec.type==='bundle' || (spec.managerSide && spec.mode==='simplex');
    if (spec.type==='bundle') path.arcLengthDivisions=4*(points.length-1);
    const segments=Math.max(32,Math.min(600,points.length*2));
    // TubeGeometry already computes its own frames. Only paired strands
    // need a second frame along the centreline to offset the jackets.
    const normals=spec.mode==='duplex'?path.computeFrenetFrames(segments,false).normals:null;
    const radius=spec.diameter/2;
    for (const sign of spec.mode==='duplex'?[-1,1]:[0]) {
      const strand=sign===0?path:new T.CatmullRomCurve3(normals.map((n,i)=>path.getPointAt(i/segments).addScaledVector(n,sign*radius)));
      const material=new T.MeshStandardMaterial({color:spec.jacket,emissive:spec.jacket,emissiveIntensity:jacketGlow(spec),roughness:.65});
      const mesh=new T.Mesh(jacketGeometry(strand,segments,radius,sampled),material);
      mesh.userData.link=link;
      group.add(mesh);
    }
  }
  for (const parts of batches.values()) {
    const body=new T.Group();
    addPlugs(body,parts);
    body.userData.link=body.children[0].userData.owners[0];
    group.add(body);
  }
  return group;
}

// Hide complete runs and both plugs without rebuilding paths or changing
// the installed feed inventory. Raycasters also need an explicit filter.
export function filterCables(group,types,leads=[],sockets) {
  if (group) {
    group.visible=types.size>0;
    const visible=group.userData.visibleLinks=new Set(
      group.userData.links.filter(link=>types.has(cableFamily(link))));
    for (const part of group.children) part.visible=visible.has(part.userData.link);
  }
  const power=types.has('Power');
  for (const mesh of leads) mesh.visible=power;
  sockets?.showLoosePlugs(power);
}

// The unit block stays shared across the room and rack renderers.
export function disposeCables(group) {
  group.traverse(mesh=>{
    if (!mesh.isMesh) return;
    if (mesh.isInstancedMesh) mesh.dispose();
    else {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  });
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
  for (const mesh of object.children) if (mesh.userData.powerLead) mesh.userData.link=link;
}

// Select actual boots and jackets first. The extra screen-space tolerance
// keeps a millimetre-scale strand tappable even at whole-room zoom.
export function pickCable(ray,group,camera,height,pixels,limit=Infinity) {
  if (!group?.visible) return;
  const direct=ray.intersectObjects(group.children.filter(part=>part.visible),true)[0];
  if (direct && direct.distance<=limit) {
    const {owners,link}=direct.object.userData;
    return owners?owners[direct.instanceId]:link;
  }
  const scale=2*Math.tan(camera.fov*Math.PI/360)/height;
  const a=new T.Vector3(),b=new T.Vector3(),closest=new T.Vector3();
  let best=pixels,found;
  for (const link of group.userData.visibleLinks ?? group.userData.links) {
    if (!link.points?.length) continue;
    a.fromArray(link.points[0]);
    for (let i=1;i<link.points.length;i++) {
      b.fromArray(link.points[i]);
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
  return found;
}

// Only the cable meshes have private materials. Never tint a shared device.
export function highlightCable(group,link) {
  group?.traverse(mesh=>{
    if (!mesh.isMesh || mesh.geometry.type!=='TubeGeometry') return;
    const selected=!!link && (mesh.userData.link===link ||
      link.splices?.some(s=>s.cable===mesh.userData.link.cable));
    const spec=cableSpec(mesh.userData.link.cable);
    mesh.material.color.set(selected?'#00e5ff':spec.jacket);
    mesh.material.emissive.set(selected?'#009bab':spec.jacket);
    mesh.material.emissiveIntensity=selected?1:jacketGlow(spec);
  });
}

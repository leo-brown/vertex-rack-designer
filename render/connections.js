import * as T from '../vendor/three.module.js';
import {batteryPair} from '../mounting.js';
import {devices} from '../catalog.js';
import {fibre} from '../cables.js';

// Seat a QSFP optic and the paired blue LC boots along the outward port normal.
function plug(group,port) {
  const body=new T.Group();
  body.position.fromArray(port.point);
  body.rotation.y=Math.atan2(...port.normal);
  // Place connector parts relative to the faceplate, including on rotated racks.
  function block(x,y,z,w,h,d,color) {
    const mesh=new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshStandardMaterial({color}));
    mesh.position.set(x,y,z);
    body.add(mesh);
  }
  block(0,0,9,17.8,8.4,12,0x98a9b8);
  block(0,0,15,15,7,2,0x17263a);
  for (const sign of [-1,1]) {
    block(sign*3.2,0,22,5.8,6,14,fibre.connector);
    block(sign*3.2,3.3,22,3,1,10,0x87beef);
    block(sign*3.2,0,33,5,5,9,fibre.connector);
    block(sign*2,0,43,3.8,4,12,0x254f9c);
  }
  group.add(body);
}

// Sweep two jackets along the shared route and keep both connectors independently positioned.
export function cableMeshes(routes) {
  const group=new T.Group();
  group.userData.links=routes;
  for (const link of routes) {
    const {points,ports,plugs=ports}=link;
    const start=group.children.length;
    if (!points || points.length<2) continue;
    for (const p of plugs) plug(group,p);
    const path=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)));
    const segments=Math.max(32,Math.min(600,points.length*2));
    const {normals}=path.computeFrenetFrames(segments,false);
    for (const sign of [-1,1]) {
      const strand=new T.CatmullRomCurve3(normals.map((n,i)=>path.getPointAt(i/segments).addScaledVector(n,sign*1.65)));
      const material=new T.MeshStandardMaterial({color:fibre.jacket,emissive:0x604000,roughness:.65});
      group.add(new T.Mesh(new T.TubeGeometry(strand,segments,1.6,8,false),material));
    }
    for (const part of group.children.slice(start))
      part.traverse(mesh=>{if (mesh.isMesh) mesh.userData.link=link;});
  }
  return group;
}

// Cable meshes own their materials and geometry, independently of the equipment cache.
export function disposeCables(group) {
  group.traverse(mesh=>{
    if (mesh.isMesh) { mesh.geometry.dispose();mesh.material.dispose(); }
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
  const link={battery:pair.link,ports};
  for (const mesh of object.children) if (mesh.userData.batteryLead) mesh.userData.link=link;
}

// Select actual boots and jackets first. The extra screen-space tolerance
// keeps a millimetre-scale strand tappable even at whole-room zoom.
export function pickCable(ray,group,camera,height,pixels,limit=Infinity) {
  if (!group?.visible) return;
  const direct=ray.intersectObject(group,true)[0];
  if (direct && direct.distance<=limit) return direct.object.userData.link;
  const scale=2*Math.tan(camera.fov*Math.PI/360)/height;
  const a=new T.Vector3(),b=new T.Vector3(),closest=new T.Vector3();
  let best=pixels,found;
  for (const link of group.userData.links) {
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

// Only the fibre meshes have private materials. Never tint a shared device.
export function highlightCable(group,link) {
  group?.traverse(mesh=>{
    if (!mesh.isMesh || mesh.geometry.type!=='TubeGeometry') return;
    const selected=!!link && mesh.userData.link===link;
    mesh.material.color.set(selected?'#00e5ff':fibre.jacket);
    mesh.material.emissive.set(selected?0x009bab:0x604000);
  });
}

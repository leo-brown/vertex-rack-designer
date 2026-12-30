import * as T from '../vendor/three.module.js';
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
  for (const {points,ports,plugs=ports} of routes) {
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

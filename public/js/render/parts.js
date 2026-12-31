import * as THREE from '../../vendor/three.module.js';
import {withOverview} from './detail.js';
import {pitch} from '../core/rack.js';
import {frameSpec} from '../core/catalog.js';

const cube = new THREE.BoxGeometry();
// Orient the axis before instance scaling so depth never flattens the circular face.
const roundDisk=segments=>new THREE.CylinderGeometry(.5,.5,1,segments).rotateX(Math.PI/2);
const cylinder=withOverview(roundDisk(32),roundDisk(12),1.5);
const ventHole = new THREE.CylinderGeometry(0.5,0.5,1,6).rotateX(Math.PI/2);
const materials = new Map();
const metal = 0xbac1c9, black = 0x10151b, dark = 0x303944;

// Extrude the keyed IEC opening once for reuse across power supplies.
function inlet() {
  const shape = new THREE.Shape();
  const corners = [[-13,-10],[13,-10],[13,10],[-13,10]];
  const opening = [[-10,-7],[10,-7],[10,3],[6,7],[-6,7],[-10,3]];
  const hole = new THREE.Path();
  for (const [path,points] of [[shape,corners],[hole,opening]]) {
    path.moveTo(...points[0]);
    for (const point of points.slice(1)) path.lineTo(...point);
    path.closePath();
  }
  shape.holes.push(hole);
  return new THREE.ExtrudeGeometry(shape,{depth:5,bevelEnabled:false});
}
const socketHousing = inlet();

// Share a metal finish across all parts of the same colour.
function material(color) {
  if (!materials.has(color)) materials.set(color, new THREE.MeshStandardMaterial({
    color, metalness: 0.24, roughness: 0.53
  }));
  return materials.get(color);
}

// A device is built once. Instancing keeps repeated ports, screws and rail holes inexpensive.
function builder() {
  const batches = new Map();
  const group = new THREE.Group();
  // Batch scaled and rotated instances by geometry and finish.
  function add(geometry, color, x, y, z, w, h, d, angle = 0) {
    const key = geometry.uuid + color;
    if (!batches.has(key)) batches.set(key, {geometry, color, matrices:[]});
    const matrix = new THREE.Matrix4().makeRotationZ(angle);
    matrix.scale(new THREE.Vector3(w,h,d)).setPosition(x,y,z);
    batches.get(key).matrices.push(matrix);
  }

  // Scale the unit cube about the centre of the requested part.
  function box(x,y,z,w,h,d,color,angle) {
    add(cube,color,x,y,z,w,h,d,angle);
  }

  // Keep a round front face while varying the depth along Z.
  function disk(x,y,z,r,d,color) {
    add(cylinder,color,x,y,z,r*2,r*2,d);
  }

  // Convert each batch of transforms into one instanced mesh.
  function finish() {
    for (const {geometry,color,matrices} of batches.values()) {
      const mesh = new THREE.InstancedMesh(geometry, material(color), matrices.length);
      matrices.forEach((matrix,i)=>mesh.setMatrixAt(i,matrix));
      group.add(mesh);
    }
    return group;
  }
  return {add,box,disk,finish,group};
}

// Paint millimetre-scaled markings onto a transparent faceplate layer.
function labels(group, z, rear, color, paint, height=48, density=4) {
  const canvas = document.createElement('canvas');
  canvas.width = 512*density;
  canvas.height = density*height;
  const ctx = canvas.getContext('2d');
  ctx.scale(density,density);
  ctx.translate(256,height/2);
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  paint((text,x,y,size=3,bold=false,ink=color)=>{
    ctx.fillStyle = ink;
    ctx.font = (bold ? 'bold ' : '') + size + 'px Arial';
    ctx.fillText(text, x, -y);
  },ctx);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(512,height),
    new THREE.MeshBasicMaterial({map, transparent:true, depthWrite:false}));
  mesh.position.z = z;
  if (rear) mesh.rotation.y = Math.PI;
  group.add(mesh);
}

const {fixingX,fixingY}=frameSpec;

// One reusable 1U flange per profile. Rotate it 180° for the opposite upright.
function drilledPlate(width,height,depth,offset,rows,radius) {
  const shape = new THREE.Shape();
  const x=width/2, y=height/2;
  shape.moveTo(-x,-y);
  shape.lineTo(x,-y);
  shape.lineTo(x,y);
  shape.lineTo(-x,y);
  shape.closePath();
  for (const row of rows) {
    const hole = new THREE.Path();
    hole.absarc(offset,row,radius,0,2*Math.PI,true);
    shape.holes.push(hole);
  }
  const plate=curveSegments=>new THREE.ExtrudeGeometry(shape,{depth,curveSegments,bevelEnabled:false})
    .translate(0,0,-depth/2);
  return withOverview(plate(16),plate(4));
}

const earProfiles = new Map();

// Cut the cross recess through the circular screw profile.
function screwHead() {
  const face = new THREE.Shape();
  face.absarc(0,0,4.4,0,2*Math.PI,false);
  const slot = new THREE.Path();
  slot.moveTo(-0.6,3);
  for (const [x,y] of [[0.6,3],[0.6,0.6],[3,0.6],[3,-0.6],[0.6,-0.6],[0.6,-3],
                       [-0.6,-3],[-0.6,-0.6],[-3,-0.6],[-3,0.6],[-0.6,0.6]]) slot.lineTo(x,y);
  slot.closePath();
  face.holes.push(slot);
  return withOverview(
    new THREE.ExtrudeGeometry(face,{depth:1.4,bevelSegments:3,bevelSize:0.28,bevelThickness:0.38}),
    new THREE.ExtrudeGeometry(face,{depth:1.4,curveSegments:4,bevelEnabled:false})
  );
}
const screw = screwHead();

// Align both mounting ears and their fixings to the rack unit pitch.
function ears({add,disk}, height, face,units=1) {
  const outer = fixingY+(units-1)*pitch/2;
  const rows = units===1 ? [-outer,outer] : [-outer,-pitch/2,pitch/2,outer];
  if (!earProfiles.has(height)) {
    earProfiles.set(height,drilledPlate(20.6,height,2,fixingX-231,rows,3.6));
  }
  for (const side of [-1,1]) {
    add(earProfiles.get(height),face,side*231,0,1,1,1,1,side<0?Math.PI:0);
    for (const y of rows) {
      const x = side*fixingX;
      disk(x,y,-2,2.9,8,0x717c89);
      disk(x,y,2.3,5.4,0.6,0x414954);
      disk(x,y,2.65,4.1,0.2,black);
      add(screw,0x909aa6,x,y,3.0,1,1,1,0.6);
    }
  }
}

// Tag the socket with its inspection index and orient the housing and pins together.
function powerInlet({box,group},x,y,z,index,vertical=false) {
  const angle=vertical ? Math.PI/2 : 0;
  box(x,y,z-3,32,25,5,0x24272d,angle);
  const housing=new THREE.Mesh(socketHousing,material(black));
  housing.position.set(x,y,z-5.5);
  housing.rotation.y=Math.PI;
  housing.rotateZ(angle);
  housing.name='IEC C14';
  housing.userData.socket=index;
  group.add(housing);
  box(x,y,z-5.5,21,15,0.8,0x181a1e,angle);
  for(const dx of [-6,0,6]) {
    const dy=dx===0?3:-2;
    box(x+(vertical?dy:dx),y+(vertical?dx:dy),z-8.5,1.8,4.6,5,metal,angle);
  }
}

export {cylinder,ventHole,metal,black,dark,material,builder,labels,drilledPlate,ears,powerInlet};

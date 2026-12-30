import {pairCentre} from '../core/ports.js';
import * as THREE from '../../vendor/three.module.js';
import {black,dark,metal,ears,labels} from './parts.js';

// Build the passive panel specified by the catalogue geometry.
export function panel(b,device) {
  const {kind,count,spacing,adapter,opening,rows,bays,pairs}=device.geometry;
  const {box,group} = b;
  const face = 0x282d35;
  ears(b,device.height,face);
  if (kind==='brush') {
    for (const side of [-1,1]) {
      box(side*212,0,-1,19,44,2,face);
      box(0,side*18,-1,405,8,2,face);
      box(0,side*15,-8.5,405,2,13,dark);
      for (let i=0;i<404;i++) {
        box(i-201.5,side*7,-6,0.92,14,4,i%4 ? 0x101217 : 0x20242a);
      }
    }
    return;
  }
  box(0,0,-1,device.width,device.height,2,face);
  if (kind==='blank') return;
  if (kind==='coupler') {
    for (let i=0;i<count;i++) {
      const x = (i-(count-1)/2)*spacing;
      box(x,0,-device.depth/2,16.8,17,device.depth,0x4a515b);
      for (const side of [-1,1]) {
        const z = side===1 ? 0 : -device.depth;
        box(x,0,z+side,16,15,2,metal);
        box(x,0,z+side*2,13,11,1,black);
        box(x,-5.7,z+side*2.1,6,2,1,black);
        for (let pin=0;pin<8;pin++) box(x-3.5+pin,4,z+side*2.6,0.55,2.4,0.4,0xd4ac57);
      }
    }
    labels(group,0.3,false,'#fff',text=>{
      for (let i=0;i<count;i++) text(i+1,(i-(count-1)/2)*spacing,15,4.4,true);
    });
    return;
  }
  box(0,0,-device.depth/2-1,device.width,device.height,device.depth-2,face);
  for (let row=0;row<rows;row++) for (let bay=0;bay<bays;bay++) {
    const x = (bay-(bays-1)/2)*108, y = (row-(rows-1)/2)*13.8;
    box(x,y,1,106,13,2,0x141a23);
    box(x,y-5.8,5,106,1,10,0x495260);
    for (let pair=0;pair<pairs;pair++) {
      const centre = pairCentre(device.geometry,x,pair);
      box(centre,y,5,14,10,8,adapter);
      for (const side of [-1,1]) {
        const port = centre+side*3.4;
        box(port,y,9.5,5.5,6,1.2,opening);
        box(port,y+3.4,9.5,3,1.5,1.2,opening);
      }
    }
    box(x-51,y,5,3,8,6,0xb1bfcc);
  }
}

// Form a paired fibre adaptor with two separate openings.
function duplexHousing() {
  const shape = new THREE.Shape();
  shape.moveTo(-6.6,-4.7);
  for (const [x,y] of [[6.6,-4.7],[6.6,4.7],[-6.6,4.7]]) shape.lineTo(x,y);
  shape.closePath();
  for (const centre of [-3.2,3.2]) {
    const port = new THREE.Path();
    port.moveTo(centre-2.65,-3.8);
    for (const [x,y] of [[-2.65,1.3],[-2.1,1.3],[-2.1,2.35],[-1.25,2.35],[-1.25,3.6],
                         [1.25,3.6],[1.25,2.35],[2.1,2.35],[2.1,1.3],[2.65,1.3],[2.65,-3.8]]) {
      port.lineTo(centre+x,y);
    }
    port.closePath();
    shape.holes.push(port);
  }
  return new THREE.ExtrudeGeometry(shape,{depth:9,bevelSize:0.12,bevelThickness:0.14,bevelSegments:2});
}
const duplex = duplexHousing();

// Leave vacant bays open and add fittings only for installed modules.
export function modular(b,device,modules) {
  const {bays,tagDepth}=device.module;
  const {pairs,latch:blue,adapter}=device.geometry;
  const {add,box} = b;
  const shell = 0xbfc1c4;
  ears(b,device.height,shell);
  box(0,0,-device.depth/2-6,442,44,device.depth-12,shell);
  box(0,0,-7,440,42,10,0x10151a);
  for (const side of [-1,1]) {
    box(side*219,0,0,4,44,24,shell);
    box(0,side*21.5,0,436,1,24,shell);
  }
  box(0,0,1,2,42,18,metal);
  for (const y of [-6.8,6.8]) box(0,y,1,434,0.8,18,dark);
  modules.forEach((label,i)=>{
    if (label===null) return;
    const {x,y}=bays[i], side=Math.sign(x);
    box(x,y,2,212,12.6,8,black);
    box(x,y-5.9,12,211,0.8,28,0x232833);
    const latch=x+side*104;
    box(latch,y,10,6,11,15,blue);
    for (const edge of [-1,1]) box(latch,y+edge*4,28,4.6,2.2,25,blue);
    box(latch,y,40,5,10,3.4,blue);
    for (let j=0;j<6;j++) box(latch,y-5.3,21+j*3,4,1,1.4,0x123975);
    for (let pair=0;pair<pairs;pair++) {
      const centre = pairCentre(device.geometry,x,pair);
      add(duplex,adapter,centre,y,6,1,1,1);
      for (const offset of [-3.2,3.2]) {
        box(centre+offset,y-1.8,13,4.7,3.4,6,0xbfc5bd);
      }
      box(centre,y-3,16.8,11.9,1.2,3.5,0xd4d9ce);
    }
    // The tag clips sit in front of each module, between its two groups of adapters.
    box(x,y,20,6,11,32,black);
    box(x,y,tagDepth-2,24,12.6,4,0x171b21);
    box(x,y,tagDepth+0.3,21.5,10.8,0.6,0xffc62a);
  });
}

// Labels belong to an instance. Only unlabelled geometry is shared between racks.
export function moduleLabels(model,modules,{bays,tagDepth,labelLimit}) {
  const wrap=Math.ceil(labelLimit/2);
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 208;
  const ctx = canvas.getContext('2d');
  ctx.scale(canvas.width/440,canvas.height/44);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#201908';
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(440,44),
    new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false}));
  mesh.position.z = tagDepth+0.8;
  mesh.name = 'Module labels';
  model.add(mesh);
  // Repaint the instance texture in place so label edits preserve the camera.
  mesh.writeLabels = values=>{
    ctx.clearRect(0,0,440,44);
    values.forEach((label,i)=>{
      if (!label) return;
      const lines = label.length>wrap ? [label.slice(0,wrap),label.slice(wrap)] : [label];
      ctx.font = 'bold '+(lines.length===1?4.6:3.7)+'px Arial';
      lines.forEach((line,j)=>ctx.fillText(line,220+bays[i].x,22-bays[i].y+(j-(lines.length-1)/2)*4.4,19.5));
    });
    map.needsUpdate = true;
  };
  mesh.writeLabels(modules);
}

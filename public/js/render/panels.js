import {brushWidth} from '../core/mounting.js';
import {pairCentre} from '../core/ports.js';
import * as THREE from '../../vendor/three.module.js';
import {black,dark,metal,ears,labels} from './parts.js';

// Build the passive panel specified by the catalogue geometry.
export function panel(b,device) {
  if (device.geometry.cablelink) return scDrawer(b,device);
  const {kind,count,spacing,adapter,opening,rows,bays,pairs}=device.geometry;
  const {box,group} = b;
  const face = 0x282d35;
  ears(b,device.height,face);
  if (kind==='brush') {
    const width=brushWidth(device),plate=(device.width-width)/2;
    const half=device.height/2,bristles=half-8,count=Math.floor(width)-1;
    for (const side of [-1,1]) {
      box(side*(width+plate)/2,0,-1,plate,device.height,2,face);
      box(0,side*(half-4),-1,width,8,2,face);
      box(0,side*(bristles+1),-1-device.depth/2,width,2,device.depth-2,dark);
      for (let i=0;i<count;i++) {
        box(i-(count-1)/2,side*bristles/2,-6,0.92,bristles,4,i%4 ? 0x101217 : 0x20242a);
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

// Both drawers share a light steel chassis. Keep the shelf below the
// socket picking planes so the lower ports are accessible head-on.
function cablelinkDrawer(b,device) {
  const {box,disk}=b;
  const shell=0xcdd2d3;
  ears(b,device.height,shell);
  box(0,0,-device.depth/2,device.width,43,device.depth,shell);
  box(0,0,.5,436,41,1.2,dark);
  for (const s of [-1,1]) {
    box(s*215,0,5,10,43,10,shell);
    disk(s*215,0,11,3.2,3,metal);
    disk(s*215,0,12.7,1.6,.6,black);
  }
  return shell;
}

// Four independent carriers, each with six blue duplex LC adaptors.
// Leave the centre of each row clear for the removable identification tab.
function srsDrawer(b,device,modules) {
  const shell=cablelinkDrawer(b,device);
  const {box,add}=b,{pairs,adapter}=device.geometry;
  const {bays,tagDepth}=device.module;
  box(0,1,4,3,38,8,shell);
  modules.forEach((label,i)=>{
    if (label===null) return;
    const {x,y}=bays[i];
    box(x,y,3.5,198,17.5,5,shell);
    for (let j=0;j<pairs;j++) {
      const cx=pairCentre(device.geometry,x,j);
      box(cx,y,6,16,12,1.6,0x9cabb3);
      box(cx,y,7,13,9,1,0x132c48);
      add(duplex,adapter,cx,y,6,1,1,1);
    }
    box(x,y,tagDepth/2,5,6,tagDepth,shell);
    box(x,y,tagDepth-1,23,11,2,dark);
    box(x,y,tagDepth+.2,21,9,.6,0xffdb51);
  });
  box(0,-19,34,436,2,68,shell);
  box(0,-20,68,436,3,3,black);
  for (const x of [-198,-62,0,62,198]) {
    box(x,-7,49,4,23,4,black);
    box(x,4,44,4,3,14,black);
  }
  for (const s of [-1,1]) {
    box(s*216,-7,45,4,24,45,shell);
    box(s*210,5,45,15,3,45,shell);
  }
}

// Twelve keyed SC/APC sockets. The pitch within a pair matches the
// duplex plug. The yellow strip is clear of the connector boots.
function scDrawer(b,device) {
  const shell=cablelinkDrawer(b,device);
  const {box,group}=b,g=device.geometry;
  box(0,0,2,417,40,3,shell);
  box(0,-14,7,410,12,10,shell);
  box(0,-14,12.2,348,10,1,dark);
  box(0,-14,12.8,346,9,.6,0xf8d23a);
  for (let i=0;i<g.pairs;i++) {
    const x=pairCentre(g,0,i);
    box(x,0,4,28,14,2,0x758981);
    for (const s of [-1,1]) {
      const cx=x+s*6.2;
      box(cx,0,7,12,11,6,g.adapter);
      box(cx,0,10,9.4,8.3,.6,0x102b23);
      box(cx,4,10,3.6,1.7,.7,0x102b23);
      box(cx,-4,10,6,1,.7,0x55b782);
    }
  }
  labels(group,13.2,false,'#272719',text=>{
    for (let i=0;i<g.pairs;i++) {
      const x=pairCentre(g,0,i);
      text(i*2+1,x-6.2,-14,4.4,true);
      text(i*2+2,x+6.2,-14,4.4,true);
    }
    text('SC/APC',-189,-14,4,true);
    text('⚠',189,-14,10,true);
  });
  for (let i=1;i<g.pairs;i++) box((i-g.pairs/2)*g.spacing,-14,13.15,.3,9,.1,dark);
}

// Leave vacant bays open and add fittings only for installed modules.
export function modular(b,device,modules) {
  if (device.geometry.cablelink) return srsDrawer(b,device,modules);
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
  // Only the tag clips are solid. The transparent ink plane spans every LC socket.
  mesh.raycast=()=>{};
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

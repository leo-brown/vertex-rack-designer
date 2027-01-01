import {cassettePair,fittedSlots} from '../core/cassettes.js';
import * as T from '../../vendor/three.module.js';
import {frameSpec,cassettePitch} from '../core/catalog.js';
import {builder,black,metal} from './parts.js';

const drum=new T.CylinderGeometry(1,1,1,32).rotateX(Math.PI/2);
const wheel=new T.CylinderGeometry(1,1,1,32);
const shelfProfiles=new Map();

// The perforated cassette shelves are shared across every level and chassis.
function shelf(width,depth) {
  const key=width+'/'+depth;
  if (!shelfProfiles.has(key)) {
    const w=width/2,d=depth/2;
    const outline=new T.Shape();
    outline.moveTo(-w,-d);
    for (const [x,y] of [[w,-d],[w,d],[-w,d]]) outline.lineTo(x,y);
    outline.closePath();
    for (const side of [-1,1]) for (let y=-d+17;y<d-10;y+=26) {
      const cut=new T.Path();
      cut.absarc(side*(w-18),y,8,0,2*Math.PI,true);
      outline.holes.push(cut);
    }
    const slot=new T.Path();
    slot.moveTo(-w+35,-d+15);
    for (const [x,y] of [[-w+35,d-24],[w-35,d-24],[w-35,-d+15]]) slot.lineTo(x,y);
    slot.closePath();
    outline.holes.push(slot);
    const plate=new T.ExtrudeGeometry(outline,{depth:1.6,curveSegments:4,bevelEnabled:false});
    shelfProfiles.set(key,plate.rotateX(-Math.PI/2));
  }
  return shelfProfiles.get(key);
}

// Build the handed guides and populate only occupied cassette levels.
export function cassette({box,add,disk},device,cassettes=[]) {
  const {hand,finish,clip,levels,guideLevels}=device.geometry;
  const {width,height,depth}=device;
  const sign=hand==='right'?1:-1, back=-depth, h=height/2;
  // The mounting plate is at the back of the cassette guides.
  box(0,0,back+2,width,height,4,finish);
  for (const side of [-1,1]) {
    box(side*212,0,back+14,4,height,24,finish);
    for (const y of [-h+22,0,h-22]) {
      disk(side*frameSpec.fixingX,y,back+5,6,2,black);
      disk(side*frameSpec.fixingX,y,back+7,4,2,metal);
    }
  }
  const step=cassettePitch(device);
  for (const [x,w] of [[-96,132],[79,142]]) {
    const length=depth-48;
    box(sign*x,0,back+10,w,height-8,8,black);
    for (let i=0;i<levels;i++) {
      const y=5-h+i*step;
      add(shelf(w,length),finish,sign*x,y,back+14+length/2,1,1,1);
      box(sign*x,y-1,-34,w,2,3,0x50545b);
      box(sign*(x+w/2-3),y+2,back+length/2,4,5,length-28,black);
    }
  }
  // Leave the full front for the two printed inserts. Patching is on
  // the inner edge, with the splice feed on the opposite side.
  for (const {y,insert,colour,rows} of fittedSlots(device,cassettes)) {
    box(sign*2,y,-137,290,step-4,198,0x444c55);
    box(sign*4,y,-25,302,step-2,22,0xd4d9dd);
    box(0,y,-13,284,step-3,3,insert);
    box(-sign*64,y,-11.4,1.6,step-3,.3,0x7d8991);
    disk(sign*149,y,-13,4,3,0x34558a);
    for (const {y:rowY} of rows) {
      for (let j=0;j<device.geometry.pairs;j++) {
        const {x,z}=cassettePair(device.geometry,j);
        box(x+sign*7,rowY,z,14,8,13.2,colour);
        for (const dz of [-3.2,3.2]) {
          box(x,rowY,z+dz,.6,5,5.2,black);
          box(x,rowY+2.8,z+dz,.6,1,2.6,black);
        }
      }
    }
  }
  for (const x of [-28,4,154]) box(sign*x,0,back+depth*.44,3,height-6,depth*.84,finish);
  // Service loop and alternating guide fingers on the handed end.
  const guide=-sign*174;
  add(wheel,black,guide,0,-32,21,height-8,21);
  for (let i=0;i<guideLevels;i++) {
    const y=5-h+i*(height-10)/(guideLevels-1);
    add(wheel,0x373b42,guide,y,-32,29,1.8,29);
    box(guide+sign*26,y,-53,54,2,12,finish);
  }
  for (let i=0;i<levels;i++) {
    const y=(i+.5)*height/levels-h;
    box(sign*178,y,back+56,50,3,104,finish);
    box(sign*202,y+5,back+106,3,13,5,finish);
    if (i%2===0) {
      box(-sign*183,y,back+23,35,4,22,clip);
      box(-sign*200,y+6,back+34,5,16,6,clip);
    }
  }
}

// Position one removable door panel on the front of the distribution frame.
function door({box,disk},spec,x,h,z,color) {
  const w=spec.width-4, side=spec.hinge==='left'?-1:1;
  const trim=0x393d44;
  for (const s of [-1,1]) {
    box(x+s*(w/2-16),h/2,z,32,h-8,18,color);
    box(x,h/2+s*(h/2-22),z,w-64,36,18,color);
    for (const y of [158,h/2,h-158]) disk(x+s*(w/2-16),y,z+10,3,2,metal);
  }
  if (spec.perforated) {
    // An open grille keeps the chassis visible without a full sheet of holes.
    for (let dx=40;dx<w-32;dx+=9) box(x-w/2+dx,h/2,z,2.4,h-80,2,trim);
    for (let y=44;y<h-40;y+=9) box(x,y,z,w-64,2.4,2,trim);
    for (const f of [.25,.5,.75]) box(x,h*f,z-6,w-64,f===.5?24:5,6,color);
  } else box(x,h/2,z,w-62,h-76,6,color);
  const lock=x-side*(w/2-17);
  box(lock,h/2,z+10,18,154,5,black);
  box(lock,h/2,z+13,8,111,2,metal);
  disk(lock,h/2+65,z+13,5,2,metal);
}

// The same outer panel and raised supports appear in the complete frame
// and in the isolated bay. The inner edge stays open to the spool column.
export function wallAnchors(odf) {
  return Array.from({length:5},(_,i)=>(i+1)*odf.height/6);
}

export function bayWall(box,odf,side,edge,base,z) {
  const {height:h,bay,finish,rail,bundleGuide:{wall,projection}}=odf;
  box(edge-side*wall/2,base+h/2,z,wall,h,bay.depth,finish);
  for (const y of wallAnchors(odf))
    box(edge-side*(wall+projection/2),base+y,z,projection,29,bay.depth-36,rail);
}

// A single floor placement surrounds two independent rack projects.
// The rear datum stays fixed when any of the removable covers is fitted.
export function distributionFrame(odf,doors) {
  const b=builder(), {add,box,disk}=b;
  const {width,depth,height:h,bay,finish,rail,spools}=odf;
  const middle=width-2*bay.width, rear=-depth/2, front=rear+bay.depth;
  box(0,h/2,rear+6,middle,h,12,finish);
  for (const y of [18,h-18]) {
    box(0,y,front-10,middle,36,20,finish);
    box(0,y,rear+28,middle,36,32,finish);
  }
  for (const side of [-1,1]) {
    bayWall(box,odf,side,side*width/2,0,rear+bay.depth/2);
    const x=side*(middle/2-10);
    box(x,h/2,rear+22,20,h,20,rail);
    for (const y of [18,h-18]) box(x,y,rear+bay.depth/2,20,35,bay.depth,rail);
    for (const y of [72,h/2,h-72]) disk(x,y,rear+34,5,4,black);
  }
  for (const {x,first,count,pitch} of spools.columns) {
    box(x,h/2,rear+14,38,h-88,4,0x454a52);
    const {radius:r,length,flange}=spools;
    for (let i=0;i<count;i++) {
      const y=first+i*pitch, z=rear+17;
      add(drum,0x343941,x,y,z+length/2,r,r,length);
      box(x,y+r-1,z+length/2,10,3,length,0x929aa5);
      // The shared cylinder already points along Z. Scale its XY face
      // into an oval, keeping both retaining flanges concentric with the drum.
      for (const offset of [10,length])
        add(drum,flange,x,y,z+offset,r+6,r+13,6);
      disk(x,y,z+length+4,4,2,0x242c47);
    }
  }
  let edge=-width/2;
  odf.doors.forEach((spec,i)=>{
    if (doors[i]) door(b,spec,edge+spec.width/2,h,front+14,finish);
    edge+=spec.width;
  });
  return b.finish();
}

// Share one disposable texture across all the printed inserts on this chassis.
// The adaptor bank sits alongside it, so patch cords never obscure the text.
export function trayLabels(model,labels,device) {
  const {geometry}=device;
  const step=cassettePitch(device);
  const canvas=document.createElement('canvas');
  canvas.width=2048;
  canvas.height=geometry.levels*120;
  // The short fibre range insert faces the central spools on either hand.
  // Swap the two inserts without reversing their text.
  const codeX=geometry.hand==='left'?canvas.width-320:320;
  const serviceX=geometry.hand==='left'?canvas.width-1337:1337;
  const ctx=canvas.getContext('2d');
  ctx.textAlign='center';
  ctx.textBaseline='middle';
  labels.forEach((tag,i)=>{
    if (!tag) return;
    const y=canvas.height-(i+.5)*120;
    ctx.fillStyle='#f6f7fa';
    ctx.fillRect(0,y-49,2048,98);
    ctx.fillStyle=tag.colour;
    ctx.fillRect(codeX-306,y-43,612,86);
    ctx.fillRect(serviceX-697,y-43,1394,86);
    const [r,g,b]=tag.colour.slice(1).match(/../g).map(v=>parseInt(v,16));
    ctx.fillStyle=r*.299+g*.587+b*.114>105?'#101828':'#fff';
    ctx.font='bold 52px Arial';
    ctx.fillText(tag.code,codeX,y+2,570);
    ctx.font='bold 56px Arial';
    ctx.fillText(tag.service,serviceX,y+2,1330);
  });
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  map.anisotropy=4;
  const mesh=new T.Mesh(new T.PlaneGeometry(280,step*geometry.levels),
    new T.MeshBasicMaterial({map,transparent:true,depthWrite:false}));
  mesh.position.set(0,0,-11.1);
  mesh.name='Module labels';
  model.add(mesh);
}

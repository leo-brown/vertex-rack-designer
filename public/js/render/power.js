import * as T from '../../vendor/three.module.js';
import {devices,frameSpec} from '../core/catalog.js';
import {black,metal,ears,labels} from './parts.js';

// Build the matching UPS or battery enclosure and its external connections.
export function powerUnit(b,device,contents,managementCard) {
  const {displayX,title,fans,outlets,largeOutletX,batteryX,buttons,display}=device.geometry;
  const ups=displayX!==undefined;
  const {box,disk,group} = b;
  const graphite = 0x28292c, bezel = 0x121317, z = -device.depth;
  ears(b,device.height,graphite,device.units);
  box(0,0,z/2,device.width,device.height,device.depth,graphite);
  for (const side of [-1,1]) {
    box(side*220,0,-9,4,85,18,graphite);
    box(0,side*41,8,438,4,16,graphite);
    box(side*217,0,8,4,78,16,graphite);
  }
  box(0,0,7,430,78,14,0x090b0f);
  // Staggered slats and chevrons across the ventilated front cover.
  for (let row=-6;row<=6;row++) {
    const y = row*6;
    for (let col=0;col<34;col++) {
      const x = -208+col*12.4+(row%2)*3;
      if (ups && Math.abs(x-displayX)<43) continue;
      box(x,y,16,7,1.8,4,0x404147);
      for (const side of [-1,1]) box(x+side*4.9,y+1.45,16,4.6,1.2,3.5,0x393b41,side*0.78);
    }
  }
  box(-163,0,18,77,18,3,bezel);
  labels(group,19.6,false,'#f0f2f4',text=>text(device.brand.toUpperCase(),-163,0,11,true));
  if (ups) {
    const x=displayX;
    box(x,0,17,78,75,10,0x111115);
    box(x,7,22,57,34,2,0x615e60);
    box(x,7,23.2,54,31,1,0xd4dfff);
    disk(x-23,29,22.3,1.6,0.8,0x33e355);
    disk(x-10,29,22.3,1.6,0.8,0x265c32);
    // Centre the control buttons below the display.
    const buttonX=i=>x+(i-(buttons.length-1)/2)*13;
    buttons.forEach((_,i)=>box(buttonX(i),-28,23,12,7,4,0x55555b));
    labels(group,24,false,'#33477c',text=>{
      for (const [label,y,size] of display) text(label,x,y,size,true);
    });
    labels(group,25.2,false,'#f1f3f7',text=>{
      text(title,x,-17,7,true);
      buttons.forEach((key,i)=>text(key,buttonX(i),-28,3.6,true));
    },86);
    for (const centre of fans) {
      disk(centre,0,z-1,32,2,black);
      for (let i=0;i<12;i++) {
        const a = i*Math.PI/6;
        box(centre+Math.cos(a)*18,Math.sin(a)*18,z-2.5,23,7,1,0x363940,a+0.45);
      }
      disk(centre,0,z-3.5,10,1,metal);
      for (let i=-5;i<=5;i++) box(centre,i*5,z-5,2*Math.sqrt(32*32-25*i*i),1.1,2,metal);
    }
    // The optional management card is separate from the IEC and battery sockets.
    if (managementCard && device.geometry.management) {
      const {x,y}=device.geometry.management;
      box(x,y,z-1,18,36,2,metal);
      box(x,y,z-2.5,14,13,2,black);
      for (let i=0;i<8;i++) box(x-3.5+i,y+4,z-3.6,.55,2,.4,0xc7a250);
      labels(group,z-2.2,true,'#192434',text=>text('MGMT',-x,y+12,3,true));
    }
    const [input] = device.sockets;
    box(input,0,z-2,35,27,4,black);
    box(input,0,z-4,29,20,2,0x282932);
    for (const side of [-1,0,1]) box(input+side*9,side===0?4:-3,z-7,5,1.5,5,metal);
    for (const py of outlets.y) for (const px of outlets.x) {
      box(px,py,z-2,29,24,4,py>0?black:0xa02c34);
      box(px,py,z-4,22,15,2,0x35363c);
      for (const side of [-1,0,1]) box(px+side*7,py+(side===0?3:-2),z-5,2,6,1,black);
    }
    box(largeOutletX,0,z-2,35,29,5,black);
    for (const side of [-1,0,1]) box(largeOutletX+side*9,side===0?5:-3,z-5,6,2,1,0x49494d);
  } else {
    box(155,0,18,90,16,3,bezel);
    labels(group,19.6,false,'#e5e8ea',text=>text(title,155,0,7,true));
    for (let i=0;i<36;i++) {
      const x=-191+7*i;
      if (Math.abs(x-device.sockets[0])>24) box(x,0,z-0.5,3,47,1,black);
    }
  }
  const link = batteryX ?? device.sockets[0];
  box(link,0,z-3,30,28,6,black);
  for (const side of [-1,1]) {
    box(link+side*6,0,z-7,11,16,4,side<0 ? 0x983537 : 0x62656a);
    disk(link+side*6,0,z-9,3.2,1,black);
  }
  labels(group,z-4.5,true,'#e5e8ea',text=>text('BATTERY',-link,18,3.8,true));
}

// The entire lead is local to the battery chassis. The normal equipment
// transform also turns the cable and both plugs on rear-mounted pairs.
export function batteryCable({box,disk,group},device) {
  const link=device.batteryLink;
  const ups=devices[link.partner];
  const dy=(device.units+ups.units)*frameSpec.pitch/2;
  const {boot,plugWidth:w,plugHeight:h,plugDepth:d,grip,jacket,radius}=link;
  // Seat a moulded plug and strain relief at the device's rear connector.
  function plug(x,y,depth) {
    const z=-depth;
    box(x,y,z-9,w-6,h-7,6,0x992b2b);
    box(x,y,z-10-d/2,w,h,d,jacket);
    box(x,y,z-12,w+2,h+2,3,grip);
    for (const side of [-1,1]) {
      for (let i=0;i<4;i++) box(x+side*w/2,y,z-17-3*i,1.8,h-6,1.2,grip);
    }
    disk(x,y,z-boot+6,radius+2,14,jacket);
    for (let i=0;i<3;i++) disk(x,y,z-boot+1+3.5*i,radius+3+i*.5,2.3,grip);
    return new T.Vector3(x,y,z-boot);
  }
  const low=plug(device.sockets[0],0,device.depth);
  const high=plug(ups.geometry.batteryX,dy,ups.depth);
  // A cubic with axial tangents leaves both strain reliefs straight.
  // Its midpoint reaches three quarters of the control-point extension.
  const extension=(link.projection-radius-boot)*4/3;
  const path=new T.CubicBezierCurve3(low,low.clone().setZ(low.z-extension),
    high.clone().setZ(high.z-extension),high);
  // Follow the supplied curve with a circular cable or sleeve.
  function tube(curve,r,color,name) {
    const mesh=new T.Mesh(new T.TubeGeometry(curve,48,r,20,false),
      new T.MeshStandardMaterial({color,roughness:.37}));
    mesh.name=name;
    group.add(mesh);
  }
  tube(path,radius,jacket,link.name);
  const sleeve=new T.CatmullRomCurve3(Array.from({length:9},(_,i)=>path.getPointAt(.27+i*.014)));
  tube(sleeve,radius+.45,link.band,'Battery lead sleeve');
}

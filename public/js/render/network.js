import * as THREE from '../../vendor/three.module.js';
import {black,metal,dark,material,cylinder,ventHole,ears,labels,powerInlet} from './parts.js';

const handle = new THREE.CylinderGeometry(1.65,1.65,Math.hypot(18,28),20);
const statusLights = {
  off: new THREE.MeshBasicMaterial({color:0x17212c}),
  blue: new THREE.MeshBasicMaterial({color:0x189bff}),
  white: new THREE.MeshBasicMaterial({color:0xffffff})
};

// Select the LED material and return the mesh for visibility changes during flashing.
export function setStatusLight(model,mode) {
  const light = model.children.find(mesh=>mesh.userData.statusDefault);
  mode ??= light.userData.statusDefault;
  light.material = mode==='flashing' ? statusLights.blue : statusLights[mode];
  return light;
}

const psuLight = new THREE.MeshBasicMaterial({color:0x66fd64});

// Lay out one bank of connectors and collect its printed markings.
function portBank({box,disk},bank,markings) {
  const {width,y,kind,labels,labelY=16}=bank;
  // Model a single port opening and register its number on the faceplate.
  function cage(x,y,width,number,kind = 'optic') {
    const ethernet = kind === 'RJ45';
    const height = ethernet ? 12.8 : 9.8;
    box(x,y,1.4,width+2,height+2,3,metal);
    box(x,y,3,width,height,0.6,black);
    box(x,y+height/2-0.8,3.5,width-1,0.65,0.5,0x7d8994);
    box(x,y-height/2+0.7,3.6,width-1,0.8,0.6,0x4e545b);
    if (ethernet) {
      box(x,y-5,3.6,6,3,1,black);
      for (let i=0;i<8;i++) box(x-3.5+i,y+3.8,3.5,0.5,2.6,0.5,0xc6a157);
    } else {
      for (const side of [-1,1]) box(x+side*(width/2-0.6),y,3.7,0.55,6,0.8,metal);
      box(x,y+3.1,3.4,width-3,0.8,0.4,0x4e5358);
    }
    if (number) markings.push([number,x,y>0 ? labelY : -labelY,3.4]);
  }
  for (const [i,x] of bank.x.entries()) {
    const n=i*2+1;
    switch (kind) {
      case 'RJ45':
      case 'optic':
        cage(x,y,width,labels?.[i],kind);
        break;
      case 'stack': {
        const below=bank.numbering==='below';
        cage(x,-y,width,below?0:n);
        cage(x,y,width,below?bank.topLabel:n+1);
        if (below) markings.push([String(n),x-3.6,-15.5,2.6],[String(n+1),x+3.6,-15.5,2.6]);
        if (bank.lights!==false) {
          disk(x-3,0,3,1.2,1,0x529c6d);
          disk(x+3,0,3,1.2,1,0x67747a);
        }
        break;
      }
      case 'RJ45-pair':
        cage(x,y,width,n,'RJ45');
        cage(x,-y,width,n+1,'RJ45');
        for (const dy of [-12,12]) disk(x+6,dy,3.9,0.8,0.5,0xc7b747);
        break;
      case 'QSFP28':
        cage(x,y,width);
        for (const side of [-1,1]) disk(x+side*2,0,0.6,1.35,1,black);
        markings.push([String(i+1),x,-16,2.8]);
        break;
      case 'SFP+': {
        const size=bank.indicatorSize;
        cage(x,y,width);
        markings.push(['SFP+ '+(i+1),x,-18,bank.font]);
        for (const side of [-1,1]) {
          box(x+side*5,0,0.5,size,size,1,dark);
          markings.push([side<0?'ACT':'10G',x+side*5,4,bank.indicatorFont]);
        }
        break;
      }
      case 'copper-bank':
        copperBank(box,markings,bank,i,x);
        break;
      default: throw Error('Unknown port bank '+kind);
    }
  }
}

// Arrange the Ethernet jacks and label them from the supplied starting number.
function copperBank(box,markings,bank,index,start) {
  box(start+24.3,0,1,67,28,2,metal);
  for (let i=0;i<4;i++) for (const side of [-1,1]) {
    const x=start+i*16.2, y=side*bank.y;
    const n=index*8+i*2+(side>0?2:1);
    box(x,y,2.2,bank.width,10.5,0.6,black);
    box(x,y+side*5,2.4,4.5,3.5,0.7,black);
    for(let pin=0;pin<8;pin++) box(x+pin-3.5,y-side*3,2.8,0.45,3.6,0.6,0xc6a157);
    for (const edge of [-1,1]) box(x+edge*5.4,y+side*3,2.8,3,1.8,0.8,edge<0?0xaca14e:0x628667);
    markings.push([n===bank.boot?n+'/BOOT':String(n),x,side*17,2.7]);
  }
}

// Repeat the ventilation pattern specified by the device model.
function vents(box,pattern) {
  if (pattern==='diagonal') {
    for (let i=0;i<68;i++) {
      const end=i<7 || i>59;
      box(-209+i*4.1,end?18:14,0.3,1.9,end?3:9,0.6,black,-0.35);
    }
  } else if (pattern==='split') {
    for (const start of [-216,-203,-190,-177, -9,...Array.from({length:16},(_,i)=>4+i*13)]) {
      for(const side of [-1,1]) box(start+side*3,11,0.35,7.9,1.25,0.7,black,side*0.77);
    }
  } else if (pattern==='chevrons') {
    for (let i=0;i<41;i++) {
      const x = -214+i*10.5;
      box(x,18,0.45,6.4,1.1,0.9,black,0.74);
      box(x+5,18,0.45,6.4,1.1,0.9,black,-0.74);
    }
  }
}

// Assemble the port banks, indicators and printed faceplate.
function front(b,device) {
  const {box,disk,group}=b;
  const {ports,ink,usb,indicators,ledColumn,reset,powerLight,rules}=device.geometry;
  const markings=[];
  for (const bank of ports) portBank(b,bank,markings);
  vents(box,device.geometry.vents);
  if (usb) {
    const {x,y,width,offset,z=1,depth=0.6,color=0xd8d9de}=usb;
    box(x,y,z,width,15,2,metal);
    box(x,y,z+1.2,6,12.5,0.6,black);
    box(x+offset,y,2.8,1.4,10,depth,color);
  }
  if (reset) {
    const [x,y,r=2,z=0.6]=reset;
    disk(x,y,z,r,1,black);
  }
  if (powerLight) disk(...powerLight,0.8,1.8,1,0x32b9f1);
  if (device.status) {
    const {x,y,name,default:mode}=device.status;
    disk(x,y,0.3,2.55,0.5,black);
    const light=new THREE.Mesh(cylinder,statusLights[mode]);
    light.name=name;
    light.userData.statusDefault=mode;
    light.scale.set(4.1,4.1,0.8);
    light.position.set(x,y,0.8);
    group.add(light);
  }
  for (const bank of indicators ?? []) {
    for (let i=0;i<bank.count;i++) {
      const x=bank.x+i*bank.spacing;
      disk(x,0,0.55,1.25,0.9,0xe8edef);
      markings.push([String(i+1),x,4.5,3.1,true]);
    }
  }
  if (ledColumn) {
    const {x,y,z,radius,depth=2*z,colors,labelX,font}=ledColumn;
    ledColumn.labels.forEach((name,i)=>{
      disk(x,y-i*5,z,radius,depth,colors[i]);
      markings.push([name,labelX,y-i*5,font]);
    });
  }
  labels(group,0.25,false,ink,(text,ctx)=>{
    for (const args of markings) text(...args);
    for (const [label,...args] of device.geometry.labels) {
      const value=label==='$model'?device.model:label==='$brand'?device.brand:label;
      text(value,...args);
    }
    ctx.fillStyle='#bcc2ca';
    for (const rule of rules ?? []) ctx.fillRect(...rule);
  });
}

// Associate the removable supply and its LED with the same socket index.
function diagonalSupply({box,disk,add,group},x,z,index) {
  box(x+11,0,z-1,70,40,2,0x20242a);
  box(x+11,0,z-2.25,68,38,0.5,0x383a3f);
  for (let col=0;col<10;col++) for (let row=0;row<5;row++) {
    if (col>=4 && (row>0 || (col>=5 && col<=7))) continue;
    disk(x+37-col*6,13-row*6.5,z-2.7,2.05,0.5,black);
  }
  const led = new THREE.Mesh(cylinder,psuLight);
  led.scale.set(3.2,3.2,0.8);
  led.position.set(x+37,6.5,z-3.1);
  led.name = 'AC PSU LED';
  led.userData.socket = index;
  group.add(led);
  for (const sign of [-1,1]) {
    const px = x+28-sign*9;
    disk(px,sign*14,z-6,2.2,8,black);
    disk(px,sign*14,z-10,1.8,2,metal);
  }
  add(handle,metal,x+28,0,z-10,1,1,1,Math.atan2(18,28));
  box(x-20,-6,z-5,4,15,5,black);
  box(x-20,-6,z-8,3,11,2,0x83888d);
}

// Position the power and cooling hardware relative to the back of the case.
function rear(b,device) {
  const {box,disk,group} = b;
  const z = -device.depth;
  const {fans,centres,heatsink,screws,grille,supply,coverX,labelY,bail,vents}=device.geometry.rear;
  const tray=fans==='hex-tray';
  const diagonal=supply==='diagonal-handle';
  if (supply==='barrel') {
    const [x] = device.sockets;
    box(x,0,z-1,14,14,2,0x262d36);
    disk(x,0,z-2.2,5.2,1,metal);
    disk(x,0,z-3,4.2,1,black);
    disk(x,0,z-4,1.1,2,metal);
    for (const start of vents) for (let i=0;i<18;i++) {
      box(start+i*3.6,0,z-0.25,1.5,19,0.5,dark);
    }
    labels(group,z-0.5,true,'#232b36',text=>text('DC IN',-x,13,3.8,true));
    return;
  }
  if (heatsink) {
    box(-62,0,z-1.5,160,39,3,0x858d96);
    for (let i=0;i<23;i++) box(-141+i*7.15,0,z-11,1.8,39,22,metal);
  }
  const honeycomb=fans==='hex' || tray;
  if (honeycomb) {
    for (const x of centres) {
      if (tray) {
        box(x+6,0,z-1,61,41,2,0x999fa6);
        for(const side of [-1,1]) disk(x+23,side*13,z-5,1.6,8,metal);
        box(x+23,0,z-9,3.2,27,3.2,metal);
        disk(x+31,0,z-4,3,5,metal);
      }
      for (let row=-4;row<=4;row++) for (let col=-4;col<=4;col++) {
        const dx=5*col+Math.abs(row%2)*2.5,dy=row*4.33;
        const radius=Math.hypot(dx,dy);
        if (radius>8 && radius<=18) b.add(ventHole,black,x+dx,dy,z-(tray?2.3:0.3),4.5,4.5,0.6);
      }
      for (const side of [-1,1]) disk(x+side*16,side*15,z-(tray?2.6:0.6),2.4,1.2,0x707985);
    }
    for (const x of screws ?? []) disk(x,16,z-0.5,2.1,1,0x717982);
  }
  if (!honeycomb) for (const x of centres) {
    if (fans==='round-tray') {
      box(x,0,z-1,60,41,2,0x90969e);
      box(x+24,0,z-5,5,36,8,metal);
      disk(x+24,0,z-10,2,3,black);
    }
    disk(x,0,z-3,17.5,2,black);
    for (let i=0;i<9;i++) {
      const a = i*Math.PI*2/9;
      box(x+10*Math.cos(a),10*Math.sin(a),z-4.2,13,4,1,0x515b67,a+0.4);
    }
    for (const r of [6,10,14,17]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r,0.55,6,32),material(grille ?? metal));
      ring.position.set(x,0,z-5);
      group.add(ring);
    }
    disk(x,0,z-5,5,2,0x6f7882);
    for (const y of [-16,16]) for (const side of [-1,1]) disk(x+side*17,y,z-3,2,2,metal);
  }
  if (coverX!==undefined && device.sockets.length===1) {
    box(coverX,0,z-1,70,38,2,0x242729);
    box(coverX,0,z-2,55,2,1,0x464d56);
  }
  for (const [index,x] of device.sockets.entries()) {
    if (diagonal) diagonalSupply(b,x,z,index);
    if (supply==='rectangular') {
      box(x+11,0,z-1,52,39,2,0x858d96);
      for(let i=0;i<4;i++) for(let j=0;j<7;j++)
        box(x+18+i*5,15-j*5,z-2.5,3.3,3.7,1,black);
      box(x+32,3,z-4,6,15,4,0x363e6b);
      for(const side of [-1,1]) disk(x+21,side*15,z-7,1.5,12,metal);
      box(x+21,0,z-13,3,31,3,metal);
    }
    if (supply==='honeycomb') {
      box(x+17,0,z-1,62,40,2,0x9198a1);
      for (let row=-3;row<=3;row++) for (let col=0;col<5;col++)
        b.add(ventHole,black,x+18+col*5+Math.abs(row%2)*2.5,row*4.33,z-2.3,4.6,4.6,0.6);
      for (const side of [-1,1]) disk(x+17,side*15,z-8,1.6,14,metal);
      box(x+17,0,z-15,3,31,3,metal);
    }
    if (supply==='perforated') {
      box(x+11,0,z-1,62,40,2,0x888f95);
      for (let i=0;i<6;i++) for (let j=0;j<7;j++) disk(x+14+i*4,15-j*5,z-2.5,1.6,1,black);
    }
    const y = device.socketY ?? 0;
    powerInlet(b,x,y,z,index);
    if (!diagonal) for (const side of [-1,1]) disk(x+side*18,0,z-3,2,3,metal);
    if (bail) {
      for (const side of [-1,1]) box(x+side*15,2,z-11,1,28,1,metal);
      box(x,16,z-11,31,1,1,metal);
    }
  }
  if (labelY===undefined) return;
  labels(group,z-(diagonal?3.1:0.3),true,diagonal?'#eee':'#212732',text=>{
    device.sockets.forEach((x,i)=>text('PSU '+(i+1),-x,labelY,diagonal?3.6:4,true));
    if (diagonal) text(device.model,-24,0,7,true);
  });
}

// Combine the enclosure and both faces into one device.
export function network(b,device) {
  const {body:color,face,cover}=device.geometry;
  b.box(0,0,-device.depth/2,device.width,device.height,device.depth,color);
  b.box(0,0,-1,device.width,device.height,2,face);
  for (const side of [-1,1]) {
    b.box(side*(device.width/2+0.4),0,-device.depth/2,0.8,device.height-3,device.depth-4,color);
    for (const z of [-22, -device.depth+22]) b.box(side*204,device.height/2,z,4,1,4,metal);
    if (cover==='perforated') {
      for (let row=-1;row<=1;row++) for (let i=0;i<28;i++)
        b.box(side*222,4*row,-57-i*5+Math.abs(row)*2.5,0.5,2.8,2.8,dark);
    } else if (cover==='ribs') {
      for (const z of [-40,-105,-170]) b.box(side*95,22.2,z,190,0.6,12,color);
    } else if (cover==='fasteners') {
      for(const z of [-9,-79,-199]) b.box(side*222,15,z,0.6,3,3,0x7e858e);
    } else for (let i=0;i<24;i++) b.box(side*185,device.height/2+0.1,-28-i*4,22,0.3,1.9,dark);
  }
  ears(b,device.height,face,device.units);
  front(b,device);
  rear(b,device);
}

import {rearPanelZ} from '../core/catalog.js';
import {networkLayout} from '../core/ports.js';
import {indicatorLayout} from './indicators.js';
import * as THREE from '../../vendor/three.module.js';
import {black,metal,dark,cylinder,ventHole,ears,labels,powerInlet} from './parts.js';

// Batch identical fan grilles across fans and across devices in a room.
const fanRings=[6,10,14,17].map(r=>new THREE.TorusGeometry(r,.55,6,32));

// One unit prism, centred on the lens and pointing up in faceplate space.
const arrow=new THREE.CylinderGeometry(.5,.5,1,3).rotateX(-Math.PI/2);
arrow.center();
arrow.scale(1/Math.sqrt(.75),1/.75,1);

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
function portBank({box,disk},{bank,name,sockets,copper},markings,lenses) {
  const {width,kind,labelY=16}=bank;
  // Span the bank itself so changing cage pitch or count also moves its legend.
  if (bank.legend) {
    const left=bank.x[0]-width/2,right=bank.x.at(-1)+width/2;
    const centre=(left+right)/2,base=-labelY-3;
    const line=(right-left)/2-bank.legend.length*.65;
    markings.push([bank.legend,centre,base,2.15]);
    if (line>0) for (const side of [-1,1]) {
      const edge=side<0?left:right;
      box(edge-side*line/2,base,.3,line,.18,.1,dark);
      box(edge,base+1,.3,.18,2,.1,dark);
    }
  }
  // The printed key repeats the first column's real lens positions.
  if (bank.lampKey) {
    const [cx,cy]=bank.lampKey;
    for (const lens of lenses) {
      if (lens.bank!==name || !sockets.slice(0,2).some(s=>s.n===lens.port)) continue;
      const x=cx+1.15*(lens.x-bank.x[0]);
      markings.push([lens.direction>0?'▲':'▼',x,cy,2.7]);
      markings.push([lens.kind==='activity'?'ACT':bank.speedLampMbps/1000+'G',x,cy+lens.direction*2.65,1.75]);
    }
  }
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
    if (number) markings.push([number,x,y>0 ? labelY : -labelY,bank.font??3.4]);
  }
  // Only faceplate details live here. Socket centres and numbering also
  // drive the cable editor, so changes to pitch or row order move both.
  if (copper) {
    const {span,pitch}=copper;
    for (const x of bank.x) box(x+span/2,0,1,span+pitch+2.2,28,2,metal);
  }
  for (const [i,{x,y,n,printed}] of sockets.entries()) {
    const first=i%2===0;
    switch (kind) {
      case 'RJ45':
      case 'optic':
        cage(x,y,width,printed,kind);
        break;
      case 'stack': {
        const below=bank.numbering==='below';
        cage(x,y,width,below?0:n);
        if (below) {
          const arrow=y>0?'▲':'▼';
          const number=first?n+arrow:arrow+n;
          markings.push([number,x+(first?-1:1)*width/4,-labelY,bank.font??2.5]);
        }
        break;
      }
      case 'RJ45-pair':
        cage(x,y,width,n,'RJ45');
        if (first && !bank.linkLight)
          for (const dy of [-12,12]) disk(x+6,dy,3.9,0.8,0.5,0xc7b747);
        break;
      case 'QSFP28':
        cage(x,y,width);
        markings.push([String(n),x,-labelY,2.8]);
        break;
      case 'SFP+':
        cage(x,y,width);
        markings.push(['SFP+ '+n,x,-(bank.labelY??18),bank.font]);
        for (const side of [-1,1])
          markings.push([side<0?'ACT':'10G',x+side*5,4,bank.indicatorFont]);
        break;
      case 'copper-bank':
        copperJack(box,markings,bank,x,y,n);
        break;
      default: throw Error('Unknown port bank '+kind);
    }
  }
}

function copperJack(box,markings,bank,x,y,n) {
  const side=Math.sign(y);
  box(x,y,2.2,bank.width,10.5,0.6,black);
  box(x,y+side*5,2.4,4.5,3.5,0.7,black);
  for (let pin=0;pin<8;pin++) box(x+pin-3.5,y-side*3,2.8,0.45,3.6,0.6,0xc6a157);
  for (const edge of [-1,1]) box(x+edge*5.4,y+side*3,2.8,3,1.8,0.8,edge<0?0xaca14e:0x628667);
  markings.push([n===bank.boot?n+'/BOOT':String(n),x,side*(bank.labelY??17),2.7]);
}

// Repeat the ventilation pattern specified by the device model.
function vents(box,pattern,width) {
  if (pattern==='diagonal') {
    for (let i=0;i<68;i++) {
      const end=i<7 || i>59;
      box(-209+i*4.1,end?18:14,0.3,1.9,end?3:9,0.6,black,-0.35);
    }
  } else if (pattern==='split') {
    for (const start of [-216,-203,-190,-177, -9,...Array.from({length:16},(_,i)=>4+i*13)]) {
      for(const side of [-1,1]) box(start+side*3,11,0.35,7.9,1.25,0.7,black,side*0.77);
    }
  } else if (pattern==='chevrons' || pattern==='double-chevrons') {
    const copies=pattern==='double-chevrons'?2:1;
    // Each extra slit needs its own pitch on both sides of the chevron.
    const pitch=10.5+2*(copies-1)*4;
    const pairs=Math.floor((width-8)/pitch);
    for (let i=0;i<pairs;i++) {
      const centre=(i-(pairs-1)/2)*pitch;
      for (let j=0;j<copies;j++) {
        const x=centre+(j-(copies-1)/2)*4;
        for (const side of [-1,1]) box(x+side*pitch/4,18,.45,6.4,1.1,.9,black,-side*.74);
      }
    }
  }
}

// Illustrate a traffic screen on the faceplate texture. The graph is static.
function trafficScreen(ctx,text,{x,y,width,height,title}) {
  const left=x-width/2,top=-y-height/2,bottom=top+height;
  ctx.fillStyle='#101419';
  ctx.fillRect(left,top,width,height);
  ctx.fillStyle='#434952';
  for (let i=1;i<5;i++) ctx.fillRect(left,top+height*i/5,width,.3);
  ctx.fillRect(x,top,.3,height);
  const samples=[1,1,3,2,1,1,2,1,2,1,3,2,1,2,1,1,19,14,11,13,12,9,13,12,10,12,9,11,14,12,13,21];
  samples.forEach((value,i)=>{
    const h=value*height/32,w=width/samples.length;
    ctx.fillStyle='#7a3036';
    ctx.fillRect(left+i*w,bottom-h,w+.1,h);
    ctx.fillStyle='#de6061';
    ctx.fillRect(left+i*w,bottom-h,w+.1,.55);
  });
  text(title,x,-top-2.4,3,false,'#fafafa');
  for (let i=1;i<=4;i++) text((5-i)*20+'Mbps',left+5,-top-height*i/5-1.5,2,false,'#c8cdd6');
}

// Reuse the same sockets on front panels and recessed rear I/O cards.
// Only depth reverses here. X is always in chassis coordinates.
export function drawPortBanks(b,device,lenses=[]) {
  const {geometry:g}=device;
  const markings=[];
  const rear=rearPanelZ(device);
  const panel=g.rearPorts?{
    box:(x,y,z,...args)=>b.box(x,y,rear-z,...args),
    disk:(x,y,z,...args)=>b.disk(x,y,rear-z,...args)
  }:b;
  for (const row of networkLayout(g)) portBank(panel,row,markings,lenses);
  if (!g.rearPorts) return markings;
  if (markings.length) labels(b.group,rear-4.2,true,g.ink??'#15181a',text=>{
    for (const [label,x,y,...args] of markings) text(label,-x,y,...args);
  },device.height);
  return [];
}

// Assemble the port banks, indicators and printed faceplate.
function front(b,device) {
  const {box,disk,group}=b;
  const {ink,usb,indicators,ledColumn,reset,rules}=device.geometry;
  const lenses=indicatorLayout(device.geometry);
  const markings=drawPortBanks(b,device,lenses);
  for (const {x,width} of device.geometry.driveBays??[]) {
    box(x,0,1,width,35,2,black);
    box(x,0,2,width-2,33,2,0xb4bac2);
    box(x+width/2-7,0,3.2,5,25,1,dark);
    box(x-width/2+6,11,3.2,5,1.3,1,0x3bafff);
  }
  vents(box,device.geometry.vents,device.width);
  const {ventBands,display,lights}=device.geometry;
  for (const {x,y,count,pitch} of ventBands??[]) {
    for (let i=0;i<count;i++) b.add(ventHole,black,x+i*pitch,y,.25,4.1,4.1,.5);
  }
  if (display) {
    const {x,y,width,height}=display;
    // Raise the bezel around the recessed screen.
    for (const sign of [-1,1]) {
      box(x+sign*(width/2+2),y,.6,4,height+4,1.2,black);
      box(x,y+sign*(height/2+1),.6,width,2,1.2,black);
    }
  }
  for (const [x,y] of lights??[]) disk(x,y,.55,1.4,1,metal);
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
  for (const {x,y,z,r,shape,direction} of lenses) {
    if (shape==='squares') box(x,y,z-.45,2*r,2*r,.9,black);
    else if (direction) b.add(arrow,0x344354,x,y,z-.45,2*r,2*r,.9,direction<0?Math.PI:0);
    else disk(x,y,z-.45,r,.9,0x344354);
  }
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
      if (!bank.bank) disk(x,bank.y??0,0.55,1.25,0.9,0xe8edef);
      markings.push([String(i+(bank.first??1)),x,bank.labelY??4.5,bank.font??3.1,true]);
    }
  }
  if (ledColumn) {
    const {x,y,z,radius,depth=2*z,colors}=ledColumn;
    ledColumn.labels.forEach((name,i)=>{
      if (!ledColumn.supplies?.[i]) disk(x,y-i*5,z,radius,depth,colors[i]);
    });
  }
  labels(group,0.25,false,ink,(text,ctx)=>{
    for (const args of markings) text(...args);
    for (const [label,...args] of device.geometry.labels) {
      const value=label==='$model'?device.model:label==='$brand'?device.brand:label;
      text(value,...args);
    }
    if (ledColumn) {
      const {labels,labelX,y,font,align='center'}=ledColumn;
      ctx.textAlign=align;
      labels.forEach((name,i)=>text(name,labelX,y-i*5,font));
      ctx.textAlign='center';
    }
    // Side legends read upwards. Keep their centres in faceplate coordinates.
    if (device.geometry.verticalLabels) {
      ctx.save();
      ctx.rotate(-Math.PI/2);
      for (const [name,x,y,size] of device.geometry.verticalLabels) text(name,y,-x,size);
      ctx.restore();
    }
    if (display?.icon) {
      const {x,y,width,height,icon}=display;
      ctx.fillStyle='#102133';
      ctx.fillRect(x-width/2,-y-height/2,width,height);
      text(icon,x,y,height*.6,true,'#52c7ff');
    } else if (display) trafficScreen(ctx,text,display);
    ctx.fillStyle=device.geometry.ruleColor??'#bcc2ca';
    for (const rule of rules ?? []) ctx.fillRect(...rule);
  },48,device.geometry.labelDensity);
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

// A serial console uses an RJ45 shell but is never an Ethernet endpoint.
function dcPanel({box,disk,group},device,z) {
  const {vents,slotBanks,console:serial,reset,strainRelief,ink='#232b36'}=device.geometry.rear;
  const [x]=device.sockets,y=device.socketY??0;
  box(x,y,z-1,14,14,2,0x262d36);
  disk(x,y,z-2.2,5.2,1,metal);
  disk(x,y,z-3,4.2,1,black);
  disk(x,y,z-4,1.1,2,metal);
  for (const start of vents??[]) for (let i=0;i<18;i++)
    box(start+i*3.6,0,z-0.25,1.5,19,0.5,dark);
  for (const start of slotBanks??[]) for (let i=0;i<4;i++) {
    for (const h of [-9,6]) box(start+i*8.4,h,z-.25,4,11,.5,black);
  }
  if (serial) {
    const [cx,cy]=serial;
    box(cx,cy,z-1,15,13,2,metal);
    box(cx,cy,z-2,12,9,1,black);
    box(cx,cy-4,z-2,5,4,1,black);
    for (let i=0;i<8;i++) box(cx+i-3.5,cy+3,z-2.6,.5,2.7,.4,0xc6a157);
  }
  if (reset) disk(...reset,z-.5,1.6,1,black);
  if (strainRelief) {
    const [cx,cy]=strainRelief;
    box(cx,cy,z-.5,22,13,1,black);
    for (const sign of [-1,1]) {
      disk(cx+sign*11,cy,z-.5,6.5,1,black);
      box(cx+sign*8,cy-3,z-1.3,3.5,8,1.5,dark);
    }
    box(cx,cy+3,z-1.3,3.5,8,1.5,dark);
  }
  labels(group,z-.6,true,ink,text=>{
    text('DC IN',-x,y+13,3.8,true);
    if (serial) text('CONSOLE',-serial[0],serial[1]+13,2.6,true);
    if (reset) text('RESET',-reset[0],reset[1]-5,2.5);
  });
}

// Position the power and cooling hardware relative to the back of the case.
function rear(b,device) {
  const {box,disk,group} = b;
  const z = -device.depth;
  const {fans,centres,heatsink,screws,grille,supply,coverX,labelY,bail,vents}=device.geometry.rear;
  const tray=fans==='hex-tray';
  const diagonal=supply==='diagonal-handle';
  if (supply==='barrel') return dcPanel(b,device,z);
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
    for (const ring of fanRings) b.add(ring,grille ?? metal,x,0,z-5,1,1,1);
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
  // Narrow chassis use extension plates between the body and the standard rack ears.
  const halfWidth=device.width/2;
  const extension=220.7-halfWidth;
  b.box(0,0,-device.depth/2,device.width,device.height,device.depth,color);
  b.box(0,0,-1,device.width,device.height,2,face);
  for (const side of [-1,1]) {
    b.box(side*(device.width/2+0.4),0,-device.depth/2,0.8,device.height-3,device.depth-4,color);
    if (extension>0) b.box(side*(halfWidth+extension/2),0,1,extension,device.height,2,face);
    for (const z of [-22, -device.depth+22]) b.box(side*Math.min(204,halfWidth-17),device.height/2,z,4,1,4,metal);
    if (cover==='perforated') {
      for (let row=-1;row<=1;row++) for (let i=0;i<28;i++)
        b.box(side*222,4*row,-57-i*5+Math.abs(row)*2.5,0.5,2.8,2.8,dark);
    } else if (cover==='ribs') {
      for (const z of [-40,-105,-170]) b.box(side*95,22.2,z,190,0.6,12,color);
    } else if (cover==='fasteners') {
      for(const z of [-9,-79,-199]) b.box(side*222,15,z,0.6,3,3,0x7e858e);
    } else if (cover!=='plain') for (let i=0;i<24;i++) b.box(side*Math.min(185,halfWidth-36),device.height/2+0.1,-28-i*4,22,0.3,1.9,dark);
  }
  ears(b,device.height,face,device.units);
  front(b,device);
  rear(b,device);
}

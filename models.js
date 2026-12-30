import * as THREE from './vendor/three.module.js';
import {defaultStatus, deviceFor, pitch, position, mountingPlane, isComms, commsWidth, postDepth, fullChassis} from './rack.js';

const cube = new THREE.BoxGeometry();
// Orient the axis before instance scaling so depth never flattens the circular face.
const cylinder = new THREE.CylinderGeometry(0.5,0.5,1,32).rotateX(Math.PI/2);
const ventHole = new THREE.CylinderGeometry(0.5,0.5,1,6).rotateX(Math.PI/2);
const materials = new Map();
const metal = 0xbac1c9, black = 0x10151b, dark = 0x303944;
const models = new Map();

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
const handle = new THREE.CylinderGeometry(1.65,1.65,Math.hypot(18,28),20);
const statusLights = {
  off: new THREE.MeshBasicMaterial({color:0x17212c}),
  blue: new THREE.MeshBasicMaterial({color:0x189bff}),
  white: new THREE.MeshBasicMaterial({color:0xffffff})
};

export function setStatusLight(model,mode=defaultStatus) {
  const light = model.getObjectByName('OLT status LED');
  light.material = mode==='flashing' ? statusLights.blue : statusLights[mode];
  return light;
}

const psuLight = new THREE.MeshBasicMaterial({color:0x66fd64});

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
  function add(geometry, color, x, y, z, w, h, d, angle = 0) {
    const key = geometry.uuid + color;
    if (!batches.has(key)) batches.set(key, {geometry, color, matrices:[]});
    const matrix = new THREE.Matrix4().makeRotationZ(angle);
    matrix.scale(new THREE.Vector3(w,h,d)).setPosition(x,y,z);
    batches.get(key).matrices.push(matrix);
  }
  function box(x,y,z,w,h,d,color,angle) {
    add(cube,color,x,y,z,w,h,d,angle);
  }
  function disk(x,y,z,r,d,color) {
    add(cylinder,color,x,y,z,r*2,r*2,d);
  }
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

function labels(group, z, rear, color, paint, height=48) {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 4*height;
  const ctx = canvas.getContext('2d');
  ctx.scale(4,4);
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

const fixingX = 232.55;
const fixingY = 15.875;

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
  return new THREE.ExtrudeGeometry(shape,{depth,curveSegments:16,bevelEnabled:false})
    .translate(0,0,-depth/2);
}

const railFace = drilledPlate(25,pitch,4,fixingX-237.5,[-fixingY,0,fixingY],3.4);
const earProfiles = new Map();

function screwHead() {
  const face = new THREE.Shape();
  face.absarc(0,0,4.4,0,2*Math.PI,false);
  const slot = new THREE.Path();
  slot.moveTo(-0.6,3);
  for (const [x,y] of [[0.6,3],[0.6,0.6],[3,0.6],[3,-0.6],[0.6,-0.6],[0.6,-3],
                       [-0.6,-3],[-0.6,-0.6],[-3,-0.6],[-3,0.6],[-0.6,0.6]]) slot.lineTo(x,y);
  slot.closePath();
  face.holes.push(slot);
  return new THREE.ExtrudeGeometry(face,{depth:1.4,bevelSegments:3,bevelSize:0.28,bevelThickness:0.38});
}
const screw = screwHead();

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

function front(b, type, device) {
  const {box,disk,group} = b;
  const olt = type === 'olt', router = type === 'router', crs518 = type==='crs518';
  const face = olt ? 0x303236 : 0xe6e7e9;
  const markings = [];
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
    const labelY = olt && ethernet ? 18 : 16;
    if (number) markings.push([number,x,y>0 ? labelY : -labelY,3.4]);
  }
  function pair(x,w,n) {
    cage(x,-7,w,n);
    cage(x,7,w,n+1);
    if (olt) return;
    disk(x-3,0,3,1.2,1,0x529c6d);
    disk(x+3,0,3,1.2,1,0x67747a);
  }
  function network(x) {
    cage(x,7,15,olt?'CONSOLE':'Console','RJ45');
    cage(x,-7,15,olt?'MGMT':'Mgmt','RJ45');
  }
  ears(b,device.height,face);
  if (type === 'ccr2004Fibre') {
    // Stacked SFP28 pair, then a single line of twelve 10G cages.
    cage(-201,-7,14,0);
    cage(-201,7,14,0);
    markings.push(['25G 1',-201,-16,3],['25G 2',-201,15,3]);
    for (let i=0;i<12;i++) {
      const x=-181+i*19.8;
      cage(x,-9,14,0);
      markings.push(['SFP+ '+(i+1),x,-18,2.6]);
      for (const side of [-1,1]) {
        box(x+side*5,0,0.5,3,3,1,dark);
        markings.push([side<0?'ACT':'10G',x+side*5,4,2.2]);
      }
    }
    for (let i=0;i<68;i++) {
      const end=i<7 || i>59;
      box(-209+i*4.1,end?18:14,0.3,1.9,end?3:9,0.6,black,-0.35);
    }
    cage(62,8,15,0,'RJ45');
    cage(62,-8,15,0,'RJ45');
    disk(75,-10,0.5,1.8,1,black);
    markings.push(['CONSOLE',79,10,2.6],['MGMT / BOOT',62,-18,2.6],['RES',75,-17,2.4],
      ['Cloud Core Router',194,14,5.3,true],[device.model,200,8,3],['MikroTik',201,-13,7,true]);
    ['USER','FAULT','PWR 2','PWR 1'].forEach((name,i)=>{
      disk(83,4-i*5,0.6,1.55,1.3,[0x678451,0x984f45,0x3478aa,0x3478aa][i]);
      markings.push([name,91,4-i*5,2.5]);
    });
  } else if (type === 'ccr2004') {
    for (const [i,x] of [-190,-168.5].entries()) {
      cage(x,-9,14,0);
      markings.push(['SFP+ '+(i+1),x,-18,2.7]);
      for (const side of [-1,1]) {
        box(x+side*5,0,0.5,2.4,2.4,1,dark);
        markings.push([side<0?'ACT':'10G',x+side*5,4,2.3]);
      }
    }
    // Two groups of eight. The lower row has the odd port numbers.
    for (const [bank,start] of [-146,-73.5].entries()) {
      box(start+24.3,0,1,67,28,2,metal);
      for (let i=0;i<4;i++) for (const side of [-1,1]) {
        const x=start+i*16.2, y=side*8.2;
        const n=bank*8+i*2+(side>0?2:1);
        box(x,y,2.2,12.7,10.5,0.6,black);
        box(x,y+side*5,2.4,4.5,3.5,0.7,black);
        for(let pin=0;pin<8;pin++) box(x+pin-3.5,y-side*3,2.8,0.45,3.6,0.6,0xc6a157);
        for (const edge of [-1,1]) box(x+edge*5.4,y+side*3,2.8,3,1.8,0.8,edge<0?0xaca14e:0x628667);
        markings.push([n===15?'15/BOOT':String(n),x,side*17,2.7]);
      }
    }
    cage(-2,-8,14,0,'RJ45');
    disk(11,-10,0.6,2,1,black);
    box(20,-6,0.9,8.4,15,2,metal);
    box(20,-6,2.1,6,12.5,0.6,black);
    box(21.5,-6,2.8,1.4,10,0.8,0xe5dfd0);
    markings.push(['CONSOLE',-2,-17.6,2.5],['RESET',11,-17.6,2.4],['USB',20,-17.6,2.5],
      ['MikroTik',203,-10,6,true],[device.model,202,-17,3]);
    ['USER','FAULT','PWR 2','PWR 1'].forEach((name,i)=>{
      disk(29,4-i*5,0.6,1.55,1.3,i<2?0x678451:0x3478aa);
      markings.push([name,36.5,4-i*5,2.5]);
    });
    for (const start of [-216,-203,-190,-177, -9,...Array.from({length:16},(_,i)=>4+i*13)]) {
      for(const side of [-1,1]) box(start+side*3,11,0.35,7.9,1.25,0.7,black,side*0.77);
    }
  } else if (type === 'copperSwitch') {
    for (let column=0;column<12;column++) {
      const x = -200+column*17.6+Math.floor(column/4)*5;
      cage(x,7.6,15,column*2+1,'RJ45');
      cage(x,-7.6,15,column*2+2,'RJ45');
      for (const y of [-12,12]) disk(x+6,y,3.9,0.8,0.5,0xc7b747);
    }
    pair(32,14,1);
    cage(72,0,15,'Console','RJ45');
    disk(98,0,0.8,1.8,1,0x32b9f1);
    disk(108,0,0.8,1.8,1,black);
    markings.push(['PoE in',-214,0,3],['SFP+',48,0,4],['PWR',98,-6,3],['RES',108,-6,3],
      ['MikroTik',166,8,10,true],['Cloud Router Switch',166,-3,5.4,true],[device.model,166,-12,4.6]);
  } else if (olt) {
    [24.6,53.4,81.9,110.4].forEach((x,i)=>pair(x,14,i*2+1));
    pair(147,14,1);
    network(184);
    // The far-left system light is separate from the ten network indicators.
    disk(-207,0,0.3,2.55,0.5,black);
    const light = new THREE.Mesh(cylinder,statusLights[defaultStatus]);
    light.name = 'OLT status LED';
    light.scale.set(4.1,4.1,0.8);
    light.position.set(-207,0,0.8);
    group.add(light);
    markings.push(['OLT',-200,0,3.2,true]);
    // Eight PON indicators and two SFP+ indicators. Speed keys are printed ink.
    for (let i=0;i<10;i++) {
      const x = i<8 ? -133+i*7 : -63+(i-8)*7;
      disk(x,0,0.55,1.25,0.9,0xe8edef);
      markings.push([String(i<8 ? i+1 : i-7),x,4.5,3.1,true]);
    }
    markings.push(['UFiber',-169,0,8,true],['PON',-108.5,-4.5,2.8,true],
      ['SFP+',-48,4.5,2.8,true],['1G',-48,0,2.6,true,'#8acc90'],['10G',-48,-3.6,2.6,true],
      ['MGMT',-28,4.5,2.8,true],['10/100',-28,0,2.6,true,'#edbd79'],['1000',-28,-3.6,2.6,true,'#8acc90'],
      ['GPON',66,19,3],['SFP+',147,19,3]);
  } else {
    if (crs518) {
      for (const [i,x] of [-193,-167].entries()) {
        cage(x,-9,19,0);
        for (const side of [-1,1]) disk(x+side*2,0,0.6,1.35,1,black);
        markings.push([String(i+1),x,-16,2.8]);
      }
      markings.push(['QSFP28',-180,-19,2.5],['SFP28',-64,-19,2.5]);
      for(let i=0;i<8;i++) {
        const x=-138+i*21.2;
        pair(x,14,0);
        markings.push([String(i*2+1),x-3.6,-15.5,2.6],[String(i*2+2),x+3.6,-15.5,2.6]);
      }
      cage(38,7.6,15,0,'RJ45');
      cage(38,-7.6,15,0,'RJ45');
      box(60,-6,1,8.4,15,2,metal);
      box(60,-6,2.2,6,12.5,0.6,black);
      box(61,-6,2.8,1.4,10,0.6,0xd8d9de);
      markings.push(['MGMT',38,-17,2.6],['Console',22,7,2.7],['Reset',51,-16,2.5],['USB',60,-16,2.5]);
      disk(51,-9,0.6,2,1,black);
    } else if (router) {
      cage(-197,-9,20,1);
      cage(-171,-9,20,2);
      for (let i=0;i<6;i++) pair(-144+21.5*i,14,i*2+1);
      network(-9);
    }
    if (router || crs518) {
      for (let i=0;i<41;i++) {
        const x = -214+i*10.5;
        box(x,18,0.45,6.4,1.1,0.9,black,0.74);
        box(x+5,18,0.45,6.4,1.1,0.9,black,-0.74);
      }
    } else {
      for (let i=0;i<12;i++) pair(-198.6+14.5*i+Math.floor(i/4)*5,12.7,i*2+1);
      pair(-4,19,1);
      network(21);
      box(43,-5,1,9,15,2,metal);
      box(43,-5,2.2,6,12.5,0.6,black);
      box(43,-5,2.8,1.4,10,0.6,0xd8d9de);
      markings.push(['Cloud Router Switch',187,12,5.1,true]);
    }
    const led = crs518 ? 69 : router ? 12 : 55;
    ['USER','FAULT','PWR 2','PWR 1'].forEach((name,i)=>{
      disk(led,7-i*5,0.7,1.6,1.4,[0x4fa993,0x9b575a,0x536273,0x5b99c9][i]);
      markings.push([name,led+10,7-i*5,2.8]);
    });
    if (!crs518) disk(led-7,-8,0.6,2,1,black);
    if (crs518) markings.push(['MikroTik',202,7,6.6,true],[device.model,199,1,3]);
    else markings.push(['MikroTik',185,router?6:-10,9,true],[device.model,181,router?-3:6,3.5]);
  }
  labels(group,0.25,false,olt?'#e2e5ed':'#202936',(text,ctx)=>{
    markings.forEach(args=>text(...args));
    if (olt) {
      ctx.fillStyle = '#bcc2ca';
      for (const x of [-133,-103]) ctx.fillRect(x,4.25,19,0.45);
      for (const x of [-133,-84.45]) ctx.fillRect(x,3,0.45,1.5);
    }
  });
}

function oltSupply({box,disk,add,group},x,z,index) {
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

function rear(b, type, device) {
  const {box,disk,group} = b;
  const z = -device.depth;
  const olt = type === 'olt', router = type === 'router', crs518 = type==='crs518';
  if (type === 'copperSwitch') {
    const [x] = device.sockets;
    box(x,0,z-1,14,14,2,0x262d36);
    disk(x,0,z-2.2,5.2,1,metal);
    disk(x,0,z-3,4.2,1,black);
    disk(x,0,z-4,1.1,2,metal);
    for (const start of [-145,96]) for (let i=0;i<18;i++) {
      box(start+i*3.6,0,z-0.25,1.5,19,0.5,dark);
    }
    labels(group,z-0.5,true,'#232b36',text=>text('DC IN',-x,13,3.8,true));
    return;
  }
  const fibre=type==='ccr2004Fibre';
  if (fibre) {
    box(-62,0,z-1.5,160,39,3,0x858d96);
    for (let i=0;i<23;i++) box(-141+i*7.15,0,z-11,1.8,39,22,metal);
  }
  const honeycomb=type==='ccr2004' || fibre || crs518;
  if (honeycomb) {
    const fanCentres=crs518 ? [-179,-110,-41,28] : fibre ? [-165,52] : [-160,-73];
    for (const x of fanCentres) {
      if (crs518) {
        box(x+6,0,z-1,61,41,2,0x999fa6);
        for(const side of [-1,1]) disk(x+23,side*13,z-5,1.6,8,metal);
        box(x+23,0,z-9,3.2,27,3.2,metal);
        disk(x+31,0,z-4,3,5,metal);
      }
      for (let row=-4;row<=4;row++) for (let col=-4;col<=4;col++) {
        const dx=5*col+Math.abs(row%2)*2.5,dy=row*4.33;
        const radius=Math.hypot(dx,dy);
        if (radius>8 && radius<=18) b.add(ventHole,black,x+dx,dy,z-(crs518?2.3:0.3),4.5,4.5,0.6);
      }
      for (const side of [-1,1]) disk(x+side*16,side*15,z-(crs518?2.6:0.6),2.4,1.2,0x707985);
    }
    if (!crs518 && !fibre) for (const x of [-216,-117,-10,90,216]) disk(x,16,z-0.5,2.1,1,0x717982);
  }
  const fans = honeycomb ? [] : olt ? [173,127,83] : router ? [-29,40,108,176] : [4,52,114];
  for (const x of fans) {
    if (router) {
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
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r,0.55,6,32),material(olt?0x888f96:metal));
      ring.position.set(x,0,z-5);
      group.add(ring);
    }
    disk(x,0,z-5,5,2,0x6f7882);
    for (const y of [-16,16]) for (const side of [-1,1]) disk(x+side*17,y,z-3,2,2,metal);
  }
  if (olt && device.sockets.length===1) {
    box(-153,0,z-1,70,38,2,0x242729);
    box(-153,0,z-2,55,2,1,0x464d56);
  }
  for (const [index,x] of device.sockets.entries()) {
    if (olt) oltSupply(b,x,z,index);
    if (type==='ccr2004') {
      box(x+11,0,z-1,52,39,2,0x858d96);
      for(let i=0;i<4;i++) for(let j=0;j<7;j++)
        box(x+18+i*5,15-j*5,z-2.5,3.3,3.7,1,black);
      box(x+32,3,z-4,6,15,4,0x363e6b);
      for(const side of [-1,1]) disk(x+21,side*15,z-7,1.5,12,metal);
      box(x+21,0,z-13,3,31,3,metal);
    }
    if (crs518) {
      box(x+17,0,z-1,62,40,2,0x9198a1);
      for (let row=-3;row<=3;row++) for (let col=0;col<5;col++)
        b.add(ventHole,black,x+18+col*5+Math.abs(row%2)*2.5,row*4.33,z-2.3,4.6,4.6,0.6);
      for (const side of [-1,1]) disk(x+17,side*15,z-8,1.6,14,metal);
      box(x+17,0,z-15,3,31,3,metal);
    }
    if (router) {
      box(x+11,0,z-1,62,40,2,0x888f95);
      for (let i=0;i<6;i++) for (let j=0;j<7;j++) disk(x+14+i*4,15-j*5,z-2.5,1.6,1,black);
    }
    const y = device.socketY ?? 0;
    powerInlet(b,x,y,z,index);
    if (!olt) for (const side of [-1,1]) disk(x+side*18,0,z-3,2,3,metal);
    if (!olt && type!=='ccr2004') {
      for (const side of [-1,1]) box(x+side*15,2,z-11,1,28,1,metal);
      box(x,16,z-11,31,1,1,metal);
    }
  }
  if (type==='ccr2004' || crs518) return;
  labels(group,z-(olt?3.1:0.3),true,olt?'#eee':'#212732',text=>{
    device.sockets.forEach((x,i)=>text('PSU '+(i+1),-x,olt?13:17,olt?3.6:4,true));
    if (olt) text('UF-OLT',-24,0,7,true);
  });
}

function panel(b,type,device) {
  const {box,group} = b;
  const face = 0x282d35;
  ears(b,device.height,face);
  if (type==='brush') {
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
  if (type==='blank') return;
  if (type==='coupler') {
    for (let i=0;i<24;i++) {
      const x = (i-11.5)*17.8;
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
      for (let i=0;i<24;i++) text(i+1,(i-11.5)*17.8,15,4.4,true);
    });
    return;
  }
  // Three tiers of four cassettes, each with six duplex adapters.
  const apc = type==='fibreApc';
  const adapter = apc ? 0x108154 : 0x1754a9;
  const opening = apc ? 0x073322 : 0x092950;
  box(0,0,-device.depth/2-1,device.width,device.height,device.depth-2,face);
  for (let row=-1;row<=1;row++) for (let bay=0;bay<4;bay++) {
    const x = (bay-1.5)*108, y = row*13.8;
    box(x,y,1,106,13,2,0x141a23);
    box(x,y-5.8,5,106,1,10,0x495260);
    for (let pair=0;pair<6;pair++) {
      const centre = x+(pair-2.5)*16;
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
const bayX = i => i%2 ? 108 : -108;
const bayY = i => (1-Math.floor(i/2))*13.6;
const tagDepth = 38;

function ianos(b,device,modules) {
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
    const x=bayX(i), y=bayY(i), side=Math.sign(x);
    box(x,y,2,212,12.6,8,black);
    box(x,y-5.9,12,211,0.8,28,0x232833);
    const blue = 0x17448d, latch=x+side*104;
    box(latch,y,10,6,11,15,blue);
    for (const edge of [-1,1]) box(latch,y+edge*4,28,4.6,2.2,25,blue);
    box(latch,y,40,5,10,3.4,blue);
    for (let j=0;j<6;j++) box(latch,y-5.3,21+j*3,4,1,1.4,0x123975);
    for (let pair=0;pair<12;pair++) {
      const centre = x+(pair-5.5)*14.8+(pair<6?-9:9);
      add(duplex,0x21834a,centre,y,6,1,1,1);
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
export function moduleLabels(model,modules) {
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
  mesh.writeLabels = values=>{
    ctx.clearRect(0,0,440,44);
    values.forEach((label,i)=>{
      if (!label) return;
      const lines = label.length>8 ? [label.slice(0,8),label.slice(8)] : [label];
      ctx.font = 'bold '+(lines.length===1?4.6:3.7)+'px Arial';
      lines.forEach((line,j)=>ctx.fillText(line,220+bayX(i),22-bayY(i)+(j-(lines.length-1)/2)*4.4,19.5));
    });
    map.needsUpdate = true;
  };
  mesh.writeLabels(modules);
}

function powerUnit(b,device,ups) {
  const {box,disk,group} = b;
  const graphite = 0x28292c, bezel = 0x121317, z = -device.depth;
  ears(b,device.height,graphite,2);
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
      if (ups && x>116 && x<202) continue;
      box(x,y,16,7,1.8,4,0x404147);
      for (const side of [-1,1]) box(x+side*4.9,y+1.45,16,4.6,1.2,3.5,0x393b41,side*0.78);
    }
  }
  box(-163,0,18,77,18,3,bezel);
  labels(group,19.6,false,'#f0f2f4',text=>text('SALICRU',-163,0,11,true));
  if (ups) {
    const x=159;
    box(x,0,17,78,75,10,0x111115);
    box(x,7,22,57,34,2,0x615e60);
    box(x,7,23.2,54,31,1,0xd4dfff);
    disk(x-23,29,22.3,1.6,0.8,0x33e355);
    disk(x-10,29,22.3,1.6,0.8,0x265c32);
    for (let i=-2;i<=2;i++) box(x+i*13,-28,23,12,7,4,0x55555b);
    labels(group,24,false,'#33477c',text=>{
      text('STATUS',x,15,4,true);
      text('ONLINE',x,5,8,true);
    });
    labels(group,25.2,false,'#f1f3f7',text=>{
      text('SLC TWIN RT',x,-17,7,true);
      ['ESC','▲','▼','↵','⏻'].forEach((key,i)=>text(key,x+(i-2)*13,-28,3.6,true));
    },86);
    for (const centre of [-100,-26]) {
      disk(centre,0,z-1,32,2,black);
      for (let i=0;i<12;i++) {
        const a = i*Math.PI/6;
        box(centre+Math.cos(a)*18,Math.sin(a)*18,z-2.5,23,7,1,0x363940,a+0.45);
      }
      disk(centre,0,z-3.5,10,1,metal);
      for (let i=-5;i<=5;i++) box(centre,i*5,z-5,2*Math.sqrt(32*32-25*i*i),1.1,2,metal);
    }
    const [input] = device.sockets;
    box(input,0,z-2,35,27,4,black);
    box(input,0,z-4,29,20,2,0x282932);
    for (const side of [-1,0,1]) box(input+side*9,side===0?4:-3,z-7,5,1.5,5,metal);
    for (let i=0;i<8;i++) {
      const px=41+32*(i%4), py=i<4 ? 17 : -17;
      box(px,py,z-2,29,24,4,i<4?black:0xa02c34);
      box(px,py,z-4,22,15,2,0x35363c);
      for (const side of [-1,0,1]) box(px+side*7,py+(side===0?3:-2),z-5,2,6,1,black);
    }
    box(185,0,z-2,35,29,5,black);
    for (const side of [-1,0,1]) box(185+side*9,side===0?5:-3,z-5,6,2,1,0x49494d);
  } else {
    box(155,0,18,90,16,3,bezel);
    labels(group,19.6,false,'#e5e8ea',text=>text('TWIN RT3  ·  EBM',155,0,7,true));
    for (let i=0;i<36;i++) box(-191+7*i,0,z-0.5,3,47,1,black);
  }
  const link = ups ? -151 : device.sockets[0];
  box(link,0,z-3,30,28,6,black);
  for (const side of [-1,1]) {
    box(link+side*6,0,z-7,11,16,4,side<0 ? 0x983537 : 0x62656a);
    disk(link+side*6,0,z-9,3.2,1,black);
  }
  labels(group,z-4.5,true,'#e5e8ea',text=>text('BATTERY',-link,18,3.8,true));
}

// The ears extend forward of the mounting plane. Keep the chassis depth
// independent so rear clearance and power inspection use the same origin.
function rackStation(b,device) {
  const {box,disk,group}=b;
  const {width,depth,height}=device, z=-depth;
  const bezel=0x24282d, tray=0x34393e, steel=0x9ba5ae;
  box(0,0,z/2,width,height,depth,metal);
  box(0,0,-1,width,height,2,black);
  box(0,14,0.9,width,15,2,bezel);
  ears(b,height,bezel);
  for(const side of [-1,1]) {
    box(side*218,0,1,7,height,2,bezel);
    for(const y of [-16,16]) box(side*219,y,17,6,5,32,tray);
    box(side*219,0,32,6,36,6,tray);
    for(let i=0;i<14;i++) for(const y of [13,17])
      box(side*(88+i*7),y,2,6.3,3,0.6,black);
    for(let i=0;i<6;i++) disk(side*201,21.9,-20-i*85,2.4,0.4,steel);
  }
  const status=[[-32,'PWR'],[-21,'POWER'],[-2,'ALERT'],[21,'1'],[29,'2'],[37,'3'],[45,'4'],[56,'MUTE'],[67,'STATUS']];
  for(const [x] of status) {
    disk(x,16,2.2,x===-21?3.1:2.1,1,black);
    disk(x,16,2.9,x===-21?2.2:1.3,0.5,x===-32?0x43afff:x===67?0x66ce77:0x717a7e);
  }
  labels(group,2.1,false,'#e2e6eb',text=>{
    text('Synology',-72,14,5,true);
    text(device.model,-48,14,3.2);
    for(const [x,mark] of status) text(mark,x,10,2.1);
  });
  for(let i=0;i<4;i++) {
    const x=(i-1.5)*107;
    box(x,-7,1.4,105,25,3,tray);
    for(const y of [-10,-4]) box(x-34,y,3.2,19,3.8,1,black);
    box(x+11,-7,3.5,78,22,2,black);
    box(x+11,-7,5,75,19,2.5,bezel);
    box(x+46,-7,6,2,17,2,0x525b61);
    disk(x+1,-7,6.6,4.2,1.2,black);
    disk(x+1,-7,7.4,3.2,0.8,steel);
    box(x+1,-7,8,1.2,4,0.6,black);
    box(x+29,3,6.5,7,1,1,0x628b60);
  }
  // Facing the rear, both power supplies are on the left.
  for(const [i,x] of device.sockets.entries()) {
    box(x-23,0,z-1,83,42,2,0x828c95);
    powerInlet(b,x,0,z,i,true);
    disk(x+8,-17,z-3,1.6,1,0x6de390);
    for(const edge of [-1,1]) disk(x-42+edge*17,16,z-6,1.3,10,metal);
    box(x-42,16,z-11,36,2.6,2.6,metal);
  }
  for(const x of [152,67,11,-96]) {
    disk(x,0,z-2.5,18.7,1,black);
    for(let i=0;i<7;i++) {
      const a=2*Math.PI*i/7;
      box(x+12*Math.cos(a),12*Math.sin(a),z-3.3,11,6.5,0.8,0x515960,a+0.55);
    }
    disk(x,0,z-4,8,1,steel);
    for (const sign of [-1,1]) disk(x+16*sign,-16*sign,z-2.6,2.4,1.6,steel);
  }
  box(-42,-9,z-1,61,14,2,steel);
  for(let i=0;i<4;i++) {
    const x=-20-i*14.6;
    box(x,-9,z-2.5,13,10,1,black);
    box(x,-4,z-3,5,3,1,black);
    for(let j=0;j<8;j++) box(x-3.5+j,-12,z-3.2,0.6,2.3,0.5,0xd6b966);
  }
  box(-42,10,z-2,19,10,4,dark);
  for(const sign of [-1,1]) disk(-42+sign*13,10,z-3,2,5,steel);
  for(let i=0;i<9;i++) disk(-42+(i%5)*3-6+(i>4?1.5:0),i>4?8:12,z-4,0.65,1,metal);
  box(-167,11,z-1,87,18,2,steel);
  for(let i=0;i<13;i++) box(-193+i*4.5,9,z-2.3,2.8,12,0.8,dark);
  for (const x of [-143,-163,-192]) {
    box(x,-12,z-1,17,8,2,steel);
    box(x,-12,z-2.2,14,6,0.8,black);
    box(x,-11,z-3,12,1.5,0.8,x===-192?dark:0x246bc1);
  }
  disk(-125,-14,z-1,1.5,2,black);
  labels(group,z-2.2,true,'#1a232e',text=>{
    for(let i=0;i<4;i++) text('LAN '+(i+1),20+i*14.6,-18,2.5);
    text('USB',153,-5,3);
    text('eSATA',192,-5,3);
  });
}

export function equipment(type,{modules=fullChassis(),secondPsu}={}) {
  const device = deviceFor({type,secondPsu});
  const key = type==='ianos' ? type+modules.map(m=>m===null?'0':'1').join('') : type==='olt' && secondPsu ? 'olt-dual' : type;
  if (models.has(key)) return models.get(key);
  const b = builder();
  if (['blank','brush','fibre','fibreApc','coupler','ianos','ups','battery','rs822rp'].includes(type)) {
    if (type==='rs822rp') rackStation(b,device);
    else if (type==='ups' || type==='battery') powerUnit(b,device,type==='ups');
    else if (type==='ianos') ianos(b,device,modules);
    else panel(b,type,device);
    const model = b.finish();
    models.set(key,model);
    return model;
  }
  const color = type === 'olt' ? 0x383c42 : 0xd9dce0;
  b.box(0,0,-device.depth/2,device.width,device.height,device.depth,color);
  b.box(0,0,-1,device.width,device.height,2,type==='olt'?0x303236:0xe6e7e9);
  for (const side of [-1,1]) {
    b.box(side*(device.width/2+0.4),0,-device.depth/2,0.8,device.height-3,device.depth-4,color);
    for (const z of [-22, -device.depth+22]) b.box(side*204,device.height/2,z,4,1,4,metal);
    if (type==='ccr2004') {
      for (let row=-1;row<=1;row++) for (let i=0;i<28;i++)
        b.box(side*222,4*row,-57-i*5+Math.abs(row)*2.5,0.5,2.8,2.8,dark);
    } else if (type==='ccr2004Fibre') {
      for (const z of [-40,-105,-170]) b.box(side*95,22.2,z,190,0.6,12,color);
    } else if (type==='crs518') {
      for(const z of [-9,-79,-199]) b.box(side*222,15,z,0.6,3,3,0x7e858e);
    } else for (let i=0;i<24;i++) b.box(side*185,device.height/2+0.1,-28-i*4,22,0.3,1.9,dark);
  }
  front(b,type,device);
  rear(b,type,device);
  const model = b.finish();
  models.set(key,model);
  return model;
}

function railNumbers(units) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = units*128;
  const ctx = canvas.getContext('2d');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.scale(2,1);
  ctx.font = 'bold 20px Arial';
  ctx.fillStyle = 'white';
  for (let u=1; u<=units; u++) ctx.fillText(String(u),16,(units-u+0.5)*128);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false});
}

// Each pair meets at the centre of the frame. The top ears have a fixed
// projection from the posts, independent of the adjustable foot depth.
function commsPlates(group,steel,width,half,y,thickness) {
  const w = width/2;
  const plate = new THREE.Shape();
  plate.moveTo(-w,0);
  for (const [x,y] of [[-w,half-8],[8-w,half],[w-8,half],[w,half-8],[w,0]]) plate.lineTo(x,y);
  plate.closePath();
  for (const side of [-1,1]) {
    const hole = new THREE.Path();
    hole.absarc(side*(w-35),half-28,8,0,Math.PI*2,true);
    plate.holes.push(hole);
  }
  const geometry = new THREE.ExtrudeGeometry(plate,{depth:thickness,bevelEnabled:false});
  geometry.rotateX(-Math.PI/2);
  for (const end of [-1,1]) {
    const mesh = new THREE.Mesh(geometry,material(steel));
    mesh.position.y = y;
    if (end>0) mesh.rotation.y = Math.PI;
    group.add(mesh);
  }
}

export function frame(rack) {
  const {width,depth,units} = rack;
  const h = pitch*units;
  const {add,box,disk,finish,group} = builder();
  const numbers = railNumbers(units);
  const strip = new THREE.PlaneGeometry(11,h);
  const comms = isComms(rack);
  const steel = comms ? 0x242b35 : 0x333e4b;
  if (comms) {
    const earProjection=75, earThickness=4, footThickness=8;
    commsPlates(group,steel,width,depth/2,-2*pitch,footThickness);
    commsPlates(group,steel,width,postDepth/2+earProjection,h+pitch-earThickness,earThickness);
    // Allow for the plates within the fixed 2U base and 1U header.
    const header=pitch-earThickness;
    for (const [y,height] of [[footThickness/2-pitch,2*pitch-footThickness],[h+header/2,header]]) {
      box(0,y,0,commsWidth,height,postDepth,steel);
      for (const side of [-1,1]) for (const end of [-1,1]) {
        for (const sign of [-1,1])
          disk(side*233,y+sign*(height/2-9),end*(postDepth/2+1),5,2,0x65707a);
      }
    }
  }
  for (const side of [-1,1]) {
    const x = side*(width/2-12);
    // Each comms upright is a single channel with a flange on either face.
    if (comms) box(side*(commsWidth/2-2),h/2,0,4,h,postDepth-8,steel);
    for (const end of [-1,1]) {
      const z = end*mountingPlane(rack);
      if (!comms) {
        const postWidth = Math.min(22,width/2-238);
        box(side*(width/2-1-postWidth/2),h/2,z-end*13,postWidth,h,18,steel);
        box(side*249,h/2,z-end*14,4,h,20,steel);
        box(side*(width/2-2),h/2,z-end*11,2,h,22,0x485567);
      }
      const labels = new THREE.Mesh(strip,numbers);
      labels.position.set(side*245.5,h/2,z+end*0.9);
      if (end<0) labels.rotation.y = Math.PI;
      group.add(labels);
      for (let u=1;u<=units;u++) {
        add(railFace,comms?0x38414e:0x5b6979,side*237.5,position(u),z-end*2,1,1,1,side<0?Math.PI:0);
        box(side*245.5,u*pitch,z+end*0.6,9,1.1,0.5,0xf4f6fa);
      }
    }
    if (comms) continue;
    if (rack.endPlates) {
      for (const [y,height] of [[-pitch,2*pitch],[h+pitch/2,pitch]]) {
        box(0,y,side*(depth/2-12),width,height,24,steel);
        for (const edge of [-1,1]) for (const sign of [-1,1])
          disk(edge*232,y+sign*(height/2-9),side*(depth/2+1),5,2,0x65707a);
        box(x,y,0,24,height,depth-48,steel);
      }
      continue;
    }
    for (const y of [-12,h+12]) {
      box(x,y,0,24,24,depth,steel);
      box(0,y,side*(depth/2-12),width-48,24,24,steel);
      box(x,y+12,0,14,1,depth-45,0x475769);
    }
    for (const z of [-depth/2+30,depth/2-30]) box(x,-30,z,30,12,30,black);
  }
  return finish();
}

export function disposeFrame(group) {
  const labels = group.children.find(mesh=>mesh.material.map);
  labels.material.map.dispose();
  labels.material.dispose();
  const geometries = new Set();
  for (const mesh of group.children) {
    if (mesh.isInstancedMesh) mesh.dispose();
    else geometries.add(mesh.geometry);
  }
  for (const geometry of geometries) geometry.dispose();
}

// Reuse a perforated section across the full channel. The openings pass
// through the backplate so the room and cables can be seen from either side.
function managerPanel() {
  const panel=new THREE.Shape();
  panel.moveTo(-98,-65);
  panel.lineTo(98,-65);
  panel.lineTo(98,65);
  panel.lineTo(-98,65);
  panel.closePath();
  for (const x of [-48,48]) {
    const hole=new THREE.Path();
    hole.absarc(x,17,24,0,Math.PI,false);
    hole.absarc(x,-17,24,Math.PI,Math.PI*2,false);
    hole.closePath();
    panel.holes.push(hole);
  }
  return new THREE.ExtrudeGeometry(panel,{depth:3,curveSegments:8,bevelEnabled:false});
}
const perforated=managerPanel();

const sideFastener=cylinder.clone().rotateY(Math.PI/2);

export function cableManager({width,depth,height:h},mounts=[]) {
  const {add,box,disk,finish}=builder();
  const steel=0x242933, edge=0x343a44, front=depth/2, back=-front;
  // A folded side strip meets each adjacent post. Screw heads face into
  // the channel and stay within the manager's floor footprint.
  for (const {side,z,height} of mounts) {
    const edgeX=side*width/2;
    box(edgeX-side*4,height/2,z,8,height-32,18,steel);
    for (const fraction of [.08,.36,.64,.92]) {
      const y=height*fraction;
      add(sideFastener,black,edgeX-side*9,y,z,2,15,15);
      add(sideFastener,0x7e8790,edgeX-side*11,y,z,3,10,10);
      box(edgeX-side*12.6,y,z,0.6,6,1.5,black);
    }
  }
  const covered=width===120;
  if (covered) {
    box(0,h/2,back+2,width-4,h,4,steel);
    box(0,h/2,front-10,width-10,h-32,9,black);
    box(0,h/2,front-5,width-14,h-40,6,edge);
    box(-32,h/2,front-1.6,23,68,1,0x636873);
    box(-32,h/2,front-1,20,65,1,black);
    box(-37,h/2,front-0.5,4,57,1,0x49515b);
  } else {
    const count=Math.max(1,Math.round(h/(3*pitch))), step=h/count;
    for (let i=0;i<count;i++) {
      const y=step*(i+.5);
      add(perforated,steel,0,y,back,1,step/130,1);
      disk(0,y,back+4,3,2,0x68717a);
    }
  }
  for (const side of [-1,1]) {
    const x=side*(width/2-4);
    box(x,h/2,back+12,7,h,24,steel);
    for (let y=30;y<h-25;y+=pitch) {
      box(x,y,-7,6,13,depth-18,steel);
      box(x-side*5,y,front-19,16,26,6,edge);
      box(x-side*11,y,front-26,4,22,10,steel);
    }
    const y=side===1?h-8:8;
    box(0,y,0,width,16,depth,steel);
    for (const sign of [-1,1]) disk(sign*(width/2-11),y,front-1,3,2,0x66707c);
  }
  return finish();
}

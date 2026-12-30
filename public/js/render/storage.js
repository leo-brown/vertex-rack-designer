import {black,dark,metal,ears,powerInlet,labels} from './parts.js';

// The ears extend forward of the mounting plane. Keep the chassis depth
// independent so rear clearance and power inspection use the same origin.
export function storage(b,device) {
  const {trays,indicators:status,fans,networkPorts,expansionPorts}=device.geometry;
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
  for(const {x,button,color} of status) {
    disk(x,16,2.2,button?3.1:2.1,1,black);
    disk(x,16,2.9,button?2.2:1.3,0.5,color);
  }
  labels(group,2.1,false,'#e2e6eb',text=>{
    text(device.brand,-72,14,5,true);
    text(device.model,-48,14,3.2);
    for(const {x,label} of status) text(label,x,10,2.1);
  });
  for(let i=0;i<trays;i++) {
    const x=(i-(trays-1)/2)*107;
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
  for(const x of fans) {
    disk(x,0,z-2.5,18.7,1,black);
    for(let i=0;i<7;i++) {
      const a=2*Math.PI*i/7;
      box(x+12*Math.cos(a),12*Math.sin(a),z-3.3,11,6.5,0.8,0x515960,a+0.55);
    }
    disk(x,0,z-4,8,1,steel);
    for (const sign of [-1,1]) disk(x+16*sign,-16*sign,z-2.6,2.4,1.6,steel);
  }
  box(-42,-9,z-1,61,14,2,steel);
  for(const x of networkPorts) {
    box(x,-9,z-2.5,13,10,1,black);
    box(x,-4,z-3,5,3,1,black);
    for(let j=0;j<8;j++) box(x-3.5+j,-12,z-3.2,0.6,2.3,0.5,0xd6b966);
  }
  box(-42,10,z-2,19,10,4,dark);
  for(const sign of [-1,1]) disk(-42+sign*13,10,z-3,2,5,steel);
  for(let i=0;i<9;i++) disk(-42+(i%5)*3-6+(i>4?1.5:0),i>4?8:12,z-4,0.65,1,metal);
  box(-167,11,z-1,87,18,2,steel);
  for(let i=0;i<13;i++) box(-193+i*4.5,9,z-2.3,2.8,12,0.8,dark);
  for (const {x,type} of expansionPorts) {
    box(x,-12,z-1,17,8,2,steel);
    box(x,-12,z-2.2,14,6,0.8,black);
    box(x,-11,z-3,12,1.5,0.8,type==='USB'?0x246bc1:dark);
  }
  disk(-125,-14,z-1,1.5,2,black);
  labels(group,z-2.2,true,'#1a232e',text=>{
    for(const [i,x] of networkPorts.entries()) text('LAN '+(i+1),-x,-18,2.5);
    for (const args of device.geometry.rearLabels) text(...args);
  });
}

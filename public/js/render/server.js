import {black,dark,metal,ears,labels,powerInlet,ventHole} from './parts.js';

// The catalogue depth runs to the PSU handles. The port plane is inset
// from that envelope, while the removable bezel projects into the aisle.
export function server(b,device) {
  const {box,disk,add,group}=b;
  const {width,height,depth,geometry:g}=device;
  const front=g.frontProjection,rear=g.rearPanelInset-depth;
  const graphite=0x24292e,steel=0x818c94,blue=0x0082be;
  box(0,0,rear/2,width,height,-rear,metal);
  ears(b,height,graphite,device.units);
  box(0,0,(front-4)/2,width,height-1,front-4,graphite);
  const edge=width/2-12;
  for (const side of [-1,1]) {
    box(side*edge,0,front-2,23,height-2,4,black);
    box(side*(edge-13),0,front-2,2,height-4,3,steel);
    box(side*231,0,11,19,height-4,17,graphite);
    box(side*231,0,22,15,height-12,6,black);
    box(side*231,0,25.5,9,16,1,steel);
  }
  // Stagger the ventilation pattern across the bezel in one instanced batch.
  const columns=Math.floor((width-64)/10);
  for (let row=-4;row<=4;row++) {
    const count=columns-Math.abs(row%2);
    for (let i=0;i<count;i++) {
      const x=(i-(count-1)/2)*10;
      if (Math.abs(row)<=1 && Math.abs(x)<46) continue;
      add(ventHole,black,x,row*8.8,front-3.6,9.2,9.2,1,Math.PI/6);
    }
  }
  box(0,0,front-2,91,26,3,black);
  box(0,0,front-.7,88,23,1,graphite);
  box(0,-10,front-.1,80,.8,.2,blue);
  disk(-edge,30,front,4,1,blue);
  for (let i=0;i<5;i++) box(-edge,15-i*7,front,8,2,1,dark);
  disk(edge,29,front,6,1,steel);
  disk(edge,29,front+.6,4.8,.4,black);
  for (const y of [10,-1]) box(edge,y,front,13,6,1,dark);
  box(edge,-25,front,17,10,1,steel);
  box(edge,-25,front+.6,14,7,.5,black);
  labels(group,front+.9,false,'#e5ebef',text=>{
    text(device.brand.toUpperCase(),0,3,10,true);
    text(device.model,0,-5,4.2);
    text('i',-edge,30,6,true);
    text('USB',edge,-10,3);
  },height);

  for (const [i,x] of device.sockets.entries()) {
    box(x,0,rear-1,63,height-4,2,steel);
    powerInlet(b,x,device.socketY,rear,i);
    for (let j=-4;j<=4;j++) box(x+j*6,19,rear-2,3,24,1,black);
    for (const sign of [-1,1]) box(x+sign*24,5,rear-g.rearPanelInset/2,3,4,g.rearPanelInset,dark);
    box(x,5,-depth+2,51,4,4,dark);
    box(x+19,-16,rear-3,4,13,3,blue);
  }
  for (const x of [-98,0,98]) for (const y of [-2,16,34]) {
    box(x,y,rear-1,94,15,2,steel);
    for (let j=-7;j<=7;j++) box(x+j*5.5,y,rear-2,2.5,9,1,dark);
  }
  for (const {x,y} of g.rearEthernet) {
    box(x,y,rear-1,17,14,2,steel);
    box(x,y,rear-2,14,11,1,black);
    for (let j=0;j<8;j++) box(x+j-3.5,y-3,rear-2.6,.55,3,.3,0xc9a243);
  }
  labels(group,rear-3,true,'#15181a',text=>{
    for (const {x,y,label} of g.rearEthernet) text(label,-x,y-10,3,true);
  },height);
}

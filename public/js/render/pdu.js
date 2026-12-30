import * as T from '../../vendor/three.module.js';
import {black,metal,dark,material,ears,labels} from './parts.js';

// Sideways C13 outlets share a keyed profile with two clipped corners.
const outline=new T.Shape();
outline.moveTo(-9,-11);
for (const [x,y] of [[5,-11],[9,-7],[9,7],[5,11],[-9,11]]) outline.lineTo(x,y);
outline.closePath();
const keyed=new T.ExtrudeGeometry(outline,{depth:1,bevelEnabled:false});

// Recess the insulating insert behind the black rim of each socket.
function c13({box,add},x) {
  box(x,0,1,23.8,31,2,0x898e93);
  add(keyed,black,x,0,2,1.12,1.12,2.5);
  add(keyed,0xd3d2ca,x,0,4.5,.87,.86,.35);
  for (const dy of [-6,0,6]) box(x+(dy? -2.5:3),dy,4.9,4.8,1.8,.2,black);
}

// The feed and the eight outlets share a rim. Recess the input pins
// inside the shroud, both on a fixed inlet and on the loose plug.
function rectangular({box},x,input=false,z=0,sign=1) {
  box(x,0,z+sign,35,27,2,0x505660);
  box(x,0,z+sign*2.9,31,23,2,black);
  if (input) {
    for (const side of [-1,1]) {
      box(x+side*14,0,z+sign*4,2,22,2,dark);
      box(x,side*10,z+sign*4,28,2,2,dark);
    }
    for (const dx of [-7,0,7]) box(x+dx,dx?3.5:-3.5,z+sign*4.4,6,1.6,1.2,metal);
  } else {
    box(x,0,z+sign*4,26,18,.6,0x61666b);
    for (const dx of [-7,0,7]) box(x+dx,dx?3.5:-3.5,z+sign*4.4,6,2.2,.2,0x07090b);
  }
}

// The bend is illustrative. The end face and the clearance calculation
// share the same projection from the back of the case.
function captiveLead(b,device,connected) {
  const {exitX,projection,relief}=device.geometry.lead;
  const [x]=device.sockets, rear=-device.depth, end=rear-projection;
  const {box,disk,group}=b;
  disk(exitX,0,rear-3,10,6,black);
  disk(exitX,0,rear-relief/2,7,relief,dark);
  if (connected) return; // The route owns the jacket and plug from here on.
  const plan=new T.CubicBezierCurve3(
    new T.Vector3(exitX,0,rear-12),new T.Vector3(exitX,0,rear-80),
    new T.Vector3(x,0,end+110),new T.Vector3(x,0,end+50));
  // Keep this short captive tail inside its own U and tangent to both boots.
  const path=new T.CatmullRomCurve3(plan.getPoints(32).map((p,i)=>{
    p.y=-12*Math.sin(Math.PI*i/32)**2;
    return p;
  }));
  const cable=new T.Mesh(new T.TubeGeometry(path,40,4.5,12,false),material(0x191b20));
  cable.name='Captive lead';
  group.add(cable);
  disk(x,0,end+44,6,18,black);
  for (let i=0;i<4;i++) disk(x,0,end+39+4*i,8-i*.45,2,dark);
  box(x,0,end+21,36,28,33,black);
  for (const side of [-1,1]) for (let i=0;i<5;i++)
    box(x+side*18,0,end+12+4*i,1,19,2,dark);
  rectangular(b,x,true,end+5,-1);
}

// A red rocker, status window and separate nameplate precede the first bank.
function rocker({box,group},x) {
  box(x-42,0,1,42,36,2,black);
  box(x,0,1,36,36,2,metal);
  box(x,0,2.5,28,29,2,0x58292d);
  box(x,0,4,24,25,3,0xbc1e22);
  box(x,5,5.6,20,11,.5,0xf23d29);
  labels(group,6,false,'#fff4dc',text=>{
    text('I',x,5,6,true);
    text('O',x,-6,5,true);
  });
}

// Keep the separately inspected supply connector out of the outlet count.
export function pdu(b,device,{connected=false}={}) {
  const {width,height,depth,geometry}=device;
  const {finish,switchX,outlets,lead}=geometry;
  const {box,group}=b;
  box(0,0,-depth/2,width,height,depth,finish);
  ears(b,height,finish,device.units);
  for (const side of [-1,1]) {
    box(0,side*(height/2-1),.7,width,2,1.4,finish);
    box(0,side*(height/2-3),.2,width,.6,.5,dark);
    box(0,side*(height/2-.5),-depth+2,width,1,3,dark);
  }
  if (switchX!==undefined) rocker(b,switchX);
  if (lead) captiveLead(b,device,connected);
  else rectangular(b,device.sockets[0],true);
  for (const x of outlets.x) {
    if (outlets.kind==='C13') c13(b,x);
    else rectangular(b,x);
  }
  labels(group,2.2,false,'#eff3f6',text=>{
    if (switchX!==undefined) {
      text('PDU',switchX-42,5,7,true);
      text(outlets.x.length+' × '+outlets.kind,switchX-42,-6,4,true);
    }
    if (!lead) text('16 A',device.sockets[0],16,3.3,true);
    const ink=new T.Color(finish).getHSL({}).l>.35?'#20252a':'#edf0f3';
    outlets.x.forEach((x,i)=>text(String(i+1),x,16.8,3.2,true,ink));
  });
}

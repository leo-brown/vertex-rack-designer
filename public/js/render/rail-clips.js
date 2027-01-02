import * as T from '../../vendor/three.module.js';
import {clip,sides,clipDirection} from '../core/rail-clips.js';
import {frameSpec} from '../core/catalog.js';
import {mountingPlane,position} from '../core/mounting.js';
import {builder,black} from './parts.js';

// Draw the split return in plan. An overlapping pair of rounded fingers
// admits a cable from the corner without closing the hollow centre.
function moulding() {
  const a=clip.offset-clip.width/2,b=a+clip.width,d=clip.depth;
  const ring=new T.Shape();
  ring.moveTo(a,5).lineTo(a,d-8).quadraticCurveTo(a,d,a+8,d)
    .lineTo(b-8,d).quadraticCurveTo(b,d,b,d-8).lineTo(b,d-12)
    .bezierCurveTo(b,d-18,b-8,d-19,b-9,d-14)
    .quadraticCurveTo(b-9,d-11,b-6,d-12)
    .quadraticCurveTo(b-3,d-15,b-3,d-10)
    .quadraticCurveTo(b-3,d-3,b-9,d-3).lineTo(a+9,d-3)
    .quadraticCurveTo(a+3,d-3,a+3,d-9).lineTo(a+3,5).closePath();
  const gate=new T.Shape();
  gate.moveTo(b,5).lineTo(b,d-29)
    .quadraticCurveTo(b,d-24,b-5,d-21).lineTo(b-10,d-18)
    .quadraticCurveTo(b-15,d-16,b-13,d-22)
    .lineTo(b-6,d-26).quadraticCurveTo(b-3,d-28,b-3,d-33)
    .lineTo(b-3,5).closePath();
  const extrude=(shape,depth)=>new T.ExtrudeGeometry(shape,{
    depth,bevelThickness:.45,bevelSize:.42,bevelSegments:2,curveSegments:6
  });
  const arms=extrude([ring,gate],clip.band).translate(0,0,-clip.band/2).rotateX(-Math.PI/2);
  const plate=new T.Shape();
  plate.moveTo(-8,-21).lineTo(b-8,-21).lineTo(b,-13).lineTo(b,13)
    .lineTo(b-8,21).lineTo(-8,21).closePath();
  for (const y of [-frameSpec.fixingY,frameSpec.fixingY]) {
    const slot=new T.Path();
    slot.absarc(-2,y,3.3,Math.PI/2,Math.PI*1.5).absarc(2,y,3.3,-Math.PI/2,Math.PI/2);
    slot.closePath();
    plate.holes.push(slot);
  }
  return {arms,base:extrude(plate,4).translate(0,0,-5.5)};
}

let shapes;
export function rearClips(rack) {
  const {add,disk,box,finish}=builder();
  const z=-mountingPlane(rack),plastic=0x292d38;
  shapes??=moulding();
  for (const [rail,units] of Object.entries(rack.rearClips)) {
    const sign=sides[rail]*clipDirection(rack),x=sides[rail]*frameSpec.fixingX,angle=sign<0?Math.PI:0;
    for (const u of units) {
      const y=position(u);
      for (const shape of [shapes.base,shapes.arms]) add(shape,plastic,x,y,z,1,1,1,angle);
      box(x+sign*clip.offset,y,z-6,clip.width,15,3,plastic);
      for (const dy of [-frameSpec.fixingY,frameSpec.fixingY]) {
        disk(x,y+dy,z-7,4.8,2.5,0x78818c);
        for (const tilt of [-1,1]) box(x,y+dy,z-8.35,6,1,.3,black,tilt*Math.PI/4);
      }
    }
  }
  const group=finish();
  group.name='Rear cable clips';
  return group;
}

// Geometry and materials are shared. Release only the per-rack instances.
export const disposeClips=group=>group.children.forEach(mesh=>mesh.dispose());

import {frameSpec} from './catalog.js';

export const profile=frameSpec.runway;
export const radius=r=>r.width/2+profile.bend;
export const outletRadius=profile.waterfall+profile.height+8;

// Centre lines use the same wall-relative millimetres as the floor plan.
// Side drops are measured from the far wall and mirrored on the two arms.
export function newRunway(room,boxes) {
  const width=profile.width;
  const margin=Math.max(width/2+50,Math.round(Math.min(room.width,room.depth)*0.12));
  const tallest=Math.max(0,...boxes.map(b=>b.height));
  return {
    left:margin,right:room.width-margin,back:margin,end:room.depth-margin,
    width,base:Math.max(tallest+profile.bracketHeight,room.height-350),
    centre:null,crossDrops:[],sideDrops:[]
  };
}

export function readRunway(input) {
  if (!input || !Array.isArray(input.crossDrops) || !Array.isArray(input.sideDrops))
    throw Error('Invalid fibre runway.');
  const {left,right,back,end,width,base,centre,crossDrops,sideDrops}=input;
  return {left,right,back,end,width,base,centre,crossDrops:[...crossDrops],sideDrops:[...sideDrops]};
}

// Straight runs stop at tangents. Leave room for the two downward bends
// when a distribution frame inlet interrupts the main channel.
export function straights(r) {
  const {left,right,back,end,centre,crossDrops,sideDrops}=r;
  const curve=radius(r);
  const spans=centre===null ? [[left+curve,right-curve]] :
    [[left+curve,centre-outletRadius],[centre+outletRadius,right-curve]];
  return [
    ...spans.map(([start,stop])=>({start,stop,x:null,z:back,sign:1,drops:crossDrops.filter(x=>x>=start && x<=stop)})),
    ...[left,right].map(x=>({start:back+curve,stop:end,x,z:null,sign:x===left?1:-1,drops:sideDrops}))
  ];
}

export function checkRunway(room,boxes) {
  if (room.runway===undefined) return;
  const r=readRunway(room.runway);
  const {left,right,back,end,width,base,centre,crossDrops,sideDrops}=r;
  const {height,dropRise,dropWidth,bracketHeight,waterfall}=profile;
  if (![left,right,back,end,width,base].every(Number.isInteger) || width<120 || width>600)
    throw Error('Use whole millimetres and a channel width of 120–600 mm.');
  if (left<width/2+40 || right>room.width-width/2-40 || back<width/2+40 || end>room.depth || back+width/2+profile.dropReach+dropRise>room.depth)
    throw Error('Keep the runway and suspension brackets inside the room.');
  if (base<=waterfall || base+height+dropRise+profile.wall>room.height)
    throw Error('Leave room for the tray and curved exits below the ceiling.');
  if (centre!==null && !Number.isInteger(centre)) throw Error('Enter a whole number for the paired drop.');
  const runs=straights(r);
  if (runs.some(s=>s.stop-s.start<150))
    throw Error('Leave at least 150 mm of straight channel between bends.');
  for (const [drops,cross] of [[crossDrops,true],[sideDrops,false]]) {
    const allowed=runs.filter(s=>(s.x===null)===cross);
    const margin=dropWidth/2+10;
    if (drops.length>Math.max(room.width,room.depth)/dropWidth || drops.some(d=>!Number.isInteger(d) ||
        !allowed.some(s=>d>=s.start+margin && d<=s.stop-margin)))
      throw Error('Place each exit on straight channel, at least '+margin+' mm from bends and ends.');
    const sorted=[...drops].sort((a,b)=>a-b);
    if (sorted.some((v,i)=>i && v-sorted[i-1]<2*margin))
      throw Error('Space exits at least '+(2*margin)+' mm apart.');
  }
  // Only the overhead corridor constrains rack height. Nothing is added
  // to floor occupancy, so racks remain movable beneath the runway.
  const half=width/2+40;
  for (const b of boxes) {
    const hits=(x,z,w,d)=>b.x<x+w && b.x+b.width>x && b.z<z+d && b.z+b.depth>z;
    const under=hits(left-half,back-half,right-left+2*half,2*half) ||
      [left,right].some(x=>hits(x-half,back,2*half,end-back));
    const inlet=centre!==null && hits(centre-outletRadius,back-half,2*outletRadius,2*half);
    if (under && b.height>base-(inlet?waterfall:bracketHeight))
      throw Error('Raise the fibre runway to clear '+b.name+'.');
  }
}

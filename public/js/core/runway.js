import {frameSpec} from './catalog.js';

export const profile=frameSpec.runway;
// Offset the inner bend by half the tray width to obtain the centreline radius.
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
    width,base:Math.max(Math.ceil(tallest+profile.jointHeight),room.height-350),supports:false,
    centre:null,crossDrops:[],sideDrops:[]
  };
}

// Copy the saved drop lists and hide struts on older layouts by default.
export function readRunway(input) {
  if (!input || !Array.isArray(input.crossDrops) || !Array.isArray(input.sideDrops))
    throw Error('Invalid fibre runway.');
  const {left,right,back,end,width,base,centre,crossDrops,sideDrops,supports=false}=input;
  if (typeof supports!=='boolean') throw Error('Invalid runway support setting.');
  return {left,right,back,end,width,base,centre,supports,crossDrops:[...crossDrops],sideDrops:[...sideDrops]};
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

// Shift hangers along a straight to avoid obstructing the curved exits.
export function supportPositions({start,stop,drops}) {
  const count=Math.max(1,Math.ceil((stop-start)/profile.supportPitch));
  const positions=[];
  for (let i=0;i<count;i++) {
    const mid=start+(i+.5)*(stop-start)/count;
    const position=[0,-1,1,-2,2].map(n=>mid+n*profile.supportStep).find(x=>
      x>start+25 && x<stop-25 && drops.every(d=>Math.abs(x-d)>profile.dropWidth/2+24));
    if (position!==undefined) positions.push(position);
  }
  return positions;
}

// Leave enough straight channel to seat each exit without straddling a joint.
function checkDrops(drops,runs) {
  const margin=profile.dropWidth/2+10;
  if (drops.some(d=>!Number.isInteger(d) || !runs.some(s=>d>=s.start+margin && d<=s.stop-margin)))
    throw Error('Place each exit on straight channel, at least '+margin+' mm from bends and ends.');
  const sorted=[...drops].sort((a,b)=>a-b);
  if (sorted.some((v,i)=>i && v-sorted[i-1]<2*margin))
    throw Error('Space exits at least '+(2*margin)+' mm apart.');
}

// Only the overhead corridor constrains rack height. Floor space remains
// available beneath the channel, including when the struts are disabled.
function checkClearance({left,right,back,end,base,centre},boxes,half,below) {
  for (const b of boxes) {
    // Test whether the current footprint extends beneath this part of the runway.
    const hits=(x,z,w,d)=>b.x<x+w && b.x+b.width>x && b.z<z+d && b.z+b.depth>z;
    const under=hits(left-half,back-half,right-left+2*half,2*half) ||
      [left,right].some(x=>hits(x-half,back,2*half,end-back));
    const inlet=centre!==null && hits(centre-outletRadius,back-half,2*outletRadius,2*half);
    if (under && b.height>base-(inlet?profile.waterfall:below))
      throw Error('Raise the fibre runway to clear '+b.name+'.');
  }
}

// Validate the installed envelope independently of the Show checkbox.
export function checkRunway(room,boxes) {
  if (room.runway===undefined) return;
  const r=readRunway(room.runway);
  const {left,right,back,end,width,base,centre,crossDrops,sideDrops,supports}=r;
  const half=width/2+(supports?profile.bracketOverhang:profile.jointOverhang);
  const below=supports?profile.bracketHeight:profile.jointHeight;
  if (![left,right,back,end,width,base].every(Number.isInteger) || width<120 || width>600)
    throw Error('Use whole millimetres and a channel width of 120–600 mm.');
  if (left<half || right>room.width-half || back<half || end>room.depth ||
      (crossDrops.length && back+width/2+profile.dropReach+profile.dropRise>room.depth))
    throw Error('Keep the runway and its fittings inside the room.');
  const rise=(crossDrops.length || sideDrops.length) ? profile.dropRise+profile.wall : 1;
  if (base<=(centre===null?below:profile.waterfall) || base+profile.height+rise>room.height)
    throw Error('Leave room for the tray and curved exits below the ceiling.');
  if (centre!==null && !Number.isInteger(centre)) throw Error('Enter a whole number for the paired drop.');
  const runs=straights(r);
  if (runs.some(s=>s.stop-s.start<150))
    throw Error('Leave at least 150 mm of straight channel between bends.');
  checkDrops(crossDrops,runs.filter(s=>s.x===null));
  checkDrops(sideDrops,runs.filter(s=>s.z===null));
  checkClearance(r,boxes,half,below);
}

// Keep the path inside the flared tongue as its roof drops towards the tray.
export const spoutDimensions=half=>({reach:Math.min(86,half*.72),fall:profile.dropRise*.66});

// Allocate parallel tracks on overlapping intervals of the unrolled U.
// At a common exit the two directions mirror each other, so reserve the
// actual hole in the waterfall as well as the space in the channel.
export function runwayTracks(runway,spacing) {
  const lanes=[],mouths=new Set();
  const clear=profile.dropWidth-2*profile.wall-8;
  const columns=Math.max(1,2*Math.floor((clear-spacing)/(2*spacing))+1);
  const spread=Math.min(1.6,(runway.width-2*profile.wall-12)/clear);
  const pitch=Math.max(9,spacing);
  const centred=i=>Math.ceil(i/2)*(i%2?1:-1);
  const rows=1+2*Math.max(0,Math.floor((profile.dropRise/2-profile.wall-spacing/2)/pitch));
  const slots=Array.from({length:rows*columns},(_,i)=>({
    i,lift:centred(Math.floor(i/columns))*pitch,width:centred(i%columns)*spacing
  }));
  // Where slack is tight prefer the shorter inside radius and lower drops.
  const shortest=slots.slice(1).sort((a,b)=>(b.width-a.width)*2+a.lift-b.lift);
  // Keep an unoccupied centre line as the default for a single cable.
  shortest.unshift(slots[0]);
  return (a,b,spare)=>{
    const from=Math.min(a,b),to=Math.max(a,b);
    for (const {i,lift,width} of spare<220?shortest:slots) {
      const entry=[from,width,lift].join('/'),exit=[to,-width,lift].join('/');
      if (mouths.has(entry) || mouths.has(exit)) continue;
      const spans=lanes[i]??=[];
      if (spans.some(([x,y])=>from<=y && to>=x)) continue;
      spans.push([from,to]);
      mouths.add(entry);
      mouths.add(exit);
      return {side:width*spread,lift,width};
    }
    return null;
  };
}

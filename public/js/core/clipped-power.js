import {clip,clipDirection,clipLane,smoothRun,rearTail} from './rail-clips.js';
import {devices,deviceFor} from './catalog.js';
import {address,itemAt,isBrush,brushOpening,chassis,pitch,span,mountZ,facing,position} from './mounting.js';

// The opening directly above a bank serves all contiguous inward-facing
// strips. Stop at a gap, a reversed strip or any unrelated equipment.
function bankOpening(source,diameter) {
  const {frame,item}=source;
  let u=item.u+span(item.type);
  while (u<=frame.rack.units) {
    const next=itemAt(frame.rack,address(u,'rear'));
    if (isBrush(next) && facing(next)<0) return brushOpening(frame,next,diameter/2+1);
    if (!next || facing(next)<0 || devices[next.type].geometry.kind!=='pdu') break;
    u+=span(next.type);
  }
}

// With clips on both rails keep dual feeds apart even when both PSU
// sockets are on the same half of the chassis. Single feeds stay near the inlet.
function feedSide(load,x) {
  const clips=load.frame.rack.rearClips;
  if (clips?.left?.length && clips.right?.length && deviceFor(load.item).sockets.length===2)
    return load.end.port===1?-1:1;
  return Math.sign(x)||1;
}

// A deep chassis between inboard clips interrupts the vertical run.
// Sweep behind the whole obstruction, then rejoin the same lane before
// the next clip. Adjacent devices in one gap share the same detour.
function railBypasses(rack,lane,gap) {
  const stops=lane.through;
  const path=[];
  for (let i=1;i<stops.length;i++) {
    const lower=stops[i-1],upper=stops[i];
    let bottom=upper,top=lower,rear=lane.z;
    for (const item of rack.items) {
      if (item.u<=lower || item.u>=upper) continue;
      const body=chassis(rack,item);
      if (body.min>=lane.z+gap || body.max<=lane.z-gap) continue;
      bottom=Math.min(bottom,body.u-1);
      top=Math.max(top,body.top-1);
      rear=Math.min(rear,body.min-gap);
    }
    if (bottom>=top) continue;
    const from=(lower+bottom)*pitch/2+14,to=(top+upper-1)*pitch/2;
    const behind=rear-60;
    path.push([lane.x,from,lane.z],[lane.x,from,behind],
      [lane.x,to,behind],[lane.x,to,lane.z]);
  }
  return path;
}

// Inboard clips sit between the rear of the strip bank and the first
// projecting chassis. Run behind the deepest unit, then turn into the PSU.
function guidedReturn(source,load,brush,boot,lane,gap,feedX) {
  const {frame}=source;
  const {rack}=frame;
  // Imported clip lists can be in any order. Sort the route's own copy.
  lane.through.sort((a,b)=>a-b);
  const first=lane.through[0],last=lane.through.at(-1);
  const bank=rack.items.filter(i=>i.side==='rear' && i.u>brush.u && i.u<first);
  const top=Math.max(...bank.map(i=>(i.u+span(i.type)-1)*pitch),brush.u*pitch);
  const entry=(top+(first-1)*pitch)/2;
  const overhead=rack.items.filter(i=>i.u>last && (i.u-1)*pitch<boot[1] && chassis(rack,i).min<lane.z+gap);
  const limit=Math.min(boot[1],...overhead.map(i=>(i.u-1)*pitch));
  // Offset successive layers through both turns, preserving their order.
  const depth=brush.z-lane.z;
  // Keep the first track straight. Further tracks on the outer row
  // must cross the packed inner lanes on the outside of both bends.
  const outerLayer=bank.length && depth>clip.depth/2+gap && lane.slot>0;
  const exit=(last*pitch+limit)/2+(outerLayer?-28:depth-45);
  const clearance=Math.min(brush.z-45,...bank.map(i=>mountZ(rack,i)-devices[i.type].depth-24));
  const outlets=devices[source.item.type].geometry.outlets.x;
  const index=lane.side<0?source.end.port-1:outlets.length-source.end.port;
  const back=clearance-index*gap;
  // A single-inlet stack fans out in port order. Reversed pairs need
  // the longer cross-rack reach behind the other inlet.
  const sockets=deviceFor(load.item).sockets;
  const single=sockets.length===1;
  const reversed=sockets.length===2 && sockets[0]>sockets[1] && sockets[1]>0;
  const lastSlot=lane.columns-1;
  const stagger=single?Math.max(0,lastSlot-lane.slot)*gap*1.1:
    reversed?(lane.side<0?68:48):lane.side>0?50:0;
  const setback=single?boot[2]-chassis(rack,load.item).min-20:-25;
  const rear=Math.min(boot[2]-20,...overhead.map(i=>chassis(rack,i).min+setback))-depth-stagger;

  // Approach the outermost layer around the back of a full strip bank.
  // Separate the two feeds after passing completely through the brush.
  const entryPoints=[];
  if (outerLayer) {
    const edge=lane.side*150,level=brush.y+lane.side*gap*1.2;
    const around=Math.min(brush.z-45-outlets.length*gap,clearance-gap);
    entryPoints.push([feedX,level,around],[edge,level,around],[edge,entry,around],
      [edge,entry,lane.z-30],[lane.x,entry+23,lane.z-30],[lane.x,entry+40,lane.z]);
  } else {
    entryPoints.push([lane.x,brush.y,back],[lane.x,entry,back],[lane.x,entry,lane.z]);
  }
  const crossing=[feedX,brush.y,outerLayer?clearance:back];
  return [crossing,...entryPoints,...railBypasses(rack,lane,gap),
    [lane.x,exit,lane.z],[lane.x,exit,rear],[lane.x,boot[1],rear],[boot[0],boot[1],rear],boot];
}

// Approach the outboard clips from behind. Each successive slot needs a
// deeper cross-rack sweep to clear the leads already rising up the post.
// Return to the allocated depth before the first clip, even in a short gap.
function outboardReturn(x,level,lane) {
  const depth=lane.z-lane.slot*lane.clearance;
  const first=position(Math.min(...lane.through));
  const rise=level+Math.min(34,(first-level)/2);
  return [[x,level,depth],[lane.x,level,depth],[lane.x,rise,depth],[lane.x,rise,lane.z]];
}

// Enter perpendicular to the bristles. Stagger the stacked rows at the
// opening so plugs sharing an outlet number keep independent jackets.
function throughStrip(source,load,feed,boot,brush,diameter) {
  const {frame}=source;
  const [sx,sy,sz] = feed;
  const side=feedSide(load,boot[0]);
  const lane=clipLane(frame,side,brush.y,boot[1],'power',diameter);
  const row=brush.u-source.item.u-1,gap=diameter+2;
  const x=Math.max(-brush.limit,Math.min(brush.limit,sx+row*gap));
  // Keep the two fans on different levels inside the shared opening.
  const y=brush.y+side*Math.min(6,gap/2);
  const front=sz+36+row*gap;
  const path=[feed,[sx,sy,front],[x,y,front]];
  const via='U'+brush.u+' passthrough';
  if (lane && clipDirection(frame.rack)<0) {
    path.push(...guidedReturn(source,load,{...brush,y},boot,lane,gap,x));
  } else if (lane) {
    // Spread rows over the usable centre of the 1U opening.
    const level=brush.y+(lane.row-(lane.rows-1)/2)*Math.min(gap,20/Math.max(1,lane.rows-1));
    path.push(...outboardReturn(x,level,lane),
      ...rearTail(boot,lane,(load.end.port-1)*gap).reverse());
  } else {
    const rear=Math.min(boot[2]-45,brush.z-80);
    path.push([x,brush.y,rear],[boot[0],boot[1],rear],boot);
  }
  return {points:smoothRun(path).map(frame.world),via:via+(lane?' · rear clips · '+lane.rail:''),passthrough:true};
}

// Leave a forward-facing distribution strip on the inside, cross above
// the strip bank between the uprights and turn up outside the rear post.
export function clippedPower(source,load,diameter) {
  const {frame}=source;
  const feed=frame.local(source.boot),boot=frame.local(load.boot);
  const brush=bankOpening(source,diameter);
  if (brush) return throughStrip(source,load,feed,boot,brush,diameter);
  if (!frame.rack.rearClips) return;
  const [sx,sy,sz]=feed;
  let top=0;
  for (const item of frame.rack.items) {
    if (item.side==='rear' && item.u>=source.item.u && item.u<load.item.u)
      top=Math.max(top,(item.u+span(item.type)-1)*pitch);
  }
  if (!top || boot[1]<=top+100) return;
  const rise=top+42;
  const lane=clipLane(frame,Math.sign(boot[0])||1,rise,boot[1],'power',diameter);
  if (!lane) return;
  const {side}=lane;
  // Successive rows can have the same x. Offset their turns as well
  // as their vertical runs so stacked cables stay distinct at the rail.
  const offset=(lane.slot-(lane.columns-1)/2)*lane.clearance;
  const turn=side*(195-lane.row*lane.clearance);
  const y=rise+offset;
  const inner=sz+52+offset+lane.row*lane.clearance;
  const cross=clipDirection(frame.rack)>0?outboardReturn(turn,y,lane):
    [[turn,y,lane.z],[lane.x,y,lane.z]];
  const path=smoothRun([feed,[sx,sy,inner],[sx,y,inner],[turn,y,inner],
    ...cross,...rearTail(boot,lane,(load.end.port-1)*16).reverse()]);
  return {points:path.map(frame.world),via:'Rear clips · '+lane.rail};
}

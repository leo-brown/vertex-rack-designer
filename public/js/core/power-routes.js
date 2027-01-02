import {clip,clipDirection,clipLane,smoothRun,rearTail} from './rail-clips.js';
import {devices,deviceFor} from './catalog.js';
import {address,itemAt,isBrush,brushOpening,chassis,pitch,span,mountZ,facing,position} from './mounting.js';
import {aroundSide,climb,curve,distance,hangingSpan,offset,overheadHeight,pathLength,supportPoint} from './cable-path.js';

// Deduct the two rigid boots once. Only unsupported jacket can use slack.
export function powerRoute(a,b,spec,room) {
  const budget=spec.length-a.bootLength-b.bootLength;
  const radius=spec.diameter/2;
  if (a.down) return {points:bottomFeed(a,b,room,radius),via:'Rear rise · '+a.label};
  if (room && spec.powerRoute==='between') return betweenRacks(a,b,room,budget,radius);
  if (room && spec.powerRoute==='underfloor' && !(a.floorTrack && b.floorTrack))
    return {error:'Enable a floor opening on both rack placements or choose another route.'};
  if (room && a.floorTrack && b.floorTrack)
    return {points:underfloor(a,b),via:'Underfloor'};
  if (room) return {points:overheadPower(a,b,room,budget,radius),via:'direct overhead'};
  if (a.end.bank==='C13' && a.sign>0 && b.sign<0 && a.item.side==='rear') {
    const guided=clippedPower(a,b,spec.diameter);
    if (guided) return guided;
  }
  const via=a.sign!==b.sign?'rack side':a.sign<0?'rear of rack':'front of rack';
  return {points:powerPatch(a,b,budget,radius+4),via};
}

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
  const stops=lane.through.slice().sort((a,b)=>a-b);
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
  const first=Math.min(...lane.through),last=Math.max(...lane.through);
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
  const lastSlot=Math.floor((clip.width-12)/gap)-1;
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
    path.push([x,brush.y,lane.z],[lane.x,brush.y,lane.z],
      ...rearTail(boot,lane,(load.end.port-1)*gap).reverse());
  } else {
    const rear=Math.min(boot[2]-45,brush.z-80);
    path.push([x,brush.y,rear],[boot[0],boot[1],rear],boot);
  }
  return {points:smoothRun(path).map(frame.world),via:via+(lane?' · rear clips · '+lane.rail:''),passthrough:true};
}

// Leave a forward-facing distribution strip on the inside, cross above
// the strip bank between the uprights and turn up outside the rear post.
function clippedPower(source,load,diameter) {
  const {frame}=source;
  const feed=frame.local(source.boot),boot=frame.local(load.boot);
  const brush=bankOpening(source,diameter);
  if (brush) return throughStrip(source,load,feed,boot,brush,diameter);
  if (!frame.rack.rearClips) return;
  const [sx,sy,sz]=feed;
  const top=Math.max(...frame.rack.items.filter(item=>item.side==='rear' &&
    item.u>=source.item.u && item.u<load.item.u).map(i=>(i.u+span(i.type)-1)*pitch));
  if (!Number.isFinite(top) || boot[1]<=top+100) return;
  const rise=top+42;
  const lane=clipLane(frame,Math.sign(boot[0])||1,rise,boot[1],'power',diameter);
  if (!lane) return;
  const {side,x,z}=lane;
  const turn=side*195;
  const y=rise+(Math.abs(x)-270)*.8;
  const inner=sz+52+(Math.abs(x)-270)*.6;
  const path=smoothRun([feed,[sx,sy,inner],[sx,y,inner],[turn,y,inner],
    [turn,y,z],[x,y,z],...rearTail(boot,lane,(load.end.port-1)*16).reverse()]);
  return {points:path.map(frame.world),via:'Rear clips · '+lane.rail};
}

// Floor openings belong to placements, never to rack names. Allocate
// neighbouring lanes at each end independently, in physical socket order.
export function assignFloorFeeds(cables,lookup) {
  const groups=new Map();
  for (const cable of cables) {
    if (cable.powerRoute && cable.powerRoute!=='underfloor') continue;
    if (cable.type!=='power' || cable.ends[0].bank!=='C19' || cable.ends[1].bank!=='C20') continue;
    const [a,b]=cable.ends.map(lookup);
    if (!a?.frame.floorPort || !b?.frame.floorPort || a.frame===b.frame) continue;
    for (const {frame,port} of [a,b]) {
      if (!groups.has(frame)) groups.set(frame,[]);
      groups.get(frame).push(port);
    }
  }
  for (const ports of groups.values()) {
    ports.sort((a,b)=>a.point[0]-b.point[0] || a.point[1]-b.point[1]);
    ports.forEach((port,i)=>port.floorTrack={i,count:ports.length});
  }
}

// Round a polyline in rack coordinates. Short straight sections keep a
// tangent at the boot and through the floor, even for a low-mounted PDU.
function bends(points) {
  const path=[points[0]];
  for (let i=1;i<points.length-1;i++) {
    const a=points[i-1],b=points[i],c=points[i+1];
    const trim=Math.min(55,distance(a,b)*.45,distance(b,c)*.45);
    if (!trim) continue;
    const toward=(p,t)=>b.map((v,k)=>v+(p[k]-v)*t/distance(b,p));
    path.push(...curve(toward(a,trim),toward(a,trim*.45),toward(c,trim*.45),toward(c,trim),10));
  }
  path.push(points.at(-1));
  return path;
}

// Stacked distribution strips share socket positions. Stagger their runs.
const lane=p=>p.frame.rack.items.filter(i=>i.type===p.item.type && i.u>p.item.u).length;

// A reversed captive inlet points into the rack. Return through the empty
// unit directly below the strip and pin the bend so slack stays outside.
function inletReturn(port,radius) {
  const {frame,item,boot,normal}=port;
  const u=item.u-1;
  if (u<1 || radius>=pitch/2) return;
  // A plate on the opposite rails can share this U. Only reject hardware
  // reaching the return bend or the path back through the strip's rails.
  const rail=mountZ(frame.rack,item);
  const tip=frame.local(offset(boot,normal,55))[2];
  const blocked=frame.rack.items.some(other=>{
    if (other.u>u || other.u+span(other.type)<=u) return false;
    const {min,max}=chassis(frame.rack,other);
    return min<Math.max(rail,tip)+radius && max>Math.min(rail,tip)-radius;
  });
  if (blocked) return;
  const drop=frame.base+position(u)-boot[1];
  const bend=offset(boot,normal,55);
  const exit=offset(bend,normal,0,drop);
  const turn=curve(boot,bend,exit,offset(boot,normal,0,drop));
  const back=frame.world([frame.local(boot)[0],position(u),rail]);
  return [...turn,back];
}

// Cross outside the rails in the supply's coordinate system. A captive
// return changes the effective destination, never the actual connection.
function betweenRacks(a,b,room,budget,radius) {
  const [nx,nz]=a.normal;
  const alignment=nx*b.normal[0]+nz*b.normal[1];
  const returning=alignment===-1 && b.captive;
  if (alignment!==1 && !returning)
    return {error:'Between racks needs aligned sockets or a returning captive lead.'};
  const tail=returning?inletReturn(b,radius):[b.boot];
  if (!tail) return {error:'Leave a free U below the strip for its captive lead or choose another power route.'};
  const end=tail.at(-1);
  const [dx,,dz]=end.map((v,i)=>v-a.boot[i]);
  if (Math.abs(dx*nz-dz*nx)<80) return {error:'Between racks needs side-by-side sockets.'};
  const shift=dx*nx+dz*nz;
  const reach=Math.max(0,shift)+75+lane(a)*(2*radius+8);
  if (reach+radius>wallSpace(a,room)) return {error:'Too little wall clearance. Choose another power route.'};
  const path=bends([a.boot,offset(a.boot,a.normal,reach),offset(end,a.normal,reach-shift),end]);
  const bridge=hangingSpan(path,budget-pathLength(tail),p=>p[1]-radius-5);
  return {points:bridge.concat(tail.reverse().slice(1)),via:'Between racks'};
}

// A deep UPS or storage chassis below the socket forces the drop around
// its side. Return inside the frame below the obstruction, above the foot.
function floorDrop(port) {
  const {frame,sign,floorTrack:{i,count}}=port;
  const [x,y,z]=frame.local(port.boot);
  const lane=i-(count-1)/2;
  const dx=lane*Math.min(14,76/count);
  const reach=z+sign*(48+17*i);
  // Installed depth includes a loose captive lead. Only the actual
  // body blocks this run once the leads have been connected.
  const below=frame.rack.items.filter(item=>item.u<port.item.u);
  const blocked=below.some(item=>{
    const face=mountZ(frame.rack,item),back=face-facing(item)*devices[item.type].depth;
    return reach>Math.min(face,back)-10 && reach<Math.max(face,back)+10;
  });
  const path=[[x,y,z],[x,y,reach]];
  // Front blanks never enter the route back from the rear.
  const crosses=below.filter(item=>{
    const {min,max}=chassis(frame.rack,item);
    return max>=Math.min(0,reach) && min<=Math.max(0,reach);
  });
  const low=Math.min(y,...crosses.map(item=>(item.u-1)*pitch));
  const turn=Math.max(10,Math.min(105,low-55)+lane*12);
  if (blocked) {
    const edge=(x>100?1:-1)*(250+lane*4);
    path.push([edge,y,reach],[edge,turn,reach]);
  } else path.push([x,turn,reach]);
  path.push([dx,turn,0],[dx,-frame.base,0]);
  return bends(path).map(frame.world);
}

// The paired feeds turn below the slab. Keep their measured hidden span
// in the route so traces and cable lengths still cover both terminations.
function underfloor(a,b) {
  const from=floorDrop(a),to=floorDrop(b);
  const start=from.at(-1),end=to.at(-1);
  const depth=115+Math.min(100,a.floorTrack.i*13);
  const span=bends([start,[start[0],-depth,start[2]],[end[0],-depth,end[2]],end]);
  return [...from,...span.slice(1,-1),...to.reverse()];
}

// Leave a downward-facing plug vertically, roll out above the floor and
// rise in the gap between racks. Cross behind the chassis at inlet height.
function bottomFeed(a,b,room,radius) {
  const start=a.boot,end=b.boot;
  const bend=Math.min(42,start[1]-radius-7);
  const reach=Math.min(85,Math.max(12,(wallSpace(b,room)-radius-3)/1.4));
  // Take the two risers around opposite edges of the labels. Clear the
  // rear rails in depth before spreading beyond the manager's width.
  const [x]=a.frame.local(start);
  const [nx,nz]=a.frame.normal;
  const side=[Math.sign(x)*nz,-Math.sign(x)*nx];
  const out=a.normal.map((v,i)=>v*Math.cos(.36)+side[i]*Math.sin(.36));
  const low=offset(start,out,bend,-bend);
  const arc=curve(start,offset(start,out,0,-.5523*bend),
    offset(low,out,-.5523*bend),low,12);
  const lane=offset(start,side,68);
  const rise=Math.max(40,Math.min(135,(end[1]-low[1])*.3));
  const [sx]=b.frame.local(lane);
  const [,y,z]=b.frame.local(offset(end,b.normal,reach,-rise));
  const turn=b.frame.world([sx,y,z]);
  const climb=curve(low,offset(low,out,bend*2.5),
    offset(turn,b.normal,0,-rise),turn,32);
  const entry=curve(turn,offset(turn,b.normal,0,rise),
    offset(end,b.normal,reach*1.4),end,32);
  return arc.concat(climb.slice(1),entry.slice(1));
}

function wallSpace(port,room=port.frame.room) {
  if (!room) return Infinity;
  const [x,,z]=port.boot,[nx,nz]=port.normal;
  return nx ? (nx<0?x:room.width-x) : (nz<0?z:room.depth-z);
}

// Roll over each support before the free span drops. Limit the bend radius
// when the racks are close together or a socket is near the ceiling.
function overheadPower(a,b,room,budget,jacketRadius) {
  const y=overheadHeight(a,b,room);
  // Stacked distribution strips use the same outlet spacing. Offset the
  // climbs in depth so the jackets remain distinct above the upper strip.
  const first=offset(supportPoint(a,y),a.normal,b.captive?lane(a)*14:0);
  let last=supportPoint(b,y);
  // A captive cord exits behind the strip, often inside a stack of deep
  // chassis. Bring it out beside the uprights before rising to the bridge.
  if (b.captive) {
    const [x,h,z]=b.frame.local(last);
    const width=b.frame.width;
    const edge=Math.sign(x||1)*(width>=580?width/2-27:width/2+20);
    last=offset(b.frame.world([edge,h,z]),b.normal,lane(b)*14);
  }
  const width=distance(first,last);
  const headroom=Math.max(0,y-Math.max(a.boot[1],b.boot[1]));
  const radius=Math.min(50,width/4,headroom/2);
  const start=climb(a,first,radius);
  let stop;
  if (b.captive && last[1]-b.boot[1]>radius+120) {
    const bend=offset(last,b.normal,0,b.boot[1]+70-y);
    stop=curve(b.boot,offset(b.boot,b.normal,85),offset(bend,b.normal,0,-70),bend);
    stop.push(offset(last,b.normal,0,-radius));
  } else stop=climb(b,last,radius);
  if (!radius) return start.concat(stop.reverse());

  // A quarter-circle cubic keeps the climb and the hanging run tangent.
  function turn(from,to) {
    const direction=[(to[0]-from[0])/width,(to[2]-from[2])/width];
    return curve(from,offset(from,direction,0,.55*radius),
      offset(from,direction,.45*radius,radius),offset(from,direction,radius,radius),10).slice(1);
  }
  const left=start.at(-1),right=stop.at(-1);
  start.push(...turn(left,right));
  stop.push(...turn(right,left));
  const floor=Math.max(a.frame.top,b.frame.top)+jacketRadius+5;
  const remaining=budget-pathLength(start)-pathLength(stop);
  const bridge=hangingSpan([start.at(-1),stop.at(-1)],remaining,p=>p[1]-floor);
  return start.concat(bridge.slice(1,-1),stop.reverse());
}

// Keep drooping tails above the base and equipment below a recessed inlet.
// Compare depth in rack coordinates, including when the room turns the rack.
function rackClearance(frame,boxes,margin) {
  return point=>{
    const [x,y,z]=frame.local(point);
    let floor=0;
    if (Math.abs(x)<frame.width/2+margin) {
      for (const box of boxes) {
        const top=(box.top-1)*pitch;
        if (top<=y && z>=box.min-margin && z<=box.max+margin) floor=Math.max(floor,top);
      }
    }
    return y-floor-margin;
  };
}

// Carry a power lead outside the deepest chassis between the two ends.
// Use rack-local depth even when the entire assembly turns in a room.
function powerPatch(a,b,budget,margin) {
  const {frame}=a,{rack}=frame;
  const boxes=rack.items.map(item=>({...chassis(rack,item),item}));
  const clearance=rackClearance(frame,boxes,margin);
  const path=a.sign===b.sign?acrossFace(a,b,boxes,margin):aroundSide(a,b);
  return hangingSpan(path,budget,clearance);
}

// Work along the common outward normal so front and rear strips share a
// clearance calculation. Ignore the end devices, already cleared by the boots.
function acrossFace(a,b,boxes,margin) {
  const {frame,sign}=a;
  const low=Math.min(a.item.u,b.item.u);
  const high=Math.max(a.item.u+span(a.item.type),b.item.u+span(b.item.type));
  let barrier=-Infinity;
  for (const box of boxes) {
    if (box.u>=high || box.top<=low || box.item===a.item || box.item===b.item) continue;
    barrier=Math.max(barrier,sign>0?box.max:-box.min);
  }
  // Lead straight out past intervening equipment before bending across it.
  const depthOf=p=>sign*frame.local(p.boot)[2];
  // Deep UPS backs can leave less than a full bend before the room wall.
  const bendRadius=Math.min(65,Math.max(10,Math.min(wallSpace(a),wallSpace(b))-margin));
  const reach=Math.max(barrier+margin,depthOf(a),depthOf(b))+bendRadius;
  const atDepth=p=>offset(p.boot,p.normal,reach-depthOf(p));
  const start=atDepth(a),end=atDepth(b);
  const spanLength=Math.max(1,distance(start,end));

  // A recessed inlet needs a wider, more gradual turn back to the socket.
  function bend(p,from,to) {
    const straight=Math.max(0,barrier+margin-depthOf(p));
    const exit=offset(p.boot,p.normal,straight);
    const depth=distance(exit,from);
    const turn=Math.min(.48,(bendRadius+(depth-bendRadius)*.36)/spanLength);
    const along=t=>from.map((v,i)=>v+turn*t*(to[i]-v));
    const tangent=offset(exit,p.normal,Math.min(80,depth*.32));
    const arc=curve(exit,tangent,along(.35),along(1));
    if (straight) arc.unshift(p.boot);
    return arc;
  }
  return bend(a,start,end).concat(bend(b,end,start).reverse());
}

// Derive circuit markings from the connected source, even on black IEC
// jumpers. Never infer the source from a cable colour or a device name.
export function tracePower(routes) {
  const inputs=new Map(),outlets=new Map(),queue=[];
  for (const link of routes) {
    if (link.error || link.cable.type!=='power') continue;
    const [source,load]=link.ports;
    if (source.down) {
      link.feed={name:source.rackName+' · '+source.label,colour:source.colour};
      queue.push(link);
    }
    // A strip or UPS has a single input. Never propagate one supply
    // through a dual-input device or a loop.
    inputs.set(load.item,inputs.has(load.item)?null:link);
    const key=source.item;
    if (!outlets.has(key)) outlets.set(key,[]);
    outlets.get(key).push(link);
  }
  for (const link of queue) {
    const load=link.ports[1];
    if (inputs.get(load.item)!==link) continue;
    for (const next of outlets.get(load.item)??[]) {
      if (next.feed) continue;
      next.feed={...link.feed,name:link.feed.name+' → '+load.deviceName};
      queue.push(next);
    }
  }
}

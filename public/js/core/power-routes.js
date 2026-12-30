import {chassis,pitch,span} from './mounting.js';
import {aroundSide,climb,curve,distance,hangingSpan,offset,overheadHeight,pathLength,supportPoint} from './cable-path.js';

// Deduct the two rigid boots once. Only unsupported jacket can use slack.
export function powerRoute(a,b,spec,room) {
  const budget=spec.length-a.bootLength-b.bootLength;
  const radius=spec.diameter/2;
  if (room) return {points:overheadPower(a,b,room,budget,radius),via:'direct overhead'};
  const via=a.sign!==b.sign?'rack side':a.sign<0?'rear of rack':'front of rack';
  return {points:powerPatch(a,b,budget,radius+4),via};
}

// Roll over each support before the free span drops. Limit the bend radius
// when the racks are close together or a socket is near the ceiling.
function overheadPower(a,b,room,budget,jacketRadius) {
  const y=overheadHeight(a,b,room);
  const first=supportPoint(a,y),last=supportPoint(b,y);
  const width=distance(first,last);
  const headroom=Math.max(0,y-Math.max(a.boot[1],b.boot[1]));
  const radius=Math.min(50,width/4,headroom/2);
  const start=climb(a,first,radius),stop=climb(b,last,radius);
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
  const bendRadius=65;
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

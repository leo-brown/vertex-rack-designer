import {fibre,cableSpec,portKey} from './cables.js';
import {connectionPorts,forMode} from './ports.js';
import {frameById,managerFor} from './catalog.js';
import {postOffset,span,chassis} from './mounting.js';
import {pitch,baseHeight,frameHeight,displayName} from './rack.js';
import {outletRadius,profile,radius} from './runway.js';

// Keep all path calculations in millimetres, independent of the display renderer.
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
// Measure the same sampled centreline used for plan and 3D display.
export const pathLength=points=>points.slice(1).reduce((n,p,i)=>n+distance(points[i],p),0);

// Sample a cubic with explicit end tangents so the fibre leaves the boot straight.
function curve(a,b,c,d,steps=20) {
  return Array.from({length:steps+1},(_,i)=>{
    const t=i/steps,s=1-t;
    return a.map((v,k)=>s*s*s*v+3*s*s*t*b[k]+3*s*t*t*c[k]+t*t*t*d[k]);
  });
}

// Move a point along a port normal or the outward normal of a runway exit.
const offset=([x,y,z],[dx,dz],n,h=0)=>[x+n*dx,y+h,z+n*dz];

// Convert the rack's mounting origin to room coordinates, including quarter turns.
function transform(rack,place,index) {
  const turn=place?.turn??0;
  const [s,c]=[[0,1],[1,0],[0,-1],[-1,0]][turn];
  // Match the bay offsets inside a rotated optical distribution frame.
  const frame=place?.odf?frameById(place.odf):rack;
  const dx=place?.odf?(index-.5)*(frame.width-rack.width):0;
  const dz=place?.odf?(rack.depth-frame.depth)/2:postOffset(rack);
  const x=place?place.x+(s?frame.depth:frame.width)/2+c*dx+s*dz:0;
  const z=place?place.z+(s?frame.width:frame.depth)/2-s*dx+c*dz:0;
  const y=place?baseHeight(rack):0;
  return {
    // Transform a local point and preserve its height relative to U1.
    world:([a,b,d])=>[x+c*a+s*d,y+b,z-s*a+c*d],
    // Undo the room rotation for a cable cropped to a single rack.
    local:([a,b,d])=>[c*(a-x)-s*(d-z),b-y,s*(a-x)+c*(d-z)],
    odf:place?.odf?place:null,model:frame,rack,index,dx,dz,
    base:y,width:rack.width,normal:[s,c],top:y+frameHeight(rack)-baseHeight(rack)
  };
}

// Resolve each end afresh on every layout change. Never retarget a replacement at the same U.
function endpoint(port,frame,termination) {
  if (!port) return null;
  const [s,c]=frame.normal;
  const normal=(port.lateral?[c,-s]:frame.normal).map(v=>v*port.sign);
  const point=frame.world(port.point),bootLength=port.bootLength??fibre.bootLength;
  return {...port,termination,frame,point,normal,bootLength,boot:offset(point,normal,bootLength)};
}

// Unroll the U from the left arm through two quarter circles to the right arm.
// Each exit has one distance along this path, so no shortcut cuts across the aisle.
function runwayPath(r) {
  const R=radius(r),arc=Math.PI*R/2;
  const x0=r.left+R,x1=r.right-R,z0=r.back+R;
  const across=x1-x0, y=r.base+profile.height*.48;
  // Evaluate the channel centre at a distance measured from the left crossbar tangent.
  function point(s) {
    if (s>=0 && s<=across) return [x0+s,y,r.back];
    const left=s<0, v=left?-s:s-across;
    const angle=Math.min(v/R,Math.PI/2);
    return [(left?x0:x1)+(left?-1:1)*R*Math.sin(angle),y,z0-R*Math.cos(angle)+Math.max(0,v-arc)];
  }
  const exits=[
    ...r.crossDrops.map(x=>({s:x-x0,normal:[0,1]})),
    ...r.sideDrops.flatMap(z=>[{s:-arc-(z-z0),normal:[1,0]},{s:across+arc+(z-z0),normal:[-1,0]}])
  ];
  const reach=profile.dropReach+profile.dropRise/2;
  for (const exit of exits) {
    exit.rim=offset(point(exit.s),exit.normal,r.width/2,profile.height+profile.wall+profile.dropRise/2-(y-r.base));
    exit.mouth=offset(exit.rim,exit.normal,reach,-reach);
  }
  return {point,exits,reach,half:r.width/2};
}

// Assign occupied Outgoing feeds from bottom to top. The lowest tray
// takes the outside lane so its vertical run clears all the higher tails.
function assignGuides(cables,lookup) {
  const bays=new Map(),feeds=new Map();
  for (const cable of cables) {
    if (cable.type!=='bundle') continue;
    for (const end of cable.ends) {
      const {port,frame}=lookup.get(portKey(end))??{};
      if (cable.managerSide && port?.role==='modular') {
        const key=end.rack+'/'+cable.managerSide;
        if (!feeds.has(key)) feeds.set(key,[]);
        feeds.get(key).push(port);
      }
      if (!port?.lateral || !frame.odf) continue;
      if (!bays.has(frame)) bays.set(frame,[]);
      bays.get(frame).push({port,diameter:cable.diameter});
    }
  }
  // Separate bundles sharing one selected manager, including ports
  // with the same module number on different chassis.
  for (const group of feeds.values()) {
    group.sort((a,b)=>a.point[1]-b.point[1] || a.point[0]-b.point[0]);
    group.forEach((p,i)=>{p.track=(i-(group.length-1)/2)/Math.max(1,group.length-1);});
  }
  for (const [frame,rows] of bays) {
    const g=frame.model.bundleGuide;
    rows.sort((a,b)=>a.port.point[1]-b.port.point[1]);
    const pitch=Math.max(g.pitch,...rows.map(r=>r.diameter*.9));
    const perLayer=1+Math.floor((g.outer-g.inner)/pitch);
    rows.forEach(({port},i)=>{
      const x=g.outer-(i%perLayer)*pitch;
      const z=g.front-(i%2)*g.stagger-Math.floor(i/perLayer)*(pitch+g.stagger+2);
      port.guide={x,z,track:(i%perLayer)-(Math.min(perLayer,rows.length)-1)/2};
    });
  }
}

// Sweep from the side of the tray into the vertical lane and turn inwards
// below the top crossbar. All lane coordinates are relative to the bay.
function guidedRise(port,mouth) {
  const {frame,boot,guide}=port;
  const [x,y]=frame.local(boot),end=frame.local(mouth);
  const radius=Math.max(1,Math.min(guide.x-x,48,(end[1]-y)*.25));
  const low=frame.world([guide.x,y+radius,guide.z]);
  const high=frame.world([guide.x,Math.max(y+radius+1,end[1]-165),guide.z]);
  const turn=Math.min(78,Math.max(1,(mouth[1]-high[1])*.45));
  return [
    ...curve(boot,offset(boot,port.normal,radius*.6),offset(low,port.normal,0,-radius*.55),low,10),
    ...curve(high,offset(high,port.normal,0,turn),offset(mouth,port.normal,0,-turn),mouth)
  ];
}

// Find the channels bolted to this rack in its own coordinate system.
// A rear splice exits via the perforations of an open manager where fitted.
function channels(room,place,rack,frame) {
  const along=place.turn%2?'z':'x';
  const result=[];
  for (const m of room.places) {
    if (!m.manager || m.turn!==place.turn ||
        (m[along]+m.width!==place[along] && place[along]+rack.width!==m[along])) continue;
    const [x,,z]=frame.local([m.x+(place.turn%2?m.depth:m.width)/2,0,
      m.z+(place.turn%2?m.width:m.depth)/2]);
    if (Math.abs(z+postOffset(rack))>=(m.depth+rack.depth)/2) continue;
    result.push({x,z,width:m.width,height:m.height,depth:m.depth,covered:managerFor(m.width).covered});
  }
  return result;
}

// Only open managers have a perforated backplate for rear splice feeds.
function availableChannels(port) {
  const all=port.frame.channels;
  // Side is measured from the aisle in rack coordinates, independent of
  // the room rotation, endpoint order and whether the door is open.
  if (port.managerSide) return all.filter(m=>Math.sign(m.x)===(port.managerSide==='left'?-1:1));
  const open=all.filter(m=>!m.covered);
  return port.type==='bundle' && open.length?open:all;
}

// Follow the nearest side channel between a front waterfall and a port.
// Use the near column of oval openings for a rear IANOS splice. Front
// patches turn out through the fingers at the height of their faceplate.
function managedRise(port,mouth) {
  const {boot,frame}=port;
  const rear=port.type==='bundle';
  const options=availableChannels(port);
  const [bx,by]=frame.local(boot);
  const score=m=>distance(frame.world([m.x,by,m.z]),mouth)+Math.abs(bx-m.x);
  const m=options.reduce((a,b)=>score(a)<score(b)?a:b);
  const side=Math.sign(m.x),columns=Math.max(1,Math.floor(m.width/80));
  const column=side*(columns-1)*(m.width-8)/(2*columns);
  const spread=m.covered && port.track!=null?port.track*(m.width-58):rear?((port.end.port-1)%6-2.5)*6:0;
  const x=m.x-column+spread,front=m.z+m.depth/2-42;
  const lane=front-(port.end.port%3)*8;
  const top=m.height-frame.base-65;
  const parts=[];
  if (rear && m.covered) {
    // A covered manager has a solid back. Pass between the rear ends of
    // two fingers on the rack side, then turn upwards inside the cover.
    const y=30+(Math.floor((port.point[1]-30)/pitch)+.5)*pitch-frame.base;
    const edge=m.x-side*m.width/2,z=m.z-m.depth/2+50;
    const gap=frame.world([edge,y,z]);
    const inside=frame.world([x,y+65,lane]);
    const across=[frame.normal[1]*side,-frame.normal[0]*side];
    // Clear the rear corner of the panel before turning along its side.
    const corner=frame.world([edge-side*20,y,frame.local(boot)[2]+35]);
    parts.push(...curve(boot,offset(boot,port.normal,68),offset(corner,port.normal,82),corner),
      ...curve(corner,offset(corner,frame.normal,45),offset(gap,across,-20),gap).slice(1),
      ...curve(gap,offset(gap,across,30),offset(inside,frame.normal,0,-60),inside).slice(1));
  } else if (rear) {
    const step=m.height/Math.max(1,Math.round(m.height/(3*pitch)));
    const y=(Math.floor(port.point[1]/step)+.5)*step-frame.base;
    const back=m.z-m.depth/2;
    const hole=frame.world([x,y,back]);
    const entry=frame.world([x,y,back-55]);
    const low=frame.world([x,y+70,lane]);
    parts.push(...curve(boot,offset(boot,port.normal,78),offset(entry,frame.normal,-75),entry),
      hole,...curve(hole,offset(hole,frame.normal,55),offset(low,frame.normal,0,-65),low).slice(1));
  } else {
    const low=frame.world([x,by+45,lane]);
    parts.push(...curve(boot,offset(boot,port.normal,85),offset(low,frame.normal,0,-75),low));
  }
  const high=frame.world([x,top,lane]);
  // Stay inside a covered channel until the lead clears its open top.
  if (m.covered) {
    const above=frame.world([x,top+85,lane]);
    return [...parts,high,...curve(above,offset(above,frame.normal,0,70),offset(mouth,frame.normal,0,-70),mouth)];
  }
  // Come in under the top cap through the front of the channel.
  const lip=frame.world([x,top+28,m.z+m.depth/2+32]);
  return [...parts,...curve(high,offset(high,frame.normal,0,25),offset(lip,frame.normal,0,-40),lip,10),
    ...curve(lip,offset(lip,frame.normal,0,90),offset(mouth,frame.normal,0,-85),mouth).slice(1)];
}

// Rear splices rise behind the frame before turning towards a front drop.
// A single diagonal from a low cassette would pass through the other trays.
function rise(port,mouth,normal,bend) {
  if (port.guide) return guidedRise(port,mouth);
  const {boot,frame}=port;
  if (frame.channels?.length && (port.type==='bundle' || (port.type==='fibre' && port.sign>0)))
    return managedRise(port,mouth);
  const top=frame.top;
  const clearance=mouth[1]-top;
  if (port.type!=='bundle' || clearance<20 || top-boot[1]<bend*2)
    return curve(boot,offset(boot,port.normal,2*bend,-bend*.55),offset(mouth,normal,0,-bend*2),mouth);
  const turn=Math.min(bend,clearance*.45);
  const high=offset(boot,port.normal,bend,top-boot[1]+turn*.2);
  const across=mouth.map((v,i)=>i===1?0:v-high[i]);
  const factor=turn/(Math.hypot(...across)||1);
  const delta=across.map(v=>v*factor);
  const start=high.map((v,i)=>v+delta[i]+(i===1?turn:0));
  return [
    ...curve(boot,offset(boot,port.normal,bend),offset(high,normal,0,-bend),high),
    ...curve(high,offset(high,normal,0,turn*.55),start.map((v,i)=>v-delta[i]*.55),start,8).slice(1),
    ...curve(start,start.map((v,i)=>v+delta[i]),offset(mouth,normal,0,-turn),mouth).slice(1)
  ];
}

// Ease the rise out of the plug, then follow the hollow waterfall over the rim.
function feeder(port,exit,path,dir) {
  const {normal,rim,mouth,s}=exit;
  const bend=fibre.bend, k=.552285*path.reach;
  const join=path.point(s+dir*bend);
  return [
    ...rise(port,mouth,normal,bend),
    ...curve(mouth,offset(mouth,normal,0,k),offset(rim,normal,k),rim,12).slice(1),
    ...curve(rim,offset(rim,normal,-path.half*.65),path.point(s),join,12).slice(1)
  ];
}

// Keep the vertical tails local. A low-mounted device would otherwise appear
// to save cable by running diagonally through other racks to a distant drop.
function nearby(port,exits) {
  const targets=port.type==='bundle' && port.frame.channels?.length
    ? availableChannels(port).map(m=>port.frame.world([m.x,0,m.z+m.depth/2])):[port.point];
  const gap=exit=>Math.min(...targets.map(([x,,z])=>Math.hypot(exit.mouth[0]-x,exit.mouth[2]-z)));
  const ranked=exits.map(exit=>({exit,gap:gap(exit)}))
    .sort((a,b)=>a.gap-b.gap);
  const local=new Set(ranked.filter(d=>d.gap<=ranked[0].gap+port.frame.width/2).map(d=>d.exit));
  return {local,alternate:ranked[1]?.exit};
}

// The paired ODF waterfall is a break in the cross-run. Enter it from
// the same arm as the rack drop and follow its actual quarter-circle.
function odfRun(runway,path,tray,rack) {
  const {centre,base,back}=runway;
  const drops=nearby(rack,path.exits).local;
  const station=centre-runway.left-radius(runway);
  const r=profile.waterfall+profile.height*.48;
  let best;
  for (const exit of drops) {
    const sign=Math.sign(exit.s-station);
    const start=station+sign*outletRadius;
    const stop=exit.s-sign*fibre.bend;
    if (sign*(stop-start)<0) continue;
    const track=tray.guide.track*6;
    const elbow=Array.from({length:17},(_,i)=>{
      const angle=i*Math.PI/32;
      return [centre+sign*(outletRadius-r*Math.cos(angle)),
        base-profile.waterfall+r*Math.sin(angle),back+track];
    });
    const points=guidedRise(tray,elbow[0]).concat(elbow.slice(1));
    const steps=Math.ceil(Math.abs(stop-start)/20);
    for (let i=1;i<steps;i++) {
      const point=path.point(start+(stop-start)*i/steps);
      point[2]+=track*Math.max(0,1-i*20/160);
      points.push(point);
    }
    points.push(...feeder(rack,exit,path,-sign).reverse());
    const length=pathLength(points);
    if (!best || length<best.length) best={points,length};
  }
  return best?.points;
}

// Scan the ordered exits in each direction. Once a start is behind us its
// feeder cost minus its station is constant for every subsequent destination.
// Keep only the cheapest such start, avoiding a quadratic search through drops.
export function shortestRunway(runway,a,b) {
  const path=runwayPath(runway);
  if (path.exits.length && runway.centre!=null && (a.guide||b.guide)) {
    const tray=a.guide?a:b,rack=tray===a?b:a;
    const inlet=tray.frame.local([runway.centre,runway.base,runway.back]);
    if (Math.abs(inlet[0])<=tray.frame.width/2 && Math.abs(inlet[2])<=tray.frame.model.depth/2) {
      const route=odfRun(runway,path,tray,rack);
      if (route) return tray===a?route:route.reverse();
    }
  }
  if (path.exits.length<2) return null;
  const source=nearby(a,path.exits),target=nearby(b,path.exits);
  if (new Set([...source.local,...target.local]).size===1) {
    source.local.add(source.alternate);
    target.local.add(target.alternate);
  }
  let best;
  for (const dir of [1,-1]) {
    let prefix;
    for (const exit of path.exits.sort((a,b)=>dir*(a.s-b.s))) {
      if (prefix && target.local.has(exit)) {
        const last=feeder(b,exit,path,-dir);
        const length=prefix.cost+dir*exit.s+pathLength(last)-2*fibre.bend;
        if (!best || length<best.length) best={...prefix,length,last,stop:exit,dir};
      }
      if (!source.local.has(exit)) continue;
      const first=feeder(a,exit,path,dir);
      const cost=pathLength(first)-dir*exit.s;
      if (!prefix || cost<prefix.cost) prefix={cost,first,start:exit};
    }
  }
  if (!best) return null;
  const {first,last,start,stop,dir}=best;
  const from=start.s+dir*fibre.bend,to=stop.s-dir*fibre.bend;
  const steps=Math.ceil(Math.abs(to-from)/20);
  const points=[...first];
  for (let i=1;i<steps;i++) points.push(path.point(from+(to-from)*i/steps));
  return points.concat(last.reverse());
}

// Route opposite-facing ports around the nearer side of the rack.
function aroundSide(a,b) {
  const {frame}=a;
  const x=frame.local(a.boot)[0]+frame.local(b.boot)[0];
  const side=(x<0?-1:1)*(frame.width/2+45);
  function tail(p) {
    const [,y,z]=frame.local(p.boot);
    const edge=frame.world([side,y,z]);
    return curve(p.boot,offset(p.boot,p.normal,105),offset(edge,p.normal,100),edge);
  }
  return tail(a).concat(tail(b).reverse());
}

// Approximate a suspended lead with a shallow parabola in the vertical
// plane. Use horizontal travel along the route so vertical drops stay straight
// and the jacket retains the planned path around the rack in plan view.
function hangingSpan(points,budget,clearance) {
  if (budget<=pathLength(points)) return points;
  const samples=[points[0]],runs=[0];
  let run=0;
  for (let i=1;i<points.length;i++) {
    const a=points[i-1],b=points[i];
    const width=Math.hypot(b[0]-a[0],b[2]-a[2]);
    // Some bends are separated by just two points, even across a whole rack.
    const steps=Math.max(1,Math.min(64,Math.ceil(width/20)));
    for (let j=1;j<=steps;j++) {
      samples.push(j===steps?b:a.map((v,k)=>v+(b[k]-v)*j/steps));
      runs.push(run+width*(j/steps));
    }
    run+=width;
  }
  if (!run) return points;

  // Ease to zero slope at the strain reliefs. Limit the entire curve together
  // to avoid flattened sections where it approaches a chassis or the floor.
  let drop=Math.min(110,run*.13);
  const weights=runs.map((s,i)=>{
    const t=s/run,arc=4*t*(1-t);
    const weight=arc*arc*1.4/(arc+.4);
    if (weight>0) drop=Math.min(drop,clearance(samples[i])/weight);
    return weight;
  });
  if (drop<=0) return points;
  const hang=amount=>samples.map(([x,y,z],i)=>[x,y-amount*weights[i],z]);
  const full=hang(drop);
  if (pathLength(full)<=budget) return full;

  // Tighten the curve until it fits the stock lead. The sampled length
  // is convex in the drop, so the feasible values form one interval.
  let low=0,high=drop;
  for (let i=0;i<12;i++) {
    const mid=(low+high)/2;
    if (pathLength(hang(mid))<=budget) low=mid;
    else high=mid;
  }
  return hang(low);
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

// A direct overhead span is an estimate where no dedicated tray is modelled.
function overhead(a,b,room,power) {
  const y=Math.min(room.height-20,Math.max(a.frame.top,b.frame.top)+80);
  const support=p=>offset(p.boot,p.normal,80,y-p.boot[1]);
  function rise(p,drop=0) {
    if (p.guide) {
      const high=p.frame.world([p.guide.x,0,p.guide.z]);
      high[1]=y;
      return guidedRise(p,high);
    }
    if (p.managerSide) {
      const [m]=availableChannels(p);
      return managedRise(p,p.frame.world([m.x,y-p.frame.base,m.z+m.depth/2]));
    }
    const end=offset(support(p),p.normal,0,-drop);
    return curve(p.boot,offset(p.boot,p.normal,100),offset(end,p.normal,0,-60),end);
  }
  if (power) {
    // Roll over each support before the unsupported centre span drops.
    const width=distance(support(a),support(b));
    const radius=Math.min(50,width/4,Math.max(0,y-Math.max(a.boot[1],b.boot[1]))/2);
    const start=rise(a,radius),stop=rise(b,radius);
    const left=start.at(-1),right=stop.at(-1);
    // A quarter-circle cubic keeps the climb and the hanging run tangent.
    function turn(from,to) {
      const direction=[(to[0]-from[0])/width,(to[2]-from[2])/width];
      return curve(from,offset(from,direction,0,.55*radius),
        offset(from,direction,.45*radius,radius),offset(from,direction,radius,radius),10).slice(1);
    }
    if (!radius) return start.concat(stop.reverse());
    start.push(...turn(left,right));
    stop.push(...turn(right,left));
    const floor=Math.max(a.frame.top,b.frame.top)+power.diameter/2+5;
    const budget=power.length-a.bootLength-b.bootLength-pathLength(start)-pathLength(stop);
    const bridge=hangingSpan([start.at(-1),stop.at(-1)],budget,p=>p[1]-floor);
    return start.concat(bridge.slice(1,-1),stop.reverse());
  }
  const start=rise(a),stop=rise(b);
  const left=start.at(-1),right=stop.at(-1);
  const bridge=curve(left,offset(left,a.normal,0,25),offset(right,b.normal,0,25),right);
  return start.concat(bridge.slice(1,-1),stop.reverse());
}

// Carry a power lead outside the deepest chassis between the two ends.
// Use rack-local depth even when the entire assembly turns in a room.
function powerPatch(a,b,spec) {
  const {frame,sign}=a,rack=frame.rack;
  const boxes=rack.items.map(item=>chassis(rack,item));
  const margin=spec.diameter/2+4;
  const clearance=rackClearance(frame,boxes,margin);
  const budget=spec.length-a.bootLength-b.bootLength;
  if (a.sign!==b.sign) return hangingSpan(aroundSide(a,b),budget,clearance);

  const low=Math.min(a.item.u,b.item.u);
  const high=Math.max(a.item.u+span(a.item.type),b.item.u+span(b.item.type));
  let barrier=-Infinity;
  for (const [i,box] of boxes.entries()) {
    if (box.u>=high || box.top<=low || rack.items[i]===a.item || rack.items[i]===b.item) continue;
    barrier=Math.max(barrier,sign>0?box.max:-box.min);
  }
  // Lead straight out past intervening equipment before bending across it.
  const depthOf=p=>sign*frame.local(p.boot)[2];
  const reach=Math.max(barrier+margin,depthOf(a),depthOf(b))+65;
  const atDepth=p=>offset(p.boot,p.normal,reach-depthOf(p));
  const start=atDepth(a),end=atDepth(b);
  const spanLength=Math.max(1,distance(start,end));
  function bend(p,from,to) {
    // A recessed inlet needs a wider, more gradual turn back to the socket.
    const straight=Math.max(0,barrier+margin-depthOf(p));
    const exit=offset(p.boot,p.normal,straight);
    const depth=distance(exit,from);
    const turn=Math.min(.48,(65+(depth-65)*.36)/spanLength);
    const along=t=>from.map((v,i)=>v+turn*t*(to[i]-v));
    const tangent=offset(exit,p.normal,Math.min(80,depth*.32));
    const arc=curve(exit,tangent,along(.35),along(1));
    if (straight) arc.unshift(p.boot);
    return arc;
  }
  return hangingSpan(bend(a,start,end).concat(bend(b,end,start).reverse()),budget,clearance);
}

// A local patch cord hangs in front of its equipment and never visits the ceiling.
function patch(a,b) {
  if (distance(a.normal,b.normal)>0) return aroundSide(a,b);
  const sag=Math.min(180,50+distance(a.boot,b.boot)*.18);
  return curve(a.boot,offset(a.boot,a.normal,120,-sag),offset(b.boot,b.normal,120,-sag),b.boot,40);
}

// Choose the closest central spool to the midpoint of the two trays.
// Work in frame coordinates so a rotated ODF follows exactly the same path.
function spoolPatch(a,b) {
  if (a.frame.index===1) return spoolPatch(b,a).reverse();
  const {spools,depth,baseHeight:base}=a.frame.model;
  const column=spools.columns.find(c=>c.x===0);
  const middle=(a.point[1]+b.point[1])/2;
  const level=Math.max(0,Math.min(column.count-1,Math.round((middle-column.first)/column.pitch)));
  const y=column.first+level*column.pitch;
  const r=spools.radius+9,z=17-depth/2+spools.length*.8;
  const {frame}=a;
  const arc=Array.from({length:33},(_,i)=>{
    const angle=Math.PI*i/32;
    return frame.world([-r*Math.cos(angle)-frame.dx,y-base+r*Math.sin(angle),z-frame.dz]);
  });
  // Approach the outside of the drum tangentially and turn back down.
  function lead(p,end) {
    // Pass through the open inner edge of this bay before reaching the drum.
    const sign=p.frame.index===0?1:-1;
    const gap=p.frame.world([sign*p.frame.width/2,
      Math.max(18,Math.min(p.frame.top-base-50,(p.point[1]+end[1])/2-base-40)),p.lateral?55:96]);
    const inward=[p.frame.normal[1]*sign,-p.frame.normal[0]*sign];
    return curve(p.boot,offset(p.boot,p.normal,50),offset(gap,inward,-45),gap)
      .concat(curve(gap,offset(gap,inward,55),offset(end,p.normal,0,-75),end).slice(1));
  }
  return lead(a,arc[0]).concat(arc.slice(1,-1),lead(b,arc.at(-1)).reverse());
}

// Keep unavailable links editable after equipment or the runway has been removed.
function route(cable,lookup,room,localName) {
  const spec=cableSpec(cable);
  const ports=spec.ends.map(end=>{
    const found=lookup.get(portKey(end));
    if (!found) return null;
    const port=forMode(found.port,spec.mode);
    return endpoint(port,found.frame,end.termination);
  });
  const [a,b]=ports;
  const result={cable,ports,room,localName};
  if (!a || !b) return {...result,error:'Device or port missing · reconnect or remove'};
  if (ports.some(p=>p.type!==spec.type || (p.fixed && p.fixed!==p.termination)))
    return {...result,error:'Incompatible cable end · reconnect or remove'};
  if (spec.type==='bundle') {
    const tray=ports.find(p=>p.role==='cassette'),panel=ports.find(p=>p.role==='modular');
    if (!room || tray?.frame.index!==1 || !panel)
      return {...result,error:'Choose an Outgoing cassette and a rack module.'};
    if (spec.managerSide) {
      panel.managerSide=spec.managerSide;
      if (!availableChannels(panel).length)
        return {...result,error:'No '+spec.managerSide+' manager on this rack. Refit it or change the cable route.'};
    }
  }
  const internal=room && a.frame.odf && a.frame.odf===b.frame.odf && spec.type==='fibre';
  const direct=room && (spec.type==='power' || spec.type==='ethernet' || (!room.runway && cable.type!==fibre.id));
  let points,via;
  if (!room && spec.type==='power') {
    points=powerPatch(a,b,spec);
    via=a.sign!==b.sign?'rack side':a.sign<0?'rear of rack':'front of rack';
  } else if (!room) points=patch(a,b);
  else if (internal) { points=spoolPatch(a,b); via='ODF spools'; }
  else if (direct) { points=overhead(a,b,room,spec.type==='power'?spec:null); via='direct overhead'; }
  else { points=room.runway && shortestRunway(room.runway,a,b); via='overhead runway'; }
  if (!points) return {...result,error:'Fit a runway with at least two exits'};
  const used=Math.round(pathLength(points)+a.bootLength+b.bootLength);
  return {...result,via,points,used,spare:cable.length-used};
}

// Store each physical position once, then resolve only the linked endpoints.
function indexPorts(lookup,rack,frame,id) {
  for (const port of connectionPorts(rack,id)) if (port.end.device) {
    if (id!==undefined) port.title=[displayName(rack),port.device,port.label].join(' · ');
    lookup.set(portKey(port.end),{port,frame});
  }
}

// Resolve local patch cords in either rack coordinates or a room placement.
function localRoutes(rack,frame=transform(rack)) {
  if (!rack.cables?.length) return [];
  const lookup=new Map();
  indexPorts(lookup,rack,frame);
  return rack.cables.map(cable=>route(cable,lookup,undefined,displayName(rack)));
}

// Splices preserve fibre numbers across a bundle. Store only derived trace
// information on routes, never additional edges in the saved layout.
function traceSplices(routes) {
  const splices=new Map();
  for (const link of routes) {
    if (link.error || link.cable.type!=='bundle') continue;
    for (const [i,port] of link.ports.entries()) {
      const other=link.ports[1-i];
      for (let n=1;n<=24;n++) {
        const key=portKey({...port.end,bank:'panel',port:(port.end.port-1)*24+n});
        splices.set(key,{other,n,cable:link.cable});
      }
    }
  }
  for (const link of routes) {
    if (link.error || link.cable.type!=='fibre') continue;
    for (const port of link.ports) {
      const splice=splices.get(portKey({...port.end,rack:port.frame.rackId}));
      if (!splice) continue;
      const {n,other,cable}=splice;
      const fibres=link.cable.mode==='duplex'?n+'–'+(n+1):String(n);
      (link.splices??=[]).push({cable,title:other.title+' · '+fibres});
    }
  }
}

// Include both linked ODF bays using the same reference system as the editor.
export function roomRoutes(room,racks) {
  const routes=[],lookup=new Map();
  const linked=new Set(room.cables?.flatMap(c=>c.ends.map(end=>end.rack)));
  for (const place of room.places) {
    const ids=place.bays??(place.id?[place.id]:[]);
    ids.forEach((id,index)=>{
      const rack=racks.get(id),frame=transform(rack,place,index);
      frame.rackId=id;
      if (!place.odf) frame.channels=channels(room,place,rack,frame);
      routes.push(...localRoutes(rack,frame));
      if (linked.has(id)) indexPorts(lookup,rack,frame,id);
    });
  }
  assignGuides(room.cables??[],lookup);
  for (const cable of room.cables??[]) routes.push(route(cable,lookup,room));
  traceSplices(routes);
  return routes;
}

// Clip an outgoing run at the top or side of its rack and retain the remote name.
export function rackRoutes(id,racks,rooms) {
  const rack=racks.get(id),routes=localRoutes(rack);
  for (const room of rooms) {
    if (!room.cables?.some(c=>c.ends.some(e=>e.rack===id))) continue;
    for (const link of roomRoutes(room,racks)) {
      if (!link.room) {
        const local=routes.find(r=>r.cable===link.cable);
        if (local && link.splices) local.splices=link.splices;
        continue;
      }
      const index=link.cable.ends.findIndex(e=>e.rack===id);
      if (index<0) continue;
      const p=link.ports[index],partial={...link,points:null,remote:true};
      if (p && link.points) {
        const line=index?[...link.points].reverse():link.points;
        const points=[];
        for (const world of line) {
          const point=p.frame.local(world);
          const prev=points.at(-1);
          if (prev && (world[1]>=p.frame.top || Math.abs(point[0])>=rack.width/2)) {
            const edge=Math.sign(point[0])*rack.width/2;
            const t=Math.min(world[1]>=p.frame.top?(p.frame.top-baseHeight(rack)-prev[1])/(point[1]-prev[1]):1,
              Math.abs(point[0])>=rack.width/2?(edge-prev[0])/(point[0]-prev[0]):1);
            points.push(prev.map((v,i)=>v+t*(point[i]-v)));
            break;
          }
          points.push(point);
        }
        partial.points=points;
        partial.plugs=[endpoint({...p,point:p.frame.local(p.point)},transform(rack),p.termination)];
      }
      routes.push(partial);
    }
  }
  return routes;
}

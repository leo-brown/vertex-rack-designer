import {fibre,cableSpec,portKey} from './cables.js';
import {connectionPorts,forMode} from './ports.js';
import {frameById,managerFor} from './catalog.js';
import {postOffset} from './mounting.js';
import {pitch,baseHeight,frameHeight,displayName} from './rack.js';
import {outletRadius,profile,radius} from './runway.js';
import {aroundSide,climb,curve,distance,offset,overheadHeight,pathLength,supportPoint} from './cable-path.js';
import {powerRoute} from './power-routes.js';

export {pathLength};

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

// Assign the lowest trays to the rear of the wall supports so their
// longer runs pass behind the tails peeling off for the upper trays.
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
    const face=frame.width/2-g.wall-g.projection;
    const pitch=Math.max(g.pitch,...rows.map(r=>r.diameter+.5));
    const perLayer=1+Math.floor((g.front-g.rear)/pitch);
    rows.forEach(({port,diameter},i)=>{
      // Lay jackets flat against the support face. Only stack inwards
      // when the whole usable depth of the support has been filled.
      const layer=Math.floor(i/perLayer),lane=i%perLayer;
      const count=Math.min(perLayer,rows.length-layer*perLayer);
      const x=face-diameter/2-layer*pitch;
      const z=g.front-(count-1-lane)*pitch;
      port.guide={x,z,track:lane-(count-1)/2};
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
  const upper=Math.min(frame.top-190,mouth[1]-165);
  const high=[low[0],Math.max(low[1]+1,upper),low[2]];
  const turn=Math.min(78,Math.max(1,(mouth[1]-high[1])*.45));
  // The renderer interpolates through the points. Short straight sections
  // at both tangencies keep that spline from bowing away from the wall.
  const guard=Math.min(20,(high[1]-low[1])/3);
  return [
    ...curve(boot,offset(boot,port.normal,radius*.6),offset(low,port.normal,0,-radius*.55),low,10),
    [low[0],low[1]+guard,low[2]],[high[0],high[1]-guard,high[2]],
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
  const all=port.frame.channels??[];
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

// A direct overhead span is an estimate where no dedicated tray is modelled.
function overhead(a,b,room) {
  const y=overheadHeight(a,b,room);
  // Keep tray feeds in their guides and fall back to a direct climb.
  function rise(p) {
    if (p.guide) {
      // Leave the wall below the crossbar even without a waterfall.
      const high=p.frame.world([Math.min(p.guide.x,p.frame.width/2-90),0,p.guide.z]);
      high[1]=y;
      return guidedRise(p,high);
    }
    if (p.managerSide) {
      const [m]=availableChannels(p);
      return managedRise(p,p.frame.world([m.x,y-p.frame.base,m.z+m.depth/2]));
    }
    return climb(p,supportPoint(p,y));
  }
  const start=rise(a),stop=rise(b);
  const left=start.at(-1),right=stop.at(-1);
  const bridge=curve(left,offset(left,a.normal,0,25),offset(right,b.normal,0,25),right);
  return start.concat(bridge.slice(1,-1),stop.reverse());
}

// Lay out patches in depth as well as across the manager. Each depth
// layer has its own row of entries between the fingers. Size the grid
// for the widest jacket, including both strands of duplex patch leads.
function patchTracks(group,tracks) {
  if (!group.length) return;
  const spacing=Math.max(4.2,...group.map(c=>c.diameter*(c.mode==='duplex'?2:1)+1.2));
  const perLayer=Math.max(1,Math.floor(29.5/spacing));
  const layers=Math.ceil(group.length/perLayer);
  group.forEach((cable,i)=>{
    const layer=Math.floor(i/perLayer),slot=i%perLayer;
    const count=Math.min(perLayer,group.length-layer*perLayer);
    // Seed from the two sockets so reopening a room or reversing a
    // lead never changes the small variations in its drape.
    let seed=17;
    for (const key of cable.ends.map(portKey).sort()) {
      for (let k=0;k<key.length;k++) seed=Math.imul(seed^key.charCodeAt(k),16777619);
    }
    const noise=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)-.5;
    tracks.set(cable,{layer,layers,perLayer,spacing,slot,count,
      drop:6+noise()*7,reach:noise()*14,sway:noise()*.85,depth:noise()*.65});
  });
}

// Enter through a gap between the manager fingers, run vertically inside
// the channel, then turn back to the other port at its own mounting height.
function managedPatch(a,b,manager,track) {
  const {frame}=a;
  const side=Math.sign(manager.x),edge=manager.x-side*manager.width/2;
  const front=manager.z+manager.depth/2;
  const {layer,layers,perLayer,spacing,slot,count,drop,reach,sway,depth}=track;
  const spread=Math.min(manager.depth-62,(layers-1)*spacing);
  const lane=front-Math.max(34,45-spread/2)-(layers===1?0:layer*spread/(layers-1))+depth;
  const width=manager.width-64;
  // Stack successive layers behind each other. A continuous diagonal
  // through the channel would project as a solid ribbon from the aisle.
  const bands=Math.min(layers,Math.max(1,Math.floor((width+spacing)/(perLayer*spacing))));
  const band=Math.floor(layer*bands/layers);
  const step=Math.min(width*.08,spacing+1.2,(width+spacing)/(bands*perLayer));
  const centre=(band-(bands-1)/2)*width/bands;
  const x=manager.x+side*(centre+(slot-(count-1)/2)*step);
  const entry=(slot-(count-1)/2)*spacing;
  // Reverse the fan at the lower end so the outside lead also gets
  // the outside of the second bend. The ordering is independent of A/B.
  const gap=port=>{
    const y=frame.local(port.boot)[1]+frame.base;
    const first=30+pitch/2;
    const last=first+pitch*Math.floor((manager.height-first-18)/pitch);
    return Math.max(first,Math.min(last,first+pitch*Math.round((y-first)/pitch)))-frame.base;
  };
  const gapA=gap(a),gapB=gap(b);
  const direction=Math.sign(gapB-gapA);
  const start=gapA+(direction===1?-entry:entry);
  const end=gapB+(direction===-1?-entry:entry);
  const bend=Math.min(fibre.bend,Math.abs(x-edge)*.85,Math.abs(end-start)/2);
  function lead(port,y,sign) {
    const [bx,by,bz]=frame.local(port.boot);
    // Keep the plug straight and get around the front post before turning in.
    const approach=curve([bx,by,bz],[bx,by,bz+fibre.bend+reach],
      [edge-side*fibre.bend,y,lane],[edge,y,lane]);
    // A long unsupported lead dips more. Zero slope at the two ends
    // preserves the boot direction and the turn into the manager.
    const sag=drop*Math.min(1,Math.abs(edge-bx)/270);
    approach.forEach((point,i)=>{
      const t=i/(approach.length-1);
      point[1]-=sag*16*t*t*(1-t)*(1-t);
    });
    const corner=[x-side*bend,y,lane];
    if (!bend) return approach;
    const k=.552285*bend;
    const turn=curve(corner,[corner[0]+side*k,y,lane],
      [x,y+sign*(bend-k),lane],[x,y+sign*bend,lane],10);
    return approach.concat(turn);
  }
  const from=lead(a,start,direction),to=lead(b,end,-direction).reverse();
  if (!bend) {
    // A same-height patch returns through the same opening in a shallow loop.
    const loop=curve(from.at(-1),[x,start,lane+20],[x,start,lane-20],to[0]);
    return from.concat(loop.slice(1,-1),to).map(frame.world);
  }
  // Sample long vertical spans so the renderer follows the straight channel.
  const low=from.at(-1),high=to[0];
  const segments=Math.max(1,Math.ceil(distance(low,high)/40));
  const run=Array.from({length:segments-1},(_,i)=>{
    const t=(i+1)/segments,weight=Math.sin(Math.PI*t)**2;
    const bow=layers>1?2.2*Math.sin(band*2.4+1):0;
    return [x+(sway+bow)*weight,low[1]+(high[1]-low[1])*t,lane+depth*weight];
  });
  if (distance(low,high)<.01) to.shift();
  return from.concat(run,to).map(frame.world);
}

// A local patch cord hangs in front of its equipment and never visits the ceiling.
function patch(a,b) {
  if (distance(a.normal,b.normal)>0) return aroundSide(a,b);
  const sag=Math.min(180,50+distance(a.boot,b.boot)*.18);
  return curve(a.boot,offset(a.boot,a.normal,120,-sag),offset(b.boot,b.normal,120,-sag),b.boot,40);
}

// Cross-bay patches rise outside the side drums and pass over the highest
// centre spool. Build in frame coordinates so quarter turns preserve the path.
function spoolPatch(a,b) {
  if (a.frame.index===1) return spoolPatch(b,a).reverse();
  const {frame}=a;
  const {spools,depth}=frame.model;
  const column=spools.columns.find(c=>c.x===0);
  const top=column.first+(column.count-1)*column.pitch;
  const radius=spools.radius+9,z=17-depth/2+spools.length*.8;
  const channel=Math.max(...spools.columns.map(c=>Math.abs(c.x)))+spools.radius+15;
  const world=([x,y,z])=>frame.world([x-frame.dx,y-frame.base,z-frame.dz]);

  // Uppermost trays can already be above the drum. Keep the crest above
  // both ports and bring those leads straight across the top of the frame.
  const crest=Math.max(top+radius,a.boot[1]+12,b.boot[1]+12);
  const arc=angle=>[-radius*Math.cos(angle),crest-radius*(1-Math.sin(angle)),z];
  function lead(port,side) {
    const [x,y,localZ]=frame.local(port.boot);
    const boot=[x+frame.dx,y+frame.base,localZ+frame.dz];
    const end=arc(side<0?0:Math.PI);
    const rise=end[1]-boot[1];
    if (rise<2*fibre.bend) {
      // A short approach meets the upper arc tangentially without a dip.
      const angle=Math.min(1,1-rise/(2*fibre.bend))*Math.PI/2;
      const contact=[side*radius*Math.cos(angle),end[1]+radius*Math.sin(angle),z];
      const tangent=Math.min(fibre.bend,(contact[1]-boot[1])/Math.max(.01,Math.cos(angle)));
      return {angle,points:curve(boot,[boot[0]-side*fibre.bend,boot[1],boot[2]],
        [contact[0]+side*tangent*Math.sin(angle),contact[1]-tangent*Math.cos(angle),z],contact)};
    }
    const lane=side*channel;
    const entry=[lane,boot[1]+fibre.bend,z];
    const shoulder=[lane,end[1]-fibre.bend,z];
    const turn=curve(boot,[boot[0]-side*fibre.bend,boot[1],boot[2]],
      [lane,entry[1]-fibre.bend*.6,z],entry);
    const approach=curve(shoulder,[lane,end[1]-fibre.bend*.3,z],
      [end[0],end[1]-fibre.bend*.7,z],end);
    return {angle:0,points:turn.concat(approach)};
  }
  const left=lead(a,-1),right=lead(b,1);
  const sweep=Math.PI-left.angle-right.angle;
  const middle=Array.from({length:31},(_,i)=>arc(left.angle+sweep*(i+1)/32));
  return left.points.concat(middle,right.points.reverse()).map(world);
}

// Choose a path only after both ends have been resolved. Legacy optical
// links require a runway, while newer room patches can go directly overhead.
function routePath(a,b,spec,room,legacy,track) {
  if (spec.type==='power') return powerRoute(a,b,spec,room);
  if (!room && spec.managerSide) {
    a.managerSide=spec.managerSide;
    const [manager]=availableChannels(a);
    if (!manager) return {error:'No '+spec.managerSide+' manager on this rack. Fit one in the room or choose Direct.'};
    if (a.sign<0 || b.sign<0) return {error:'Choose two front-facing ports for a side manager.'};
    return {points:managedPatch(a,b,manager,track),via:spec.managerSide==='right'?'Right manager':'Left manager'};
  }
  if (!room) return {points:patch(a,b)};
  if (spec.type==='fibre' && a.frame.odf && a.frame.odf===b.frame.odf)
    return {points:spoolPatch(a,b),via:'ODF spools'};
  if (spec.type==='ethernet' || (!room.runway && !legacy))
    return {points:overhead(a,b,room),via:'direct overhead'};
  return {points:room.runway && shortestRunway(room.runway,a,b),via:'overhead runway'};
}

// Keep unavailable links editable after equipment or the runway has been removed.
function route(cable,lookup,room,localName,track) {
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
  const {points,via,error}=routePath(a,b,spec,room,cable.type===fibre.id,track);
  if (error) return {...result,error};
  if (!points) return {...result,error:'Fit a runway with at least two exits'};
  const used=Math.round(pathLength(points)+a.bootLength+b.bootLength);
  return {...result,via,points,used,spare:cable.length-used};
}

// Store each physical position once, then resolve only the linked endpoints.
function indexPorts(lookup,rack,frame,id) {
  for (const port of connectionPorts(rack,id)) if (port.end.device) {
    port.rackName=displayName(rack);
    if (id!==undefined) port.title=[port.rackName,port.device,port.label].join(' · ');
    lookup.set(portKey(port.end),{port,frame});
  }
}

// Resolve local patch cords in either rack coordinates or a room placement.
function localRoutes(rack,frame=transform(rack)) {
  if (!rack.cables?.length) return [];
  const lookup=new Map();
  indexPorts(lookup,rack,frame);
  // Separate the vertical runs of patches sharing the same manager.
  const groups={left:[],right:[]};
  for (const cable of rack.cables) if (cable.managerSide) groups[cable.managerSide].push(cable);
  const tracks=new Map();
  for (const group of Object.values(groups)) patchTracks(group,tracks);
  return rack.cables.map(cable=>route(cable,lookup,undefined,displayName(rack),tracks.get(cable)));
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
export function rackRoutes(id,racks,rooms,preferredRoom) {
  const rack=racks.get(id),frame=transform(rack);
  // Carry the fitted manager positions into the isolated rack, keeping
  // the path in rack coordinates even when the room is rotated.
  if (rack.cables?.some(c=>c.managerSide)) {
    const room=preferredRoom??rooms.find(r=>r.places.some(p=>p.id===id));
    const place=room?.places.find(p=>p.id===id);
    if (place) frame.channels=channels(room,place,rack,transform(rack,place));
  }
  const routes=localRoutes(rack,frame);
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

import {trayFibreNumber} from './cassettes.js';
import {fibre,lcHalfPitch,cableSpec,portKey,socketKeys,socketNumbers,isDac,dacExit} from './cables.js';
import {connectionPorts,supplyPorts,supplyId,forMode,withModule} from './ports.js';
import {deviceFor,frameById,managerFor} from './catalog.js';
import {chassis,span,itemAt,postOffset,centreY,mountZ,facing,sideOf} from './mounting.js';
import {pitch,baseHeight,frameHeight,displayName} from './rack.js';
import {outletRadius,profile,radius} from './runway.js';
import {aroundSide,climb,curve,distance,offset,overheadHeight,pathLength,supportPoint} from './cable-path.js';
import {powerRoute,tracePower,assignFloorFeeds} from './power-routes.js';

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
  const y=place && !place.manager?baseHeight(rack):0;
  return {
    // Transform a local point and preserve its height relative to U1.
    world:([a,b,d])=>[x+c*a+s*d,y+b,z-s*a+c*d],
    // Undo the room rotation for a cable cropped to a single rack.
    local:([a,b,d])=>[c*(a-x)-s*(d-z),b-y,s*(a-x)+c*(d-z)],
    odf:place?.odf?place:null,model:frame,rack,index,dx,dz,
    base:y,width:rack.width,normal:[s,c],top:place?.manager?place.height:y+frameHeight(rack)-baseHeight(rack)
  };
}

// Resolve each end afresh on every layout change. Never retarget a replacement at the same U.
function endpoint(port,frame,termination,mode) {
  if (!port) return null;
  const [s,c]=frame.normal;
  const normal=(port.lateral?[c,-s]:frame.normal).map(v=>v*port.sign);
  const point=frame.world(port.point),bootLength=port.bootLength??fibre.bootLength;
  // Keep the cage centre for picking. A BiDi module uses one LC socket
  // at the side, so the jacket leaves that socket along the module axis.
  // A clipped rack view inherits the offset and transforms it afresh.
  const jackOffset=port.jackOffset??(mode==='simplex' && termination?.startsWith('LC/') &&
    port.end.bank!=='panel' ? (port.inverted?lcHalfPitch:-lcHalfPitch) : 0);
  const boot=port.down?offset(point,normal,0,-bootLength):offset(point,normal,bootLength);
  boot[0]+=jackOffset*normal[1];
  boot[2]-=jackOffset*normal[0];
  return {...port,termination,frame,point,normal,bootLength,boot,jackOffset};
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
    if (!['bundle','aoc','fibre'].includes(cable.type)) continue;
    for (const end of cable.ends) {
      const {port,frame}=lookup.get(portKey(end))??{};
      // OLT uplinks leave beside the SFP cages. Prefer the right-hand
      // open manager on this end only, leaving the switch drop automatic.
      if (cable.type==='fibre') {
        if (end.bank!=='SFP+' || !port?.item || port.sign<0 ||
            !deviceFor(port.item).geometry.ports?.some(bank=>bank.interface==='PON') ||
            !frame.channels?.some(m=>m.x>0 && !m.covered)) continue;
        port.managerSide='right';
      }
      const side=port?.managerSide ?? cable.managerSide;
      if (side && port && (cable.type!=='bundle' || port.role==='modular')) {
        const key=end.rack+'/'+side;
        if (!feeds.has(key)) feeds.set(key,[]);
        feeds.get(key).push(port);
      }
      if (!port?.lateral || !frame.odf) continue;
      if (!bays.has(frame)) bays.set(frame,[]);
      bays.get(frame).push({port,diameter:cable.diameter});
    }
  }
  // Separate feeds sharing one selected manager, including ports
  // with the same module number on different chassis.
  for (const group of feeds.values()) {
    group.sort((a,b)=>a.point[1]-b.point[1] || a.point[0]-b.point[0]);
    group.forEach((p,i)=>{
      // Spread paired uplinks over several depths so the two jackets
      // do not merge into a single ribbon at the manager entrance.
      const lanes=p.managerSide?Math.min(6,group.length):group.length;
      p.track=(i%lanes-(lanes-1)/2)/Math.max(1,lanes-1);
      if (p.managerSide) p.trackDepth=Math.floor(i/lanes)*8;
    });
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
    result.push({placement:m,x,z,width:m.width,height:m.height,depth:m.depth,covered:managerFor(m.width).covered});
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

// Match the physical mouth to an opening in rack coordinates. The
// manager may be rotated with either side row or project into the aisle.
function aboveManager(frame,manager,mouth) {
  const [x,,z]=frame.local(mouth);
  return Math.abs(x-manager.x)<manager.width/2 && Math.abs(z-manager.z)<manager.depth/2;
}
function usesManager(port) {
  return port.frame.channels?.length && (port.type==='bundle' || (port.type==='fibre' && port.sign>0));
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
  const m=options.find(m=>aboveManager(frame,m,mouth)) ??
    options.reduce((a,b)=>score(a)<score(b)?a:b);
  const side=Math.sign(m.x),columns=Math.max(1,Math.floor(m.width/80));
  const column=side*(columns-1)*(m.width-8)/(2*columns);
  const usable=m.width/columns-58;
  const spread=port.track!=null && (!rear || m.covered)
    ? port.track*usable : rear?((port.end.port-1)%6-2.5)*6:0;
  const x=m.x-column+spread,front=m.z+m.depth/2-42;
  const lane=front-(port.trackDepth??(port.end.port%3)*8);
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
  // Both channel sizes feed straight through the open top. Guard points
  // keep the long vertical section tangent until it clears the fingers.
  const high=frame.world([x,top,lane]),above=frame.world([x,top+85,lane]);
  const turn=Math.max(0,Math.min(70,(mouth[1]-above[1])*.45));
  return [...parts,high,...curve(above,offset(above,frame.normal,0,turn),offset(mouth,frame.normal,0,-turn),mouth)];
}

// Rear splices rise behind the frame before turning towards a front drop.
// A single diagonal from a low cassette would pass through the other trays.
function rise(port,mouth,normal,bend) {
  if (port.guide) return guidedRise(port,mouth);
  const {boot,frame}=port;
  if (usesManager(port))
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
  const targets=(port.type==='bundle' || port.managerSide) && port.frame.channels?.length
    ? availableChannels(port).map(m=>port.frame.world([m.x,0,m.z+m.depth/2])):[port.point];
  const gap=exit=>Math.min(...targets.map(([x,,z])=>Math.hypot(exit.mouth[0]-x,exit.mouth[2]-z)));
  const ranked=exits.map(exit=>({exit,gap:gap(exit)}))
    .sort((a,b)=>a.gap-b.gap);
  // A nearby outlet around the corner can give a shorter route, but
  // leaves an exposed diagonal from the top of the cable manager.
  if (usesManager(port)) {
    const managers=availableChannels(port);
    const aligned=exits.filter(e=>managers.some(m=>aboveManager(port.frame,m,e.mouth)));
    if (aligned.length) return {local:new Set(aligned),alternate:ranked.find(d=>!aligned.includes(d.exit))?.exit};
  }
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

// A rear feed-through can also serve its neighbour without climbing to the ceiling.
// Match the physical manager from both racks, independent of the row rotation.
function sharedCopper(a,b) {
  const [rear,peer]=a.end.bank==='rear'?[a,b]:[b,a];
  if (rear.end.bank!=='rear' || rear.sign!==-1 || peer.lateral) return;
  const manager=peer.frame.channels?.find(m=>!m.covered && rear.frame.channels?.some(n=>
    m.placement===n.placement && Math.sign(m.x)!==Math.sign(n.x)));
  if (manager) return {rear,peer,manager};
}

// A front management plug turns straight up into the brush immediately
// above its chassis. Keep the opening in the plug's vertical plane so it
// can share the brush with a DAC without crossing the adjacent cages.
function managementBrush(a,b) {
  const [peer,source]=a.end.bank==='MGMT'?[a,b]:[b,a];
  if (peer.end.bank!=='MGMT' || peer.sign<0 || sideOf(peer.item)!=='front' ||
      !['rear','RJ45'].includes(source.end.bank)) return;
  const {frame}=peer;
  const brush=itemAt(frame.rack,peer.item.u+span(peer.item.type));
  if (brush?.type!=='brush' || facing(brush)<0) return;
  const boot=frame.local(peer.boot),y=centreY(brush),z=mountZ(frame.rack,brush);
  const x=Math.max(-198,Math.min(198,boot[0]));
  const front=boot[2]+Math.min(65,(y-boot[1])*.7);
  const loop=curve(boot,[boot[0],boot[1],front],[x,y,front],[x,y,z]);
  loop.push([x,y,z-18]);
  return {source,peer,loop,via:'U'+brush.u+' passthrough'};
}

// A rear coupler already faces the back of the rack. Cross behind the
// equipment at coupler height, descend and enter the brush from behind.
function rearToBrush({source,peer,loop,via},track) {
  const {frame}=peer;
  const start=frame.local(source.boot),[x,y,z]=loop.at(-1);
  const [sx,sy,sz]=start;
  // Only clear chassis along this drop. The much deeper batteries at
  // the foot of a rack can otherwise push an upper lead through the wall.
  const low=Math.min(y,sy)+frame.base,high=Math.max(y,sy)+frame.base;
  function clearance(f) {
    let back=-f.rack.depth/2;
    for (const item of f.rack.items) {
      const box=chassis(f.rack,item);
      if (f.base+(box.u-1)*pitch<=high && f.base+(box.top-1)*pitch>=low)
        back=Math.min(back,box.min);
    }
    return frame.local(f.world([0,0,back]))[2];
  }
  const lane=(track.layer*track.perLayer+track.slot)*track.spacing;
  const depth=Math.min(sz,z,clearance(frame),clearance(source.frame))-65-lane;
  const sign=Math.sign(y-sy),bend=Math.min(45,Math.abs(y-sy)/3);
  const across=Math.sign(x-sx),k=.552285*bend;
  const rise=[x,y-sign*bend,depth],exit=[x,y,depth+bend];
  let path;
  if (bend && Math.abs(x-sx)>2*bend) {
    // For adjacent racks, clear both rear uprights before crossing.
    const turn=[sx,sy,depth+bend],corner=[x-across*bend,sy,depth];
    path=[start,...curve(turn,[sx,sy,turn[2]-k],[sx+across*(bend-k),sy,depth],
      [sx+across*bend,sy,depth],8),
      ...curve(corner,[corner[0]+across*k,sy,depth],[x,sy+sign*(bend-k),depth],
        [x,sy+sign*bend,depth],8)];
  } else {
    path=curve(start,[sx,sy,depth],[x,sy,depth],[x,sy+sign*bend,depth]);
  }
  if (bend) path.push(...curve(rise,[x,rise[1]+sign*k,depth],[x,y,exit[2]-k],exit,8));
  path.push(...loop.slice().reverse());
  return {points:path.map(frame.world),via,passthrough:true};
}

// Use the same centre spacing as the oval cutouts in the manager backplate.
// Approach the nearest cutout from behind the rack, clear of the chassis.
function rearCopper(rear,peer,m,track) {
  const {frame}=peer;
  const start=frame.local(rear.boot),end=frame.local(peer.boot);
  const side=Math.sign(m.x),back=m.z-m.depth/2,edge=m.x-side*m.width/2;
  const columns=Math.max(1,Math.floor(m.width/80));
  const column=m.x-side*(columns-1)*(m.width-8)/(2*columns);
  const step=m.height/Math.max(1,Math.round(m.height/(3*pitch)));
  const y=end[1]+frame.base;
  const row=Math.min(m.height-step/2,Math.max(step/2,(Math.floor(y/step)+.5)*step));
  const gap=30+pitch*(Math.round((y-30)/pitch-.5)+.5)-frame.base;
  const x=column+(track.slot-(track.count-1)/2)*track.spacing;
  const hole=[x,row-frame.base+Math.max(-14,Math.min(14,(track.layer-(track.layers-1)/2)*track.spacing)),back];
  const sign=Math.sign(start[1]-hole[1]);
  // Both racks can have deep hardware extending beyond the rear posts.
  const behind=f=>Math.min(...f.rack.items.map(i=>chassis(f.rack,i).min));
  const rearDepth=rear.frame===frame?back:frame.local(rear.frame.world([0,0,behind(rear.frame)]))[2];
  const depth=Math.min(back,start[2],behind(frame),rearDepth)-50-track.layer*track.spacing;
  if (peer.sign<0) {
    // A rear network card stays behind the uprights for the entire drop.
    const mid=[x,(start[1]+end[1])/2,depth];
    return curve(start,[start[0],start[1],depth],[x,start[1],depth],mid)
      .concat(curve(mid,[x,end[1],depth],[end[0],end[1],depth],end).slice(1)).map(frame.world);
  }
  const bend=Math.min(45,Math.abs(start[1]-hole[1])/2);
  // Keep the horizontal run above (or below) the adjacent equipment.
  const turn=[x,start[1]-sign*bend,depth];
  const approach=curve(start,[start[0],start[1],depth],[x,start[1],depth],turn);
  const entry=curve(turn,[x,turn[1]-sign*bend,depth],[x,hole[1],depth],hole);
  // Leave through the side finger gap in front of the mounting post.
  const lane=Math.min(m.z+m.depth/2-42,Math.max(m.z+32,end[2]-8));
  const exit=[edge,gap,lane];
  const inside=curve(hole,[x,hole[1],back+65],[x,gap,lane],exit);
  const lead=curve(exit,[edge-side*32,gap,lane],[end[0],end[1],end[2]+50],end);
  // Clear the occupied optic cages on the way back to the management input.
  if (peer.end.bank==='MGMT' && frame.rack.style==='four-post') {
    lead.forEach((p,i)=>{
      const t=i/(lead.length-1),bow=16*t*t*(1-t)*(1-t);
      p[1]-=16*bow;
      p[2]+=30*bow;
    });
  }
  return approach.concat(entry.slice(1),inside.slice(1),lead.slice(1)).map(frame.world);
}

function frontApproach(boot,edge,side,y,lane,reach,drop) {
  const [bx,by,bz]=boot;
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
  return approach;
}

// Aligned front ports can cross one shared manager through matching finger
// gaps. Explicit side choices and links across the room still use the runway.
function acrossManager(a,b) {
  if (a.sign<0 || b.sign<0 || Math.abs(a.boot[1]-b.boot[1])>pitch/2) return;
  const shared=a.frame.channels?.find(m=>b.frame.channels?.some(n=>
    m.placement===n.placement && Math.sign(m.x)!==Math.sign(n.x)));
  if (!shared) return;
  const first=30+pitch/2;
  const height=first+pitch*Math.round(((a.boot[1]+b.boot[1])/2-first)/pitch);
  if (height<first || height>shared.height-18) return;
  const side=Math.sign(shared.x),y=height-a.frame.base;
  // Stacked upper/lower pairs enter the same gap at different depths.
  const lane=shared.z+shared.depth/2-45+(a.inverted?-5:5);
  const lead=(port,sign)=>frontApproach(a.frame.local(port.boot),
    shared.x-sign*shared.width/2,sign,y,lane,25,15);
  return lead(a,side).concat(lead(b,-side).reverse()).map(a.frame.world);
}

// Enter through a gap between the manager fingers, run vertically inside
// the channel, then turn back to the other port at its own mounting height.
function managedPatch(a,b,manager,track,brush) {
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
    const y=(port===brush?.peer?brush.loop.at(-1)[1]:frame.local(port.boot)[1])+frame.base;
    const first=30+pitch/2;
    const last=first+pitch*Math.floor((manager.height-first-18)/pitch);
    return Math.max(first,Math.min(last,first+pitch*Math.round((y-first)/pitch)))-frame.base;
  };
  const gapA=gap(a),gapB=gap(b);
  const direction=Math.sign(gapB-gapA);
  const start=gapA+(direction===1?-entry:entry);
  const end=gapB+(direction===-1?-entry:entry);
  const bend=Math.min(fibre.bend,Math.abs(x-edge)*.85,Math.abs(end-start)/2);
  // Rear sockets must clear the back of the chassis before coming forward
  // in the gap beside it. Enter through the side fingers, never the backplate.
  function rearLead(boot,y,sign) {
    const [bx,by,bz]=boot;
    const back=front-manager.depth;
    const entryZ=back+Math.min(52,manager.depth*.25);
    const clearance=edge-side*15;
    const corner=[clearance,y,Math.min(bz-12,entryZ-65)];
    const approach=curve(boot,[bx,by,bz-fibre.bend],[clearance,y,corner[2]-75],corner);
    const opening=[edge,y,entryZ];
    const inside=curve(corner,[clearance,y,entryZ-22],[edge-side*14,y,entryZ],opening);
    // Sweep towards the front lane inside the channel, finishing vertically
    // so the same run works with the patch endpoints in either order.
    const radius=Math.min(Math.abs(x-edge),Math.abs(lane-entryZ)*.45);
    const turn=curve(opening,[edge+side*radius,y,entryZ],
      [x,y,lane-radius],[x,y+sign*bend,lane]);
    return approach.concat(inside.slice(1),turn.slice(1));
  }
  function lead(port,y,sign) {
    if (port===brush?.peer) {
      // A front switch still feeds the vertical manager. Use a finger
      // gap behind the mounting rail to reach the open U at the brush.
      const [bx,by,bz]=brush.loop.at(-1);
      const inner=Math.min(bz-40,manager.z+manager.depth*.1);
      const opening=[edge,y,inner];
      return brush.loop.concat(
        curve(brush.loop.at(-1),[bx,by,inner],[edge-side*60,y,inner],opening).slice(1),
        curve(opening,[x,y,inner],[x,y,lane],[x,y+sign*bend,lane]).slice(1));
    }
    const boot=frame.local(port.boot);
    if (port.sign<0) return rearLead(boot,y,sign);
    const approach=frontApproach(boot,edge,side,y,lane,reach,drop);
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
  // Short jumpers between adjacent rows loop out from the two boots.
  if (a.type==='ethernet' && distance(a.boot,b.boot)<125) {
    const reach=Math.min(64,20+distance(a.boot,b.boot)*.45);
    return curve(a.boot,offset(a.boot,a.normal,reach),offset(b.boot,b.normal,reach),b.boot);
  }
  const sag=Math.min(180,50+distance(a.boot,b.boot)*.18);
  return curve(a.boot,offset(a.boot,a.normal,120,-sag),offset(b.boot,b.normal,120,-sag),b.boot,40);
}

// Pack cross-connects along each drum's axis, between its two retaining
// flanges. Duplex pairs can twist on the way up, so reserve both diameters.
function spoolTracks(cables,lookup) {
  const groups=new Map(),tracks=new Map();
  for (const cable of cables) {
    if (cable.type!=='fibre' && cable.type!==fibre.id) continue;
    const [a,b]=cable.ends.map(end=>lookup.get(portKey(end)));
    const odf=a?.frame.odf;
    if (!odf || odf!==b?.frame.odf || a.frame.index===b.frame.index) continue;
    const {port,frame}=a.frame.index===0?a:b;
    const {diameter,mode}=cableSpec(cable);
    if (!groups.has(frame)) groups.set(frame,[]);
    groups.get(frame).push({cable,port,width:diameter*(mode==='duplex'?2:1)});
  }
  for (const [{model},runs] of groups) {
    const {spools,depth}=model,gap=.45;
    const usable=spools.length-20,centre=17-depth/2+(spools.length+10)/2;
    // Keep adjacent sockets together, independent of cable order or A/B direction.
    runs.sort((a,b)=>a.port.point[1]-b.port.point[1] || a.port.point[2]-b.port.point[2] ||
      a.port.end.port-b.port.end.port);
    let radius=spools.radius+2;
    for (let start=0;start<runs.length;) {
      let end=start,span=0,thickest=0;
      while (end<runs.length) {
        const {width}=runs[end];
        if (end>start && span+gap+width>usable) break;
        span+=width+(end>start?gap:0);
        thickest=Math.max(thickest,width);
        end++;
      }
      let z=centre-span/2;
      for (;start<end;start++) {
        const {cable,width}=runs[start];
        tracks.set(cable,{z:z+width/2,radius:radius+width/2});
        z+=width+gap;
      }
      radius+=thickest+gap;
    }
  }
  return tracks;
}

const drumTop=column=>column.first+(column.count-1)*column.pitch;

// Work from each bay up to the same crown, in unrotated frame coordinates.
function spoolPatch(a,b,track) {
  if (a.frame.index===1) return spoolPatch(b,a,track).reverse();
  const {frame}=a,{radius,z}=track;
  const {columns}=frame.model.spools;
  const top=Math.max(drumTop(columns.find(c=>c.x===0)),a.boot[1]+12-radius,b.boot[1]+12-radius);
  const world=([x,y,z])=>frame.world([x-frame.dx,y-frame.base,z-frame.dz]);
  function lead(port,side) {
    const [x,y,localZ]=frame.local(port.boot);
    const boot=[x+frame.dx,y+frame.base,localZ+frame.dz];
    const start=[boot[0]-side*fibre.bend,boot[1],boot[2]];
    const drum=columns.find(c=>Math.sign(c.x)===side);
    const height=drumTop(drum);
    const arc=angle=>[side*radius*Math.cos(angle),top+radius*Math.sin(angle),z];
    const rise=top-boot[1];
    let points,angle;
    if (boot[1]+fibre.bend<height) {
      // The straight between the side and centre drums is tangent to both.
      const lane=drum.x+side*radius;
      points=curve(boot,start,[lane,boot[1]+fibre.bend*.4,z],[lane,boot[1]+fibre.bend,z]);
      angle=Math.atan2(Math.abs(drum.x),top-height);
      for (let i=0;i<=10;i++) {
        const t=angle*i/10;
        points.push([drum.x+side*radius*Math.cos(t),height+radius*Math.sin(t),z]);
      }
      points.push(arc(angle));
    } else {
      // A high tray can approach the crown directly without dipping down.
      angle=Math.max(0,Math.min(1,1-rise/(2*fibre.bend)))*Math.PI/2;
      const contact=arc(angle);
      const tangent=Math.min(fibre.bend,(contact[1]-boot[1])/Math.max(.01,Math.cos(angle)));
      points=curve(boot,start,[contact[0]+side*tangent*Math.sin(angle),contact[1]-tangent*Math.cos(angle),z],contact);
    }
    const steps=Math.ceil(16*(1-angle*2/Math.PI));
    for (let i=1;i<=steps;i++) points.push(arc(angle+(Math.PI/2-angle)*i/steps));
    return points;
  }
  return lead(a,-1).concat(lead(b,1).slice(0,-1).reverse()).map(world);
}

// Choose a path only after both ends have been resolved. Legacy optical
// links require a runway, while newer room patches can go directly overhead.
function routePath(a,b,spec,room,legacy,track) {
  if (spec.type==='power') return powerRoute(a,b,spec,room);
  const brush=spec.type==='ethernet' && track && managementBrush(a,b);
  if (brush && brush.source.end.bank==='rear' && brush.source.sign<0) {
    const result=rearToBrush(brush,track);
    if (brush.source!==a) result.points.reverse();
    return result;
  }
  if (!room && spec.managerSide) {
    a.managerSide=spec.managerSide;
    const [manager]=availableChannels(a);
    if (!manager) return {error:'No '+spec.managerSide+' manager on this rack. Fit one in the room or choose Direct.'};
    if (a.lateral || b.lateral) return {error:'Choose front or rear ports for a side manager.'};
    const via=spec.managerSide==='right'?'Right manager':'Left manager';
    if (spec.type==='ethernet' && !manager.covered && a.sign!==b.sign) {
      const points=a.sign<0?rearCopper(a,b,manager,track):rearCopper(b,a,manager,track).reverse();
      return {points,via:via+' · rear opening'};
    }
    return {points:managedPatch(a,b,manager,track,brush),via:brush?via+' · '+brush.via:via,passthrough:!!brush};
  }
  if (!room) return {points:patch(a,b)};
  if (spec.type==='ethernet' && track) {
    const {rear,peer,manager}=sharedCopper(a,b);
    const points=rearCopper(rear,peer,manager,track);
    return {points:rear===a?points:points.reverse(),via:peer.sign<0?'Between racks · rear':'Shared manager · rear opening'};
  }
  if (spec.type==='aoc' && !spec.managerSide) {
    const points=acrossManager(a,b);
    if (points) return {points,via:'Shared manager'};
  }
  // A room AOC can specify the same aisle-relative side at both ends.
  if (spec.type==='aoc' && spec.managerSide) {
    for (const port of [a,b]) {
      port.managerSide=spec.managerSide;
      if (port.sign<0 || !availableChannels(port).length)
        return {error:'Choose front ports with a '+spec.managerSide+' manager at both ends or use Automatic.'};
    }
  }
  if (spec.type==='fibre' && track)
    return {points:spoolPatch(a,b,track),via:'ODF spools'};
  if (spec.type==='ethernet' || (!room.runway && !legacy))
    return {points:overhead(a,b,room),via:'direct overhead'};
  return {points:room.runway && shortestRunway(room.runway,a,b),via:'overhead runway'};
}

// Look for a clear horizontal passage between neighbouring four-post racks.
// Work in rack coordinates so a rotated row behaves exactly like a front row.
function brushPassage(a,b) {
  const left=a.frame,right=b.frame;
  if (left===right || a.sign<0 || b.sign<0 || distance(left.normal,right.normal)>0 ||
      [left,right].some(f=>f.rack.style!=='four-post')) return;
  const [dx,,dz]=left.local(right.world([0,0,0]));
  const gap=Math.abs(dx)-(left.width+right.width)/2;
  if (Math.abs(dz)>1 || gap<0 || gap>300) return;
  const side=Math.sign(dx);
  const brushes=frame=>frame.rack.items.filter(i=>i.type==='brush' && sideOf(i)==='front' && facing(i)>0)
    .map(i=>({u:i.u,y:frame.base+centreY(i),z:mountZ(frame.rack,i)}));
  const targets=brushes(right);
  let best;
  for (const from of brushes(left)) for (const to of targets) {
    if (Math.abs(from.y-to.y)>1) continue;
    const score=Math.abs(from.y-a.point[1])+Math.abs(to.y-b.point[1]);
    if (!best || score<best.score) best={from,to,score};
  }
  if (!best) return;
  // Clear the back of an intervening manager but stay forward of the rear posts.
  const channel=left.channels?.find(m=>Math.sign(m.x)===side);
  const bridge=channel?Math.min(0,channel.z-channel.depth/2-25):0;
  if ([left,right].some(f=>bridge<90-f.rack.depth/2)) return;
  const {from,to}=best;
  return {from,to,side,bridge,via:a.rackName+' U'+from.u+' passthrough → '+b.rackName+' U'+to.u+' passthrough'};
}

// Enter each brush perpendicular to the face, then turn along the empty U.
// The legs remain separated in depth across the shared span.
function throughBrushes(a,b,start,passage,lane,tailOffset) {
  const {from,to,side,bridge}=passage;
  function lead(frame,boot,brush,sign,shift) {
    const local=frame.local(boot);
    // Stay in the plug's vertical plane until behind the 405 mm brush.
    // Keep a little clearance from the solid end plates for outer cages.
    const x=Math.max(-198,Math.min(198,local[0]+shift));
    const y=brush.y-frame.base,z=bridge+lane;
    const opening=[x,y,brush.z],back=[x,y,brush.z-18];
    // Separate the tails vertically behind the brush so their turns cannot cross.
    const level=y+Math.max(-10,Math.min(10,lane));
    const end=[sign*(frame.width/2-36),level,z];
    // Nest short loops inside longer ones when two sockets are stacked.
    const reach=Math.min(65,Math.abs(y-local[1])*.7);
    const front=local[2]+reach;
    const entry=curve(local,[x,local[1],front],[x,y,front],opening);
    const turn=curve(back,[x,level,z],[x,level,z],end);
    return entry.concat(turn).map(frame.world);
  }
  const first=lead(a.frame,start,from,side,0),last=lead(b.frame,b.boot,to,-side,tailOffset);
  const p=first.at(-1),q=last.at(-1);
  const across=[a.normal[1]*side,-a.normal[0]*side],reach=distance(p,q)/3;
  const span=curve(p,offset(p,across,reach,-9),offset(q,across,-reach,-9),q);
  return first.concat(span.slice(1,-1),last.reverse());
}

// Twinax jackets leave a common strain relief side by side. Fan out to the
// physical sockets in order, retaining one logical cable and one length.
function directAttach(result,spec,lookup) {
  const [a,b]=result.ports;
  const ends=socketNumbers(b.end,spec.mode);
  const tails=ends.map(port=>{
    const entry=lookup.get(portKey({...b.end,port}));
    return entry && endpoint(entry.port,entry.frame);
  });
  if (tails.some(p=>!p)) return {...result,error:'Breakout requires four consecutive SFP sockets.'};
  const passage=brushPassage(a,b);
  const paths=tails.map((tail,i)=>{
    const start=dacExit(a,i,tails.length,spec.diameter);
    if (passage) {
      // The QSFP exits are already spaced. Only split SFP tails sharing a column.
      const spacing=spec.diameter+1;
      const column=tails.filter(p=>p.point[0]===tail.point[0] && p.point[2]===tail.point[2]);
      const shift=(column.indexOf(tail)-(column.length-1)/2)*spacing;
      return throughBrushes(a,tail,start,passage,(i-(tails.length-1)/2)*spacing,shift);
    }
    const span=distance(start,tail.boot);
    const reach=Math.min(165,50+span*.16);
    const sag=Math.min(185,30+span*.17)+(i%2?-3:3);
    if (distance(a.normal,tail.normal)>0 && a.frame===tail.frame)
      return aroundSide({...a,boot:start},tail);
    return curve(start,offset(start,a.normal,reach,-sag),
      offset(tail.boot,tail.normal,reach+i*4,-sag),tail.boot,48);
  });
  // Each leg must reach its own cage. Adding the four runs would quadruple the order length.
  const used=Math.ceil(Math.max(...paths.map((path,i)=>pathLength(path)+a.bootLength+tails[i].bootLength)));
  const sockets=[a,...tails];
  return {...result,points:paths[0],paths,sockets,plugs:sockets,used,spare:spec.length-used,via:passage?.via??'Direct copper'};
}

// Keep unavailable links editable after equipment or the runway has been removed.
function route(cable,lookup,room,localName,track) {
  const spec=cableSpec(cable);
  const ports=spec.ends.map(end=>{
    const found=lookup.get(portKey(end));
    if (!found) return null;
    const port=forMode(withModule(found.port,spec.type),spec.mode);
    return endpoint(port,found.frame,end.termination,spec.mode);
  });
  const [a,b]=ports;
  const result={cable,ports,room,localName};
  if (!a || !b) return {...result,error:'Device or port missing · reconnect or remove'};
  if (isDac(spec.type)) {
    if (!spec.managerSide) return directAttach(result,spec,lookup);
    // Single SFP+ DACs can share the same local manager tracks as patch leads.
    const {points,via,error}=routePath(a,b,spec,room,false,track);
    if (error) return {...result,error};
    const used=Math.ceil(pathLength(points)+a.bootLength+b.bootLength);
    return {...result,points,paths:[points],sockets:ports,plugs:ports,via,used,spare:spec.length-used};
  }
  if (spec.type==='aoc' ? ports.some(p=>p.end.bank!=='SFP28') :
      ports.some(p=>p.type!==spec.type || (p.fixed && p.fixed!==p.termination)))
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
  const {points,via,error,passthrough}=routePath(a,b,spec,room,cable.type===fibre.id,track);
  if (error) return {...result,error};
  if (!points) return {...result,error:'Fit a runway with at least two exits'};
  const used=Math.round(pathLength(points)+a.bootLength+b.bootLength);
  return {...result,via,points,passthrough,used,spare:cable.length-used};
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
  const groups={left:[],right:[],leftRear:[],rightRear:[]};
  for (const cable of rack.cables) if (cable.managerSide) {
    const rear=cable.type==='ethernet' && cable.ends.some(end=>end.bank==='rear');
    groups[cable.managerSide+(rear?'Rear':'')].push(cable);
  }
  const tracks=new Map();
  for (const group of Object.values(groups)) patchTracks(group,tracks);
  return rack.cables.map(cable=>route(cable,lookup,undefined,displayName(rack),tracks.get(cable)));
}

// Front and rear jacks with the same panel number are electrically continuous.
// Keep the two replaceable leads separate, deriving the far end on every edit.
function traceCouplers(routes) {
  const jacks=new Map();
  for (const link of routes) {
    if (link.error || link.cable.type!=='ethernet') continue;
    for (const [i,p] of link.ports.entries()) {
      if (!['front','rear'].includes(p.end.bank)) continue;
      const key=portKey({...p.end,rack:p.frame.rackId,bank:undefined});
      const other=jacks.get(key),peer=link.ports[1-i];
      // A fitted rear patch always supersedes the panel's external legend.
      if (p.end.bank==='front' && p.item.externalPeers?.[p.end.port])
        link.through=p.item.externalPeers[p.end.port];
      if (other && other.link!==link) {
        link.through=other.peer.title;
        other.link.through=peer.title;
      } else jacks.set(key,{link,peer});
    }
  }
}

// The Incoming bay is the street boundary. Index only valid cross-patches
// on this frame, including both sockets of a duplex lead in either direction.
function streetFeeds(routes) {
  const feeds=new Map();
  for (const route of routes) {
    const {cable,ports,error}=route;
    if (error || cable.type!=='fibre') continue;
    const [a,b]=ports;
    if (!a.frame.odf || a.frame.odf!==b.frame.odf || a.frame.index===b.frame.index) continue;
    const outgoing=a.frame.index===1?a:b;
    const incoming=outgoing===a?b:a;
    const service=incoming.tag?.service?.replace(/\s*·\s*\d+F$/i,'').trim();
    const first=trayFibreNumber(incoming);
    const keys=socketKeys(outgoing.end,cable.mode);
    for (const [offset,key] of keys.entries()) {
      feeds.set(key,{route,incoming,offset,service,first});
    }
  }
  return feeds;
}

// Keep the selected strand when a simplex service shares a duplex patch.
// Never combine two unrelated simplex leads into one duplex flight.
function incomingPatch(feeds,other,n,mode) {
  if (other.role!=='cassette') return;
  const feed=feeds.get(spliceKey(other.end,n));
  if (!feed) return;
  const {route,incoming,offset,service,first}=feed;
  const pair=mode==='duplex';
  if (pair && feeds.get(spliceKey(other.end,n+1))?.route!==route) return;
  const fibre=start=>'F'+(start+offset)+(pair?'–'+(start+offset+1):'');
  const location=[incoming.rackName+' › U'+incoming.item.u,incoming.routeLabel,fibre(incoming.number)];
  const spine=[service,first===null?null:fibre(first)].filter(Boolean).join(' ');
  const title=location.join(' · ')+(spine?' › '+spine:'');
  return {route,incoming,title,offset};
}

// A trunk port represents one 24-fibre row of panel sockets.
export function spliceKey(end,n) {
  return portKey({...end,bank:'panel',port:(end.port-1)*24+n});
}

// Splices preserve fibre numbers across a bundle. Store only derived trace
// information on routes, never additional edges in the saved layout.
export function bundleFibres(routes) {
  const splices=new Map();
  for (const link of routes) {
    if (link.error || link.cable.type!=='bundle') continue;
    for (const [i,port] of link.ports.entries()) {
      const other=link.ports[1-i];
      for (let n=1;n<=24;n++) {
        splices.set(spliceKey(port.end,n),{other,n,cable:link.cable,trunk:link});
      }
    }
  }
  return splices;
}

// Use the same strand index as the incoming cable table.
function traceSplices(routes,lookup) {
  const splices=bundleFibres(routes),feeds=streetFeeds(routes);
  for (const link of routes) {
    if (link.error || link.cable.type!=='fibre') continue;
    for (const [index,port] of link.ports.entries()) {
      const splice=splices.get(portKey({...port.end,rack:port.frame.rackId}));
      if (!splice) continue;
      const {n,other,cable,trunk}=splice;
      const fibres=link.cable.mode==='duplex'?n+'–'+(n+1):String(n);
      // Keep this on the trace so a cropped rack retains the room's far end.
      const streetPatched=other.role==='cassette' && feeds.has(spliceKey(other.end,n));
      // Address the actual patch face, independently of service labels or bundle capacity.
      const found=lookup.get(spliceKey(other.end,n));
      const socket=found && endpoint(forMode(found.port,link.cable.mode),found.frame);
      const panel=other.role==='cassette'?other.routeLabel:other.device+' · '+other.routeLabel;
      const title=other.rackName+' › '+panel+' · F'+fibres;
      const patch=incomingPatch(feeds,other,n,link.cable.mode);
      (link.splices??=[]).push({index,cable,trunk,other,socket,title,streetPatched,patch});
    }
  }
}

// Include both linked ODF bays using the same reference system as the editor.
export function roomRoutes(room,racks) {
  const routes=[],lookup=new Map();
  const linked=new Set(room.cables?.flatMap(c=>c.ends.map(end=>end.rack)));
  for (const place of room.places) {
    if (place.powerId) {
      const frame=transform(place,place);
      frame.rackId=supplyId(place);
      for (const port of supplyPorts(place)) lookup.set(portKey(port.end),{port,frame});
    }
    const ids=place.bays??(place.id?[place.id]:[]);
    ids.forEach((id,index)=>{
      const rack=racks.get(id),frame=transform(rack,place,index);
      frame.rackId=id;
      frame.floorPort=place.floorPort;
      frame.room=room;
      if (!place.odf) frame.channels=channels(room,place,rack,frame);
      routes.push(...localRoutes(rack,frame));
      if (linked.has(id)) indexPorts(lookup,rack,frame,id);
    });
  }
  assignGuides(room.cables??[],lookup);
  assignFloorFeeds(room.cables??[],end=>lookup.get(portKey(end)));
  const tracks=spoolTracks(room.cables??[],lookup);
  const rearRuns=new Map();
  for (const cable of room.cables??[]) {
    if (cable.type!=='ethernet' || !cable.ends.some(e=>e.bank==='rear')) continue;
    const ends=cable.ends.map(end=>lookup.get(portKey(end)));
    if (ends.some(e=>!e)) continue;
    const shared=sharedCopper(...ends.map(e=>endpoint(e.port,e.frame)));
    if (!shared) continue;
    const key=shared.manager.placement;
    if (!rearRuns.has(key)) rearRuns.set(key,[]);
    rearRuns.get(key).push(cable);
  }
  for (const group of rearRuns.values()) patchTracks(group,tracks);
  for (const cable of room.cables??[]) routes.push(route(cable,lookup,room,undefined,tracks.get(cable)));
  traceCouplers(routes);
  traceSplices(routes,lookup);
  // Share scene references across derived routes. A flight launched from a
  // cropped rack needs the same room coordinates and bays as the 3D view.
  // A tray opened in rack view also needs the uncropped links for tracing.
  const context={room,racks,routes:()=>routes};
  for (const link of routes) link.context=context;
  tracePower(routes);
  return routes;
}

// Transform one jacket at a time so all breakout tails survive in rack view.
function clipAtRack(linePoints,p,rack,reverse) {
  const line=reverse?[...linePoints].reverse():linePoints;
  const points=[];
  for (const world of line) {
    const point=p.frame.local(world);
    const prev=points.at(-1);
    // A floor feed can step around a chassis outside the rails and
    // re-enter the same rack. Keep that entire drop in the rack view.
    const floor=p.floorTrack && world[1]<=0;
    const side=!p.floorTrack && Math.abs(point[0])>=rack.width/2;
    const top=world[1]>=p.frame.top;
    if (prev && (floor || top || side)) {
      const edge=Math.sign(point[0])*rack.width/2;
      const t=Math.min(floor?(-p.frame.base-prev[1])/(point[1]-prev[1]):1,
        top?(p.frame.top-p.frame.base-prev[1])/(point[1]-prev[1]):1,
        side?(edge-prev[0])/(point[0]-prev[0]):1);
      points.push(prev.map((v,i)=>v+t*(point[i]-v)));
      break;
    }
    points.push(point);
  }
  return points;
}

// Clip an outgoing run at the floor, top or side of its rack and retain the remote name.
export function rackRoutes(id,racks,rooms,preferredRoom) {
  const rack=racks.get(id),frame=transform(rack);
  frame.room=preferredRoom??rooms.find(r=>r.places.some(p=>p.id===id));
  // Carry the fitted manager positions into the isolated rack, keeping
  // the path in rack coordinates even when the room is rotated.
  if (rack.cables?.some(c=>c.managerSide)) {
    const room=frame.room;
    const place=room?.places.find(p=>p.id===id);
    if (place) frame.channels=channels(room,place,rack,transform(rack,place));
  }
  const routes=localRoutes(rack,frame);
  traceCouplers(routes);
  for (const room of rooms) {
    if (!room.cables?.some(c=>c.ends.some(e=>e.rack===id))) continue;
    for (const link of roomRoutes(room,racks)) {
      if (!link.room) {
        const local=routes.find(r=>r.cable===link.cable);
        if (local && (!local.fullRoute || room===preferredRoom)) local.fullRoute=link;
        if (local && link.feed) local.feed=link.feed;
        if (local && link.through) local.through=link.through;
        if (local && link.splices) local.splices=link.splices;
        continue;
      }
      const index=link.cable.ends.findIndex(e=>e.rack===id);
      if (index<0) continue;
      const p=link.ports[index],partial={...link,points:null,remote:true,fullRoute:link};
      if (p && link.points) {
        const lines=link.paths??[link.points];
        const clipped=lines.map(line=>clipAtRack(line,p,rack,index));
        partial.points=clipped[0];
        if (link.paths) partial.paths=clipped;
        const plugs=link.sockets?.filter(socket=>socket.end.rack===id)??[p];
        partial.plugs=plugs.map(socket=>endpoint({...socket,point:p.frame.local(socket.point)},transform(rack),socket.termination));
      }
      routes.push(partial);
    }
  }
  return routes;
}

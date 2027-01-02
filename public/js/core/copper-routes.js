import {portKey} from './cables.js';
import {clipLane,smoothRun,rearTail} from './rail-clips.js';
import {devices} from './catalog.js';
import {brushWidth,chassis,span,itemAt,centreY,mountZ,facing,sideOf,pitch} from './mounting.js';
import {curve,distance,offset,pathLength} from './cable-path.js';

// A rear feed-through or optical cage can reach a neighbouring front
// panel through a shared perforated manager. Respect manual runway drops.
export function sharedRearPatch(cable,lookup) {
  const optical=cable.type==='fibre';
  if (optical ? cable.ends.some(e=>e.managerSide) :
      cable.type!=='ethernet' || !cable.ends.some(e=>e.bank==='rear')) return;
  const pair=cable.ends.map(e=>lookup.get(portKey(e)));
  if (pair.some(e=>!e || e.port.lateral)) return;
  const index=pair.findIndex(({port})=>optical?port.sign<0:port.end.bank==='rear');
  if (index<0) return;
  const rear=pair[index],peer=pair[1-index];
  if (rear.port.sign!==-1 || (optical && peer.port.sign!==1)) return;
  const manager=peer.frame.channels?.find(m=>!m.covered && rear.frame.channels?.some(n=>
    m.placement===n.placement && Math.sign(m.x)!==Math.sign(n.x)));
  if (manager) return {index,manager};
}

// A model inherits passthrough behaviour from its geometry. Keep the
// opening in rack coordinates until a route crosses into another frame.
function frontBrush(item) {
  return item && devices[item.type].geometry.kind==='brush' && sideOf(item)==='front' && facing(item)>0;
}

function opening(frame,item) {
  const device=devices[item.type];
  return {u:item.u,y:centreY(item),z:mountZ(frame.rack,item),
    limit:brushWidth(device)/2-4.5,depth:device.depth+3};
}

// Both management leads and DAC tails start vertically, then enter the
// brush straight on. Never aim through a solid end plate at the extremes.
function brushEntry(boot,brush,shift=0) {
  const {limit,y,z,depth}=brush;
  const x=Math.max(-limit,Math.min(limit,boot[0]+shift));
  const front=boot[2]+Math.min(65,Math.abs(y-boot[1])*.7);
  const path=curve(boot,[boot[0],boot[1],front],[x,y,front],[x,y,z]);
  path.push([x,y,z-depth]);
  return path;
}

export function managementBrush(a,b) {
  const [peer,source]=a.end.bank==='MGMT'?[a,b]:[b,a];
  if (peer.end.bank!=='MGMT' || peer.sign<0 || sideOf(peer.item)!=='front' ||
      !['rear','RJ45'].includes(source.end.bank)) return;
  const {frame}=peer;
  const brush=itemAt(frame.rack,peer.item.u+span(peer.item.type));
  if (!frontBrush(brush)) return;
  const loop=brushEntry(frame.local(peer.boot),opening(frame,brush));
  return {source,peer,loop,via:'U'+brush.u+' passthrough'};
}

// A rear coupler already faces the back of the rack. Cross behind the
// equipment at coupler height, descend and enter the brush from behind.
export function rearToBrush({source,peer,loop,via},track,spec) {
  const {frame}=peer;
  const start=frame.local(source.boot),[x,y,z]=loop.at(-1);
  const [sx,sy,sz]=start;
  if (frame.rack.rearClips && sy>y && frame.normal.every((v,i)=>v===source.frame.normal[i])) {
    const local=frame===source.frame;
    const near=local?(frame.rack.rearClips.left?-1:1):Math.sign(sx);
    // Cross between adjacent racks below any chassis protruding above
    // the brush. Stay outside the rear rails until the final turn in.
    const above=frame.rack.items.filter(i=>i.u>peer.item.u && (i.u+span(i.type)-1)*pitch>=sy &&
      chassis(frame.rack,i).min<-frame.rack.depth/2);
    const cross=Math.min(sy,...above.map(i=>(i.u-1)*pitch-25));
    const guide=clipLane(frame,near,cross,y,'copper',spec.diameter);
    if (guide) {
      const dx=guide.x;
      const back=guide.z;
      const across=back-50-guide.slot*9;
      // A local coupler can sweep straight towards the rail. On a
      // cross-rack lead, clear the rear post before turning sideways.
      const path=local
        ? curve(start,[sx,sy,back],[dx,sy,back],[dx,sy-40,back])
        : smoothRun([start,[sx,sy,across],[sx,cross,across],[dx,cross,across],
            [dx,cross,back],[dx,cross-35,back]],26);
      path.push(...curve([dx,y+38,back],[dx,y,back],[x,y,back],[x,y,z]),
        ...loop.slice(0,-1).reverse());
      if (pathLength(path)+source.bootLength+peer.bootLength<=spec.length)
        return {points:path.map(frame.world),via:via+' · rear clips · '+guide.rail,passthrough:true};
      frame.clipLanes.pop();
    }
  }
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
export function rearPatch(rear,peer,m,track,spec) {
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
  let approach;
  if (spec.type==='fibre' && rear.frame.rack.rearClips) {
    const local=rear.frame.local(rear.boot),target=rear.frame.local(frame.world(hole));
    const guide=clipLane(rear.frame,Math.sign(target[0]),local[1],target[1],'fibre',
      spec.diameter*(spec.mode==='duplex'?2:1));
    if (guide) {
      const path=smoothRun([...rearTail(local,guide,guide.slot*7),[guide.x,target[1],guide.z],
        [target[0],target[1],guide.z],target]);
      approach=path.map(p=>frame.local(rear.frame.world(p)));
      track.clipped=guide.rail;
    }
  }
  approach??=curve(start,[start[0],start[1],depth],[x,start[1],depth],turn)
    .concat(curve(turn,[x,turn[1]-sign*bend,depth],[x,hole[1],depth],hole).slice(1));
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
  return approach.concat(inside.slice(1),lead.slice(1)).map(frame.world);
}

// Look for a clear horizontal passage between neighbouring four-post racks.
// Work in rack coordinates so a rotated row behaves exactly like a front row.
export function brushPassage(a,b) {
  const left=a.frame,right=b.frame;
  if (left===right || a.sign<0 || b.sign<0 || distance(left.normal,right.normal)>0 ||
      [left,right].some(f=>f.rack.style!=='four-post')) return;
  const [dx,,dz]=left.local(right.world([0,0,0]));
  const gap=Math.abs(dx)-(left.width+right.width)/2;
  if (Math.abs(dz)>1 || gap<0 || gap>300) return;
  const side=Math.sign(dx);
  const brushes=frame=>frame.rack.items.filter(frontBrush).map(i=>opening(frame,i));
  const targets=brushes(right);
  let best;
  for (const from of brushes(left)) for (const to of targets) {
    const y1=left.base+from.y,y2=right.base+to.y;
    if (Math.abs(y1-y2)>1) continue;
    const score=Math.abs(y1-a.point[1])+Math.abs(y2-b.point[1]);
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
export function throughBrushes(a,b,start,passage,lane,tailOffset) {
  const {from,to,side,bridge}=passage;
  function lead(frame,boot,brush,sign,shift) {
    const entry=brushEntry(frame.local(boot),brush,shift);
    const back=entry.at(-1),[x,y]=back,z=bridge+lane;
    // Separate the tails vertically behind the brush so their turns cannot cross.
    const level=y+Math.max(-10,Math.min(10,lane));
    const end=[sign*(frame.width/2-36),level,z];
    const turn=curve(back,[x,level,z],[x,level,z],end);
    return entry.concat(turn.slice(1)).map(frame.world);
  }
  const first=lead(a.frame,start,from,side,0),last=lead(b.frame,b.boot,to,-side,tailOffset);
  const p=first.at(-1),q=last.at(-1);
  const across=[a.normal[1]*side,-a.normal[0]*side],reach=distance(p,q)/3;
  const span=curve(p,offset(p,across,reach,-9),offset(q,across,-reach,-9),q);
  return first.concat(span.slice(1,-1),last.reverse());
}

// Match opposite faces by physical socket identity. A patch can bridge
// two passive panels, but a switch or an external legend ends the trace.
export function traceCouplers(routes) {
  const jacks=new Map(),adjacent=new Map();
  function join(link,other) {
    if (!adjacent.has(link)) adjacent.set(link,[]);
    adjacent.get(link).push(other);
  }
  for (const link of routes) {
    if (link.error || link.cable.type!=='ethernet') continue;
    for (const [i,p] of link.ports.entries()) {
      const {bank,port}=p.end;
      if (bank!=='front' && bank!=='rear') continue;
      const key=portKey({...p.end,rack:p.frame.rackId,bank:undefined});
      const other=jacks.get(key),peer=link.ports[1-i];
      if (bank==='front' && p.item.externalPeers?.[port]) link.through=p.item.externalPeers[port];
      if (!other) jacks.set(key,{link,peer,bank});
      else if (other.link!==link && other.bank!==bank) {
        link.through=other.peer.title;
        other.link.through=peer.title;
        join(link,other.link);
        join(other.link,link);
      }
    }
  }
  // One walk per circuit, even for a loop. Share only cable identities
  // so the path is also usable in a cropped rack with different meshes.
  for (const start of adjacent.keys()) {
    const path=[],pending=[start];
    while (pending.length) {
      const link=pending.pop(),next=adjacent.get(link);
      if (!next) continue;
      adjacent.delete(link);
      link.copperPath=path;
      path.push(link.cable);
      pending.push(...next);
    }
  }
}

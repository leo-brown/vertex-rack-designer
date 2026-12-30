import {fibre,cableSpec,portKey} from './cables.js';
import {connectionPorts,forMode} from './ports.js';
import {frameSpec} from './catalog.js';
import {baseHeight,frameHeight,displayName} from './rack.js';
import {profile,radius} from './runway.js';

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
  const frame=place?.odf?frameSpec.odf:rack;
  const dx=place?.odf?(index-.5)*(frame.width-rack.width):0;
  const dz=place?.odf?(rack.depth-frame.depth)/2:0;
  const x=place?place.x+(s?frame.depth:frame.width)/2+c*dx+s*dz:0;
  const z=place?place.z+(s?frame.width:frame.depth)/2-s*dx+c*dz:0;
  const y=place?baseHeight(rack):0;
  return {
    // Transform a local point and preserve its height relative to U1.
    world:([a,b,d])=>[x+c*a+s*d,y+b,z-s*a+c*d],
    // Undo the room rotation for a cable cropped to a single rack.
    local:([a,b,d])=>[c*(a-x)-s*(d-z),b-y,s*(a-x)+c*(d-z)],
    odf:place?.odf?place:null,index,dx,dz,
    width:rack.width,normal:[s,c],top:y+frameHeight(rack)-baseHeight(rack)
  };
}

// Resolve each end afresh on every layout change. Never retarget a replacement at the same U.
function endpoint(port,frame,termination) {
  if (!port) return null;
  const normal=frame.normal.map(v=>v*port.sign);
  const point=frame.world(port.point);
  return {...port,termination,frame,point,normal,boot:offset(point,normal,fibre.bootLength)};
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

// Rear splices rise behind the frame before turning towards a front drop.
// A single diagonal from a low cassette would pass through the other trays.
function rise(port,mouth,normal,bend) {
  const {boot,frame}=port;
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
  const [x,,z]=port.point;
  const ranked=exits.map(exit=>({exit,gap:Math.hypot(exit.mouth[0]-x,exit.mouth[2]-z)}))
    .sort((a,b)=>a.gap-b.gap);
  const local=new Set(ranked.filter(d=>d.gap<=ranked[0].gap+port.frame.width/2).map(d=>d.exit));
  return {local,alternate:ranked[1].exit};
}

// Scan the ordered exits in each direction. Once a start is behind us its
// feeder cost minus its station is constant for every subsequent destination.
// Keep only the cheapest such start, avoiding a quadratic search through drops.
export function shortestRunway(runway,a,b) {
  const path=runwayPath(runway);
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

// A direct overhead span is an estimate where no dedicated tray is modelled.
function overhead(a,b,room) {
  const y=Math.min(room.height-20,Math.max(a.frame.top,b.frame.top)+80);
  function rise(p) {
    const end=offset(p.boot,p.normal,80,y-p.boot[1]);
    return curve(p.boot,offset(p.boot,p.normal,100),offset(end,p.normal,0,-60),end);
  }
  const start=rise(a),stop=rise(b);
  const left=start.at(-1),right=stop.at(-1);
  return start.concat(curve(left,offset(left,a.normal,0,25),offset(right,b.normal,0,25),right).slice(1,-1),stop.reverse());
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
  const {spools,depth}=frameSpec.odf;
  const column=spools.columns.find(c=>c.x===0);
  const middle=(a.point[1]+b.point[1])/2;
  const level=Math.max(0,Math.min(column.count-1,Math.round((middle-column.first)/column.pitch)));
  const y=column.first+level*column.pitch;
  const r=spools.radius+9,z=17-depth/2+spools.length*.8;
  const {frame}=a;
  const arc=Array.from({length:33},(_,i)=>{
    const angle=Math.PI*i/32;
    return frame.world([-r*Math.cos(angle)-frame.dx,y-frameSpec.odf.baseHeight+r*Math.sin(angle),z-frame.dz]);
  });
  // Approach the outside of the drum tangentially and turn back down.
  function lead(p,end) {
    return curve(p.boot,offset(p.boot,p.normal,100),offset(end,p.normal,0,-75),end);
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
    const tray=ports.find(p=>p.role==='cassette');
    if (!room || tray?.frame.index!==1 || !ports.some(p=>p.role==='modular'))
      return {...result,error:'Choose an Outgoing cassette and a rack module.'};
  }
  const internal=room && a.frame.odf && a.frame.odf===b.frame.odf && spec.type==='fibre';
  const direct=room && (spec.type==='ethernet' || (!room.runway && cable.type!==fibre.id));
  let points,via;
  if (!room) points=patch(a,b);
  else if (internal) { points=spoolPatch(a,b); via='ODF spools'; }
  else if (direct) { points=overhead(a,b,room); via='direct overhead'; }
  else { points=room.runway && shortestRunway(room.runway,a,b); via='overhead runway'; }
  if (!points) return {...result,error:'Fit a runway with at least two exits'};
  const used=Math.round(pathLength(points)+2*fibre.bootLength);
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
      routes.push(...localRoutes(rack,frame));
      if (linked.has(id)) indexPorts(lookup,rack,frame,id);
    });
  }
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

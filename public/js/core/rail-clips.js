import {frameSpec} from './catalog.js';
import {isComms,position,mountingPlane,sideOf,span} from './mounting.js';
import {curve,distance} from './cable-path.js';

// Millimetres from the fixing column, facing the rack from the front.
// Two-post frames have managers tight against the outer rail. Turn
// the clip inward on these so its gate remains accessible from the rear.
export const clipDirection=rack=>isComms(rack)?-1:1;
export const clip={offset:45,width:62,depth:86,band:13};
export const sides={left:-1,right:1};

export function clipPositions(left,right) {
  const result={};
  for (const [side,input] of Object.entries({left,right})) {
    if (!input.trim()) continue;
    const units=input.trim().split(/[,\s]+/).map(s=>Number(/^u?(\d+)$/i.exec(s)?.[1]));
    if (units.some(n=>!Number.isInteger(n)||n<1)) throw Error('Enter clip positions as U numbers, e.g. 21, 28, 34.');
    result[side]=units.sort((a,b)=>a-b);
  }
  return Object.keys(result).length?result:undefined;
}

export function checkClips(rack) {
  const clips=rack.rearClips;
  if (clips===undefined) return;
  if (!clips || typeof clips!=='object' || Array.isArray(clips) || rack.style==='odf')
    throw Error('Invalid rear rail clips.');
  for (const [side,units] of Object.entries(clips)) {
    if (!Object.hasOwn(sides,side) || !Array.isArray(units) || new Set(units).size!==units.length ||
        units.some(u=>!Number.isInteger(u)||u<1||u>rack.units))
      throw Error('Choose distinct clip positions on each rail from U1 to U'+rack.units+'.');
    for (const u of units) if (rack.items.some(i=>sideOf(i)==='rear' && i.u<=u && i.u+span(i.type)>u))
      throw Error('Rear U'+u+' is occupied. Move the '+side+' clip or the device.');
  }
}

export function shiftClips(clips,at,extra) {
  return Object.fromEntries(Object.entries(clips).map(([side,units])=>[side,units.map(u=>u>=at?u+extra:u)]));
}

// Depth bands are measured from the rear rail in mm. Reserve the inside
// for copper and the outer edge for fibre, even when power is routed first.
const bands={power:[35,69],copper:[11,34],fibre:[69,83]};
const inboardPower=[26,68];
const edgeAllowance=6;

// Allocate independent tracks inside a ring. The frame is transient and
// shared by local and inter-rack routes during one geometry build only.
export function clipLane(frame,side,from,to,family,diameter) {
  const {rack}=frame,rail=side<0?'left':'right',units=rack.rearClips?.[rail];
  if (!units?.length) return;
  const low=Math.min(from,to),high=Math.max(from,to);
  const through=units.filter(u=>position(u)>low+38 && position(u)<high-38);
  if (!through.length) return;
  const clearance=diameter+2;
  const [start,end]=family==='power' && isComms(rack)?inboardPower:bands[family];
  const lanes=frame.clipLanes??=[];
  // Each candidate shares this span. Ignore other rails and disjoint runs
  // once, before scanning the ring from the upright towards its gate.
  const busy=lanes.filter(l=>l.side===side && high>=l.low && low<=l.high);
  const origin=frameSpec.fixingX+clipDirection(rack)*clip.offset;
  const width=clip.width-2*edgeAllowance;
  const columns=Math.floor(width/clearance),rows=Math.floor((end-start)/clearance);
  const plane=mountingPlane(rack);
  for (let row=0;row<rows;row++) {
    const z=-plane-start-(row+.5)*clearance;
    for (let slot=0;slot<columns;slot++) {
      const x=side*(origin-width/2+(slot+.5)*clearance);
      if (busy.some(l=>(l.x-x)**2+(l.z-z)**2<((clearance+l.clearance)/2)**2)) continue;
      const lane={x,z,side,rail,low,high,clearance,through,slot,row,columns,rows};
      lanes.push(lane);
      return lane;
    }
  }
}

// Round corners without overshooting a support or shortening the boot.
// All clip routes are laid out locally, including across a rotated row.
export function smoothRun(points,radius=34) {
  points=points.filter((p,i)=>!i || distance(p,points[i-1])>.01);
  const path=[points[0]];
  for (let i=1;i<points.length-1;i++) {
    const p=points[i],a=points[i-1],b=points[i+1];
    const trim=Math.min(radius,distance(a,p)*.48,distance(p,b)*.48);
    if (trim<.01) continue;
    const toward=(q,t)=>p.map((v,j)=>v+(q[j]-v)*trim*t/distance(p,q));
    path.push(...curve(toward(a,1),toward(a,.448),toward(b,.448),toward(b,1),8));
  }
  path.push(points.at(-1));
  return path;
}

// Deep devices can extend far beyond their uprights. Clear the back of
// the device horizontally before returning alongside it to the first clip.
export function rearTail(boot,lane,stagger=0) {
  const [x,y,z]=boot;
  const back=Math.min(z-48-stagger,lane.z-32-stagger);
  const height=y+stagger*.6;
  return [boot,[x,height,back],[lane.x,height,back],[lane.x,height,lane.z]];
}

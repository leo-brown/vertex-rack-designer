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

// Allocate independent tracks inside a ring. The frame is transient and
// shared by local and inter-rack routes during one geometry build only.
export function clipLane(frame,side,from,to,family,diameter) {
  const {rack}=frame,rail=side<0?'left':'right',units=rack.rearClips?.[rail];
  if (!units?.length) return;
  const low=Math.min(from,to),high=Math.max(from,to);
  const through=units.filter(u=>position(u)>low+38 && position(u)<high-38);
  if (!through.length) return;
  const clearance=diameter+2;
  const [start,end]=({power:isComms(rack)?[26,68]:[35,69],copper:[11,34],fibre:[69,83]})[family];
  const lanes=frame.clipLanes??=[];
  // Reuse space only where two vertical spans do not overlap.
  for (let d=start+clearance/2;d<=end-clearance/2;d+=clearance) {
    for (let dx=0;dx<=clip.width-12-clearance;dx+=clearance) {
      const x=side*(frameSpec.fixingX+clipDirection(rack)*clip.offset+dx-(clip.width-12-clearance)/2);
      const z=-mountingPlane(rack)-d;
      if (lanes.some(l=>high>=l.low && low<=l.high && Math.hypot(l.x-x,l.z-z)<(clearance+l.clearance)/2)) continue;
      const lane={x,z,side,rail,low,high,clearance,through,slot:dx/clearance};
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

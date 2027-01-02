import {curve,offset,pathLength,segmentLength} from './cable-path.js';
import {slotHalfHeight} from './manager.js';

// The two columns of a slim manager hold the descending and returning
// legs. Pack the jackets in pairs, with deeper pairs turning higher up.
export function rearEntry(port,m,diameter) {
  const {frame,bundleTrack}=port;
  const {index=0,count=1}=bundleTrack??{};
  const {rows,step,outer,panel,scale}=m.layout,spacing=diameter+1.5;
  // Stagger each pair inside the straight part of the slot, leaving
  // room for the outer jackets to round the top and bottom of the eye.
  const straight=2*(slotHalfHeight-panel.radius)*scale;
  const layers=Math.max(1,Math.min(Math.ceil(count/2),Math.floor(straight/spacing)));
  const pair=Math.floor(index/2),layer=pair%layers;
  const radius=outer+(.5-index%2)*spacing;
  const row=Math.max(0,Math.min(rows-2,Math.floor(port.point[1]/step)+2+Math.floor(pair/layers)));
  const y=(row+.5)*step-frame.base+((layers-1)/2-layer)*spacing;
  const z=m.z-m.depth/2;
  const eye=frame.world([m.x+Math.sign(m.x)*radius,y,z]);
  const direct=curve(port.boot,offset(port.boot,port.normal,95),offset(eye,frame.normal,-90),eye);
  return {m,direct,eye:direct.at(-1),radius,depth:36+(layers-1-layer)*spacing,canLoop:pair<layers};
}

// Insert the loop only after the runway and its lane have been chosen.
// Lowering a U by 1 mm consumes exactly 2 mm of spare cable. Keep the
// direct entrance for short cords or panels too close to the floor.
export function serviceLoop(points,port,reverse,budget,bendRadius) {
  // The chosen path retains the samples from just one candidate entrance.
  const indexOf=entry=>reverse?points.length-entry.direct.length:entry.direct.length-1;
  const entry=port.rearEntries.find(e=>points[indexOf(e)]===e.eye);
  port.rearEntry=entry;
  // Retain only the chosen opening on the resolved endpoint.
  delete port.rearEntries;
  if (!entry?.canLoop) return;
  const {m,eye,radius,depth}=entry,{step,outer}=m.layout;
  const index=indexOf(entry);
  const {frame,boot}=port;
  const [bx,by,bz]=frame.local(boot),[ex,ey,ez]=frame.local(eye);
  const side=Math.sign(m.x),down=m.x-side*radius,z=ez-depth;
  const start=by-108,bend=bendRadius+Math.max(0,2*(radius-outer));
  const clearance=Math.min(138,by+frame.base-2*bend-50);
  if (clearance<60 || ey<by || bz>ez-40) return;
  const y=start-clearance-35,floor=bend+28-frame.base;
  if (y<floor) return;
  // Swing clear of the cassette, then gather against the rear face.
  let rear=bz-60;
  for (const lane of frame.clipLanes??[]) if (lane.side===side) rear=Math.min(rear,lane.z-32);
  const reach=rear-(side*bx<0?23:0);
  const corner=[down,by-45,reach+50];
  const approach=curve([bx,by,bz],[bx,by,reach-35],[down,by-20,reach-35],corner)
    .concat(curve(corner,[down,by-65,reach+118],[down,start+46,z],[down,start,z]).slice(1));
  const exit=curve([ex,ey-depth,z],[ex,ey-depth*.45,z],[ex,ey,ez-depth*.45],[ex,ey,ez],12);
  // Flare below the last tie so the bend is wider than the two tracks.
  const flare=curve([down,y+clearance,z],[down,y+clearance*.55,z],
    [m.x-side*bend,y+clearance*.45,z],[m.x-side*bend,y,z],12);
  const arc=Array.from({length:23},(_,i)=>{
    const angle=(i+1)*Math.PI/24;
    return [m.x-side*bend*Math.cos(angle),y-bend*Math.sin(angle),z];
  });
  const rise=flare.map(([x,y,z])=>[2*m.x-x,y,z]).reverse();
  // Only the two straight legs change length. Slide the entire turn as
  // one piece in rack coordinates, then transform the final branch once.
  const turn=[...flare,...arc,...rise];
  const branch=[...approach,...turn,...exit];
  const trunk=reverse?segmentLength(points,0,index+1):segmentLength(points,index,points.length);
  const minimum=trunk+pathLength(branch);
  if (minimum>budget) return;
  const drop=Math.min(step*.9,(budget-minimum)/2,y-floor);
  for (const point of turn) point[1]-=drop;
  const tail=branch.map(frame.world);
  const line=reverse?points.slice(0,index).concat(tail.reverse()):tail.concat(points.slice(index+1));
  const strap={manager:m.placement,depth,from:y-drop+clearance+frame.base,to:start+frame.base};
  return {points:line,length:minimum+2*drop,strap};
}

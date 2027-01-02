// Keep all path calculations in millimetres, independent of the display renderer.
export const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));

// Measure the same sampled centreline used for plan and 3D display.
export function pathLength(points) {
  let length=0;
  for (let i=1;i<points.length;i++) length+=distance(points[i-1],points[i]);
  return length;
}

// Sample a cubic with explicit end tangents so the jacket leaves the boot straight.
export function curve(a,b,c,d,steps=20) {
  return Array.from({length:steps+1},(_,i)=>{
    const t=i/steps,s=1-t;
    return a.map((v,k)=>s*s*s*v+3*s*s*t*b[k]+3*s*t*t*c[k]+t*t*t*d[k]);
  });
}

// Move a point along a port normal or the outward normal of a runway exit.
export const offset=([x,y,z],[dx,dz],n,h=0)=>[x+n*dx,y+h,z+n*dz];

// Route opposite-facing ports around the nearer side of the rack.
export function aroundSide(a,b) {
  const {frame}=a;
  const x=frame.local(a.boot)[0]+frame.local(b.boot)[0];
  const side=(x<0?-1:1)*(frame.width/2+45);
  // Approach the side from the outward face of each plug.
  function tail(p) {
    const [,y,z]=frame.local(p.boot);
    const edge=frame.world([side,y,z]);
    return curve(p.boot,offset(p.boot,p.normal,105),offset(edge,p.normal,100),edge);
  }
  return tail(a).concat(tail(b).reverse());
}

// Direct routes rise just outside each rack and leave room for the ceiling.
export const overheadHeight=(a,b,room)=>Math.min(room.height-20,Math.max(a.frame.top,b.frame.top)+80);

// Mark the top of the climb in front of the plug, in room coordinates.
export const supportPoint=(port,y)=>offset(port.boot,port.normal,80,y-port.boot[1]);

// Leave the boot horizontally and meet the overhead support vertically.
export function climb(port,support,drop=0) {
  const end=offset(support,port.normal,0,-drop);
  return curve(port.boot,offset(port.boot,port.normal,100),offset(end,port.normal,0,-60),end);
}

// Add intermediate samples along long straight runs without moving existing
// bends. Each station is measured horizontally along the path from the start.
function sampleSpan(points) {
  const samples=[points[0]],runs=[0];
  let run=0;
  for (let i=1;i<points.length;i++) {
    const a=points[i-1],b=points[i];
    const width=Math.hypot(b[0]-a[0],b[2]-a[2]);
    // Some bends are separated by just two points, even across a whole rack.
    const steps=Math.max(1,Math.min(64,Math.ceil(width/20)));
    for (let j=1;j<steps;j++) {
      samples.push(a.map((v,k)=>v+(b[k]-v)*j/steps));
      runs.push(run+width*(j/steps));
    }
    run+=width;
    samples.push(b);
    runs.push(run);
  }
  return {samples,runs,run};
}

const maxDrop=110,dropRatio=.13;

// Approximate a suspended lead with a shallow parabola in the vertical
// plane. Use horizontal travel along the route so vertical drops stay straight
// and the jacket retains the planned path around the rack in plan view.
export function hangingSpan(points,budget,clearance) {
  if (budget<=pathLength(points)) return points;
  const {samples,runs,run}=sampleSpan(points);
  if (!run) return points;

  // Ease to zero slope at the strain reliefs. Limit the entire curve together
  // to avoid flattened sections where it approaches a chassis or the floor.
  // These visual limits leave excess stock for the spare-length readout.
  let drop=Math.min(maxDrop,run*dropRatio);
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

// Insert the loop only after the runway and its lane have been chosen.
// Lowering a U by 1 mm consumes exactly 2 mm of spare cable. Keep the
// direct entrance for short cords or panels too close to the floor.
export function serviceLoop(points,port,reverse,budget,bendRadius) {
  const {m,eye,step,radius,depth}=port.rearEntry;
  const index=points.findIndex(p=>p[1]===eye[1] && p[0]===eye[0] && p[2]===eye[2]);
  if (index<0) return;
  const {frame,boot}=port;
  const [bx,by,bz]=frame.local(boot),[ex,ey,ez]=frame.local(eye);
  const side=Math.sign(m.x),down=m.x-side*radius,z=ez-depth;
  const start=by-108,bend=bendRadius+Math.max(0,2*(radius-m.width/4));
  const clearance=Math.min(138,by+frame.base-2*bend-50);
  if (clearance<60 || ey<by || bz>ez-40) return;
  // Swing clear of the cassette, then gather against the rear face.
  const rear=Math.min(bz-60,...(frame.clipLanes??[]).filter(l=>l.side===side).map(l=>l.z-32));
  const reach=rear-(side*bx<0?23:0);
  const corner=[down,by-45,reach+50];
  const approach=curve([bx,by,bz],[bx,by,reach-35],[down,by-20,reach-35],corner)
    .concat(curve(corner,[down,by-65,reach+118],[down,start+46,z],[down,start,z]).slice(1));
  const exit=curve([ex,ey-depth,z],[ex,ey-depth*.45,z],[ex,ey,ez-depth*.45],[ex,ey,ez],12);
  function loop(y) {
    // Flare below the last tie so the bend is wider than the two tracks.
    const flare=curve([down,y+clearance,z],[down,y+clearance*.55,z],
      [m.x-side*bend,y+clearance*.45,z],[m.x-side*bend,y,z],12);
    const arc=Array.from({length:23},(_,i)=>{
      const angle=(i+1)*Math.PI/24;
      return [m.x-side*bend*Math.cos(angle),y-bend*Math.sin(angle),z];
    });
    const rise=flare.map(([x,y,z])=>[2*m.x-x,y,z]).reverse();
    return [...approach,...flare,...arc,...rise,...exit].map(frame.world);
  }

  const trunk=reverse?points.slice(0,index):points.slice(index+1);
  const join=branch=>reverse?trunk.concat(branch.reverse()):branch.concat(trunk);
  const highest=start-clearance-35;
  const spare=budget-pathLength(join(loop(highest)));
  if (spare<0) return;
  const y=Math.max(bend+28-frame.base,highest-Math.min(step*.9,spare/2));
  if (y>highest) return;
  return {points:join(loop(y)),strap:{manager:m.placement,depth,from:y+clearance+frame.base,to:start+frame.base}};
}

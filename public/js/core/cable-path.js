// Keep all path calculations in millimetres, independent of the display renderer.
// Normals are planar, while route samples are 3D. Avoid allocating a
// vector for every segment measured during the runway search.
export const distance=(a,b)=>a.length===2?Math.hypot(a[0]-b[0],a[1]-b[1]):
  Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);

// Measure the same sampled centreline used for plan and 3D display.
export const pathLength=points=>segmentLength(points,0,points.length);

// Half-open range [from,to) avoids copying the unchanged part of a lead.
export function segmentLength(points,from,to) {
  let length=0;
  for (let i=from+1;i<to;i++) length+=distance(points[i-1],points[i]);
  return length;
}

// Sample a cubic with explicit end tangents so the jacket leaves the boot straight.
export function curve(a,b,c,d,steps=20) {
  const samples=new Array(steps+1);
  for (let i=0;i<=steps;i++) {
    const t=i/steps,s=1-t;
    const A=s*s*s,B=3*s*s*t,C=3*s*t*t,D=t*t*t;
    const point=samples[i]=new Array(a.length);
    for (let k=0;k<a.length;k++) point[k]=A*a[k]+B*b[k]+C*c[k]+D*d[k];
  }
  return samples;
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

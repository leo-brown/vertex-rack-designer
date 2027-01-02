import * as T from '../../vendor/three.module.js';
import {builder} from './parts.js';
import {profile as spec,spoutDimensions,straights,radius,outletRadius,supportPositions} from '../core/runway.js';

const {wall,height,channel,lip,joint,bracket,steel}=spec;
const steps=20;
// Sample a quarter turn including both tangents.
const quarter=fn=>Array.from({length:steps+1},(_,i)=>{
  const angle=i*Math.PI/(2*steps);
  return fn(Math.sin(angle),Math.cos(angle));
});

// Each section maps a point across and above the tray floor to room XYZ.
// Sweep the same open profile around horizontal elbows and vertical drops.
// Batch all curved and straight surfaces by finish, independent of length.
function surfaces() {
  const batches=new Map();
  // Join successive cross-sections into a curved rectangular strip.
  function sweep(path,left,right,bottom,top,colour) {
    if (!batches.has(colour)) batches.set(colour,[]);
    const vertices=batches.get(colour);
    // Split a surface into two triangles with consistent winding.
    function quad(a,b,c,d) {
      vertices.push(...a,...b,...c,...a,...c,...d);
    }
    let previous;
    for (const point of path) {
      const row=[point(left,bottom),point(right,bottom),point(right,top),point(left,top)];
      if (previous) {
        for (let i=0;i<4;i++) {
          const j=(i+1)%4;
          quad(previous[i],previous[j],row[j],row[i]);
        }
      } else quad(...row);
      previous=row;
    }
    quad(...previous);
  }

  // Attach the accumulated surface geometry to the runway group.
  function finish(group) {
    for (const [color,positions] of batches) {
      const geometry=new T.BufferGeometry();
      geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
      geometry.computeVertexNormals();
      const material=new T.MeshStandardMaterial({color,roughness:.56,side:T.DoubleSide});
      group.add(new T.Mesh(geometry,material));
    }
  }
  return {sweep,finish};
}

// Seat coupling bands and clips around the tray at each straight end.
function couplings(part,start,stop,width) {
  const half=width/2;
  for (const v of [start,stop]) {
    part(v,0,-spec.jointHeight/2,32,width+10,spec.jointHeight,joint);
    for (const side of [-1,1]) {
      part(v,side*(half+3),height/2,32,6,height,joint);
      part(v,side*(half+8),height*.68,36,6,31,lip);
      part(v,side*(half+spec.jointOverhang-2),height*.68,11,4,13,joint);
    }
  }
}

// All support hardware uses the local run axes, including the side arms.
function suspend(part,run,width,rise) {
  for (const v of supportPositions(run)) {
    const beam=spec.bracketHeight-10;
    part(v,0,-8-beam/2,36,width+2*spec.bracketOverhang,beam,bracket);
    for (const side of [-1,1]) {
      const a=side*(width/2+spec.bracketOverhang-15);
      part(v,a,(rise-12)/2,11,11,rise+12,bracket);
      part(v,a,rise-4,42,30,8,bracket);
      part(v,a,-5,23,24,12,steel);
      part(v,a,1-spec.bracketHeight,18,18,2,steel);
    }
  }
}

// Sweep a hollow cowl over the rim at each side exit.
function exits(skin,at,part,drops,half) {
  for (const v of drops) {
    const edge=spec.dropWidth/2,rad=spec.dropReach,high=spec.dropRise;
    const mouth=quarter((sin,cos)=>(a,y)=>at(v+a,half+(rad+y)*sin,height+wall-rad+(rad+y)*cos));
    // The hood rolls back down into the tray. Flare the open end slightly
    // and keep the lower tongue below the fibres as they fan out.
    const {reach,fall}=spoutDimensions(half);
    const spout=Array.from({length:steps},(_,i)=>{
      const t=1-i/steps,s=t*t*(3-2*t);
      return (a,y)=>at(v+a*(1+.09*s),half-reach*t,
        height+wall+y-fall*(t*t*.88+(y/high)*(1.32*s-.88*t*t)));
    });
    mouth.unshift(...spout);
    skin.sweep(mouth,-edge,edge,0,wall,channel);
    skin.sweep(mouth,-edge,edge,high-wall,high,lip);
    // A rolled rim and a retaining tab finish the tray-facing end.
    const rim=mouth.slice(0,4);
    skin.sweep(rim,-edge-1,edge+1,high-1,high+2,lip);
    skin.sweep(rim,-edge-1,edge+1,-2,1,channel);
    part(v,half-reach+3,height+wall+high-fall*1.32,22,9,9,joint);
    for (const side of [-1,1]) {
      const a=side*(edge-wall/2);
      skin.sweep(mouth,a-wall/2,a+wall/2,wall,high-wall,channel);
      skin.sweep(rim,a-wall/2-1,a+wall/2+1,1,high-1,lip);
      // Hook over the runway wall and mould grip ribs into the clamp.
      const clip=v+side*(edge+4);
      part(clip,half-12,height+8,9,34,25,joint);
      part(clip,half-23,height-14,8,9,32,channel);
      for (const h of [10,16,22]) part(clip,half-28,height-h,8,3,2,joint);
    }
  }
}

// Build the permanent tray first. Optional fittings share its axes.
export function fibreRunway(room) {
  const r=room.runway;
  const {left,right,back,base,centre,width}=r;
  const half=width/2,curve=radius(r);
  const {box,finish}=builder();
  const skin=surfaces();
  // Follow a common path with the channel floor and its two walls.
  function tray(path) {
    skin.sweep(path,-half,half,0,wall,channel);
    for (const sign of [-1,1]) {
      const edge=sign*(half-wall/2);
      skin.sweep(path,edge-wall/2,edge+wall/2,wall,height,channel);
      skin.sweep(path,edge-5,edge+5,height-5,height+1,lip);
      for (const y of [12,21]) skin.sweep(path,edge-5,edge+5,y,y+4,joint);
    }
    for (const n of [-.8,-.4,0,.4,.8]) skin.sweep(path,n*half-4,n*half+4,-7,0,joint);
  }

  for (const [x,sign] of [[left,1],[right,-1]]) {
    tray(quarter((sin,cos)=>(across,y)=>[
      x+sign*(curve-(curve-across)*cos),base+y,back+curve-(curve-across)*sin
    ]));
  }
  if (centre!==null) {
    // Two open waterfalls direct the fibres down into the distribution frame.
    for (const sign of [-1,1]) {
      tray(quarter((sin,cos)=>(across,y)=>[
        centre+sign*(outletRadius-(spec.waterfall+y)*sin),
        base-spec.waterfall+(spec.waterfall+y)*cos,back+across
      ]));
    }
  }

  for (const run of straights(r)) {
    const {start,stop,sign,drops}=run;
    const cross=run.x===null;
    // Convert along-run and cross-run coordinates to room coordinates.
    const at=(along,across,y)=>cross ? [along,base+y,back+across] : [run.x+sign*across,base+y,along];
    // Orient a rectangular fitting along either a side or the main span.
    const part=(along,across,y,w,d,h,color)=>box(...at(along,across,y),cross?w:d,h,cross?d:w,color);
    tray([start,stop].map(v=>(a,y)=>at(v,a,y)));
    if (!cross) part(stop-wall/2,0,height/2,wall,width,height,channel);
    couplings(part,start,stop,width);
    if (r.supports) suspend(part,run,width,room.height-base);
    exits(skin,at,part,drops,half);
  }
  const group=finish();
  skin.finish(group);
  group.name='Fibre runway';
  return group;
}

// Release the geometry owned by the outgoing runway.
export function disposeRunway(group) {
  for (const mesh of group.children) {
    // Instanced hardware shares the parts library's geometry and material.
    if (mesh.isInstancedMesh) mesh.dispose();
    else { mesh.geometry.dispose();mesh.material.dispose(); }
  }
}

// Welded wire basket on the rear wall. The street enters at the left
// when facing the incoming bay. All coordinates are room millimetres.
const wireX=new T.CylinderGeometry(2.35,2.35,1,10).rotateZ(Math.PI/2);
const wireY=new T.CylinderGeometry(2.35,2.35,1,10);
const zinc=0x939eab,edge=0xbec7cd;
const rear=30,front=230,rail=65;

// A continuous folded C with the open edge facing the aisle. Reuse its
// profile at every support, leaving the drop to the ODF unobstructed.
function wallSupport() {
  const path=new T.Shape();
  path.moveTo(205,149).lineTo(45,149).quadraticCurveTo(10,149,10,114)
    .lineTo(10,16).quadraticCurveTo(10,-19,45,-19).lineTo(251,-19)
    .lineTo(251,-10).lineTo(45,-10).quadraticCurveTo(19,-10,19,16)
    .lineTo(19,114).quadraticCurveTo(19,140,45,140).lineTo(205,140).closePath();
  return new T.ExtrudeGeometry(path,{depth:34,bevelEnabled:false,curveSegments:8})
    .rotateY(-Math.PI/2).translate(17,0,0);
}
const hanger=wallSupport();

function wireBasket(width,y,left,right) {
  const b=builder(),{box,disk,add}=b;
  const end=width-12;
  const along=(a,c,h,z)=>add(wireX,edge,(a+c)/2,y+h,z,c-a,1,1);
  for (let z=rear;z<=front;z+=50) along(0,end,0,z);
  // Trim the aisle rail at the take-off, keeping a continuous floor.
  for (const h of [32,rail]) {
    along(0,end,h,rear);
    along(0,left,h,front);
    along(right,end,h,front);
  }
  const ties=new Set([left,right,end]);
  for (let x=28;x<end-15;x+=100)
    if (Math.abs(x-left)>15 && Math.abs(x-right)>15) ties.add(x);
  for (const x of ties) {
    disk(x,y-4.5,(front+rear)/2,2.3,front-rear+9,zinc);
    for (const z of [rear-4,front+4]) {
      if (z>front && x>left && x<right) continue;
      add(wireY,zinc,x,y+32,z,1,74,1);
    }
  }
  // Fix through the wall plate. A small return stiffens the free end.
  const count=Math.ceil(width/970);
  for (let i=0;i<count;i++) {
    const x=(i+.5)*width/count;
    if (x>left-30 && x<right+30) continue;
    box(x,y+66,5,76,166,10,zinc);
    add(hanger,zinc,x,y,0,1,1,1);
    for (const dx of [-27,27]) for (const h of [10,122])
      disk(x+dx,y+h,12,5.5,6,edge);
    for (const z of [68,210]) box(x,y-6,z,39,9,18,edge);
    box(x,y-4,247,34,15,7,zinc);
    for (let z=61;z<245;z+=31) box(x,y-19.3,z,11,1,18,0x505b68);
  }
  // Sleeve and dark firestop on the wall plane, behind the passing cables.
  box(4,y+34,(rear+front)/2,8,108,240,zinc);
  box(9,y+34,(rear+front)/2,3,82,216,0x24282e);
  for (const z of [rear-11,front+11]) for (const h of [-10,78])
    box(10,y+h,z,6,7,7,edge);
  return b.finish();
}

// Keep horizontal lanes in the reverse depth order to their outlets so
// the first jacket turns out first without crossing the remaining spines.
export function streetIntake(room,entries) {
  if (!room.runway || !entries.length || entries.length>10) return null;
  const floor=room.height-180,run=room.runway;
  const drop=run.back-run.width/2-48;
  const ends=[...entries].sort((a,b)=>a.point.x-b.point.x);
  const left=ends[0].point.x-45,right=ends.at(-1).point.x+45;
  // Only fit this wall detail when the channel leaves a clear vertical
  // descent behind it and the bay faces the aisle on the back row.
  if (drop<front+70 || floor<run.base+height+45 || left<140 || right>room.width-50 ||
      ends.some(({point:p})=>p.y>run.base-64 || p.z<drop+45 || p.z>run.back+run.width/2)) return null;
  const basket=wireBasket(room.width,floor,left,right);
  basket.name='Street cable basket';
  const cables=new T.Group();
  cables.name='Street cables';
  cables.userData.fibreEntry=true;
  const jacket=new T.MeshStandardMaterial({color:0xffce12,roughness:.62});
  for (const [i,{point:end,input}] of ends.entries()) {
    const x=end.x,y=floor+9,z=102+((ends.length-1)/2-i)*16;
    const pt=(a,b,c)=>new T.Vector3(a,b,c);
    const path=new T.CurvePath();
    let last=pt(-8,y,z);
    const line=p=>{path.add(new T.LineCurve3(last,p));last=p;};
    const bend=(a,b,p)=>{path.add(new T.CubicBezierCurve3(last,a,b,p));last=p;};
    line(pt(x-62,y,z));
    bend(pt(x-28,y,z),pt(x,y,z+28),pt(x,y,z+62));
    // A deeper rear aisle adds level travel, not a larger bend than the
    // available fall. Keep a straight descent into the final ODF turn.
    const entryY=run.base+22;
    const r=Math.min(drop-front-6,y-entryY-20);
    const start=drop-r;
    line(pt(x,y,start));
    bend(pt(x,y,start+r*.552),pt(x,y-r*.448,drop),pt(x,y-r,drop));
    line(pt(x,entryY,drop));
    bend(pt(x,run.base-44,drop),pt(x-4,end.y+26,end.z-64),end);
    const mesh=new T.Mesh(new T.TubeGeometry(path,Math.ceil(x/14)+64,6.6,12,false),jacket);
    mesh.userData.input=input;
    // Short samples give the same near-click tolerance as patch cords
    // without revisiting every triangle when the pointer just misses.
    mesh.userData.pickLine=path.getSpacedPoints(64);
    mesh.userData.finish=jacket;
    mesh.geometry.computeBoundingBox();
    cables.add(mesh);
  }
  return {basket,cables,dispose(){
    disposeRunway(basket);
    for (const cable of cables.children) cable.geometry.dispose();
    jacket.dispose();
  }};
}

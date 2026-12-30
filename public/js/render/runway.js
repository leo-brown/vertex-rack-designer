import * as T from '../../vendor/three.module.js';
import {builder} from './parts.js';
import {profile as spec,straights,radius,outletRadius,supportPositions} from '../core/runway.js';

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
    mouth.unshift((a,y)=>at(v+a,half-55,height+wall+y));
    skin.sweep(mouth,-edge,edge,0,wall,channel);
    skin.sweep(mouth,-edge,edge,high-wall,high,lip);
    for (const side of [-1,1]) {
      const a=side*(edge-wall/2);
      skin.sweep(mouth,a-wall/2,a+wall/2,wall,high-wall,channel);
      part(v+side*(edge+4),half-12,height+8,9,34,25,joint);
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

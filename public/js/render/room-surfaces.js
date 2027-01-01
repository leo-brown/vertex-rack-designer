import * as T from '../../vendor/three.module.js';
import {roomColours} from '../core/room.js';
import {nightTint} from './lighting.js';

// All distances are world millimetres. The finish stays fixed to the room
// across edits, perspective changes and demo camera moves.
const vertexShader=`
  varying vec3 world;
  void main() {
    vec4 p=modelMatrix*vec4(position,1.);
    world=p.xyz;
    gl_Position=projectionMatrix*viewMatrix*p;
  }
`;

// Project soft overhead strips onto the floor without drawing a second scene.
// Fade distant and grazing reflections before they can flicker during a pan.
const floorShader=`
  varying vec3 world;
  uniform vec3 size, nightTint;
  uniform bool dark;
  uniform vec3 tileColour;
  uniform float tileSize;
  float grain(vec2 p) {
    vec3 a=fract(vec3(p.xyx)*.1031);
    a+=dot(a,a.yzx+33.33);
    return fract((a.x+a.y)*a.z)-.5;
  }
  void main() {
    vec3 eye=normalize(cameraPosition-world);
    vec2 tileUV=world.xz/max(1.,tileSize);
    float finish=grain(floor(tileSize>0. ? tileUV : world.xz/500.));
    float fleck=grain(floor(world.xz/3.))*(1.-smoothstep(1.,5.,length(fwidth(world.xz))));
    vec2 light=(world.xz-eye.xz*size.y/max(eye.y,.08))/2400.;
    vec2 edge=abs(fract(light)-.5);
    vec2 glow=1.-smoothstep(vec2(.015,.09),vec2(.32,.44),edge);
    float sheen=glow.x*glow.y*smoothstep(.08,.32,eye.y)
      *(1.-smoothstep(.04,.3,length(fwidth(light))));
    vec3 base=tileColour*(1.+.034*finish+.06*fleck);
    vec3 rgb=base+(.135+.04*finish)*sheen+.065*(1.-eye.y);
    if (dark) {
      float x=world.x/size.x;
      float side=exp(-min(x,1.-x)*7.);
      float glancing=1.-smoothstep(.05,.8,eye.y);
      float tile=.023*(1.+.13*finish+.19*fleck);
      float reflection=(.008+.041*side+.043*sheen)*(.45+.55*glancing);
      rgb=nightTint*(tile+reflection);
      if (tileSize==0.) rgb*=.4+.85*tileColour;
    }
    if (tileSize>0.) {
      // Satin plastic reflects the overhead strips most at grazing angles.
      float grazing=pow(1.-clamp(eye.y,0.,1.),3.);
      vec3 plastic=tileColour*(1.+.22*finish+.14*fleck);
      float gloss=(.013+.036*grazing)*sheen+.018*grazing;
      rgb=dark ? rgb*.43+plastic*.08 : plastic+gloss;

      // Distances are in mm. Filter the joint and a fine bevel at the
      // pixel footprint so a moving camera never aliases distant seams.
      vec2 gap=abs(fract(tileUV+.5)-.5)*tileSize;
      vec2 pixel=max(fwidth(world.xz),vec2(.1));
      vec2 joint=1.-smoothstep(vec2(.55),vec2(1.15)+pixel*.78,gap);
      joint*=min(vec2(1.),vec2(4.5)/pixel);
      vec2 lip=1.-smoothstep(vec2(0.),vec2(1.4)+pixel*.45,abs(gap-2.45));
      lip*=min(vec2(1.),vec2(2.)/pixel);
      rgb=(rgb+max(lip.x,lip.y)*(dark ? .002 : .009))*(1.-.82*max(joint.x,joint.y));
    }
    gl_FragColor=vec4(rgb,1.);
    #include <colorspace_fragment>
  }
`;

// A recessed perimeter light gives the silhouette of the racks some separation
// from the wall. Distance from the ceiling is independent of the room height.
const wallShader=`
  varying vec3 world;
  uniform vec3 size, nightTint, wallColour;
  void main() {
    float down=max(0.,size.y-world.y);
    float halo=.48*exp(-down/270.)+.09*exp(-down/980.);
    vec3 rgb=nightTint*(.016+.21*halo)*(.45+.68*wallColour);
    gl_FragColor=vec4(rgb,1.);
    #include <colorspace_fragment>
  }
`;

// Cut the actual floor surface so the leads remain visible through a
// recessed, rolled lip. Shape coordinates use -Z as their second axis.
function raisedFloor(w,d,holes) {
  const sheet=new T.Shape();
  sheet.moveTo(0,0);
  sheet.lineTo(w,0);
  sheet.lineTo(w,-d);
  sheet.lineTo(0,-d);
  sheet.closePath();
  for (const {x,z,radius} of holes) {
    const cut=new T.Path();
    cut.absarc(x,-z,radius,0,2*Math.PI,false);
    sheet.holes.push(cut);
  }
  return new T.ShapeGeometry(sheet,24).rotateX(-Math.PI/2);
}

// Trim the grid at the same apertures instead of spanning the open air.
function floorGrid(w,d,holes) {
  const lines=[],step=Math.max(w,d)>20000?1000:250;
  function line(at,length,vertical) {
    const point=t=>vertical?[at,2,t]:[t,2,at];
    const gaps=[];
    for (const {x,z,radius} of holes) {
      const delta=at-(vertical?x:z),centre=vertical?z:x;
      if (Math.abs(delta)>=radius) continue;
      const half=Math.sqrt(radius**2-delta**2);
      if (half>0) gaps.push([centre-half,centre+half]);
    }
    let from=0;
    for (const [a,b] of gaps.sort((a,b)=>a[0]-b[0])) {
      if (a>from) lines.push(...point(from),...point(a));
      from=Math.max(from,b);
    }
    if (from<length) lines.push(...point(from),...point(length));
  }
  for (let x=0;x<=w;x+=step) line(x,d,true);
  for (let z=0;z<=d;z+=step) line(z,w,false);
  return new T.Float32BufferAttribute(lines,3);
}

// Reuse the enclosure in each view. Only a change to floor dimensions
// needs new grid vertices, never a lighting or visibility change.
export function roomSurfaces() {
  const size=new T.Vector3();
  const uniforms={size:{value:size},dark:{value:false},nightTint:{value:new T.Color(nightTint)}};
  uniforms.tileSize={value:0};
  uniforms.tileColour={value:new T.Color()};
  const finish=new T.ShaderMaterial({uniforms,vertexShader,fragmentShader:floorShader});
  const day=new T.MeshStandardMaterial({color:roomColours.walls});
  uniforms.wallColour={value:day.color};
  const skirting=new T.MeshStandardMaterial({roughness:.85});
  const night=new T.ShaderMaterial({uniforms,vertexShader,fragmentShader:wallShader});
  const floor=new T.Mesh(new T.BoxGeometry(),finish);
  const sleeves=new T.Group(),profiles=new Map();
  const rubber=new T.MeshStandardMaterial({color:0x232b38,roughness:.58,side:T.DoubleSide});
  function collar({x,z,radius:r}) {
    if (!profiles.has(r)) {
      const profile=[[r,-40],[r-3,-40],[r-3,-2],[r-2,0],[r,0],[r,-40]];
      profiles.set(r,new T.LatheGeometry(profile.map(([x,y])=>new T.Vector2(x,y)),48));
    }
    const sleeve=new T.Mesh(profiles.get(r),rubber);
    sleeve.position.set(x,0,z);
    sleeves.add(sleeve);
  }
  const plane=new T.PlaneGeometry();
  const walls=[0,Math.PI/2,-Math.PI/2].map(angle=>{
    const mesh=new T.Mesh(plane,day);
    mesh.rotation.y=angle;
    return mesh;
  });
  const grid=new T.LineSegments(new T.BufferGeometry(),new T.LineBasicMaterial({transparent:true}));
  const group=new T.Group();
  group.add(floor,...walls,grid,sleeves);
  let previous;
  function setFinish(finishes) {
    uniforms.tileSize.value=finishes?.tileSize??0;
    uniforms.tileColour.value.set(finishes?.tiles??roomColours.tiles);
    day.color.set(finishes?.walls??roomColours.walls);
    skirting.color.set(finishes?.walls??0x8195a8);
    lighting(uniforms.dark.value);
  }
  function layout({width:w,height:h,depth:d,finishes},holes=[]) {
    setFinish(finishes);
    const key=JSON.stringify(holes);
    if (size.x!==w || size.z!==d || previous!==key) {
      previous=key;
      grid.geometry.dispose();
      grid.geometry=new T.BufferGeometry();
      grid.geometry.setAttribute('position',floorGrid(w,d,holes));
      sleeves.clear();
      holes.forEach(collar);
      floor.geometry.dispose();
      floor.geometry=holes.length?raisedFloor(w,d,holes):new T.BoxGeometry();
      if (holes.length) {
        floor.position.set(0,0,0);
        floor.scale.setScalar(1);
      } else {
        floor.position.set(w/2,-2,d/2);
        floor.scale.set(w,4,d);
      }
    }
    size.set(w,h,d);
    // Inward normals keep the wall behind the camera out of the way.
    walls[0].position.set(w/2,h/2,0);
    walls[1].position.set(0,h/2,d/2);
    walls[2].position.set(w,h/2,d/2);
    for (const wall of walls) wall.scale.set(wall===walls[0]?w:d,h,1);
  }
  function lighting(dark) {
    uniforms.dark.value=dark;
    grid.material.color.setHex(dark?0x747b82:0x70859a);
    // Keep the optional 250 mm editing grid lighter than physical seams.
    grid.material.opacity=uniforms.tileSize.value ? (dark ? .07 : .10) : (dark ? .22 : .36);
    for (const wall of walls) wall.material=dark?night:day;
  }
  return {group,grid,layout,lighting,floor,setFinish,skirting};
}

import * as T from '../../vendor/three.module.js';
import {black,metal,ears} from './parts.js';
import {wallAnchors} from './fibre.js';
import {bayModel} from '../core/catalog.js';
import {trayFibreNumber} from '../core/cassettes.js';
import {connectionPorts} from '../core/ports.js';
import {centreY,mountZ,isBay} from '../core/mounting.js';

// Local Z=0 is the mounting rail. Recess the tie plate to leave room for
// the comb and the jacket bends inside the closed front door.
const face=-38,finish=0x25272d;
const fixing=i=>-201+i*21;
export function breakoutPlate(b,device) {
  const {box,disk,add}=b;
  ears(b,device.height,finish,device.units);
  for (const side of [-1,1]) box(side*220,0,face/2,2,device.height,-face,finish);
  const plate=new T.Shape();
  const w=device.width/2,h=device.height/2;
  plate.moveTo(-w,-h).lineTo(w,-h).lineTo(w,h).lineTo(-w,h).closePath();
  // Two rows of punched tie slots with narrow necks.
  for (let i=0;i<20;i++) for (const y of [43,72]) {
    const x=fixing(i),hole=new T.Path();
    hole.moveTo(x-7,y+7);
    for (const [dx,dy] of [[7,7],[7,2],[4,2],[4,-2],[7,-2],[7,-7],[2,-7],[2,-3],
      [-2,-3],[-2,-7],[-7,-7],[-7,-2],[-4,-2],[-4,2],[-7,2]]) hole.lineTo(x+dx,y+dy);
    hole.closePath();
    plate.holes.push(hole);
  }
  add(new T.ExtrudeGeometry(plate,{depth:2,bevelEnabled:false}),finish,0,0,face-2,1,1,1);
  // Shadowed returns behind the slots and the split brush at the entry.
  box(0,57,face-10,432,55,1,0x090c11);
  box(0,87,face-27,439,3,50,black);
  for (let i=0;i<146;i++) box(i*3-218,86,face+11,2.6,2,31,i%3?black:0x262b31);
  box(0,-18,face+1,434,37,2,0x191c21);
  box(0,-19,face+5,432,19,6,black);
  for (let i=0;i<51;i++) {
    const x=(i-25)*8.4;
    box(x,-18,face+15,1.6,19,18,0x53565d);
    box(x,-18,face+24,3,18,2,0x35373e);
  }
  for (const x of [-205,48,201]) for (const y of [-34,-3]) disk(x,y,face+4,3.3,5,metal);
  const nut=new T.CylinderGeometry(6,6,5,6).rotateX(Math.PI/2);
  for (let i=0;i<10;i++) {
    const x=(i-4.5)*44;
    disk(x,-64,face+1,7.5,2,0x838992);
    add(nut,metal,x,-64,face+4,1,1,1);
    disk(x,-64,face+9,3,7,0x959da7);
    disk(x,-64,face+13,2.7,1,metal);
  }
}

// Build in plate-local millimetres from the same rear splice coordinates as
// the bundle router. Neither a missing cassette nor a front patch is a feed.
export function breakoutPlan(rack,plate) {
  const jackets=new Map(),straps=[];
  if (!isBay(rack) || !plate.breakoutEntry) return {jackets:[],straps};
  const frame=bayModel(rack),g=frame.bundleGuide;
  const y0=centreY(plate),z0=mountZ(rack,plate);
  const ports=connectionPorts(rack).filter(p=>p.role==='cassette' && p.end.bank==='trunk' &&
    p.lateral===-1 && p.tag?.service?.trim() && p.point[1]<y0).sort((a,b)=>a.point[1]-b.point[1]);
  for (const port of ports) {
    const name=port.tag.service.trim();
    if (!jackets.has(name)) {
      const print=Object.hasOwn(plate.breakoutLabels??{},name)?plate.breakoutLabels[name]:name.replace(/\s*·\s*\d+F$/i,'');
      jackets.set(name,{name,print,tubes:[],trays:[]});
    }
    // Two separate 12F elements enter each 24F splice row. A printed
    // range, when present, preserves the element identity across gaps.
    const jacket=jackets.get(name);
    const level=(port.end.port-1)%port.item.cassettes.length;
    // A paired APC insert already carries A/B rows. For the single-row
    // inserts, adjacent levels in one U share a four-tube approach.
    const paired=port.item.cassettes[level]==='pairedApc';
    const key=paired?'AB'+level:Math.floor(level/2);
    let tray=jacket.trays.find(t=>t.item===port.item && t.key===key);
    if (!tray) {
      tray={item:port.item,key,tubes:[]};
      jacket.trays.push(tray);
    }
    // Trunk IDs count rows. Convert to the first patch ID so the second
    // bank of a paired cassette receives its own 24-fibre offset.
    const first=trayFibreNumber({...port,end:{port:24*(port.end.port-1)+1},number:1});
    for (const half of [0,1]) {
      const element=first===null?null:Math.floor((first-1)/12)+1+half;
      const tube={port,element,half};
      jacket.tubes.push(tube);
      tray.tubes.push(tube);
    }
  }
  const groups=[...jackets.values()];
  const lanes=groups.flatMap(j=>j.tubes);
  if (!lanes.length) return {jackets:[],straps};
  const wall=-rack.width/2+g.wall+g.projection;
  const anchors=wallAnchors(frame).map(h=>h-frame.baseHeight-y0);
  const spacing=Math.min(8.4,420/(lanes.length/2));
  const step=(g.front-g.rear)/groups.length;
  let first=0;
  for (const [index,jacket] of groups.entries()) {
    const {tubes}=jacket;
    const centre=-210+(first+tubes.length/4)*spacing;
    jacket.x=fixing(Math.round((centre-fixing(0))/21));
    // The fourth entry in the photo has yellow sub-units. This is a
    // visual convention only, independent of splice and service records.
    jacket.yellow=index===3;
    const radius=1.65,pitch=3.75;
    const columns=tubes.length/2;
    const width=(columns-1)*pitch+2*radius;
    const depth=pitch+2*radius;
    const z=g.rear+(index+.5)*step-z0;
    const joinY=Math.max(-310-index*30,(tubes.at(-1).port.point[1]-y0)*.6);
    const guide=new T.CubicBezierCurve3(
      new T.Vector3(centre,-84,-6),new T.Vector3(centre,-158-index*8,-6),
      new T.Vector3(wall+width/2+1.55,joinY+90,z),new T.Vector3(wall+width/2+1.55,joinY,z));
    // Carry a compact two-row bundle through the bend. The same moving
    // cross-section positions the tubes and the band around them.
    const sections=Array.from({length:49},(_,i)=>bundleFrame(guide,i/48));
    const tie=sections[14+index%3];
    straps.push({...tie,width,depth,jacket:index});
    for (const [n,tube] of tubes.entries()) {
      const [x,y,endZ]=tube.port.point;
      const u=(Math.floor(n/2)-(columns-1)/2)*pitch;
      const v=(.5-tube.half)*pitch;
      // Stack the two mouths in the depth of one comb opening.
      tube.start=new T.Vector3(-210+(first+Math.floor(n/2)+.5)*spacing+v*.4,-5,face+16+v*1.15);
      tube.radius=radius;
      tube.bend=sections.map(s=>s.centre.clone().addScaledVector(s.u,u).addScaledVector(s.v,v));
      tube.join=tube.bend.at(-1);
      tube.end=new T.Vector3(x,y-y0,endZ-z0+v);
    }
    for (const tray of jacket.trays) trayApproach(tray.tubes,anchors);
    // At the raised wall supports wrap each cable independently. The
    // band's back face sits flush on the wall, even at a partial group.
    for (const anchor of anchors) {
      const y=anchor+(index%2?4:-4);
      const held=tubes.filter(t=>t.join.y>=y+11 && t.leave.y<=y-11);
      if (!held.length) continue;
      const front=Math.max(...held.map(t=>t.join.z))+radius;
      const rear=Math.min(...held.map(t=>t.join.z))-radius;
      const outside=Math.max(...held.map(t=>t.join.x))+radius;
      straps.push({wall,jacket:index,width:front-rear,depth:outside-wall-1.55,
        centre:new T.Vector3((outside+wall+1.55)/2,y,(front+rear)/2),
        u:new T.Vector3(0,0,1),v:new T.Vector3(-1,0,0)});
    }
    first+=columns;
  }
  return {jackets:groups,straps};
}

function bundleFrame(guide,t) {
  const tangent=guide.getTangent(t);
  const tilt=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,-1,0),tangent);
  const u=new T.Vector3(1,0,0).applyQuaternion(tilt);
  return {centre:guide.getPoint(t),u,v:tangent.cross(u)};
}

// Take each tray's 2 × 2 cross-section off the wall as one group. At the
// last bend the two columns turn into two rows, one for each cassette.
function trayApproach(tubes,anchors) {
  const mean=key=>tubes.reduce((p,t)=>p.add(t[key]),new T.Vector3()).divideScalar(tubes.length);
  const drop=mean('join'),inlet=mean('end');
  let rise=Math.min(116,-inlet.y*.2);
  for (const anchor of anchors) {
    const dy=anchor-inlet.y;
    if (dy>90) rise=Math.min(rise,dy-16);
    else if (dy>0) rise=Math.max(rise,dy+126);
  }
  drop.y=inlet.y+rise;
  const split=inlet.clone().add(new T.Vector3(-44,0,0));
  const guide=new T.CubicBezierCurve3(drop,drop.clone().setY(inlet.y+22),
    split.clone().add(new T.Vector3(-38,0,0)),split);
  const frames=Array.from({length:33},(_,i)=>bundleFrame(guide,i/32));
  for (const tube of tubes) {
    const dx=tube.join.x-drop.x,dz=tube.join.z-drop.z;
    tube.turn=frames.map(s=>s.centre.clone().addScaledVector(s.u,dx).addScaledVector(s.v,dz));
    // Remove finite-difference noise at the vertical tangent.
    tube.turn[0].set(tube.join.x,drop.y,tube.join.z);
    tube.leave=tube.turn[0];
    tube.path=sleevePath(tube);
  }
}

// Keep the straight wall drop to two rings, with independent bends at
// each end. Fan out only in the final 44 mm before the cassette.
export function sleevePath({start,bend,turn,end}) {
  const split=turn.at(-1);
  return [
    ...new T.CubicBezierCurve3(start,start.clone().setY(-38),bend[0].clone().setY(-59),bend[0]).getPoints(14),
    ...bend.slice(1),...turn,
    ...new T.CubicBezierCurve3(split,split.clone().setX(split.x+17),end.clone().setX(end.x-17),end).getPoints(12).slice(1)
  ];
}

// Form a closed, rounded Velcro loop normal to the local cable direction.
function bandGeometry({centre,u,v,width,depth}) {
  const outline=(path,margin)=>{
    const w=width/2+margin,h=depth/2+margin,r=Math.min(3.4+margin,w,h);
    path.moveTo(-w+r,-h);
    path.lineTo(w-r,-h).quadraticCurveTo(w,-h,w,-h+r);
    path.lineTo(w,h-r).quadraticCurveTo(w,h,w-r,h);
    path.lineTo(-w+r,h).quadraticCurveTo(-w,h,-w,h-r);
    path.lineTo(-w,-h+r).quadraticCurveTo(-w,-h,-w+r,-h);
    return path;
  };
  const band=outline(new T.Shape(),1.55);
  band.holes.push(outline(new T.Path(),.45));
  const matrix=new T.Matrix4().makeBasis(u,v,new T.Vector3().crossVectors(u,v));
  return new T.ExtrudeGeometry(band,{depth:19,curveSegments:4,bevelEnabled:false})
    .translate(0,0,-9.5).applyMatrix4(matrix.setPosition(centre));
}

// A single indexed mesh keeps the whole fitted loom on the Fibre layer.
export function fitBreakout(model,rack,item) {
  const {jackets,straps}=breakoutPlan(rack,item);
  if (!jackets.length) return;
  const positions=[],normals=[],colours=[],uv=[],indices=[];
  function sweep(path,radius,colour,ribbed=false) {
    const sides=10,base=positions.length/3,ink=new T.Color(colour);
    const axis=new T.Vector3(),normal=new T.Vector3(1,0,0),binormal=new T.Vector3(),v=new T.Vector3();
    let length=0;
    for (let i=0;i<path.length;i++) {
      const p=path[i];
      axis.subVectors(path[Math.min(i+1,path.length-1)],path[Math.max(i-1,0)]).normalize();
      if (Math.abs(axis.dot(normal))>.999) normal.set(0,1,0);
      binormal.crossVectors(axis,normal).normalize();
      normal.crossVectors(binormal,axis);
      if (i) length+=p.distanceTo(path[i-1]);
      for (let j=0;j<sides;j++) {
        const a=j*Math.PI*2/sides;
        v.copy(normal).multiplyScalar(Math.cos(a)).addScaledVector(binormal,Math.sin(a));
        normals.push(v.x,v.y,v.z);
        v.multiplyScalar(radius).add(p);
        positions.push(v.x,v.y,v.z);
        colours.push(ink.r,ink.g,ink.b);
        uv.push(ribbed ? .25 : .9,length/3.5);
        if (i===path.length-1) continue;
        const s=base+i*sides+j,t=base+i*sides+(j+1)%sides;
        indices.push(s,t,s+sides,t,t+sides,s+sides);
      }
    }
  }
  function tube(points,radius,colour,segments=20) {
    const curve=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)));
    sweep(curve.getSpacedPoints(segments),radius,colour);
  }
  const colours12=[0x2473ba,0xe87428,0x368955,0x854938,0x969da3,0xf5ebdc,
    0xc64248,0x222327,0xf4cd21,0x864da6,0xe49dad,0x40adb8];
  const entries=[],ranges=[];
  for (const {name,print,tubes,x,yellow} of jackets) {
    const z=face+14;
    const entry=new T.Vector3(x-8,146,-169);
    // Record index spans as we sweep. Picking and highlighting reuse
    // the same triangles, with one draw call while nothing is selected.
    const input={name,print,plate:item.u,tubes:[]};
    const startIndex=indices.length;
    tube([entry.toArray(),[x,122,-65],[x,98,z],[x,88,z],[x,36,z]],6.6,0xffce12);
    entries.push({point:entry,input});
    ranges.push({start:startIndex,end:indices.length,input});
    for (const y of [43,72]) tube([[x-8,y,face],[x-7,y,z+3],[x,y,z+7],[x+7,y,z+3],[x+8,y,face]],1.45,0xe1dbbd,14);
    for (const [n,run] of tubes.entries()) {
      const first=(run.port.end.port-1)*24+1+12*run.half;
      const sleeve={item:run.port.item,first,element:run.element,name,print,
        plate:item.u,row:run.port.routeLabel};
      input.tubes.push(sleeve);
      const begin=indices.length;
      const dx=n-(tubes.length-1)/2;
      // The exposed buffer ends inside the black protective sleeve.
      const {start}=run;
      tube([[x+dx,38,z],[x+dx*2,22,z],[start.x,5,start.z],start.toArray()],
        .86,yellow?0xffce12:colours12[n%12],12);
      sweep(run.path,run.radius,0x404147,true);
      sweep(run.path.slice(-3),1.84,0x18191f);
      sweep([start,run.path[3]],1.93,0x141519);
      ranges.push({start:begin,end:indices.length,input:sleeve});
    }
  }
  for (const band of straps) {
    const strap=bandGeometry(band);
    const {position:verts,normal}=strap.attributes;
    const along=new T.Vector3().crossVectors(band.u,band.v);
    for (let i=0;i<verts.count;i++) {
      indices.push(positions.length/3);
      positions.push(verts.getX(i),verts.getY(i),verts.getZ(i));
      normals.push(normal.getX(i),normal.getY(i),normal.getZ(i));
      colours.push(.01,.011,.014);
      const local=new T.Vector3().fromBufferAttribute(verts,i).sub(band.centre);
      uv.push(.625+local.dot(band.u)/150,local.dot(along)/7);
    }
    strap.dispose();
  }
  const geometry=new T.BufferGeometry();
  for (const [name,data] of [['position',positions],['normal',normals],['color',colours]])
    geometry.setAttribute(name,new T.Float32BufferAttribute(data,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);
  const mesh=new T.Mesh(geometry,new T.MeshStandardMaterial({vertexColors:true,roughness:.68,map:sleeveFinish()}));
  mesh.userData.fibreEntry=true;
  mesh.userData.jacketEntries=entries;
  mesh.userData.intakeRanges=ranges;
  geometry.computeBoundingBox();
  if (typeof document!=='undefined') jacketPrint(mesh,jackets);
  model.add(mesh);
}

// Keep the ribs at a constant physical pitch, including the long straight
// drops. The other strips are the woven band and plain jacket respectively.
function sleeveFinish() {
  const pixels=new Uint8Array(128*32*4);
  for (let y=0;y<32;y++) for (let x=0;x<128;x++) {
    const rib=y<3?95:y<5?175:y<9?255:220;
    const weave=120+((x*37+y*19+x*y*3)%136);
    const k=x<64?rib:x<96?weave:255;
    pixels.set([k,k,k,255],4*(128*y+x));
  }
  const map=new T.DataTexture(pixels,128,32);
  map.wrapT=T.RepeatWrapping;
  map.magFilter=T.LinearFilter;
  map.minFilter=T.LinearMipmapLinearFilter;
  map.generateMipmaps=true;
  map.needsUpdate=true;
  return map;
}

// Ink sits between the two cable ties, parallel to the jacket.
function jacketPrint(mesh,jackets) {
  const canvas=document.createElement('canvas');
  canvas.width=4096;canvas.height=256;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#1e2124';
  ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.font='42px Arial';
  for (const {x,print} of jackets) {
    ctx.save();
    ctx.translate(canvas.width/2+x*10,128);
    ctx.rotate(-Math.PI/2);
    ctx.fillText(print,0,0,236);
    ctx.restore();
  }
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  const ink=new T.Mesh(new T.PlaneGeometry(409.6,25.6),new T.MeshBasicMaterial({map,transparent:true,depthWrite:false}));
  ink.position.set(0,57.5,face+21);
  mesh.add(ink);
}

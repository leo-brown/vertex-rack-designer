import * as T from '../../vendor/three.module.js';
import {cableFamily,cableHolder,holderSection} from '../core/cables.js';
import {labelRuns,labelArea,labelFonts,labelFontSize,labelEligible,printedLabel} from '../core/label-settings.js';
import {pathLength} from '../core/cable-path.js';

// Walk the rendered jacket from the local boot. A cropped B end already
// runs outwards from B, even though the printed lines stay in A/B order.
function along(points,reverse,mm) {
  let i=reverse?points.length-1:0;
  const step=reverse?-1:1;
  while (points[i+step]) {
    const p=points[i],q=points[i+step];
    const span=Math.hypot(q[0]-p[0],q[1]-p[1],q[2]-p[2]);
    if (span && mm<=span) return new T.Vector3(...p).lerp(new T.Vector3(...q),mm/span);
    mm-=span;
    i+=step;
  }
  return new T.Vector3(...points[i]);
}

export function tagPlacements(link,settings) {
  if (!link.points?.length || !labelEligible(link)) return [];
  const label=printedLabel(link,settings);
  if (!label.enabled) return [];
  const holder=cableHolder(link.cable,label.holderLength);
  const {length}=holder,{width,depth}=holderSection(holder);
  const gaps=[label.offsetA,label.offsetB].map((offset,i)=>Math.max(0,offset-link.ports[i].bootLength));
  const span=pathLength(link.points);
  // The model doesn't draw surplus lead. On short runs absorb missing
  // slack in the clearances, never in the rigid plastic or stored offsets.
  const full=link.remote?pathLength(link.fullRoute.points):span;
  if (full<2*length) return [];
  const scale=Math.min(1,(full-2*length)/(gaps[0]+gaps[1] || 1));
  const tags=[];
  for (const end of link.remote?[link.localEnd]:[0,1]) {
    const gap=gaps[end]*scale;
    if (gap+length>span+1e-6) continue;
    const reverse=!link.remote && end===1;
    // On a fan-out, attach to the exposed tail. A second cable can
    // otherwise run across the print when the four plugs separate.
    const [nx,nz]=(link.remote?link.plugs[0]:link.ports[end]).normal;
    const front=new T.Vector3(nx,.24,nz).normalize();
    let points=link.points,middle=along(points,reverse,gap+length/2);
    for (const path of link.paths??[]) {
      if (path===link.points) continue;
      const mid=along(path,reverse,gap+length/2);
      if (mid.dot(front)>middle.dot(front)) {points=path;middle=mid;}
    }
    const a=along(points,reverse,gap),b=along(points,reverse,gap+length);
    const x=b.clone().sub(a).normalize();
    if (!x.lengthSq()) continue;
    // Point the print out of the rack and keep horizontal lines upright.
    const z=front;
    if (Math.abs(x.dot(z))>.98) z.set(0,1,0);
    const y=z.clone().cross(x).normalize();
    if (y.y<0) { x.negate(); y.negate(); }
    z.crossVectors(x,y);
    // Centre a rigid clip between the chord and the arc. A tight
    // breakout bend would otherwise protrude through the printed face.
    const centre=a.lerp(b,.5).lerp(middle,.8);
    // Allow for the jacket facets and the curved centreline between samples.
    centre.addScaledVector(z,Math.min(.22,centre.distanceTo(middle)*8));
    const matrix=new T.Matrix4().makeBasis(x,y,z).setPosition(centre);
    tags.push({link,end,matrix,length,width,depth,lines:label.lines});
  }
  return tags;
}

// A rounded two-piece slide with a recessed seam down each flank. Local
// X follows the lead, Y spans the wrap and Z faces the printed side.
function slide() {
  const s=new T.Shape();
  s.moveTo(-.5,-.37);
  for (const k of [1,-1]) {
    s.quadraticCurveTo(-.5*k,-.5*k,-.35*k,-.5*k);
    s.lineTo(-.025*k,-.5*k);
    s.lineTo(0,-.47*k);
    s.lineTo(.025*k,-.5*k);
    s.lineTo(.35*k,-.5*k);
    s.quadraticCurveTo(.5*k,-.5*k,.5*k,-.37*k);
    s.lineTo(.5*k,.37*k);
  }
  return new T.ExtrudeGeometry(s,{depth:1,bevelEnabled:false,curveSegments:4})
    .translate(0,0,-.5).rotateY(Math.PI/2);
}

// One texture tile per lead, shared by both ends. Batch by family to
// preserve filtering and keep a full exchange to two draws per batch.
const columns=8,tileWidth=256,tileHeight=128,capacity=columns*16;
function batch(tags,settings) {
  const group=new T.Group();
  group.userData.link=tags[0].link;
  group.userData.cableTags=true;
  const body=new T.InstancedMesh(slide(),new T.MeshStandardMaterial({color:0xffcd00,roughness:.57}),tags.length);
  const owners=body.userData.owners=tags.map(t=>t.link);
  const canvas=document.createElement('canvas');
  const count=new Set(owners).size;
  canvas.width=tileWidth*Math.min(columns,count);
  canvas.height=tileHeight*Math.ceil(count/columns);
  const ctx=canvas.getContext('2d');
  // Only the ink is opaque. The slide supplies the colour under the tape.
  ctx.fillStyle='#000';
  ctx.textAlign='left';
  ctx.textBaseline='middle';
  const tiles=new Map(),vertices=[],uv=[],indices=[];
  tags.forEach(({matrix,width,length,depth,link,lines},i)=>{
    body.setMatrixAt(i,matrix.clone().scale(new T.Vector3(length,width,depth)));
    const {width:w,printable:h}=labelArea(settings,length,width);
    const tile=tiles.get(link)??tiles.size;
    const left=(tile%columns)*tileWidth,top=Math.floor(tile/columns)*tileHeight;
    if (!tiles.has(link)) {
      tiles.set(link,tile);
      ctx.save();
      ctx.translate(left+tileWidth*Math.min(1/w,.25),top+tileHeight/2);
      const size=labelFontSize(lines,ctx,{...settings,width:w,printable:h});
      ctx.scale(tileWidth*size/(100*w),tileHeight*size/(100*h));
      lines.forEach((line,j)=>{
        let x=0;
        labelRuns(line,j,settings).forEach((run,k)=>{
          ctx.font=labelFonts[k];
          ctx.fillText(run,x,(j-.5)*120);
          x+=ctx.measureText(run).width;
        });
      });
      ctx.restore();
    }
    for (const [u,v] of [[0,0],[1,0],[1,1],[0,1]]) {
      const p=new T.Vector3((u-.5)*w,(v-.5)*h,depth/2+.08).applyMatrix4(matrix);
      vertices.push(p.x,p.y,p.z);
      uv.push((left+u*tileWidth)/canvas.width,1-(top+(1-v)*tileHeight)/canvas.height);
    }
    const n=i*4;
    indices.push(n,n+1,n+2,n,n+2,n+3);
  });
  const paper=new T.BufferGeometry();
  paper.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  paper.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  paper.setIndex(indices);
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  map.anisotropy=4;
  const print=new T.Mesh(paper,new T.MeshBasicMaterial({map,transparent:true,depthWrite:false}));
  print.renderOrder=1; // Keep ink above the film trace on visible holders.
  print.raycast=()=>{}; // The slide immediately underneath owns the hit.
  group.add(body,print);
  // Compact the visible instances and their matching faces only on a
  // selection change. No atlas uploads or mesh rebuilds during a trace.
  const matrices=body.instanceMatrix.array.slice();
  const faces=paper.index.array;
  group.userData.focus=cables=>{
    let n=0;
    for (let i=0;i<tags.length;i++) {
      const {link}=tags[i];
      if (cables && !cables.has(link.cable)) continue;
      owners[n]=link;
      body.instanceMatrix.array.set(matrices.subarray(i*16,i*16+16),n*16);
      for (let j=0;j<6;j++) faces[n*6+j]=indices[i*6+j];
      n++;
    }
    body.count=n;
    body.instanceMatrix.needsUpdate=true;
    paper.setDrawRange(0,n*6);
    paper.index.needsUpdate=true;
  };
  // Bounds must include every tag even if the first frame is a trace.
  body.computeBoundingSphere();
  return group;
}

export function addCableTags(group,links,settings) {
  const families=new Map();
  for (const link of links) {
    const tags=tagPlacements(link,settings);
    if (!tags.length) continue;
    const key=cableFamily(link);
    if (!families.has(key)) families.set(key,[]);
    families.get(key).push(tags);
  }
  for (const family of families.values()) {
    for (let i=0;i<family.length;i+=capacity)
      group.add(batch(family.slice(i,i+capacity).flat(),settings));
  }
}

export function focusCableTags(group,cables) {
  for (const part of group.children) if (part.userData.cableTags) part.userData.focus(cables);
}

export function showCableTags(group,show) {
  if (!group || group.userData.showTags===show) return;
  group.userData.showTags=show;
  for (const part of group.children) if (part.userData.cableTags)
    part.visible=show && (!group.userData.visibleLinks || group.userData.visibleLinks.has(part.userData.link));
}

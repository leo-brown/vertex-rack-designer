import * as T from '../../vendor/three.module.js';
import {deviceFor} from '../core/catalog.js';
import {networkPorts,opticalBanks} from '../core/ports.js';
import {deviceKey,deviceStore,simulatedDevices} from '../core/device-state.js';

const layouts=new WeakMap();

// Use the cable editor's numbering, including split banks and stacked
// sockets. Dimensions are in faceplate coordinates, before mounting.
export function indicatorLayout(g) {
  if (layouts.has(g)) return layouts.get(g);
  const lenses=[];
  const column=g.ledColumn;
  column?.supplies?.forEach((supply,i)=>{
    if (supply) lenses.push({supply,x:column.x,y:column.y-i*5,z:column.z+(column.depth??2*column.z)/2,r:column.radius});
  });
  if (g.powerLight) lenses.push({supply:1,x:g.powerLight[0],y:g.powerLight[1],z:1.3,r:1.8});
  networkPorts(g,(bank,port,title,x,y,z,options,row)=>{
    if (!opticalBanks.includes(bank)) return;
    const strip=g.indicators?.find(strip=>strip.bank===bank);
    if (strip) {
      // Link-only lenses are ordinary depth-tested geometry. They never
      // allocate a flashing overlay or need a camera visibility test.
      const kind=strip.activity===false?'link':'combined';
      lenses.push({bank,port,kind,colour:strip.colour,x:strip.x+(port-1)*strip.spacing,y:strip.y??0,z:1,r:1.25});
      return;
    }
    if (row.lights===false) return;
    // A stack can group lamps by socket or interleave the two rows.
    // A bank can also override the default shape on mixed faceplates.
    const stacked=row.kind==='stack' || (row.kind==='optic' &&
      g.ports.some(other=>other!==row && other.kind==='optic' && other.y===-y && other.x.includes(x)));
    const shape=row.portLenses??g.portLenses??'round';
    const direction=shape==='arrows'?Math.sign(y):0;
    const alternate=stacked && g.stackLights==='alternating';
    const centre=x+(stacked?Math.sign(y)*(alternate?1.5:3.3):0);
    const labelled=row.kind==='SFP+';
    const spacing=stacked?(alternate?3:1.45):labelled?5:2.9;
    const r=stacked?1:labelled?row.indicatorSize/2:1.4;
    for (const side of [-1,1]) {
      const kind=side===(labelled?1:-1)?'link':'activity';
      lenses.push({bank,port,kind,shape,direction,x:centre+side*spacing,y:0,z:stacked?4.2:1.2,r});
    }
  });
  layouts.set(g,lenses);
  return lenses;
}

// The core fills the physical lens. The surrounding halo fades to zero
// without needing a point light or a bloom pass for each port.
function glowMaterial(inside) {
  const size=128,rgba=new Uint8Array(size*size*4).fill(255);
  for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
    const u=(2*x+1)/size-1,v=(2*y+1)/size-1;
    const r=Math.hypot(u,v);
    const alpha=inside(u,v,r)?1:Math.max(0,1-r)**3*.65;
    rgba[(y*size+x)*4+3]=Math.round(255*alpha);
  }
  const map=new T.DataTexture(rgba,size,size);
  map.magFilter=T.LinearFilter;
  map.minFilter=T.LinearMipmapLinearFilter;
  map.generateMipmaps=true;
  map.needsUpdate=true;
  return new T.MeshBasicMaterial({map,transparent:true,depthWrite:false,toneMapped:false});
}

const plane=new T.PlaneGeometry();
const glows={
  round:glowMaterial((u,v,r)=>r<=.3),
  arrows:glowMaterial((u,v)=>v>=-.3 && 2*Math.abs(u)+v<=.3),
  squares:glowMaterial((u,v)=>Math.max(Math.abs(u),Math.abs(v))<=.3)
};
const blue=new T.Color(0x009dff),green=new T.Color(0x00f573);

// Batch like lenses together. The cached device geometry stays dark so
// identical devices can have different power and link states.
function batch(object,material,count) {
  const mesh=new T.InstancedMesh(plane,material,count);
  mesh.name='Device LEDs';
  mesh.count=0;
  mesh.frustumCulled=false;
  mesh.raycast=()=>{};
  object.add(mesh);
  return mesh;
}

// Compile each catalogue layout once. Mounted devices share lens matrices
// and port addresses, but keep separate instance buffers and live states.
const templates=new WeakMap();
function template(g) {
  if (templates.has(g)) return templates.get(g);
  const ports=new Map(),power=[],counts=new Map();
  for (const lens of indicatorLayout(g)) {
    const material=glows[lens.shape??'round'];
    const id=lens.bank+':'+lens.port;
    if (!lens.supply && !ports.has(id)) ports.set(id,{});
    if (lens.kind==='combined' || lens.kind==='activity') ports.get(id).activity=lens;
    if (lens.kind==='activity') continue;
    const scale=7*lens.r;
    const matrix=new T.Matrix4().makeRotationZ(lens.direction<0?Math.PI:0);
    matrix.scale(new T.Vector3(scale,scale,1)).setPosition(lens.x,lens.y,lens.z+.08);
    counts.set(material,(counts.get(material)??0)+1);
    if (lens.supply) power.push({material,matrix,supply:lens.supply});
    else ports.get(id).link={material,matrix,colour:lens.colour?new T.Color(lens.colour):green};
  }
  const result={ports,power,counts};
  templates.set(g,result);
  return result;
}

// Activity-only samples do not invalidate the steady WebGL image.
function sameLights(last,{supplies,ports}) {
  return last && supplies.length===last.supplies.length && supplies.every((v,i)=>v===last.supplies[i]) &&
    ports.length===last.ports.length && ports.every(({bank,port,link},i)=>{
      const p=last.ports[i];
      return bank===p.bank && port===p.port && link===p.link;
    });
}

// Bind the source's port order to the mounted lenses when links change.
// A tick then only touches traffic indicators whose state changed.
function attachIndicators(object,item,traffic) {
  const {ports,power,counts}=template(deviceFor(item).geometry);
  const batches=new Map(),active=[];
  for (const [material,count] of counts) batches.set(material,batch(object,material,count));
  let last;

  function illuminate({material,matrix},colour) {
    const mesh=batches.get(material);
    mesh.setMatrixAt(mesh.count,matrix);
    mesh.setColorAt(mesh.count++,colour);
    return mesh;
  }

  return state=>{
    const {supplies,ports:updates}=state;
    const changed=!sameLights(last,state);
    if (changed) {
      for (const mesh of batches.values()) mesh.count=0;
      for (const {light} of active) traffic.remove(light);
      active.length=0;
      for (const light of power) if (supplies[light.supply-1]) illuminate(light,blue);
      if (supplies.some(Boolean)) updates.forEach(({bank,port,link},i)=>{
        const pair=ports.get(bank+':'+port);
        if (!link || !pair) return;
        const mesh=illuminate(pair.link,pair.link.colour);
        if (!pair.activity) return;
        const light=traffic.add(mesh,pair.activity);
        active.push({light,i});
      });
      for (const mesh of batches.values()) {
        mesh.instanceMatrix.needsUpdate=true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate=true;
      }
    }
    for (const {light,i} of active) {
      if (changed || updates[i].activity!==last.ports[i].activity) traffic.set(light,updates[i].activity);
    }
    last=state;
    return changed && object.visible;
  };
}

// Bind a feed to one active scene. A redraw releases the old subscription
// before its device meshes are disposed. Hidden views do no traffic work.
export function monitorIndicators(render,traffic,source=simulatedDevices) {
  const lamps=new Map();
  let stop;
  return {
    add(object,item) {
      if (deviceFor(item).geometry.kind==='network')
        lamps.set(deviceKey(item),{item,paint:attachIndicators(object,item,traffic)});
    },
    start(links) {
      stop?.();
      const store=deviceStore();
      const unsubscribe=store.subscribe((key,state)=>{
        if (lamps.get(key)?.paint(state)) render();
      });
      const feed=source(store,Array.from(lamps.values(),lamp=>lamp.item),links);
      const timer=feed.tick && setInterval(()=>{
        if (traffic.visible()) feed.tick();
      },feed.interval);
      stop=()=>{
        clearInterval(timer);
        unsubscribe();
        feed.close?.();
      };
    },
    clear() {
      stop?.();
      stop=null;
      traffic.clear();
      lamps.clear();
    }
  };
}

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
      // On a shared lens the brighter flash is superimposed on link.
      lenses.push({bank,port,kind:'combined',x:strip.x+(port-1)*strip.spacing,y:strip.y??0,z:1,r:1.25});
      return;
    }
    if (row.lights===false) return;
    // Stacked ports share the narrow strip between cages. The lower
    // port owns the left pair, the upper port the right pair.
    const stacked=row.kind==='stack' || (row.kind==='optic' &&
      g.ports.some(other=>other!==row && other.kind==='optic' && other.y===-y && other.x.includes(x)));
    const centre=x+(stacked?Math.sign(y)*3.3:0);
    const labelled=row.kind==='SFP+';
    const spacing=stacked?1.45:labelled?5:2.9;
    const r=stacked?1:labelled?row.indicatorSize/2:1.4;
    for (const side of [-1,1]) {
      const kind=side===(labelled?1:-1)?'link':'activity';
      lenses.push({bank,port,kind,x:centre+side*spacing,y:0,z:stacked?4.2:1.2,r});
    }
  });
  layouts.set(g,lenses);
  return lenses;
}

// A soft, unlit disc reads as a tiny luminous lens without creating a
// Three.js point light or a post-processing pass for every port.
function lensTexture() {
  const size=64,rgba=new Uint8Array(size*size*4).fill(255);
  for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
    const r=Math.hypot(x+.5-size/2,y+.5-size/2)/(size/2);
    const alpha=r<.3?1:Math.max(0,1-r)**3;
    rgba[(y*size+x)*4+3]=Math.round(255*alpha);
  }
  const texture=new T.DataTexture(rgba,size,size);
  texture.magFilter=T.LinearFilter;
  texture.minFilter=T.LinearMipmapLinearFilter;
  texture.generateMipmaps=true;
  texture.needsUpdate=true;
  return texture;
}

const plane=new T.PlaneGeometry();
const glow=new T.MeshBasicMaterial({map:lensTexture(),transparent:true,depthWrite:false,toneMapped:false});
const blue=new T.Color(0x009dff),green=new T.Color(0x00f573),amber=new T.Color(0xffad16);

// Resolve one physical lamp from the latest device snapshot.
function colour(lens,state) {
  if (lens.supply) return state.supplies[lens.supply-1]?blue:null;
  const port=state.ports.find(p=>p.bank===lens.bank && p.port===lens.port);
  if (!port?.link) return;
  if (lens.kind==='activity') return port.activity?amber:null;
  return lens.kind==='combined' && port.activity?amber:green;
}

// Keep all lit lenses in one draw call per device. The cached chassis
// contains only dark lenses, so two identical routers can differ.
export function attachIndicators(object,item) {
  const lenses=indicatorLayout(deviceFor(item).geometry);
  const mesh=new T.InstancedMesh(plane,glow,lenses.length);
  mesh.name='Device LEDs';
  mesh.count=0;
  // Active instances change position as ports light up. A cached sphere
  // computed from the first subset can cull later lamps at close zoom.
  mesh.frustumCulled=false;
  mesh.raycast=()=>{};
  object.add(mesh);
  const matrix=new T.Matrix4();
  return state=>{
    mesh.count=0;
    if (!state.supplies.some(Boolean)) return mesh.visible;
    for (const lens of lenses) {
      const tint=colour(lens,state);
      if (!tint) continue;
      const {x,y,z,r}=lens;
      matrix.makeScale(7*r,7*r,1).setPosition(x,y,z+.08);
      mesh.setMatrixAt(mesh.count,matrix);
      mesh.setColorAt(mesh.count++,tint);
    }
    mesh.instanceMatrix.needsUpdate=true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate=true;
    return mesh.visible;
  };
}

// Bind a feed to one active scene. A redraw releases the old subscription
// before its device meshes are disposed. Hidden views do no traffic work.
export function monitorIndicators(canvas,render,source=simulatedDevices) {
  const lamps=new Map();
  let stop;
  return {
    add(object,item) {
      if (deviceFor(item).geometry.kind==='network')
        lamps.set(deviceKey(item),{item,object,paint:attachIndicators(object,item)});
    },
    start(links) {
      stop?.();
      const store=deviceStore();
      const unsubscribe=store.subscribe((key,state)=>{
        const lamp=lamps.get(key);
        if (!lamp) return;
        if (lamp.paint(state) && lamp.object.visible) render();
      });
      const feed=source(store,Array.from(lamps.values(),lamp=>lamp.item),links);
      const timer=feed.tick && setInterval(()=>{
        if (!document.hidden && canvas.clientWidth) feed.tick();
      },220);
      stop=()=>{
        clearInterval(timer);
        unsubscribe();
        feed.close?.();
      };
    },
    clear() {
      stop?.();
      stop=null;
      lamps.clear();
    }
  };
}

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
    // Copper banks can put link lamps beside each jack or in a status strip.
    if (row.linkLight) {
      const light=row.linkLight;
      lenses.push({bank,port,kind:'link',colour:light.colour,x:light.x??x+light.dx,
        y:light.y??y+Math.sign(y)*light.dy,z:light.z??1,r:light.z?1:1.25});
      return;
    }
    if (!opticalBanks.includes(bank)) return;
    const strip=g.indicators?.find(strip=>strip.bank===bank);
    if (strip) {
      // Link-only lenses are ordinary depth-tested geometry. They never
      // allocate a flashing overlay or need a camera visibility test.
      const kind=strip.activity===false?'link':'combined';
      lenses.push({bank,port,kind,colour:strip.colour,speedColours:strip.speedColours,
        x:strip.x+(port-1)*strip.spacing,y:strip.y??0,z:1,r:1.25});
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

// Draw each lens and its halo on the same depth-tested quad. At night
// hold a small minimum screen footprint so a lit port survives a room fit.
// The cap prevents a row of neighbouring lamps turning into a solid strip.
const plane=new T.PlaneGeometry();
function glowMaterial(shape) {
  const span={value:0};
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,toneMapped:false,
    uniforms:{span,shape:{value:shape}},
    vertexShader:`
      uniform float span;
      varying vec2 lens;
      varying vec3 tint;
      void main() {
        vec4 centre=modelViewMatrix*instanceMatrix[3];
        float width=projectionMatrix[1][1]*length(instanceMatrix[0].xyz);
        float halo=span>0.?1.55:1.;
        float scale=clamp(span*(-centre.z)/width,halo,6.);
        lens=(uv*2.-1.)*halo;
        tint=vec3(1.);
        #ifdef USE_INSTANCING_COLOR
          tint=instanceColor;
        #endif
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position*scale,1.);
      }
    `,
    fragmentShader:`
      uniform float span;
      uniform int shape;
      varying vec2 lens;
      varying vec3 tint;
      void main() {
        float radius=length(lens);
        float edge=radius;
        if (shape==1) edge=max(-lens.y,2.*abs(lens.x)+lens.y);
        if (shape==2) edge=max(abs(lens.x),abs(lens.y));
        float aa=max(.001,.5*fwidth(edge));
        float core=1.-smoothstep(.3-aa,.3+aa,edge);
        float halo=span>0. ? .72*exp(-3.3*radius*radius) : .65*pow(max(0.,1.-radius),3.);
        gl_FragColor=vec4(tint,mix(halo,1.,core));
        #include <colorspace_fragment>
      }
    `
  });
  // Use CSS pixels so high-DPI screens and resized views match. The shader
  // handles distance for every instance without projecting each LED on CPU.
  material.onBeforeRender=(renderer,scene)=>{
    span.value=scene.userData.dark ? 2*7*renderer.getPixelRatio()/renderer.domElement.height : 0;
  };
  return material;
}
const glows={round:glowMaterial(0),arrows:glowMaterial(1),squares:glowMaterial(2)};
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
    else {
      const colour=lens.colour?new T.Color(lens.colour):green;
      const speedColours=lens.speedColours && new Map(
        Object.entries(lens.speedColours).map(([speed,tint])=>[Number(speed),new T.Color(tint)]));
      ports.get(id).link={material,matrix,colour,speedColours};
    }
  }
  const result={ports,power,counts};
  templates.set(g,result);
  return result;
}

// Activity-only samples do not invalidate the steady WebGL image.
function sameLights(last,{supplies,ports}) {
  return last && supplies.length===last.supplies.length && supplies.every((v,i)=>v===last.supplies[i]) &&
    ports.length===last.ports.length && ports.every(({bank,port,link,speedMbps},i)=>{
      const p=last.ports[i];
      return bank===p.bank && port===p.port && link===p.link && speedMbps===p.speedMbps;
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
      if (supplies.some(Boolean)) updates.forEach(({bank,port,link,speedMbps},i)=>{
        const pair=ports.get(bank+':'+port);
        if (!link || !pair) return;
        const tint=pair.link.speedColours?.get(speedMbps)??pair.link.colour;
        const mesh=illuminate(pair.link,tint);
        if (!pair.activity) return;
        const light=traffic.add(mesh,pair.activity,pair.activity.kind==='combined'?tint:undefined);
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

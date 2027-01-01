import * as T from '../../vendor/three.module.js';
import {deviceFor} from '../core/catalog.js';
import {networkLayout,opticalBanks} from '../core/ports.js';
import {activityModes,flashChance,slowActivity,trafficSamples,deviceKey,deviceStore,simulatedDevices} from '../core/device-state.js';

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
  for (const row of networkLayout(g)) {
    if (row.name==='console') continue;
    for (const socket of row.sockets) portLenses(lenses,g,row,socket);
  }
  layouts.set(g,lenses);
  return lenses;
}

function portLenses(lenses,g,{name:bank,bank:row,strip},{x,y,n:port,stacked}) {
  // Copper banks can put link lamps beside each jack or in a status strip.
  if (row.linkLight) {
    const light=row.linkLight;
    const lens={bank,port,y:light.y??y+Math.sign(y)*light.dy,z:light.z??1,r:light.z?1:1.25};
    lenses.push({...lens,kind:'link',colour:light.colour,x:light.x??x+light.dx});
    if (light.activityDx!=null) lenses.push({...lens,kind:'activity',x:x+light.activityDx});
    return;
  }
  if (!opticalBanks.includes(bank)) return;
  if (strip) {
    // Link-only lenses are ordinary depth-tested geometry. They never
    // allocate a flashing overlay or need a camera visibility test.
    const kind=strip.activity===false?'link':'combined';
    lenses.push({bank,port,kind,colour:strip.colour,speedColours:strip.speedColours,
      x:strip.x+(port-1)*strip.spacing,y:strip.y??0,z:1,r:1.25});
    return;
  }
  if (row.lights===false) return;
  // Interleave upper and lower arrows in each link/activity pair.
  // Keep each lamp tied to its physical row even on top-first models.
  const shape=row.portLenses??g.portLenses??'round';
  const direction=shape==='arrows'?Math.sign(y):0;
  const order=row.stackLights??g.stackLights;
  const alternate=stacked && (order==null?shape==='arrows':order==='alternating');
  const centre=x+(stacked?Math.sign(y)*(alternate?1.5:3.3):0);
  const labelled=row.kind==='SFP+';
  const spacing=stacked?(alternate?3:1.45):labelled?5:2.9;
  const r=stacked?1:labelled?row.indicatorSize/2:1.4;
  // On stacked 25G cages the inside arrows indicate speed, the outside
  // arrows activity. Both arrowheads point at the socket they belong to.
  const linkSide=row.speedLampMbps && stacked ? -direction : labelled?1:-1;
  for (const side of [-1,1]) {
    const kind=side===linkSide?'link':'activity';
    lenses.push({bank,port,kind,shape,direction,paired:row.pairedActivity,speedLampMbps:row.speedLampMbps,
      x:centre+side*spacing,y:0,z:stacked?4.2:1.2,r});
  }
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
        // White OLT lamps keep a crisp centre without flooding the dark panel.
        if (span>0.) halo*=1.-.5*min(tint.r,min(tint.g,tint.b));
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
const blue=new T.Color(0x009dff),green=new T.Color(0x00f573),amber=new T.Color(0xffad16);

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

function lensMatrix({r,direction,x,y,z}) {
  const matrix=new T.Matrix4().makeRotationZ(direction<0?Math.PI:0);
  return matrix.scale(new T.Vector3(7*r,7*r,1)).setPosition(x,y,z+.08);
}

// Repeatable samples let a seek jump to any time without replaying ticks.
// Each flash needs a dark sample before the next, just as in the editor.
function flashPattern(seed,chance) {
  const pattern=new Uint8Array(256);
  // End on a dark sample so the loop boundary follows the same rule.
  for (let i=0;i<pattern.length-1;i++) {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    if (!pattern[i-1] && seed/4294967296<chance) pattern[i]=1;
  }
  return pattern;
}

// The film and export share a clock. Batch flashes in WebGL so the actual
// cables occlude them and scrubbing back to a frame repeats the same blink.
export function filmTraffic(motion) {
  const groups=new Map();
  const point=new T.Vector3();
  let seed=0,visible=false;
  return {
    add(host,lens,tint=amber,mode='normal') {
      if (!groups.has(host)) groups.set(host,{lamps:new Set()});
      const group=groups.get(host);
      const pattern=mode==='slow'
        ? Uint8Array.from({length:trafficSamples},(_,i)=>slowActivity(i,lens.port))
        : flashPattern(Math.imul(++seed,2654435761),flashChance[mode]??flashChance.normal);
      const light={group,matrix:lensMatrix(lens),tint,pattern};
      group.lamps.add(light);
      return light;
    },
    remove(light) {light.group.lamps.delete(light);},
    clear() {groups.clear();seed=0;visible=false;},
    set() {},project() {},
    get reduced() {return motion.matches;},
    get animated() {return visible;},
    sample(camera,time) {
      visible=false;
      const beat=Math.floor(time*trafficSamples);
      camera.updateMatrixWorld();
      for (const [host,group] of groups) {
        if (group.mesh) group.mesh.count=0;
        if (time==null || !host.visible) continue;
        for (const lamp of group.lamps) {
          point.setFromMatrixPosition(lamp.matrix).applyMatrix4(host.matrixWorld);
          if (point.distanceToSquared(camera.position)>750**2) continue;
          point.project(camera);
          if (Math.max(Math.abs(point.x),Math.abs(point.y),Math.abs(point.z))>1) continue;
          visible=true;
          if (!lamp.pattern[beat%lamp.pattern.length]) continue;
          const mesh=group.mesh??=batch(host,host.material,host.instanceMatrix.count*2);
          mesh.setMatrixAt(mesh.count,lamp.matrix);
          mesh.setColorAt(mesh.count++,lamp.tint);
        }
        if (group.mesh?.count) {
          group.mesh.instanceMatrix.needsUpdate=true;
          group.mesh.instanceColor.needsUpdate=true;
        }
      }
    }
  };
}

// Compile each catalogue layout once. Mounted devices share lens matrices
// and port addresses, but keep separate instance buffers and live states.
const templates=new WeakMap();
function template(g) {
  if (templates.has(g)) return templates.get(g);
  const ports=new Map(),power=[],counts=new Map();
  const modes=activityModes(g);
  for (const lens of indicatorLayout(g)) {
    const material=glows[lens.shape??'round'];
    const id=lens.bank+':'+lens.port;
    if (!lens.supply && !ports.has(id)) ports.set(id,{mode:modes.get(lens.bank)});
    if (lens.kind==='combined' || lens.kind==='activity') ports.get(id).activity=lens;
    if (lens.kind==='activity') {
      if (lens.speedLampMbps) {
        // Reduced motion shows a steady ACT lamp even below the top rate.
        ports.get(id).idle={material,matrix:lensMatrix(lens)};
        counts.set(material,(counts.get(material)??0)+1);
      }
      continue;
    }
    const matrix=lensMatrix(lens);
    counts.set(material,(counts.get(material)??0)+1);
    if (lens.supply) power.push({material,matrix,supply:lens.supply});
    else {
      const colour=lens.colour?new T.Color(lens.colour):green;
      const speedColours=lens.speedColours && new Map(
        Object.entries(lens.speedColours).map(([speed,tint])=>[Number(speed),new T.Color(tint)]));
      const pair=ports.get(id);
      pair.link={material,matrix,colour,speedColours,speedLampMbps:lens.speedLampMbps};
      if (lens.paired) {
        pair.reverse=lens;
        pair.dim=colour.clone().multiplyScalar(.07);
      }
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
        // Paired arrows share a tint, with a low link glow between flashes.
        const rate=pair.link.speedLampMbps;
        const mesh=batches.get(pair.link.material);
        if (!rate || speedMbps===rate) illuminate(pair.link,traffic.reduced?tint:pair.dim??tint);
        if (rate && traffic.reduced) illuminate(pair.idle,amber);
        if (!pair.activity) return;
        const shared=pair.reverse || pair.activity.kind==='combined';
        const light=traffic.add(mesh,pair.activity,shared?tint:undefined,pair.mode);
        active.push({light,i,field:'activity'});
        if (pair.reverse) active.push({light:traffic.add(mesh,pair.reverse,tint,'reverse'),i,field:'reverseActivity'});
      });
      for (const mesh of batches.values()) {
        mesh.instanceMatrix.needsUpdate=true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate=true;
      }
    }
    for (const {light,i,field} of active) {
      if (changed || updates[i][field]!==last.ports[i][field]) traffic.set(light,!!updates[i][field]);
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
      const timer=feed.tick && traffic.visible && setInterval(()=>{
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

import {trafficLayer} from './traffic.js';
import {monitorIndicators} from './indicators.js';
import {cableFamilies} from '../core/cables.js';
import {trayAt} from './tray-picking.js';
import {portPicking} from './port-picking.js';
import {callouts,labelAnchors} from './callouts.js';
import {sceneDetail,intersecting} from './detail.js';
import {filterCables,cableMeshes,disposeCables,highlightCable,pickCable,tagBatteryLead} from './connections.js';
import {fibreRunway,disposeRunway} from './runway.js';
import {scheduleRender,tuneNavigation,focusZoom} from './graphics.js';
import {cameraMemory} from '../navigation.js';
import * as T from '../../vendor/three.module.js';
import {OrbitControls} from '../../vendor/OrbitControls.js';
import {distributionFrame} from './fibre.js';
import {footprint,managerMounts,projectAt} from '../core/room.js';
import {devices,frameById} from '../core/catalog.js';
import {baseHeight} from '../core/rack.js';
import {placeModel,postOffset} from '../core/mounting.js';
import {cableManager,frame,equipment,disposeFrame,setStatusLight,trayLabels,moduleLabels} from './models.js';

// Room selection uses rack footprints. Merge fixed parts per rack instead of
// cloning a full set of instance buffers and draw calls for every device.
// Labels, ports and status lights remain independently positioned.
export function roomEquipment(rack,feeds,indicators) {
  const group=new T.Group(), batches=new Map();
  for (const item of rack.items) {
    const model=equipment(item.type,item,feeds?.has(item));
    const obj=placeModel(new T.Group(),rack,item);
    for (const mesh of model.children) {
      if (!mesh.isInstancedMesh || mesh.userData.powerLead) {
        obj.add(mesh.clone());
        continue;
      }
      const key=mesh.geometry.id+':'+mesh.material.id;
      if (!batches.has(key)) batches.set(key,{geometry:mesh.geometry,material:mesh.material,count:0,sources:[]});
      const batch=batches.get(key);
      batch.count+=mesh.count;
      batch.sources.push({mesh,transform:obj.matrix});
    }
    indicators?.add(obj,item);
    if (devices[item.type].status) setStatusLight(obj,item.statusLed);
    if (item.modules?.some(Boolean)) moduleLabels(obj,item.modules,devices[item.type].module);
    if (item.trayLabels?.some(Boolean)) trayLabels(obj,item.trayLabels,devices[item.type]);
    tagBatteryLead(obj,rack,item);
    if (obj.children.length) group.add(obj);
  }
  const matrix=new T.Matrix4();
  for (const {geometry,material,count,sources} of batches.values()) {
    const combined=new T.InstancedMesh(geometry,material,count);
    let index=0;
    for (const {mesh,transform} of sources) {
      for (let i=0;i<mesh.count;i++) {
        mesh.getMatrixAt(i,matrix);
        combined.setMatrixAt(index++,matrix.premultiply(transform));
      }
    }
    group.add(combined);
  }
  return group;
}

// All racks share one canvas, so a native double-click can straddle two
// racks. Only open when both clicks landed on the same linked project.
export function bindRoomPicking(canvas,pick,onSelect,onOpen) {
  let start,previous,candidate;
  canvas.addEventListener('pointerdown',e=>{
    start=e.isPrimary && e.button===0 ? e : null;
  });
  canvas.addEventListener('pointerup',e=>{
    const down=start;
    start=null;
    candidate=null;
    if (!down || down.pointerId!==e.pointerId || Math.hypot(e.clientX-down.clientX,e.clientY-down.clientY)>5) {
      previous=null;
      return;
    }
    const hit=pick(e);
    if (hit && !hit.traced) onSelect(hit.index);
    if (hit?.id && hit.id===previous?.id &&
        hit.tray?.item===previous.tray?.item && hit.tray?.slot===previous.tray?.slot) candidate=hit;
    previous=hit;
  });
  canvas.addEventListener('dblclick',()=>{
    if (candidate) onOpen(candidate.id,candidate.tray);
    previous=candidate=null;
  });
}

// Bind camera, picking and drawing to the shared room canvas.
export function roomView(canvas,onSelect,onOpen,inspectCable,linker) {
  // Demo cameras have a fixed film gate independent of the viewer's screen.
  const filming=!onSelect;
  let playing=false,overlay;
  const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true});
  renderer.setPixelRatio(filming?1:Math.min(2,devicePixelRatio));
  const scene=new T.Scene();
  const camera=new T.PerspectiveCamera(41,1,5,500000);
  const orbit=new OrbitControls(camera,canvas);
  orbit.maxPolarAngle=Math.PI/2-0.012;
  tuneNavigation(orbit);
  const labels=callouts(canvas,camera);
  let anchors=[],cables,names,focus;
  const leads=[],doors=[],equipmentGroups=[],solids=[],trayBays=[];
  let drawScene;
  const render=scheduleRender(()=>{
    if (room && !playing && canvas.clientWidth) {
      sockets?.sync();
      drawScene(renderer,scene,camera);
      overlay?.(camera);
      traffic.project();
      labels(anchors,names,focus,tags);
    }
  });
  orbit.addEventListener('change',render);
  const sockets=linker && portPicking(canvas,scene,camera,orbit,linker,render,ray=>intersecting(solids,ray));
  const memory=cameraMemory(camera,orbit,render);
  scene.add(new T.HemisphereLight(0xffffff,0xbfcde2,2.2));
  for (const [x,y,z,intensity] of [[-4,6,3,2.1],[4,3,-2,1.6]]) {
    const lamp=new T.DirectionalLight(0xffffff,intensity);
    lamp.position.set(x,y,z);
    scene.add(lamp);
  }

  const root=new T.Group(), unit=new T.BoxGeometry(), plane=new T.PlaneGeometry();
  scene.add(root);
  let room,grid,runway,groups=[],targets=[],tags=[],cleanup=[],mode='orbit';
  const subjects=ray=>[...intersecting(solids,ray),cables,runway];
  focusZoom(orbit,new T.Raycaster(),subjects);
  const traffic=trafficLayer(canvas,camera,subjects);
  const indicators=monitorIndicators(render,traffic);
  const materials=new Map();
  // Place a rectangular part in room coordinates.
  function block(x,y,z,w,h,d,color,opacity=1) {
    const key=color+':'+opacity;
    if (!materials.has(key)) materials.set(key,new T.MeshStandardMaterial({
      color,roughness:0.85,opacity,transparent:opacity<1,depthWrite:opacity===1
    }));
    const box=new T.Mesh(unit,materials.get(key));
    box.scale.set(w,h,d);
    box.position.set(x,y,z);
    root.add(box);
    return box;
  }

  // Create a camera-facing label for a placement.
  function badge(text,x,y,z,reserved) {
    const c=document.createElement('canvas');
    c.width=512; c.height=128;
    const ctx=c.getContext('2d');
    ctx.font='bold 68px sans-serif';
    const width=Math.min(502,ctx.measureText(text).width+86);
    ctx.fillStyle=reserved?'#fff3cf':'#fcfdff';
    ctx.beginPath();
    ctx.roundRect(256-width/2,7,width,114,26);
    ctx.fill();
    ctx.strokeStyle=reserved?'#785016':'#223950';
    ctx.lineWidth=6;
    ctx.stroke();
    ctx.fillStyle='#102942';
    ctx.textAlign='center';
    ctx.textBaseline='middle';
    ctx.fillText(text,256,66,430);
    const map=new T.CanvasTexture(c);
    map.colorSpace=T.SRGBColorSpace;
    const mat=new T.SpriteMaterial({map,depthTest:false,depthWrite:false,sizeAttenuation:false});
    const label=new T.Sprite(mat);
    label.renderOrder=5;
    label.position.set(x,y,z);
    root.add(label);
    tags.push(label);
    cleanup.push(()=>{map.dispose();mat.dispose();});
    return label;
  }

  // Adjust the label scale for the current view.
  function scaleTags() {
    const size=22/Math.max(300,canvas.clientHeight);
    for (const tag of tags) tag.scale.set(size*4,size,1);
  }

  // Release scene resources before drawing a replacement layout.
  function clear() {
    indicators.clear();
    for (const fn of cleanup) fn();
    cleanup=[];groups=[];targets=[];tags=[];
    sockets?.clear();
    root.clear();
    leads.length=doors.length=equipmentGroups.length=solids.length=trayBays.length=0;
    anchors=[];
    labels(anchors,false);
    cables=null;
    runway=null;
    room=null;
    drawScene=null;
    renderer.renderLists.dispose();
  }

  // Rebuild the room from current rack dimensions and visibility settings.
  function draw(next,racks,selected,showGrid,showLabels,showRunway=true,links=[],types=new Set(cableFamilies)) {
    clear();
    room=next;
    frameRoom(false);
    names=showLabels;
    cables=cableMeshes(links);
    root.add(cables);
    cleanup.push(()=>disposeCables(cables));
    if (room.runway) {
      runway=fibreRunway(room);
      runway.visible=showRunway;
      root.add(runway);
      cleanup.push(()=>disposeRunway(runway));
    }
    const {width:w,depth:d,height:h}=room;
    block(w/2,-40,d/2,w+36,72,d+36,0x586879);
    block(w/2,-2,d/2,w,4,d,0xc0cbd4);
    // Inward-facing walls disappear when the camera moves behind them.
    const wallMaterial=new T.MeshStandardMaterial({color:0xe2e8f0});
    cleanup.push(()=>wallMaterial.dispose());
    for (const [x,z,angle,span] of [[w/2,0,0,w],[0,d/2,Math.PI/2,d],[w,d/2,-Math.PI/2,d]]) {
      const wall=new T.Mesh(plane,wallMaterial);
      wall.rotation.y=angle;
      wall.scale.set(span,h,1);
      wall.position.set(x,h/2,z);
      root.add(wall);
      block(x,30,z,angle?12:span,60,angle?span:12,0x8195a8);
    }
    const lines=[];
    const step=Math.max(w,d)>20000?1000:250;
    for(let x=0;x<=w;x+=step) lines.push(x,2,0,x,2,d);
    for(let z=0;z<=d;z+=step) lines.push(0,2,z,w,2,z);
    const geom=new T.BufferGeometry();
    geom.setAttribute('position',new T.Float32BufferAttribute(lines,3));
    const mat=new T.LineBasicMaterial({color:0x70859a,transparent:true,opacity:0.36});
    grid=new T.LineSegments(geom,mat);
    grid.visible=showGrid;
    root.add(grid);
    cleanup.push(()=>{geom.dispose();mat.dispose();});
    room.places.forEach((p,i)=>{
      const b=footprint(p,racks),r=b.rack,odf=frameById(p.odf);
      const x=b.x+b.width/2,z=b.z+b.depth/2;
      const target=block(x,b.height/2+4,z,b.width,b.height||18,b.depth,0x146afa,0.10);
      target.visible=false;
      target.userData.index=i;
      targets.push(target);
      const highlight=block(x,5,z,b.width+38,8,b.depth+38,0x2070ee);
      const group={target,highlight};
      groups.push(group);
      if (p.manager) {
        const channel=cableManager(p,managerMounts(room,racks,p));
        group.cover=channel.getObjectByName('Manager cover');
        channel.position.set(x,0,z);
        channel.rotation.y=p.turn*Math.PI/2;
        root.add(channel);
        solids.push(channel);
        for (const mesh of channel.children) if (mesh.name==='Manager door') {
          mesh.userData.index=i;
          doors.push(mesh);
        }
        cleanup.push(()=>channel.children.forEach(mesh=>mesh.dispose()));
        return; // Keep the adjacent rack badges readable.
      }

      // Place a complete rack relative to its enclosing footprint.
      function mount(parent,r,id,dx,dy) {
        const g=new T.Group(),f=frame(r);
        g.add(f);
        g.position.set(dx,baseHeight(r),dy);
        parent.add(g);
        sockets?.add(r,id,g);
        if (linker && r.items.some(item=>item.cassettes?.some(Boolean))) {
          g.updateWorldMatrix(true,false);
          trayBays.push({frame:g,rack:r,id,index:i});
        }
        anchors.push(...labelAnchors(r,g,i));
        cleanup.push(()=>disposeFrame(f));
        const contents=roomEquipment(r,cables.userData.feeds,indicators);
        g.add(contents);
        equipmentGroups.push(contents);
        contents.traverse(mesh=>{if (mesh.userData.powerLead) leads.push(mesh);});
        cleanup.push(()=>contents.traverse(mesh=>{
          if (mesh.isInstancedMesh) mesh.dispose();
          if (mesh.name==='Module labels') {
            mesh.material.map.dispose();mesh.material.dispose();mesh.geometry.dispose();
          }
        }));
      }
      if (r || p.odf) {
        const placement=p.odf ? distributionFrame(odf,p.doors) : new T.Group();
        placement.position.set(x,0,z);
        placement.rotation.y=p.turn*Math.PI/2;
        root.add(placement);
        solids.push(placement);
        if (r) mount(placement,r,p.id,0,postOffset(r));
        else {
          cleanup.push(()=>placement.children.forEach(mesh=>{ if (mesh.isInstancedMesh) mesh.dispose(); }));
          p.bays.forEach((id,index)=>mount(placement,racks.get(id),id,
            (index-.5)*(odf.width-odf.bay.width),(odf.bay.depth-odf.depth)/2));
        }
      } else {
        block(x,8,z,b.width,12,b.depth,0xe2a138);
        block(x,15,z,Math.max(1,b.width-32),4,Math.max(1,b.depth-32),0xffe3a6);
      }
      // Keep the two bay names on the correct side after rotating the ODF.
      const titles=p.odf?['Incoming','Outgoing']:[r?b.name:b.name+' · '+p.width+' mm'];
      titles.forEach((title,j)=>{
        const dx=p.odf?(j-.5)*(odf.width-odf.bay.width):0,angle=p.turn*Math.PI/2;
        const label=badge(title,x+dx*Math.cos(angle),b.height+(p.odf?-40:120),z-dx*Math.sin(angle),!r && !p.odf);
        label.userData.index=i;
        label.userData.project=p.bays?.[j]??p.id;
        label.visible=showLabels;
      });
    });
    drawScene=sceneDetail(root);
    indicators.start(links);
    filterCables(cables,types,leads,sockets);
    scaleTags();
    select(selected);
  }

  // Move the selection highlight without rebuilding the equipment.
  function select(index) {
    focus=index;
    // A clip-on lid follows selection only. It never changes saved door state.
    groups.forEach(({target,highlight,cover},i)=>{
      target.visible=highlight.visible=i===index;
      if (cover) cover.visible=i!==index;
    });
    render();
  }

  // Recompute the dolly limit when the room or viewport changes. A small
  // margin beyond Fit keeps the whole floor visible without losing the room.
  function frameRoom(reset) {
    if (!room || !canvas.clientHeight) return;
    const {width:w,depth:d,height:h}=room;
    // Centre the entrance on the back row. Let the near floor corners bleed
    // off-screen, keeping the runway and the feet in the vertical safe area.
    const aisle=mode==='aisle';
    const centre=new T.Vector3(w/2,h*(aisle ? .39 : .346),d/2);
    const dir=new T.Vector3(0,aisle ? .055 : .32,1).normalize();
    const right=new T.Vector3().crossVectors(camera.up,dir).normalize();
    const up=new T.Vector3().crossVectors(dir,right);
    const tan=Math.tan(camera.fov*Math.PI/360);
    let distance=0;
    for (const x of [0,w]) for (const y of [0,h]) for (const z of [0,d]) {
      const v=new T.Vector3(x,y,z).sub(centre);
      distance=Math.max(distance,v.dot(dir)+Math.max(Math.abs(v.dot(right))*(aisle?1.13:.83)/camera.aspect,Math.abs(v.dot(up))*(aisle?1.28:1.16))/tan);
    }
    orbit.maxDistance=filming?Infinity:distance*1.1;
    if (reset) {
      orbit.target.copy(centre);
      camera.position.copy(centre).addScaledVector(dir,distance);
    }
    orbit.update();
    render();
  }
  let lastWidth,lastHeight;
  // Match the projection and render surface to the available space.
  function resize() {
    const w=filming?1280:canvas.clientWidth,h=filming?720:canvas.clientHeight;
    if (!w || !h || (w===lastWidth && h===lastHeight)) return;
    lastWidth=w; lastHeight=h;
    renderer.setSize(w,h,false);
    camera.aspect=w/h;
    camera.updateProjectionMatrix();
    scaleTags();
    frameRoom(!memory.moved);
  }
  new ResizeObserver(resize).observe(canvas);
  resize();
  if (!filming) bindRoomPicking(canvas,e=>{
    const rect=canvas.getBoundingClientRect();
    const ray=new T.Raycaster();
    ray.setFromCamera(new T.Vector2(2*(e.clientX-rect.left)/rect.width-1,1-2*(e.clientY-rect.top)/rect.height),camera);
    let trayHit;
    for (const {frame,rack,id,index} of trayBays) {
      const tray=trayAt(ray.ray,frame,rack,id);
      if (tray) {
        trayHit={index,id,tray};
        break;
      }
    }
    if (sockets?.pick(ray)) return trayHit && {...trayHit,traced:true};
    // Trace the cable on a single click. Still keep the underlying bay
    // available to the double-click gesture in densely wired frames.
    // A visible cover blocks both direct and near-pixel picks on the
    // cables behind it. Keep exposed leads in front of the cover pickable.
    const covers=groups.map(g=>g.cover).filter(c=>c?.visible);
    const lid=ray.intersectObjects(covers,false)[0];
    let link=pickCable(ray,cables,camera,rect.height,e.pointerType==='touch'?13:6,lid?.distance);
    if (!link && leads[0]?.visible) {
      const lead=ray.intersectObjects(leads,false)[0];
      if (lead?.object.userData.link && (!lid || lead.distance<lid.distance) &&
          ray.intersectObjects(equipmentGroups,true)[0]?.object===lead.object)
        link=lead.object.userData.link;
    }
    if (link) {
      linker?.cancel();
      inspectCable(link);
    }
    const hit=ray.intersectObjects(tags.filter(t=>t.visible),false)[0] ||
      ray.intersectObjects([...targets,...doors],false)[0];
    if (!hit) return !link && groups[focus]?.cover?{index:-1}:undefined;
    const {index,project}=hit.object.userData;
    const {position,scale}=targets[index];
    const id=project??projectAt(room.places[index],.5+(hit.point.x-position.x)/scale.x,
      .5+(hit.point.z-position.z)/scale.z);
    const place=room.places[index];
    if (trayHit?.index===index && !project && !place.doors?.[place.bays.indexOf(trayHit.id)*2])
      return {...trayHit,traced:!!link};
    return {index,id,traced:!!link};
  },onSelect,onOpen);
  return {draw,select,clear,
    get selection(){return focus;},
    pose:()=>({position:camera.position.toArray(),target:orbit.target.toArray()}),
    // Render and copy synchronously while WebGL's drawing buffer is valid.
    // The timeline owns the camera during playback, never camera memory.
    overlay(draw) { overlay=draw;if (!playing) render(); },
    film(active) {
      playing=active;
      orbit.enabled=!active;
      if (!active) { orbit.update();render(); }
    },
    showPose({position,target},copy) {
      camera.position.fromArray(position);
      orbit.target.fromArray(target);
      camera.lookAt(orbit.target);
      if (!playing) { orbit.update();render();return; }
      drawScene(renderer,scene,camera);
      overlay?.(camera);
      copy?.(canvas);
    },
    // Show the selected path without redrawing the equipment.
    highlight(link) { highlightCable(cables,link); render(); },
    // Select the room and restore its saved camera for this preset.
    open(id,preset) {
      mode=preset;
      resize();
      frameRoom(true);
      memory.restore('room/'+id+'/'+preset);
    },
    // Clear the manual pose before returning to the preset.
    fit() { memory.reset(); frameRoom(true); },
    // Change layer visibility without rebuilding the room.
    options(showGrid,showLabels,showRunway=true,types=new Set(cableFamilies)) {
      names=showLabels;
      filterCables(cables,types,leads,sockets);
      grid.visible=showGrid;
      if (runway) runway.visible=showRunway;
      for (const tag of tags) tag.visible=showLabels;
      render();
    }
  };
}

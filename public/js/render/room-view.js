import {rearClips,disposeClips} from './rail-clips.js';
import {layerFade} from './layer-fade.js';
import {showCableTags} from './cable-tags.js';
import {labelDefaults} from '../core/label-settings.js';
import {sceneLayers} from '../cable-filter.js';
import {supplyId} from '../core/ports.js';
import {roomSurfaces} from './room-surfaces.js';
import {viewLighting} from './lighting.js';
import {trafficLayer} from './traffic.js';
import {monitorIndicators,filmTraffic} from './indicators.js';
import {cableFamilies} from '../core/cables.js';
import {trayAt} from './tray-picking.js';
import {portPicking} from './port-picking.js';
import {callouts,labelAnchors} from './callouts.js';
import {sceneDetail,intersecting} from './detail.js';
import {filterCables,lightCables,cableMeshes,disposeCables,highlightCable,pulseTrace,pickCable,tagBatteryLead} from './connections.js';
import {fibreRunway,disposeRunway,streetIntake} from './runway.js';
import {contactShadows} from './shadows.js';
import {scheduleRender,tuneNavigation,focusZoom} from './graphics.js';
import {cameraMemory} from '../navigation.js';
import * as T from '../../vendor/three.module.js';
import {OrbitControls} from '../../vendor/OrbitControls.js';
import {distributionFrame} from './fibre.js';
import {footprint,managerMounts,projectAt,floorOpenings} from '../core/room.js';
import {devices,frameById} from '../core/catalog.js';
import {baseHeight} from '../core/rack.js';
import {placeModel,postOffset} from '../core/mounting.js';
import {cableManager,frame,equipment,fitBreakout,disposeFrame,setStatusLight,trayLabels,moduleLabels,routerNameplate,disposeEquipmentPart} from './models.js';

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
    if (item.breakoutEntry) fitBreakout(obj,rack,item);
    indicators?.add(obj,item);
    if (devices[item.type].status) setStatusLight(obj,item.statusLed);
    routerNameplate(obj,item);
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
export function bindRoomPicking(canvas,pick,onSelect,onOpen,selection) {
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
    // The sidebar or a restored URL can change selection between clicks.
    // Keep the physical hit intact for the subsequent double-click.
    if (hit && !hit.traced) onSelect(hit.index===selection()?-1:hit.index);
    if (hit?.id && hit.id===previous?.id &&
        hit.tray?.item===previous.tray?.item && hit.tray?.slot===previous.tray?.slot) candidate=hit;
    previous=hit;
  });
  canvas.addEventListener('dblclick',()=>{
    if (candidate) onOpen(candidate.id,candidate.tray);
    previous=candidate=null;
  });
}

// Picking uses the exact footprint, independent of the visible outline.
// These boxes stay outside the scene graph, so update their matrices here.
const pickMaterial=new T.MeshBasicMaterial();
export function placementTarget(unit,b,index) {
  const box=new T.Mesh(unit,pickMaterial);
  box.position.set(b.x+b.width/2,b.height/2+4,b.z+b.depth/2);
  box.scale.set(b.width,b.height||18,b.depth);
  box.userData.index=index;
  box.updateMatrixWorld();
  return box;
}

// A selected manager temporarily reveals its cables. Three's raycaster
// ignores visibility, so update the list of occluders in the same pass.
// A permanently removed lid has no meshes to restore on deselection.
export function showSelection(groups,index,layers,blockers,floor) {
  blockers.length=0;
  if (layers.floor) blockers.push(floor);
  groups.forEach(({highlight,lid},i)=>{
    highlight.visible=i===index && (lid?layers.managers:layers.racks);
    if (!lid) return;
    for (const mesh of lid) mesh.visible=i!==index;
    if (i!==index && layers.managers) blockers.push(...lid);
  });
}

// Bind camera, picking and drawing to the shared room canvas.
export function roomView(canvas,onSelect,onOpen,inspectCable,linker) {
  // Keep a 16:9 camera gate. Only recording needs a fixed pixel count.
  const filming=!onSelect;
  let playing=false,recording=false,overlay;
  const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true});
  if (!filming) renderer.setPixelRatio(Math.min(2,devicePixelRatio));
  const scene=new T.Scene();
  const camera=new T.PerspectiveCamera(41,1,5,500000);
  const orbit=new OrbitControls(camera,canvas);
  orbit.maxPolarAngle=Math.PI/2-0.012;
  tuneNavigation(orbit);
  const {draw:labels,pick:pickLabel}=callouts(canvas,camera);
  let anchors=[],cables,names,focus,showChannel;
  const frames=[],managers=[],floorParts=[];
  const layers=sceneLayers(canvas,()=>{fade.begin();applyLayers();});
  const leads=[],blockers=[],equipmentGroups=[],solids=[],trayBays=[];
  let drawScene;
  function paintScene() {
    fade.draw(()=>drawLit(drawScene,scene,camera));
    overlay?.(camera,canvas.width,canvas.height);
  }
  const render=scheduleRender(()=>{
    if (room && !playing && canvas.clientWidth) {
      sockets?.sync();
      paintScene();
      traffic.project();
      labels(layers.devices?anchors:[],names,focus,layers.racks?tags:[],scene.userData.dark);
    }
  });
  const fade=layerFade(renderer,render,()=>[
    ...frames,...equipmentGroups,...managers,...floorParts,surfaces.group,runway,
    outline,...groups.map(g=>g.highlight),...leads,cables,...(cables?.children??[])
  ]);
  const drawLit=contactShadows(renderer,render);
  orbit.addEventListener('change',render);
  const sockets=linker && portPicking(canvas,scene,camera,orbit,linker,render,ray=>intersecting(solids,ray));
  const memory=cameraMemory(camera,orbit,render);
  const surfaces=roomSurfaces();
  const root=new T.Group(),unit=new T.BoxGeometry();
  // Draw only edges. A translucent face at the rack boundary competes
  // with flush blanking panels for depth and flickers as the camera moves.
  const outline=new T.LineSegments(new T.EdgesGeometry(unit),
    new T.LineBasicMaterial({color:0x2070ee,depthWrite:false}));
  outline.visible=false;
  scene.add(root,outline);
  let room,runway,groups=[],targets=[],tags=[],cleanup=[],mode='orbit';
  let traced,shotLayers,fadeFrom;
  function setShotLayers(visible) {
    shotLayers=visible;
    for (const key of Object.keys(layers)) layers[key]=key==='floor' || !visible || visible.includes(key);
    filterCables(cables,new Set(visible??cableFamilies),leads);
    applyLayers();
  }
  function filmLayers(visible,transition,editing) {
    if (editing) {
      if (fadeFrom) fade.reset();
      fadeFrom=undefined;
      if (shotLayers!==visible) {
        fade.begin();
        setShotLayers(visible);
      }
      return;
    }
    if (transition && (fadeFrom!==transition.from || shotLayers!==visible)) {
      fade.reset();
      setShotLayers(transition.from);
      fade.begin();
      setShotLayers(visible);
    } else if (shotLayers!==visible) setShotLayers(visible);
    fadeFrom=transition?.from;
    fade.sample(transition?.progress);
  }
  // Only the film scene changes. Remember lit meshes so seeking restores
  // their original state without changing device feeds or the room model.
  let suppressedLights=null;
  function showIndicators(off) {
    if (off===!!suppressedLights) return;
    if (off) {
      suppressedLights=[];
      for (const group of equipmentGroups) group.traverse(mesh=>{
        if (mesh.visible && (mesh.name==='Device LEDs' || mesh.name==='AC PSU LED' || mesh.userData.statusDefault)) {
          suppressedLights.push(mesh);
          mesh.visible=false;
        }
      });
    } else {
      for (const mesh of suppressedLights) mesh.visible=true;
      suppressedLights=null;
    }
  }
  const motion=filming && window.matchMedia('(prefers-reduced-motion: reduce)');
  const lighting=viewLighting(scene,'room',render,dark=>{
    lightCables(cables,dark);
    surfaces.lighting(dark);
    if (filming) scene.background=dark?new T.Color(0x101215):null;
  });
  const subjects=ray=>[...intersecting(solids,ray),cables,runway,surfaces.floor];
  focusZoom(orbit,new T.Raycaster(),subjects);
  const traffic=filming?filmTraffic(motion):trafficLayer(canvas,camera,subjects);
  let shotTime;
  const indicators=monitorIndicators(render,traffic);
  const materials=new Map();
  // Place a rectangular part in room coordinates.
  function block(x,y,z,w,h,d,color) {
    if (!color.isMaterial && !materials.has(color))
      materials.set(color,new T.MeshStandardMaterial({color,roughness:.85}));
    const box=new T.Mesh(unit,color.isMaterial?color:materials.get(color));
    box.scale.set(w,h,d);
    box.position.set(x,y,z);
    root.add(box);
    return box;
  }

  // Release scene resources before drawing a replacement layout.
  function clear() {
    fade.reset();
    fadeFrom=undefined;
    indicators.clear();
    suppressedLights=null;
    for (const fn of cleanup) fn();
    cleanup=[];groups=[];targets=[];tags=[];
    sockets?.clear();
    root.clear();
    outline.visible=false;
    leads.length=blockers.length=equipmentGroups.length=solids.length=trayBays.length=0;
    frames.length=managers.length=floorParts.length=0;
    anchors=[];
    labels(anchors,false);
    cables=null;
    traced=undefined;
    if (filming) {
      shotLayers=undefined;
      for (const key of Object.keys(layers)) layers[key]=true;
      lighting(undefined);
    }
    runway=null;
    room=null;
    drawScene=null;
    renderer.renderLists.dispose();
  }

  // Rebuild the room from current rack dimensions and visibility settings.
  function draw(next,racks,selected,showGrid,showLabels,showRunway=true,links=[],types=new Set(cableFamilies),settings=labelDefaults) {
    clear();
    room=next;
    if (filming) resize();
    frameRoom(false);
    names=showLabels;
    cables=cableMeshes(links,scene.userData.dark,settings);
    root.add(cables);
    cleanup.push(()=>disposeCables(cables));
    showChannel=showRunway;
    if (room.runway) {
      runway=fibreRunway(room);
      root.add(runway);
      cleanup.push(()=>disposeRunway(runway));
    }
    const {width:w,depth:d}=room;
    const holes=floorOpenings(room,racks);
    surfaces.layout(room,holes);
    surfaces.grid.visible=showGrid && !(filming && room.finishes?.tileSize);
    root.add(surfaces.group);
    // Leave a service void for the buried span below the sleeves.
    const slab=room.finishes?.tileSize ? 0x08090a : holes.length?0x151b24:0x586879;
    floorParts.push(block(w/2,holes.length?-276:-40,d/2,w+36,72,d+36,slab));
    const {skirting}=surfaces;
    floorParts.push(block(w/2,30,0,w,60,12,skirting));
    for (const x of [0,w]) floorParts.push(block(x,30,d/2,12,60,d,skirting));
    room.places.forEach((p,i)=>{
      const b=footprint(p,racks),r=b.rack,odf=frameById(p.odf);
      const x=b.x+b.width/2,z=b.z+b.depth/2;
      targets.push(placementTarget(unit,b,i));
      // A perimeter highlight leaves the floor opening visible on selection.
      let highlight;
      if (p.floorPort) {
        highlight=new T.Group();
        for (const side of [-1,1]) {
          highlight.add(block(x,5,z+side*(b.depth/2+9),b.width+38,8,20,0x2070ee));
          highlight.add(block(x+side*(b.width/2+9),5,z,20,8,b.depth,0x2070ee));
        }
        root.add(highlight);
      } else highlight=block(x,5,z,b.width+38,8,b.depth+38,0x2070ee);
      const group={highlight};
      groups.push(group);
      if (p.manager) {
        const channel=cableManager(p,managerMounts(room,racks,p));
        managers.push(channel);
        group.lid=channel.lid;
        channel.position.set(x,0,z);
        channel.rotation.y=p.turn*Math.PI/2;
        root.add(channel);
        solids.push(channel);
        if (p.powerId) sockets?.add(p,supplyId(p),channel,null,channel);
        cleanup.push(()=>channel.children.forEach(mesh=>{
          if (mesh.isInstancedMesh) mesh.dispose();
          else {
            mesh.geometry.dispose();
            mesh.material.map?.dispose();
            mesh.material.dispose();
          }
        }));
        return; // Keep the adjacent rack badges readable.
      }

      // Place a complete rack relative to its enclosing footprint.
      function mount(parent,r,id,dx,dy) {
        const g=new T.Group(),f=frame(r);
        g.add(f);
        g.position.set(dx,baseHeight(r),dy);
        parent.add(g);
        frames.push(f);
        if (r.rearClips) {
          const clips=rearClips(r);
          managers.push(clips);
          g.add(clips);
          cleanup.push(()=>disposeClips(clips));
        }
        if (linker && r.items.some(item=>item.cassettes?.some(Boolean))) {
          g.updateWorldMatrix(true,false);
          trayBays.push({frame:g,rack:r,id,index:i});
        }
        anchors.push(...labelAnchors(r,g,i));
        cleanup.push(()=>disposeFrame(f));
        const contents=roomEquipment(r,cables.userData.feeds,indicators);
        g.add(contents);
        sockets?.add(r,id,g,null,contents);
        equipmentGroups.push(contents);
        contents.traverse(mesh=>{if (mesh.userData.powerLead || mesh.userData.fibreEntry) leads.push(mesh);});
        cleanup.push(()=>contents.traverse(disposeEquipmentPart));
      }
      if (r || p.odf) {
        const placement=p.odf ? distributionFrame(odf,p.doors) : new T.Group();
        if (p.odf) frames.push(...placement.children);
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
        const position=new T.Vector3(x+dx*Math.cos(angle),b.height+(p.odf?-40:120),z-dx*Math.sin(angle));
        tags.push({text:title,position,reserved:!r && !p.odf,index:i,id:p.bays?.[j]??p.id});
      });
    });
    // Share the plate's actual jacket endpoints, including placement and
    // mounting offsets. Keep the steel on Runway and jackets on Fibre.
    const entries=leads.flatMap(mesh=>(mesh.userData.jacketEntries??[]).map(({point,input})=>({point:mesh.localToWorld(point.clone()),input})));
    const intake=streetIntake(room,entries);
    if (intake) {
      runway.add(intake.basket);
      root.add(intake.cables);
      leads.push(intake.cables);
      cleanup.unshift(()=>{
        runway.remove(intake.basket);
        intake.dispose();
      });
    }
    drawScene=sceneDetail(root);
    indicators.start(links);
    filterCables(cables,types,leads,sockets);
    focus=selected;
    applyLayers();
  }

  // The ODF frame shares a placement with its bay equipment. Only hide
  // structural parts so a user can inspect floating devices and leads.
  function applyLayers() {
    if (!room) return;
    showCableTags(cables,layers.tags!==false);
    for (const frame of frames) frame.visible=layers.racks;
    for (const model of equipmentGroups) model.visible=layers.devices;
    for (const manager of managers) manager.visible=layers.managers;
    for (const part of floorParts) part.visible=layers.floor;
    surfaces.group.visible=layers.floor;
    if (runway) runway.visible=showChannel && layers.runway;
    sockets?.invalidate();
    select(focus);
  }

  // Move the selection highlight without rebuilding the equipment.
  function select(index) {
    focus=index;
    showSelection(groups,index,layers,blockers,surfaces.floor);
    outline.visible=!!groups[index]?.highlight.visible;
    if (outline.visible) {
      outline.position.copy(targets[index].position);
      outline.scale.copy(targets[index].scale).addScalar(6);
    }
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
    const w=recording?1280:canvas.clientWidth,h=recording?720:canvas.clientHeight;
    if (!w || !h) return;
    if (filming) {
      // Match the interactive viewer on HiDPI screens. Never refit the
      // camera here: a fullscreen transition can happen mid-shot.
      const density=recording?1:Math.min(2,devicePixelRatio);
      const width=Math.floor(w*density),height=Math.floor(h*density);
      if (canvas.width===width && canvas.height===height && camera.aspect===16/9) return;
      renderer.setDrawingBufferSize(w,h,density);
      camera.aspect=16/9;
      camera.updateProjectionMatrix();
      // Held shots skip animation frames. Repaint after a buffer resize.
      if (playing && drawScene) paintScene();
      else render();
      return;
    }
    if (w===lastWidth && h===lastHeight) return;
    lastWidth=w; lastHeight=h;
    renderer.setSize(w,h,false);
    camera.aspect=w/h;
    camera.updateProjectionMatrix();
    frameRoom(!memory.moved);
  }
  new ResizeObserver(resize).observe(canvas);
  resize();
  if (!filming) bindRoomPicking(canvas,e=>{
    const rect=canvas.getBoundingClientRect();
    // A rack name sits above everything else, including cables behind it.
    const badge=names && pickLabel(e.clientX-rect.left,e.clientY-rect.top);
    if (badge) return badge;
    const ray=new T.Raycaster();
    ray.setFromCamera(new T.Vector2(2*(e.clientX-rect.left)/rect.width-1,1-2*(e.clientY-rect.top)/rect.height),camera);
    let trayHit;
    for (const {frame,rack,id,index} of (layers.devices?trayBays:[])) {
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
    const obstruction=ray.intersectObjects(blockers,false)[0];
    let link=pickCable(ray,cables,camera,rect.height,e.pointerType==='touch'?13:6,obstruction?.distance);
    if (!link && layers.devices && leads.some(m=>m.visible && m.userData.link)) {
      const lead=ray.intersectObjects(leads,false)[0];
      if (lead?.object.userData.link && (!obstruction || lead.distance<obstruction.distance) &&
          ray.intersectObjects(equipmentGroups,true)[0]?.object===lead.object)
        link=lead.object.userData.link;
    }
    if (link) {
      linker?.cancel();
      inspectCable(link);
    }
    const pickable=targets.filter((_,i)=>room.places[i].manager?layers.managers:layers.racks || layers.devices);
    const hit=ray.intersectObjects(pickable,false)[0];
    if (!hit) return !link && groups[focus]?.lid?.length?{index:-1}:undefined;
    const {index}=hit.object.userData;
    const {position,scale}=targets[index];
    const id=projectAt(room.places[index],.5+(hit.point.x-position.x)/scale.x,
      .5+(hit.point.z-position.z)/scale.z);
    const place=room.places[index];
    if (trayHit?.index===index && !place.doors?.[place.bays.indexOf(trayHit.id)*2])
      return {...trayHit,traced:!!link};
    return {index,id,traced:!!link};
  },onSelect,onOpen,()=>focus);
  return {draw,select,clear,
    previewFinish(finishes) {
      surfaces.setFinish(finishes);
      render();
    },
    get selection(){return focus;},
    pose:()=>({position:camera.position.toArray(),target:orbit.target.toArray()}),
    // Render and copy synchronously while WebGL's drawing buffer is valid.
    // The timeline owns the camera during playback, never camera memory.
    overlay(draw) { overlay=draw;if (!playing) render(); },
    // Reuse the interactive splice walk once per route. The player
    // supplies the clock, so a paused film never leaves a timer running.
    shotEffects({dark,powerOff=false,layers:visible,fade:transition,at},link,clock) {
      const time=clock??at;
      if (filming) {
        showIndicators(powerOff);
        shotTime=powerOff || motion.matches ? null : time;
        filmLayers(visible,transition,clock==null);
      }
      lighting(dark);
      if (link!==traced) {
        highlightCable(cables,link);
        traced=link;
      }
      if (!traced) return;
      // Keep a thin sleeve legible through the other tubes and the
      // closed runway. Only the film's own trace uses this overlay.
      const {trace}=cables.userData;
      if (!trace.transparent) {
        trace.transparent=true;
        trace.depthTest=trace.depthWrite=false;
      }
      pulseTrace(trace,motion.matches?0:time*1000);
      return '#'+trace.color.getHexString();
    },
    film(active,exporting=false) {
      playing=active;
      recording=active && exporting;
      if (filming) resize();
      orbit.enabled=!active;
      if (!active) { orbit.update();render(); }
    },
    get animatedLights() {return traffic.animated;},
    showPose({position,target},copy) {
      camera.position.fromArray(position);
      orbit.target.fromArray(target);
      camera.lookAt(orbit.target);
      if (filming) traffic.sample(camera,layers.devices?shotTime:null);
      if (!playing) { orbit.update();render();return; }
      paintScene();
      copy?.(canvas);
    },
    // A film can look below the raised floor without changing the layer picker.
    hideFloor() {
      surfaces.group.visible=false;
      for (const part of floorParts) part.visible=false;
      render();
    },
    // Show the selected path without redrawing the equipment.
    highlight(link) { highlightCable(cables,link,render,canvas); render(); },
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
      fade.begin();
      names=showLabels;
      filterCables(cables,types,leads,sockets);
      surfaces.grid.visible=showGrid && !(filming && room.finishes?.tileSize);
      showChannel=showRunway;
      if (runway) runway.visible=showChannel && layers.runway;
      render();
    }
  };
}

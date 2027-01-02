import {rearClips,disposeClips} from './rail-clips.js';
import {layerFade} from './layer-fade.js';
import {showCableTags} from './cable-tags.js';
import {labelDefaults} from '../core/label-settings.js';
import {sceneLayers} from '../cable-filter.js';
import {lightScene,viewLighting} from './lighting.js';
import {trafficLayer} from './traffic.js';
import {monitorIndicators} from './indicators.js';
import {cableFamilies} from '../core/cables.js';
import {pickRail,stripZ} from './frames.js';
import {trayAt} from './tray-picking.js';
import {portPicking} from './port-picking.js';
import {callouts,labelAnchors} from './callouts.js';
import {sceneDetail,intersecting} from './detail.js';
import {filterCables,lightCables,cableMeshes,disposeCables,highlightCable,pickCable,intakeHit,tagBatteryLead} from './connections.js';
import {contactShadows} from './shadows.js';
import {scheduleRender,tuneNavigation,focusZoom} from './graphics.js';
import {cameraMemory} from '../navigation.js';
import * as THREE from '../../vendor/three.module.js';
import {OrbitControls} from '../../vendor/OrbitControls.js';
import {frame, equipment, fitBreakout, disposeFrame, trayLabels,moduleLabels,routerNameplate,disposeEquipmentPart,setStatusLight} from './models.js';
import {devices,deviceFor} from '../core/catalog.js';
import {frameHeight, baseHeight, pitch, centreY, span} from '../core/rack.js';
import {position,railNames,postOffset,fittedDepth,batteryPair,placeModel,projections,sameMount,sideOf,facing,mountZ} from '../core/mounting.js';

// Include front and rear projections when centring the camera.
function bounds(rack) {
  const {front,rear}=projections(rack,12);
  return {depth:rack.depth+front+rear,centre:(front-rear)/2-postOffset(rack)};
}

// Reuse one offscreen context. Copy pixels directly to the visible cards,
// without synchronous PNG compression or persisting private images.
let previewRenderer;
const thumbnails=new WeakMap();
// Render one rack or catalogue item into the card at its current size.
function paintPreview(card,entry) {
  const rack=typeof entry==='string'?null:entry;
  const signature=rack && JSON.stringify(rack);
  const cached=rack && thumbnails.get(rack);
  const ctx=card.getContext('2d');
  if (cached && signature===cached.signature) {
    ctx.drawImage(cached.card,0,0);
    thumbnails.set(rack,{signature,card});
    return;
  }
  const renderer=previewRenderer??=new THREE.WebGLRenderer({alpha:true,antialias:true});
  if (renderer.domElement.width!==card.width) renderer.setSize(card.width,card.height,false);
  const scene=new THREE.Scene();
  lightScene(scene,'rack');
  const camera=new THREE.OrthographicCamera(-300,300,126,-126,1,3000);
  let structure,objects;
  if (!rack) {
    camera.position.set(470,340,1500);
    const device=devices[entry];
    const scale=Math.max(1,(device.height+device.depth*.25+18)/252);
    camera.zoom=1/scale;
    camera.updateProjectionMatrix();
    camera.lookAt(0,0,-device.depth/2);
    scene.add(equipment(entry));
  } else {
    camera.position.set(1800,1250,3500);
    camera.far=10000;
    const h = frameHeight(rack);
    const {depth,centre} = bounds(rack);
    const size = Math.max(h+100+0.3*depth,(rack.width+0.6*depth)/1.5);
    camera.left = -size*.75;
    camera.right = size*.75;
    camera.top = size*.5;
    camera.bottom = -size*.5;
    camera.lookAt(0,h/2-baseHeight(rack),centre);
    camera.updateProjectionMatrix();
    structure = frame(rack);
    scene.add(structure);
    objects = rack.items.map(item=>{
      const model = equipment(item.type,item).clone();
      if (devices[item.type].status) setStatusLight(model,item.statusLed);
      routerNameplate(model,item);
      if (item.breakoutEntry) fitBreakout(model,rack,item);
      placeModel(model,rack,item);
      scene.add(model);
      return model;
    });
  }
  const draw=sceneDetail(scene);
  try {
    draw(renderer,scene,camera);
    ctx.drawImage(renderer.domElement,0,0);
    if (rack) thumbnails.set(rack,{signature,card});
  } finally {
    if (structure) disposeFrame(structure);
    for (const object of objects??[]) {
      object.children.forEach(disposeEquipmentPart);
    }
  }
}

// Queue only visible cards and return a way to stop outstanding work.
export function previews(racks=Object.keys(devices),cards=[...document.querySelectorAll('#catalog canvas')]) {
  const entries=new Map(cards.map((card,i)=>[card,racks[i]]));
  const visible=new Set();
  let scheduled;
  // Paint one visible card at a time to leave room for interaction.
  function next() {
    scheduled=null;
    const card=visible.values().next().value;
    if (!card) return;
    visible.delete(card);
    if (card.isConnected && card.clientWidth) {
      observer.unobserve(card);
      try { paintPreview(card,entries.get(card)); }
      catch (error) {
        // Keep the project list usable if the browser cannot allocate WebGL.
        console.warn('Preview rendering unavailable',error);
        observer.disconnect();
        visible.clear();
        return;
      }
      entries.delete(card);
    }
    if (visible.size) scheduled=requestAnimationFrame(next);
  }
  const observer=new IntersectionObserver(changes=>{
    for (const {target,isIntersecting} of changes) {
      if (isIntersecting && entries.has(target)) visible.add(target);
      else visible.delete(target);
    }
    if (visible.size && !scheduled) scheduled=requestAnimationFrame(next);
  });
  for (const card of cards) observer.observe(card);
  return ()=>{
    observer.disconnect();
    cancelAnimationFrame(scheduled);
    visible.clear();
  };
}

// Bind rack rendering, device picking and camera controls to a canvas.
export function createView(canvas,select,inspectCable,selectUnit,linker,openTray) {
  const renderer = new THREE.WebGLRenderer({canvas, antialias:true, alpha:true});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio,2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34,1,1,40000);
  const orbit = new OrbitControls(camera,canvas);
  tuneNavigation(orbit);
  orbit.maxDistance = 18000;
  orbit.maxPolarAngle = Math.PI;
  const grid = new THREE.GridHelper(10000,100,0xb4c6d9,0xcbd9e8);

  grid.material.transparent = true;
  grid.material.opacity = 0.55;
  scene.add(grid);
  const active = new THREE.Mesh(new THREE.BoxGeometry(1,1,1),
    new THREE.MeshBasicMaterial({color:0x2579f4,transparent:true,opacity:.18,depthWrite:false}));
  scene.add(active);
  const band=new THREE.Mesh(new THREE.PlaneGeometry(510,pitch-1),
    new THREE.MeshBasicMaterial({color:0x2075ff,side:THREE.DoubleSide,transparent:true,opacity:.34,depthWrite:false}));
  band.visible=false;
  scene.add(band);
  const marker = new THREE.Mesh(new THREE.RingGeometry(21,22,64),
    new THREE.MeshBasicMaterial({color:0x1475ff,side:THREE.DoubleSide}));
  scene.add(marker);
  let rack, structure, clips, objects = [], cameraMode = 'iso', selected, selectedSocket;
  let marked=false, showGrid = true, appearance = 'colour';
  // Device inspection is a camera mode. Hiding the rack frame must never
  // switch modes, suppress cable picking or reset the current orbit.
  const isolated=()=>cameraMode==='detail' || cameraMode==='face';
  const layers=sceneLayers(canvas,()=>{
    fade.begin();
    sockets?.invalidate();
    render();
  });
  const shaded = new THREE.MeshStandardMaterial({color:0xa9b7cb,roughness:.65});
  const wire = new THREE.MeshBasicMaterial({color:0x21436b,wireframe:true});
  // Apply the chosen surface treatment to the active scene.
  function style(mode) {
    appearance = mode;
    for (const object of [structure,clips,...objects].filter(Boolean)) {
      for (const mesh of object.children) {
        if (mesh.name==='Device LEDs') {
          mesh.visible=mode==='colour';
          continue;
        }
        if (mesh.userData.fibreEntry) continue;
        if (mesh.material.map) {
          mesh.visible = object === structure || mode !== 'wireframe';
          continue;
        }
        mesh.originalMaterial ??= mesh.material;
        mesh.material = mode==='wireframe' ? wire : mode==='shaded' ? shaded : mesh.originalMaterial;
      }
    }
    render();
  }

  // Remember grid visibility while inspecting isolated equipment.
  function setGrid(enabled) {
    showGrid = enabled;
    grid.visible = enabled && !isolated();
    render();
  }
  const {draw:labels}=callouts(canvas,camera);
  let showNames=true,types=new Set(cableFamilies),anchors=[],cables;
  const subjects=ray=>[structure,...intersecting(objects,ray),cables];
  focusZoom(orbit,new THREE.Raycaster(),subjects);
  const traffic=trafficLayer(canvas,camera,subjects);
  const leads=[];
  // Keep overlays independent of the active shading mode.
  function overlays(names,routes) {
    fade.begin();
    showNames=names;
    types=routes;
    filterCables(cables,types,leads,sockets);
    render();
  }
  // Rebuild only when the layout or its connections change.
  function connections(links,settings=labelDefaults) {
    fade.reset();
    ready=false;
    if (cables) disposeCables(cables);
    cables=cableMeshes(links,scene.userData.dark,settings);
    filterCables(cables,types);
    scene.add(cables);
    render();
  }
  let drawScene;
  const render=scheduleRender(()=>{
    if (rack && canvas.clientWidth) {
      const detail=isolated();
      if (!detail) {
        structure.visible=layers.racks;
        for (const object of objects) object.visible=layers.devices;
        active.visible=layers.devices && !!selected;
      }
      if (clips) clips.visible=layers.managers && !detail;
      band.visible=marked && layers.racks && !detail;
      marker.visible=!!selected && selectedSocket!=null && !selected.batteryLead && (detail || layers.devices);
      showCableTags(cables,layers.tags!==false);
      if (cables) cables.visible=types.size>0 && !detail;
      sockets?.sync();
      fade.draw(()=>drawLit(drawScene,scene,camera,appearance!=='wireframe'));
      traffic.project();
      labels(anchors,showNames && !detail && layers.devices,selected,[],scene.userData.dark);
    }
  });
  const indicators=monitorIndicators(render,traffic);
  const fade=layerFade(renderer,render,()=>[
    structure,clips,...objects,active,band,marker,...leads,cables,...(cables?.children??[])
  ]);
  const drawLit=contactShadows(renderer,render);
  viewLighting(scene,'rack',render,dark=>{
    lightCables(cables,dark);
    grid.material.opacity=dark ? .12 : .55;
    wire.color.setHex(dark?0x78bee2:0x21436b);
  });
  orbit.addEventListener('change',render);
  const memory=cameraMemory(camera,orbit,render);
  let project,outerSide=0,shownSide=0;
  // Keep separate poses for projects, mounting addresses and socket details.
  function restoreCamera() {
    const detail=cameraMode==='detail' || cameraMode==='face';
    const rail=sideOf(selected);
    const link=cameraMode==='detail' && (batteryPair(rack,selected)?.battery.batteryLead || cables?.userData.feeds.has(selected));
    // A flipped device needs its own camera pose for face and socket views.
    const face=selected?.orientation ? '/'+selected.orientation+'-facing' : '';
    const suffix=detail ? face+'/'+(rail==='front'?'':rail+'/')+selected?.u+'/'+(selectedSocket??'panel') : '';
    memory.restore('rack/'+project+'/'+cameraMode+suffix+(link?'/linked':''));
  }

  // Keep the inspection camera and marker on the loose plug or fixed gland.
  function feedPosition(model,item,socket) {
    const lead=cables?.userData.feeds.has(item) && model.geometry.lead;
    if (lead) return [lead.exitX,model.depth+lead.relief];
    return [model.sockets[socket],model.socketFace==='front'?0:fittedDepth(model)];
  }

  // Frame the selected equipment or rack before applying any saved pose.
  function orient(mode, item, socket, restore=true) {
    cameraMode = mode;
    const inspecting = mode==='detail' || mode==='face';
    structure.visible = layers.racks && !inspecting;
    sockets?.invalidate();
    grid.visible = showGrid && !inspecting;
    active.visible = !inspecting && !!item;
    const pair=mode==='detail' && batteryPair(rack,item);
    const linked=pair && pair.battery.batteryLead && (socket==null || item===pair.battery);
    for (const object of objects) {
      const part=object.userData.item;
      object.visible=!inspecting || sameMount(part,item) ||
        !!(linked && (sameMount(part,pair.ups) || sameMount(part,pair.battery)));
    }
    const h = frameHeight(rack);
    const direction = new THREE.Vector3(...({
      iso:[0.85,0.48,1.65],front:[0,0,1],rear:[0,0,-1],detail:[0,0,-facing(item)],face:[0,0,facing(item)],left:[-1,0,0],right:[1,0,0],top:[0,1,0.001],bottom:[0,-1,0.001]
    }[mode])).normalize();
    const {depth,centre} = bounds(rack);
    const overhead = mode==='top' || mode==='bottom';
    let width = mode==='iso' ? rack.width+0.6*depth : rack.width;
    let height = h+80+(mode==='iso'?depth*.32:0);
    if (mode==='left' || mode==='right') width = depth;
    if (overhead) height = depth;
    orbit.target.set(0,h/2-baseHeight(rack),centre);
    if (inspecting && item) {
      const model = deviceFor(item);
      orbit.target.set(0,centreY(item),mountZ(rack,item)-(mode==='face'?0:facing(item)*model.depth));
      width = 540;
      height = Math.max(130,model.height+30);
      if (linked) {
        orbit.target.y=(centreY(pair.battery)+centreY(pair.ups))/2;
        height=225;
        if (socket!=null) {
          // Look across the loop, so both plugs and the bend remain visible.
          const sign=facing(item);
          orbit.target.x=sign*(model.sockets[0]+devices[pair.ups.type].geometry.batteryX)/2;
          orbit.target.z-=sign*pair.link.projection/2;
          direction.set(sign*.8,.26,-sign).normalize();
          width=220;
          height=175;
        }
      } else if (socket != null) {
        // Aim at the connector itself, including a front feed or the
        // end of a captive lead. Rear-mounted equipment reverses both.
        const front=model.socketFace==='front';
        direction.z=facing(item)*(front?1:-1);
        const [x,depth]=feedPosition(model,item,socket);
        orbit.target.z=mountZ(rack,item)-facing(item)*depth;
        orbit.target.x=facing(item)*x;
        orbit.target.y += model.socketY ?? 0;
        width = 120;
        height = 80;
      }
    }
    const padding = canvas.clientHeight < 600 ? .84 : .65;
    // Fit against the nearest plane, including short racks where depth dominates.
    const nearOffset = inspecting || mode==='iso' ? 0 : overhead ? h/2 :
      (mode==='left' || mode==='right' ? rack.width : depth)/2;
    const distance = Math.max(height,width/camera.aspect)*padding/Math.tan(camera.fov*Math.PI/360);
    camera.position.copy(orbit.target).addScaledVector(direction,distance+nearOffset);
    orbit.update();
    render();
    if (restore) restoreCamera();
  }
  let lastWidth,lastHeight;
  // Update the drawing surface and perspective when the panel changes size.
  function resize() {
    const {clientWidth:w, clientHeight:h} = canvas;
    if (!w || !h || (w===lastWidth && h===lastHeight)) return;
    lastWidth=w; lastHeight=h;
    renderer.setSize(w,h,false);
    camera.aspect = w/h;
    camera.updateProjectionMatrix();
    if (rack && !memory.moved) orient(cameraMode,selected,selectedSocket,false);
    else render();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();
  let flashTimer,ready=false;
  // Stop the indicator timer when the view no longer needs animation.
  function stopFlashing() {
    ready=false;
    indicators.clear();
    clearInterval(flashTimer);
  }

  // Rebuild only for a new layout, wiring change or indicator update.
  function rebuild(next,changed) {
    fade.reset();
    stopFlashing();
    const flashing = [];
    rack = next;
    anchors=labelAnchors(rack);
    if (changed) {
      if (structure) {
        scene.remove(structure);
        disposeFrame(structure);
      }
      if (clips) {
        scene.remove(clips);
        disposeClips(clips);
      }
      clips=rack.rearClips && rearClips(rack);
      if (clips) scene.add(clips);
      structure = frame(rack,outerSide);
      shownSide=outerSide;
      grid.position.y = -baseHeight(rack)-1;
      scene.add(structure);
    }
    for (const object of objects) {
      scene.remove(object);
      object.children.forEach(disposeEquipmentPart);
    }
    leads.length=0;
    objects = rack.items.map(item=>{
      const mesh = equipment(item.type,item,cables?.userData.feeds.has(item)).clone();
      placeModel(mesh,rack,item);
      if (item.breakoutEntry) fitBreakout(mesh,rack,item);
      mesh.userData.item=item;
      indicators.add(mesh,item);
      tagBatteryLead(mesh,rack,item);
      for (const part of mesh.children) if (part.userData.powerLead || part.userData.fibreEntry) leads.push(part);
      routerNameplate(mesh,item);
      if (item.modules) moduleLabels(mesh,item.modules,devices[item.type].module);
      if (item.trayLabels?.some(Boolean)) trayLabels(mesh,item.trayLabels,devices[item.type]);
      if (devices[item.type].status) {
        setStatusLight(mesh,item.statusLed);
        if (item.statusLed==='flashing') flashing.push(mesh);
      }
      scene.add(mesh);
      return mesh;
    });
    filterCables(cables,types,leads,sockets);
    sockets?.clear();
    sockets?.add(rack,undefined,null,new Map(objects.map(obj=>[obj.userData.item,obj])));
    drawScene=sceneDetail(scene);
    indicators.start(cables?.userData.links??[]);
    if (flashing.length) {
      let on = true;
      flashTimer = setInterval(()=>{
        if (appearance!=='colour' || document.hidden || !flashing.some(model=>model.visible)) return;
        on = !on;
        for (const model of flashing) setStatusLight(model,on?'blue':'off');
        render();
      },500);
    }
    if (appearance !== 'colour') style(appearance);
    ready=true;
  }

  // Selecting a device or socket moves the markers on the existing scene.
  function update(next,item,socket,force=false) {
    const changed = !rack || shownSide!==outerSide || ['style','units','width','depth','rearFoot','inset','innerOffset','endPlates','rearClips'].some(k=>rack[k]!==next[k]);
    if (changed || rack!==next || !ready || force) rebuild(next,changed);
    selected = item;
    selectedSocket = socket;
    active.visible = !!item;
    marker.visible = !!item && socket != null && !item.batteryLead;
    if (item) {
      const device = deviceFor(item);
      active.scale.set(Math.max(485,device.width+4),pitch*span(item.type),device.depth+8);
      const z=mountZ(rack,item), sign=facing(item);
      active.position.set(0,centreY(item),z-sign*device.depth/2);
      if (marker.visible) {
        const [x,depth]=feedPosition(device,item,socket);
        const offset=device.socketFace==='front' ? 8 : -depth-13;
        marker.position.set(sign*x,centreY(item)+(device.socketY ?? 0),z+sign*offset);
      }
    }
    if (changed || (!item && isolated())) {
      orient('iso',item);
      document.querySelector('[data-view="iso"]').setAttribute('aria-pressed','true');
    }
    else if (isolated()) orient(cameraMode==='face'?'face':'detail',item,socket);
    else render();
  }

  // Keep the highlighted span on the selected rail while orbiting.
  function markUnit(location,size=1) {
    marked=!!location;
    if (location) {
      const z=stripZ(rack,location);
      band.position.set(0,position(location.u,size),z+facing(location)*3);
      band.scale.y=size;
    }
    render();
  }

  // Project the pointer from CSS pixels, independent of display density.
  function pointerRay(event,rect) {
    const ray=new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(
      2*(event.clientX-rect.left)/rect.width-1,1-2*(event.clientY-rect.top)/rect.height),camera);
    return ray;
  }

  const sockets=linker && portPicking(canvas,scene,camera,orbit,linker,render,
    ray=>[structure,...intersecting(objects,ray)].filter(obj=>obj.visible));
  let start;
  // The printed U numbers can be tiny when the whole rack fits on screen.
  if (selectUnit) {
    const tip=document.createElement('span');
    tip.className='rail-tip';
    tip.hidden=true;
    canvas.after(tip);
    const hideTip=()=>{
      tip.hidden=true;
      canvas.style.cursor='';
    };
    canvas.addEventListener('pointerleave',hideTip);
    canvas.addEventListener('pointerdown',hideTip);
    orbit.addEventListener('change',hideTip);
    canvas.addEventListener('pointermove',event=>{
      if (event.pointerType==='touch' || event.buttons || !structure?.visible) return;
      const rect=canvas.getBoundingClientRect();
      const rail=pickRail(rack,pointerRay(event,rect).ray);
      if (!rail || rail.item) { if (!tip.hidden) hideTip(); return; }
      canvas.style.cursor='pointer';
      tip.textContent='+ U'+rail.location.u+' · '+railNames[sideOf(rail.location)];
      tip.style.left=Math.min(rect.width-145,event.clientX-rect.left+14)+'px';
      tip.style.top=Math.max(4,event.clientY-rect.top-32)+'px';
      tip.hidden=false;
    });
  }
  canvas.addEventListener('pointerdown',event=>{start=event;});
  if (openTray) canvas.addEventListener('dblclick',event=>{
    const ray=pointerRay(event,canvas.getBoundingClientRect());
    const tray=trayAt(ray.ray,scene,rack);
    if (tray && objects.some(obj=>obj.visible && obj.userData.item===tray.item)) openTray(tray);
  });
  canvas.addEventListener('pointercancel',()=>{start=null;});
  canvas.addEventListener('pointerup',event=>{
    if (start?.pointerId!==event.pointerId || !event.isPrimary || event.button!==0 ||
        Math.hypot(event.clientX-start.clientX,event.clientY-start.clientY)>5) return;
    start=null;
    const rect=canvas.getBoundingClientRect();
    const ray=pointerRay(event,rect);
    if (sockets?.pick(ray)) return;
    const hit=ray.intersectObjects(intersecting(objects,ray.ray).filter(obj=>obj.visible),true).find(hit=>hit.object.visible);
    const link=hit?.object.userData.link || intakeHit(hit) || (!isolated() &&
      pickCable(ray,cables,camera,rect.height,event.pointerType==='touch'?13:6,hit?.distance));
    if (link) {
      linker?.cancel();
      return inspectCable(link);
    }
    const rail=selectUnit && structure.visible && pickRail(rack,ray.ray,hit?.distance);
    if (!rail && !hit) return;
    canvas.focus({preventScroll:true});
    if (rail && !rail.item) selectUnit(rail.location);
    else select(rail?.item || hit.object.parent.userData.item);
  });
  // Discard the manual pose and recompute the current preset.
  function fit() {
    memory.reset();
    orient(cameraMode,selected,selectedSocket,false);
  }

  // Repaint the selected module tags without rebuilding the chassis.
  function updateLabels(item) {
    objects.find(obj=>sameMount(obj.userData.item,item))?.getObjectByName('Module labels')?.writeLabels(item.modules);
    render();
  }
  // Keep cable focus separate from device selection and undo history.
  function highlight(link) {
    highlightCable(cables,link,render,canvas);
    render();
  }

  return {markUnit,highlight,update,orient,style,setGrid,overlays,connections,fit,updateLabels,stopFlashing,
    // Expose the active camera preset to navigation and undo.
    get mode(){return cameraMode;},
    // Switch the camera storage namespace before showing a different rack.
    setProject(id,side=0){project=id;outerSide=side;resize();}
  };
}

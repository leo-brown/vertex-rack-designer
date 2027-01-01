import * as T from '../../vendor/three.module.js';
import {connectionPorts,isSocket} from '../core/ports.js';

// Socket rims in mm. The same IEC profile can be fitted sideways.
const sizes={'32A':[55,55],C13:[26,21],C14:[32,25],C19:[35,27],C20:[35,27]};
const plane=new T.PlaneGeometry();
const ring=new T.RingGeometry(.80,1,4,1,Math.PI/4).scale(Math.SQRT1_2,Math.SQRT1_2,1);
const colours={selected:0x1263ff,compatible:0x00d6a0,hover:0xffb020};
const material=new T.MeshBasicMaterial();
const ink=new T.Color();

// Each LC opening has its own address. A network cage is a single port
// even if a duplex patch lead will be fitted to its transceiver.
function size(port) {
  if (port.type==='power') return sizes[port.end.bank];
  // Couplers and rear LAN ports have no catalogue cage width.
  if (port.type==='ethernet') return [port.width??14,13];
  if (port.end.bank==='panel') return port.fixed?.startsWith('SC/')?[11,10]:[6.4,8];
  return [port.width+1,11];
}

// Room equipment is batched by material, so a triangle has no reliable device
// identity. Instead project each actual cable endpoint onto a one-sided plane.
export function socketTarget(port,frame,point=port.point) {
  const [w,h]=size(port);
  const target=new T.Mesh(plane,material);
  target.position.set(...point);
  if (port.down) target.rotation.x=Math.PI/2;
  else target.rotation.y=port.lateral?port.sign*Math.PI/2:port.sign<0?Math.PI:0;
  // Network endpoints measure from the faceplate, behind the cage rim.
  if (port.width && port.type!=='power') target.translateZ(4);
  target.scale.set(port.vertical?h:w,port.vertical?w:h,1);
  if (frame) target.applyMatrix4(frame);
  target.updateMatrixWorld();
  target.userData.port=port;
  return target;
}

// Only editors supply a controller. The read-only viewer keeps its ordinary
// cable and rack picking and never builds a second set of socket targets.
export function portPicking(canvas,scene,camera,orbit,controller,render,obstacles) {
  const groups=[];
  let outlines,count=0,dirty=true;
  const tip=document.createElement('span');
  tip.className='rail-tip port-tip';
  tip.hidden=true;
  canvas.after(tip);
  let hover,looseVisible=true;

  // World-space rims only change with the draft, visibility or hover.
  // An orbit can reuse the GPU buffer across every frame of the gesture.
  function invalidate() {
    dirty=true;
    render();
  }

  // Batch all visible rims into a single draw, allocating only on first use.
  function sync() {
    if (!dirty) return;
    dirty=false;
    if (outlines) outlines.visible=false;
    if (!count || (!hover && !controller.active)) return;
    if (!outlines) {
      outlines=new T.InstancedMesh(ring,material,count);
      outlines.frustumCulled=false;
      scene.add(outlines);
    }
    let n=0;
    for (const {owner,targets} of groups) {
      if (owner?.visible===false) continue;
      for (const target of targets) {
        if (!looseVisible && target.userData.loose) continue;
        const {port}=target.userData;
        const state=hover===port?'hover':controller.active && controller.state(port);
        if (!colours[state]) continue;
        outlines.setMatrixAt(n,target.matrixWorld);
        outlines.setColorAt(n++,ink.setHex(colours[state]));
      }
    }
    outlines.count=n;
    outlines.visible=n>0;
    if (n) {
      outlines.instanceMatrix.needsUpdate=true;
      outlines.instanceColor.needsUpdate=true;
    }
  }
  controller.changed=invalidate;

  // Group the hit planes by mounted item so a ray that misses the chassis
  // skips every port in it. Room transforms include handed ODF bays.
  function add(rack,id,frame,owners,groupOwner) {
    dirty=true;
    frame?.updateWorldMatrix(true,false);
    const devices=new Map();
    for (const port of connectionPorts(rack,id)) {
      if (!isSocket(port)) continue;
      if (port.captive) {
        const [x,y,z]=port.point;
        register(port,[x,y,z+port.sign*port.bootLength]);
        if (controller.state(port)!=='occupied') register(port,port.loose,true);
      } else register(port);
    }
    // Both ends of a loose cord refer to the same logical input.
    function register(port,point,loose=false) {
      if (!devices.has(port.item)) {
        const group={bounds:new T.Box3(),targets:[],owner:owners?.get(port.item)??groupOwner};
        groups.push(group);
        devices.set(port.item,group);
      }
      const group=devices.get(port.item);
      const target=socketTarget(port,frame?.matrixWorld,point);
      // Place the pick surface just above the plastic to avoid z-fighting.
      target.translateZ(2);
      target.updateMatrixWorld();
      target.userData.loose=loose;
      group.bounds.expandByObject(target);
      group.targets.push(target);
      count++;
    }
  }

  const blockerRay=new T.Raycaster();
  // Allow a little depth for pins and surrounds without picking through
  // other devices. Occlusion is checked only after a port is actually hit.
  function find(ray) {
    let hit;
    for (const {owner,bounds,targets} of groups) {
      if (owner?.visible===false || !ray.ray.intersectsBox(bounds)) continue;
      const candidate=ray.intersectObjects(targets,false).find(hit=>looseVisible || !hit.object.userData.loose);
      if (candidate && (!hit || candidate.distance<hit.distance)) hit=candidate;
    }
    if (!hit) return;
    // A separate ray keeps the click's original range for device picking.
    blockerRay.ray.copy(ray.ray);
    blockerRay.near=ray.near;
    blockerRay.far=hit.distance-9;
    const blocked=blockerRay.intersectObjects(obstacles(blockerRay.ray),true)
      .some(part=>{
        for (let obj=part.object;obj;obj=obj.parent) if (!obj.visible) return false;
        return part.distance<blockerRay.far;
      });
    if (!blocked) return hit.object.userData.port;
  }

  // Suppress stale tooltips while dragging, changing camera or rebuilding.
  let pending;
  const ray=new T.Raycaster(),pointer=new T.Vector2();
  function hide() {
    if (pending!==undefined) cancelAnimationFrame(pending);
    pending=undefined;
    if (!hover) return;
    hover=null;
    tip.hidden=true;
    canvas.style.cursor='';
    invalidate();
  }
  canvas.addEventListener('pointerdown',hide);
  canvas.addEventListener('pointerleave',hide);
  orbit.addEventListener('change',hide);
  canvas.addEventListener('pointermove',event=>{
    if (event.pointerType==='touch' || event.buttons) return;
    pointer.set(event.clientX,event.clientY);
    pending??=requestAnimationFrame(showTip);
  });

  // Coalesce pointer samples, but leave click picking synchronous.
  function showTip() {
    pending=undefined;
    const rect=canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return hide();
    const x=pointer.x-rect.left,y=pointer.y-rect.top;
    ray.setFromCamera(pointer.set(2*x/rect.width-1,1-2*y/rect.height),camera);
    const port=find(ray);
    if (!port) return hide();
    if (hover!==port) {
      hover=port;
      invalidate();
    }
    const hint={occupied:'In use',selected:'Cancel',compatible:'Connect',invalid:'Incompatible',free:'Link'};
    const text=port.title+' · '+hint[controller.state(port)];
    if (tip.textContent!==text) tip.textContent=text;
    tip.hidden=false;
    tip.style.left=Math.max(4,Math.min(rect.width-tip.offsetWidth-4,x+12))+'px';
    tip.style.top=Math.max(4,y-tip.offsetHeight-6)+'px';
    canvas.style.cursor='pointer';
  }

  // Consume a click before the canvas falls back to device or rack selection.
  function pick(ray) {
    const port=find(ray);
    if (!port) return false;
    canvas.focus({preventScroll:true});
    controller.pick(port);
    return true;
  }

  // Geometry and materials are shared across redraws and both editors.
  function clear() {
    hide();
    groups.length=count=0;
    if (outlines) {
      outlines.removeFromParent();
      outlines.dispose();
      outlines=null;
    }
  }
  // The fixed gland remains selectable when the loose end is hidden.
  function showLoosePlugs(visible) {
    if (looseVisible!==visible) dirty=true;
    looseVisible=visible;
  }
  return {add,clear,sync,pick,invalidate,showLoosePlugs};
}

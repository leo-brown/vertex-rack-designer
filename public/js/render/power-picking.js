import * as T from '../../vendor/three.module.js';
import {connectionPorts} from '../core/ports.js';

// Socket rims in mm. The same IEC profile can be fitted sideways.
const sizes={C13:[26,21],C14:[32,25],C19:[35,27],C20:[35,27]};
const plane=new T.PlaneGeometry();
const ring=new T.RingGeometry(.80,1,4,1,Math.PI/4).scale(Math.SQRT1_2,Math.SQRT1_2,1);
const colours={selected:0x1263ff,compatible:0x00d6a0,hover:0xffb020};
const materials=Object.fromEntries(Object.entries(colours).map(([key,color])=>
  [key,new T.MeshBasicMaterial({color})]));

// Room equipment is batched by material, so a triangle has no reliable device
// identity. Instead project each actual cable endpoint onto a one-sided plane.
export function socketTarget(port,frame,point=port.point) {
  const [w,h]=sizes[port.end.bank];
  const target=new T.Mesh(plane,materials.hover);
  target.position.set(...point);
  target.rotation.y=port.sign<0?Math.PI:0;
  target.scale.set(port.vertical?h:w,port.vertical?w:h,1);
  if (frame) target.applyMatrix4(frame);
  target.updateMatrixWorld();
  target.userData.port=port;
  return target;
}

// Only editors supply a controller. The read-only viewer keeps its ordinary
// cable and rack picking and never builds a second set of socket targets.
export function powerPicking(canvas,scene,camera,orbit,controller,render,obstacles) {
  const targets=[],outlines=new T.Group();
  scene.add(outlines);
  const tip=document.createElement('span');
  tip.className='rail-tip power-tip';
  tip.hidden=true;
  canvas.after(tip);
  let hover;

  // Hide markers on other devices while inspecting one isolated chassis.
  function sync() {
    for (const target of targets) {
      const {port,outline,owner}=target.userData;
      const state=hover===port?'hover':controller.active && controller.state(port);
      outline.visible=owner?.visible!==false && !!materials[state];
      if (outline.visible) outline.material=materials[state];
    }
  }
  controller.changed=render;

  // Targets stay out of the scene. Only the thin, depth-tested rims render.
  function add(rack,id,frame,owners) {
    frame?.updateWorldMatrix(true,false);
    for (const port of connectionPorts(rack,id,{powerOnly:true})) {
      if (port.captive) {
        const [x,y,z]=port.point;
        register(port,[x,y,z+port.sign*port.bootLength]);
        if (controller.state(port)!=='occupied') register(port,port.loose);
      } else register(port);
    }
    // Both ends of a loose cord refer to the same logical input.
    function register(port,point) {
      const target=socketTarget(port,frame?.matrixWorld,point);
      const outline=new T.Mesh(ring,materials.hover);
      outline.position.copy(target.position);
      outline.quaternion.copy(target.quaternion);
      outline.scale.copy(target.scale);
      outline.translateZ(2);
      outlines.add(outline);
      target.userData.outline=outline;
      target.userData.owner=owners?.get(port.item);
      targets.push(target);
    }
  }

  // Check actual obstructions only after the cheap face test succeeds. Allow
  // for projecting pins and the depth of the moulded socket surround.
  function find(ray) {
    const hit=ray.intersectObjects(targets,false).find(h=>h.object.userData.owner?.visible!==false);
    if (!hit) return;
    const blocker=ray.intersectObjects(obstacles(),true)[0];
    if (!blocker || blocker.distance>=hit.distance-9) return hit.object.userData.port;
  }

  // Suppress stale tooltips while dragging, changing camera or rebuilding.
  function hide() {
    if (!hover) return;
    hover=null;
    tip.hidden=true;
    canvas.style.cursor='';
    render();
  }
  canvas.addEventListener('pointerdown',hide);
  canvas.addEventListener('pointerleave',hide);
  orbit.addEventListener('change',hide);
  canvas.addEventListener('pointermove',event=>{
    if (event.pointerType==='touch' || event.buttons) return;
    const rect=canvas.getBoundingClientRect(),ray=new T.Raycaster();
    const x=event.clientX-rect.left,y=event.clientY-rect.top;
    ray.setFromCamera(new T.Vector2(2*x/rect.width-1,1-2*y/rect.height),camera);
    const port=find(ray);
    if (!port) return hide();
    if (hover!==port) {
      hover=port;
      render();
    }
    const hint={occupied:'In use',selected:'Cancel',compatible:'Connect',invalid:'Incompatible',free:'Link'};
    tip.textContent=port.title+' · '+hint[controller.state(port)];
    tip.hidden=false;
    tip.style.left=Math.max(4,Math.min(rect.width-tip.offsetWidth-4,x+12))+'px';
    tip.style.top=Math.max(4,y-tip.offsetHeight-6)+'px';
    canvas.style.cursor='pointer';
  });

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
    targets.length=0;
    outlines.clear();
  }
  return {add,clear,sync,pick};
}

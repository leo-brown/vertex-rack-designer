import {Vector3,Raycaster} from '../../vendor/three.module.js';

// Project a tiny activity lens over the steady WebGL image. Only opacity
// changes on a blink, even in a room containing millions of triangles.
function flash(shape) {
  const node=document.createElement('span');
  node.className='traffic-flash';
  if (shape) node.classList.add(shape);
  node.setAttribute('aria-hidden','true');
  return node;
}

// A hidden rack, transparent label or disabled cable must not obscure a port.
function blocksLight({object}) {
  if (!object.material?.depthWrite) return false;
  for (let node=object;node;node=node.parent) if (!node.visible) return false;
  return true;
}

// Use the faceplate's actual axes so the flashes follow oblique views,
// reversed equipment and rotated racks without mirroring through the back.
export function trafficLayer(canvas,camera,subjects) {
  const lights=new Map(),ray=new Raycaster();
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  let pending,visible=false;

  function position({mesh,lens},node,w,h) {
    for (let part=mesh;part;part=part.parent) if (!part.visible) return false;
    const {x,y,z,r}=lens;
    const world=new Vector3(x,y,z+.08).applyMatrix4(mesh.matrixWorld);
    const p=world.clone().project(camera);
    if (Math.abs(p.z)>1 || Math.abs(p.x)>1 || Math.abs(p.y)>1) return false;
    const u=new Vector3(x+r,y,z+.08).applyMatrix4(mesh.matrixWorld).project(camera).sub(p);
    const v=new Vector3(x,y-r,z+.08).applyMatrix4(mesh.matrixWorld).project(camera).sub(p);
    // Signed projected area also rejects back faces and subpixel lenses.
    if ((u.y*v.x-u.x*v.y)*w*h<.25) return false;
    ray.setFromCamera(p,camera);
    ray.near=camera.near;
    ray.far=ray.ray.origin.distanceTo(world)-.02;
    // The same spatial filter as zoom and picking omits unrelated racks.
    const solids=subjects(ray.ray).filter(object=>object?.visible);
    if (ray.intersectObjects(solids,true).some(blocksLight)) return false;

    // The centre of the 64px glow is a lens of radius 10px.
    const s=lens.direction<0?-1:1;
    node.style.left=(1+p.x)*w/2+'px';
    node.style.top=(1-p.y)*h/2+'px';
    node.style.transform='matrix('+[s*u.x*w/20,-s*u.y*h/20,s*v.x*w/20,-s*v.y*h/20,0,0]+')';
    return true;
  }

  // Wait for the camera to settle before testing occlusion. Never cast
  // rays per blink or make a moving camera wait for a room traversal.
  function project() {
    clearTimeout(pending);
    visible=false;
    for (const node of lights.keys()) node.hidden=true;
    if (!lights.size) return;
    pending=setTimeout(()=>{
      const w=canvas.clientWidth,h=canvas.clientHeight;
      if (!w || !h) return;
      // Keep a dense switch from monopolising the main thread. A new
      // camera change cancels the remaining work for this pose.
      const entries=lights.entries();
      function advance() {
        const deadline=performance.now()+4;
        do {
          const entry=entries.next();
          if (entry.done) return;
          const [node,light]=entry.value;
          node.hidden=!position(light,node,w,h);
          if (!node.hidden) visible=true;
        } while (performance.now()<deadline);
        pending=setTimeout(advance,0);
      }
      advance();
    },100);
  }

  return {
    project,
    get reduced() {return motion.matches;},
    visible:()=>visible && !motion.matches && !document.hidden && canvas.clientWidth>0,
    add(mesh,lens,tint) {
      const node=flash(lens.shape);
      // A shared link/activity lens pulses in its negotiated speed colour.
      if (tint) {
        node.classList.add('combined');
        node.style.color=tint.getStyle();
      }
      node.hidden=true;
      canvas.after(node);
      lights.set(node,{mesh,lens});
      return node;
    },
    set(node,on) {
      node.style.opacity=on?'1':'0';
    },
    remove(node) {
      node.remove();
      lights.delete(node);
    },
    clear() {
      clearTimeout(pending);
      visible=false;
      for (const node of lights.keys()) node.remove();
      lights.clear();
    }
  };
}

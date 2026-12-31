// Start the shared dependencies together, avoiding the chain from a view
// to models to three.module to three.core on a cold connection.
let shared;
// Load only the requested view on top of the shared graphics modules.
export async function graphics(kind) {
  shared??=Promise.all([
    import('../../vendor/three.core.js'),import('../../vendor/three.module.js'),
    import('../../vendor/OrbitControls.js'),import('./models.js')
  ]);
  const view=kind==='room'?import('./room-view.js'):import('./view.js');
  const [,module]=await Promise.all([shared,view]);
  return module;
}

// Camera, selection, resize and style changes often land in the same frame.
export function scheduleRender(draw) {
  let pending=false;
  return ()=>{
    if (pending) return;
    pending=true;
    requestAnimationFrame(()=>{
      pending=false;
      draw();
    });
  };
}

// OrbitControls already scales pan and dolly travel with camera distance.
// Ease that slowdown over the last two metres for both mouse and touch.
export function tuneNavigation(orbit) {
  orbit.minDistance=8;
  orbit.zoomToCursor=true;
  orbit.screenSpacePanning=true;
  function adjustSpeed() {
    const t=Math.max(0,Math.min(1,(2000-orbit.getDistance())/(2000-orbit.minDistance)));
    const close=t*t*(3-2*t);
    orbit.panSpeed=1+.45*close;
    orbit.zoomSpeed=1+.2*close;
  }
  orbit.addEventListener('change',adjustSpeed);
  adjustSpeed();
}

// Three dollies along the pointer ray, but stops at the orbit radius.
// Set that radius to the visible surface distance before controls handle
// the gesture. Moving the pivot along the view axis keeps the framing still.
export function focusZoom(orbit,ray,subjects) {
  const {object:camera,domElement:canvas}=orbit;
  function visible({object}) {
    for (let node=object;node;node=node.parent) if (!node.visible) return false;
    return true;
  }
  function focus(x,y) {
    if (!orbit.enabled || !orbit.enableZoom) return;
    const rect=canvas.getBoundingClientRect();
    camera.updateMatrixWorld();
    ray.setFromCamera({x:2*(x-rect.left)/rect.width-1,y:1-2*(y-rect.top)/rect.height},camera);
    ray.near=camera.near;
    const hit=ray.intersectObjects(subjects(ray.ray).filter(Boolean),true).find(visible);
    if (!hit) return;
    // From the entrance the far wall can be beyond the zoom-out limit.
    // Approach it in stages without moving the camera on first contact.
    const distance=Math.min(orbit.maxDistance,Math.max(orbit.minDistance,hit.distance));
    orbit.target.sub(camera.position).setLength(distance).add(camera.position);
    return hit.distance>orbit.maxDistance;
  }

  // A room can contain thousands of parts. Pick once per wheel burst,
  // or again if the user points at a different detail while scrolling.
  let last=-Infinity,x,y,beyondLimit;
  const options={capture:true,passive:true};
  canvas.addEventListener('wheel',event=>{
    if (event.deltaY>=0) {last=-Infinity;return;}
    if (beyondLimit || event.timeStamp-last>200 || Math.hypot(event.clientX-x,event.clientY-y)>12) {
      x=event.clientX;
      y=event.clientY;
      beyondLimit=focus(x,y);
    }
    last=event.timeStamp;
  },options);
  canvas.addEventListener('pointerdown',event=>{
    if (event.button===1) focus(event.clientX,event.clientY);
  },options);
  canvas.addEventListener('touchstart',({touches})=>{
    if (touches.length!==2) return;
    const [a,b]=touches;
    focus((a.clientX+b.clientX)/2,(a.clientY+b.clientY)/2);
  },options);
}
